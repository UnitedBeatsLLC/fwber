/**
 * AvatarGenerationService — the avatar pipeline job spine (Phases 0–1).
 *
 * Design: mining/avatar-pipeline-2026-12-18/report.md §3 Stages 2–8 + §6
 * Phases 0–1. Every generation is a row in `avatar_generation_jobs` with a
 * durable, user-visible state machine:
 *
 *   consent_pending → queued → routing → generating → safety_pending
 *     → storing → awaiting_review → avatar_set (owner approval, Stage 7/8)
 *               ↘ safety_blocked (prompt screen or provider checker verdict)
 *               ↘ safety_review (reference-input hold, R5 — moderator decides)
 *               ↘ rejected_by_user (owner rejection; output stays private)
 *               ↘ failed_retryable (auto-retry w/ backoff)
 *               ↘ failed_terminal (invalid request — plain-language reason)
 *               ↘ dead_lettered (attempts exhausted; row + failed_jobs entry preserved)
 *
 * Phase 1 invariants, enforced here:
 *  - Provider output is mirrored into app storage (Stage 6) and created
 *    as a PRIVATE photo classified `photo_type: 'ai'` — never primary,
 *    never public, never a hot-linked provider URL.
 *  - Nothing becomes the profile avatar except the single-transaction
 *    promotion in `reviewJob('approved')`.
 *
 * Invariants enforced here, not by UI politeness:
 *  - A job without a consent record is NEVER admitted to the queue.
 *  - A job is never claimed for a user who already has a live claimed job
 *    (per-user concurrency 1), and never more than GLOBAL_CONCURRENCY total.
 *  - Worker death is survivable: claims carry a lease + heartbeat; the sweep
 *    re-queues expired claims (attempts + 1) or dead-letters them. A job can
 *    never sit in a spinner state forever — every state renders in the UI.
 *  - Provider substitution is labeled: `provider_actual` + a user-visible
 *    message whenever what generated the output differs from what was asked.
 *  - Dead-lettering follows the failed_jobs invariant (job-dispatcher.ts):
 *    NEVER DELETE A FAILED JOB — the job row stays, and a failed_jobs row
 *    preserves the payload + exception for operator re-dispatch.
 */
import crypto from 'crypto';
import prisma from '../lib/prisma.js';
import { pushToUser } from '../socket.js';
import { ActivityNotificationService } from './ActivityNotificationService.js';
import { AutonomousService } from './AutonomousService.js';
import {
  getAvatarProvider,
  resolveAttemptChain,
  validateProviderSelection,
  buildAvatarPromptText,
  classifyProviderError,
  RETRYABLE_ERROR_CLASSES,
  type AvatarProvider,
} from '../lib/avatar-providers.js';
import { screenAvatarPrompt, decideOutputSafety } from '../lib/avatar-safety.js';
import { mirrorAvatarOutput, deleteMirroredAvatarOutput } from '../lib/avatar-storage.js';
import { maybeChargeAvatarGeneration } from '../lib/avatar-metering.js';

export const MAX_JOB_ATTEMPTS = 3;
export const LEASE_MS = 150_000; // > the 90s contractual provider timeout + storage
export const HEARTBEAT_MS = 20_000;
export const QUEUE_DELAYED_MS = 15 * 60_000; // design §3 Stage 3: surface "delayed" past this
export const GLOBAL_CONCURRENCY = 3;
const RETRY_BACKOFF_MS = [30_000, 120_000, 300_000];
const WORKER_POLL_MS = 2_000;

export class AvatarJobError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AvatarJobError';
    this.status = status;
  }
}

// ─── Consent (Stage 2) ──────────────────────────────────────────────────────

export interface ConsentAssertion {
  key: string;
  label: string;
}

export const ASSERTION_TEXT: Record<string, string> = {
  depicts_self_or_fictional:
    'This avatar depicts me, or is a fictional character who does not depict an identifiable real person.',
  reference_subject_self: 'The reference photo depicts me.',
  ai_marking_ack:
    'I understand AI avatars are marked as AI-generated and do not count as a real photo or photo verification.',
};

/** Assertions a mode requires before its job may enter the queue. */
export function requiredAssertions(mode: string): ConsentAssertion[] {
  const base: ConsentAssertion[] = [
    { key: 'depicts_self_or_fictional', label: ASSERTION_TEXT.depicts_self_or_fictional! },
    { key: 'ai_marking_ack', label: ASSERTION_TEXT.ai_marking_ack! },
  ];
  if (mode === 'photo') {
    base.splice(1, 0, {
      key: 'reference_subject_self',
      label: ASSERTION_TEXT.reference_subject_self!,
    });
  }
  return base;
}

export function missingAssertions(mode: string, assertions: any): ConsentAssertion[] {
  const provided = assertions && typeof assertions === 'object' ? assertions : {};
  return requiredAssertions(mode).filter((a) => provided[a.key] !== true);
}

// ─── Job creation ───────────────────────────────────────────────────────────

export interface CreateJobInput {
  mode: 'traits' | 'photo';
  style?: string;
  sexyBoost?: boolean;
  provider?: string | null;
  model?: string | null;
  loraScale?: number | null;
  referencePhotoId?: number | null;
  consent?: Record<string, any> | null;
}

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export async function createJob(userId: bigint, input: CreateJobInput, meta: RequestMeta = {}) {
  if (input.mode !== 'traits' && input.mode !== 'photo') {
    throw new AvatarJobError(400, 'mode must be "traits" or "photo".');
  }

  const selection = validateProviderSelection({
    provider: input.provider ?? null,
    model: input.model ?? null,
    loraScale: input.loraScale ?? null,
  });
  if (!selection.ok) {
    throw new AvatarJobError(400, selection.message);
  }

  let referencePhotoId: bigint | null = null;
  if (input.mode === 'photo') {
    if (!input.referencePhotoId || !Number.isFinite(input.referencePhotoId) || input.referencePhotoId <= 0) {
      throw new AvatarJobError(400, 'A valid reference photo is required for photo mode.');
    }
    referencePhotoId = BigInt(input.referencePhotoId);
    // Stage 2 ownership check — promoted into job creation so EVERY creation
    // path passes through it (previously only the sync route checked).
    const photo = await prisma.photos.findFirst({
      where: { id: referencePhotoId, user_id: userId },
    });
    if (!photo) {
      throw new AvatarJobError(404, 'Reference photo not found or not owned by you.');
    }
  }

  const job = await prisma.avatar_generation_jobs.create({
    data: {
      user_id: userId,
      mode: input.mode,
      status: 'consent_pending',
      provider_requested: input.provider ?? null,
      model: input.model ?? null,
      lora_scale: input.loraScale ?? null,
      reference_photo_id: referencePhotoId,
      style: input.style || 'realistic',
      sexy_boost: Boolean(input.sexyBoost),
    },
  });

  await AutonomousService.logAction('avatar.job.created', 'Started', {
    job_id: Number(job.id),
    mode: job.mode,
    style: job.style,
    provider_requested: job.provider_requested,
    has_reference: referencePhotoId !== null,
  });

  const missing = missingAssertions(job.mode, input.consent);
  if (missing.length === 0) {
    const queued = await attachConsent(userId, job.id, input.consent!, meta);
    return { job: queued, missingAssertions: [] as ConsentAssertion[] };
  }
  return { job, missingAssertions: missing };
}

/**
 * Attach a consent record and admit the job to the queue. The ONLY way a job
 * reaches `queued`. No silent auto-consent: callers must supply the actual
 * assertion set, and incomplete sets are refused with what is missing.
 */
export async function attachConsent(
  userId: bigint,
  jobId: bigint,
  assertions: Record<string, any>,
  meta: RequestMeta = {},
) {
  const job = await prisma.avatar_generation_jobs.findFirst({
    where: { id: jobId, user_id: userId },
  });
  if (!job) throw new AvatarJobError(404, 'Generation job not found.');
  if (job.status !== 'consent_pending') return job; // idempotent: already admitted

  const missing = missingAssertions(job.mode, assertions);
  if (missing.length > 0) {
    throw new AvatarJobError(
      400,
      `Consent is incomplete. Still needed: ${missing.map((m) => m.label).join(' ')}`,
    );
  }

  const record = await prisma.avatar_consent_records.create({
    data: {
      user_id: userId,
      job_id: job.id,
      assertions: assertions as any,
      ip_address: meta.ip ? String(meta.ip).slice(0, 64) : null,
      user_agent: meta.userAgent ? String(meta.userAgent).slice(0, 512) : null,
    },
  });

  const hasReference = job.reference_photo_id !== null && job.reference_photo_id !== undefined;
  try {
    await prisma.security_events.create({
      data: {
        event: 'avatar.consent.attested',
        user_id: userId,
        ip_address: meta.ip ? String(meta.ip).slice(0, 255) : null,
        user_agent: meta.userAgent ? String(meta.userAgent).slice(0, 255) : null,
        severity: hasReference ? 'medium' : 'low',
        context: {
          job_id: Number(job.id),
          mode: job.mode,
          consent_record_id: Number(record.id),
          assertion_keys: Object.keys(assertions || {}),
          reference_subject: hasReference ? 'self (attested)' : undefined,
        } as any,
      },
    });
  } catch (err: any) {
    console.error('[AvatarJobs] Failed to write consent security_event:', err.message);
  }

  const updated = await prisma.avatar_generation_jobs.update({
    where: { id: job.id },
    data: { consent_record_id: record.id, status: 'queued' },
  });

  await AutonomousService.logAction('avatar.job.consented', 'Completed', {
    job_id: Number(job.id),
    consent_record_id: Number(record.id),
  });
  await AutonomousService.logAction('avatar.job.queued', 'Started', {
    job_id: Number(job.id),
    attempts: updated.attempts,
  });
  return updated;
}

// ─── Serialization (what the UI renders) ────────────────────────────────────

export function serializeJob(job: any) {
  const now = Date.now();
  let displayStatus: string = job.status;
  if (job.status === 'queued' && job.created_at && now - new Date(job.created_at).getTime() > QUEUE_DELAYED_MS) {
    displayStatus = 'delayed';
  }
  const requested = job.provider_requested ? getAvatarProvider(job.provider_requested) : undefined;
  const actual = job.provider_actual ? getAvatarProvider(job.provider_actual) : undefined;
  return {
    job_id: Number(job.id),
    mode: job.mode,
    status: job.status,
    display_status: displayStatus,
    provider_requested: job.provider_requested ?? null,
    provider_requested_label: requested?.label ?? null,
    provider_actual: job.provider_actual ?? null,
    provider_actual_label: actual?.label ?? null,
    model: job.model ?? null,
    lora_scale: job.lora_scale ?? null,
    style: job.style ?? null,
    attempts: job.attempts,
    max_attempts: MAX_JOB_ATTEMPTS,
    user_message: job.user_message ?? null,
    safety: {
      verdict: job.safety_verdict ?? null,
      detail: job.safety_detail ?? null,
      requires_human_review: Boolean(
        job.safety_detail && typeof job.safety_detail === 'object'
          ? (job.safety_detail as any).requires_human_review
          : false,
      ),
    },
    review: {
      decision: job.review_decision ?? null,
      reviewed_at: job.reviewed_at ?? null,
    },
    output:
      job.output_photo_id &&
      ['awaiting_review', 'safety_review', 'approved', 'avatar_set', 'rejected_by_user', 'completed'].includes(
        job.status,
      )
        ? {
            photo_id: Number(job.output_photo_id),
            url: job.output_url ?? null,
            sha256: job.output_sha256 ?? null,
          }
        : null,
    created_at: job.created_at ?? null,
    updated_at: job.updated_at ?? null,
    completed_at: job.completed_at ?? null,
  };
}

// ─── Queue: claim / sweep (Stage 3) ─────────────────────────────────────────

async function userHasDob(userId: bigint): Promise<boolean> {
  const profile = await prisma.user_profiles.findFirst({
    where: { user_id: userId },
    select: { date_of_birth: true, birthdate: true },
  });
  return Boolean(profile?.date_of_birth || profile?.birthdate);
}

/**
 * Claim the oldest admissible job for this worker. Admission requires: a
 * consent record, a DOB on file (Stage 2 re-check at queue admission — the
 * HTTP gate cannot cover a job created before a DOB change), and no other
 * live claimed job for the same user.
 */
export async function claimNextJob(workerId: string) {
  const now = new Date();
  const candidates = await prisma.avatar_generation_jobs.findMany({
    where: {
      consent_record_id: { not: null },
      OR: [
        { status: 'queued' },
        { status: 'failed_retryable', next_attempt_at: { lte: now } },
        { status: 'failed_retryable', next_attempt_at: null },
      ],
    },
    orderBy: { created_at: 'asc' },
    take: 10,
  });

  for (const candidate of candidates) {
    // Stage 2 hard stop: DOB gate state is re-checked at admission.
    if (!(await userHasDob(candidate.user_id))) {
      if (candidate.user_message !== 'Add your date of birth to continue.') {
        await prisma.avatar_generation_jobs.update({
          where: { id: candidate.id },
          data: { user_message: 'Add your date of birth to continue.' },
        });
        await AutonomousService.logAction('avatar.job.blocked_dob_gate', 'Failed', {
          job_id: Number(candidate.id),
        });
      }
      continue;
    }

    const inFlight = await prisma.avatar_generation_jobs.count({
      where: {
        user_id: candidate.user_id,
        status: { in: ['routing', 'generating'] },
        claim_expires_at: { gt: now },
      },
    });
    if (inFlight > 0) continue;

    const claimed = await prisma.avatar_generation_jobs.updateMany({
      where: { id: candidate.id, status: candidate.status },
      data: {
        status: 'routing',
        claimed_by: workerId,
        claim_expires_at: new Date(now.getTime() + LEASE_MS),
        heartbeat_at: now,
        attempts: { increment: 1 },
        next_attempt_at: null,
      },
    });
    if (claimed.count === 1) {
      await AutonomousService.logAction('avatar.job.claimed', 'Started', {
        job_id: Number(candidate.id),
        attempts: candidate.attempts + 1,
      });
      return prisma.avatar_generation_jobs.findUnique({ where: { id: candidate.id } });
    }
  }
  return null;
}

/** Re-queue (or dead-letter) jobs whose worker died mid-flight. */
export async function sweepStaleClaims() {
  const now = new Date();
  const stale = await prisma.avatar_generation_jobs.findMany({
    where: {
      status: { in: ['routing', 'generating'] },
      claim_expires_at: { lt: now },
    },
    take: 25,
  });
  for (const job of stale) {
    if (job.attempts >= MAX_JOB_ATTEMPTS) {
      await deadLetter(job, 'The generation worker stopped mid-job and the attempt budget is exhausted.');
    } else {
      await prisma.avatar_generation_jobs.updateMany({
        where: { id: job.id, claimed_by: job.claimed_by },
        data: {
          status: 'queued',
          claimed_by: null,
          claim_expires_at: null,
          heartbeat_at: null,
          last_error: 'Worker stopped mid-generation; the job was re-queued automatically.',
          user_message: 'The generation worker was interrupted. Your job is queued again automatically.',
        },
      });
    }
  }
  return stale.length;
}

async function deadLetter(job: any, lastError: string) {
  await prisma.avatar_generation_jobs.update({
    where: { id: job.id },
    data: {
      status: 'dead_lettered',
      claimed_by: null,
      claim_expires_at: null,
      heartbeat_at: null,
      last_error: lastError,
      user_message:
        'Generation failed after several attempts. Nothing was charged and your job is preserved — support can re-run it.',
    },
  });
  // failed_jobs invariant: preserve payload + exception for operator
  // re-dispatch; NEVER delete the job row.
  try {
    await prisma.failed_jobs.create({
      data: {
        uuid: crypto.randomUUID(),
        connection: 'prisma-autonomous',
        queue: 'avatar_generation',
        payload: JSON.stringify({
          job_id: Number(job.id),
          user_id: Number(job.user_id),
          mode: job.mode,
          style: job.style,
          provider_requested: job.provider_requested,
          model: job.model,
          lora_scale: job.lora_scale,
          reference_photo_id: job.reference_photo_id ? Number(job.reference_photo_id) : null,
        }),
        exception: String(lastError).slice(0, 8000),
        failed_at: new Date(),
      },
    });
  } catch (err: any) {
    console.error('[AvatarJobs] Failed to write failed_jobs dead-letter row:', err.message);
  }
  await AutonomousService.logAction('avatar.job.dead_lettered', 'Failed', {
    job_id: Number(job.id),
    attempts: job.attempts,
  });
}

// ─── Processing (Stage 4 routing + storage hand-off) ────────────────────────

interface AttemptRecord {
  provider: string;
  model: string | null;
  started_at: string;
  finished_at?: string;
  outcome: 'completed' | 'failed';
  error_class?: string;
  error?: string;
  latency_ms?: number;
  warnings?: string[];
}

export async function processClaimedJob(job: any, workerId: string) {
  const jobId: bigint = job.id;
  const userId: bigint = job.user_id;

  const heartbeat = setInterval(() => {
    prisma.avatar_generation_jobs
      .updateMany({
        where: { id: jobId, claimed_by: workerId },
        data: {
          heartbeat_at: new Date(),
          claim_expires_at: new Date(Date.now() + LEASE_MS),
        },
      })
      .catch(() => undefined);
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  try {
    await prisma.avatar_generation_jobs.updateMany({
      where: { id: jobId, claimed_by: workerId },
      data: { status: 'generating' },
    });

    // Prompt is built from the profile traits snapshotted at creation (the
    // create route syncs submitted traits onto the profile first).
    const prompt = await buildAvatarPromptText(userId);
    await prisma.avatar_generation_jobs.update({
      where: { id: jobId },
      data: { prompt_text: prompt },
    });

    // An empty prompt means every AI text provider failed or timed out
    // (generateText resolves '' on total failure). NEVER proceed on it:
    // the prompt screen would vacuously "pass" an empty string and the
    // provider would generate from trait defaults, with nothing in the
    // job record showing the prompt build failed (the v2.3.169 live
    // verification found exactly this on the box). Fail visibly through
    // the same retry/dead-letter machinery as a chain failure.
    if (!prompt || !prompt.trim()) {
      const promptError =
        'AI prompt builder returned an empty prompt (every text provider failed or timed out).';
      console.error(`[AvatarJobs] job ${jobId}: ${promptError}`);
      if (job.attempts >= MAX_JOB_ATTEMPTS) {
        await deadLetter({ ...job, attempts: job.attempts }, promptError);
        await prisma.user_profiles.updateMany({
          where: { user_id: userId },
          data: { avatar_status: 'failed' },
        });
      } else {
        const backoff = RETRY_BACKOFF_MS[Math.min(job.attempts - 1, RETRY_BACKOFF_MS.length - 1)] ?? 30_000;
        await prisma.avatar_generation_jobs.update({
          where: { id: jobId },
          data: {
            status: 'failed_retryable',
            last_error: promptError,
            next_attempt_at: new Date(Date.now() + backoff),
            user_message:
              'Generation hit a temporary problem with the AI providers. It will retry automatically — you can leave this page.',
            claimed_by: null,
            claim_expires_at: null,
            heartbeat_at: null,
          },
        });
        await AutonomousService.logAction('avatar.job.failed_retryable', 'Failed', {
          job_id: Number(jobId),
          attempts: job.attempts,
          error: promptError,
        });
      }
      return;
    }

    // Stage 5, point 1 — prompt screen at queue admission. A blocked
    // prompt is terminal: no provider is called and the job is never
    // retried (retrying a blocked generation would be a policy bypass).
    await prisma.avatar_generation_jobs.updateMany({
      where: { id: jobId, claimed_by: workerId },
      data: { status: 'safety_pending' },
    });
    const promptScreen = screenAvatarPrompt(prompt);
    if (promptScreen.verdict === 'blocked') {
      await prisma.avatar_generation_jobs.update({
        where: { id: jobId },
        data: {
          status: 'safety_blocked',
          safety_verdict: 'blocked',
          safety_detail: {
            stage: 'prompt',
            reason_codes: promptScreen.reasonCodes,
            requires_human_review: false,
          } as any,
          last_error: promptScreen.message,
          user_message: promptScreen.message,
          claimed_by: null,
          claim_expires_at: null,
          heartbeat_at: null,
          completed_at: new Date(),
        },
      });
      try {
        await prisma.security_events.create({
          data: {
            event: 'avatar.safety.blocked',
            user_id: userId,
            severity: 'high',
            context: {
              job_id: Number(jobId),
              stage: 'prompt',
              reason_codes: promptScreen.reasonCodes,
            } as any,
          },
        });
      } catch {
        /* best-effort ledger */
      }
      await AutonomousService.logAction('avatar.job.safety', 'Failed', {
        job_id: Number(jobId),
        verdict: 'blocked',
        stage: 'prompt',
        reason_codes: promptScreen.reasonCodes,
      });
      await prisma.user_profiles.updateMany({
        where: { user_id: userId },
        data: { avatar_status: 'failed' },
      });
      return;
    }
    await prisma.avatar_generation_jobs.updateMany({
      where: { id: jobId, claimed_by: workerId },
      data: { status: 'generating' },
    });
    await prisma.user_profiles.updateMany({
      where: { user_id: userId },
      data: { avatar_prompt: prompt, avatar_status: 'generating' },
    });

    const attemptsLog: AttemptRecord[] = Array.isArray(job.provider_attempts)
      ? (job.provider_attempts as AttemptRecord[])
      : [];
    const chain: AvatarProvider[] = resolveAttemptChain(job.provider_requested);
    const requestedLabel = job.provider_requested
      ? getAvatarProvider(job.provider_requested)?.label || job.provider_requested
      : null;

    let lastError: Error | null = null;

    for (const provider of chain) {
      const attempt: AttemptRecord = {
        provider: provider.id,
        model: job.model || provider.defaultModel,
        started_at: new Date().toISOString(),
        outcome: 'failed',
      };
      attemptsLog.push(attempt);
      await AutonomousService.logAction('avatar.job.provider_attempt', 'Started', {
        job_id: Number(jobId),
        provider: provider.id,
        model: attempt.model,
      });

      try {
        const result = await provider.generate({
          userId,
          mode: job.mode,
          prompt,
          style: job.style || 'realistic',
          model: job.model ?? null,
          loraScale: job.lora_scale ?? null,
          sexyBoost: Boolean(job.sexy_boost),
          seedExtra: job.mode === 'photo' && job.reference_photo_id ? `photo-${job.reference_photo_id}` : '',
        });

        attempt.outcome = 'completed';
        attempt.finished_at = new Date().toISOString();
        attempt.latency_ms = result.latencyMs;
        if (result.warnings.length > 0) attempt.warnings = result.warnings;

        const artifact = result.artifacts[0];
        if (!artifact) {
          throw Object.assign(new Error(`${provider.label} returned no image`), {
            name: 'AvatarProviderError',
            errorClass: 'unknown',
            providerId: provider.id,
          });
        }

        // Stage 5, point 2 — output safety decision from the provider's
        // own checker signals. A flagged output is blocked BEFORE storage:
        // it is never mirrored, never becomes a photo, never shown.
        await prisma.avatar_generation_jobs.updateMany({
          where: { id: jobId, claimed_by: workerId },
          data: { status: 'safety_pending' },
        });
        const outputSafety = decideOutputSafety({
          mode: job.mode,
          safetySignals: result.safetySignals ?? null,
        });
        const safetyDetail = {
          stage: 'output',
          reason_codes: outputSafety.reasonCodes,
          requires_human_review: outputSafety.requiresHumanReview,
          provider_safety_signals: result.safetySignals ?? null,
          prompt_screen: { verdict: promptScreen.verdict },
        };
        if (outputSafety.verdict === 'blocked') {
          await prisma.avatar_generation_jobs.update({
            where: { id: jobId },
            data: {
              status: 'safety_blocked',
              provider_actual: provider.id,
              provider_attempts: attemptsLog as any,
              safety_verdict: 'blocked',
              safety_detail: safetyDetail as any,
              last_error: outputSafety.message,
              user_message: outputSafety.message,
              claimed_by: null,
              claim_expires_at: null,
              heartbeat_at: null,
              completed_at: new Date(),
            },
          });
          try {
            await prisma.security_events.create({
              data: {
                event: 'avatar.safety.blocked',
                user_id: userId,
                severity: 'medium',
                context: {
                  job_id: Number(jobId),
                  stage: 'output',
                  provider: provider.id,
                  reason_codes: outputSafety.reasonCodes,
                } as any,
              },
            });
          } catch {
            /* best-effort ledger */
          }
          await AutonomousService.logAction('avatar.job.safety', 'Failed', {
            job_id: Number(jobId),
            verdict: 'blocked',
            stage: 'output',
            reason_codes: outputSafety.reasonCodes,
          });
          await prisma.user_profiles.updateMany({
            where: { user_id: userId },
            data: { avatar_status: 'failed' },
          });
          return;
        }

        // Stage 6 — download-and-mirror. The provider URL is an input to
        // this step only; the photo row is created (private, classified
        // 'ai', NOT primary) only after the file + thumbnail are confirmed
        // on disk. A mirror failure throws into the attempt handling below
        // (bounded retry; on exhaustion the job fails visibly with the
        // save-failure message — see the chain-failure branch).
        await prisma.avatar_generation_jobs.updateMany({
          where: { id: jobId, claimed_by: workerId },
          data: { status: 'storing' },
        });
        const mirrored = await mirrorAvatarOutput({
          userId,
          jobId,
          artifact,
        });
        let photo: any;
        try {
          photo = await prisma.photos.create({
            data: {
              user_id: userId,
              file_path: mirrored.filePath,
              thumbnail_path: mirrored.thumbnailPath,
              is_primary: false,
              is_private: true,
              photo_type: 'ai',
              metadata: {
                source: 'ai',
                ai_generated: true,
                provider: provider.id,
                job_id: Number(jobId),
              } as any,
              filename: mirrored.filename,
              original_filename: mirrored.originalFilename,
              mime_type: mirrored.mimeType,
              file_size: mirrored.fileSize,
              width: mirrored.width,
              height: mirrored.height,
            },
          });
        } catch (err) {
          await deleteMirroredAvatarOutput(mirrored);
          throw err;
        }
        const outputPhotoId = Number(photo.id);
        const outputUrl = mirrored.publicUrl;

        // Token-metering hook (R2) — dormant by default; see
        // lib/avatar-metering.ts. It can only charge when a price has
        // been explicitly configured alongside the enable flag.
        await maybeChargeAvatarGeneration(userId, jobId);

        // Honest labeling: substitution + per-model warnings are user-visible.
        const notes: string[] = [];
        if (requestedLabel && provider.id !== job.provider_requested) {
          notes.push(`Generated with ${provider.label} instead of ${requestedLabel}.`);
        }
        notes.push(...result.warnings);
        if (outputSafety.message) notes.push(outputSafety.message);

        // The job lands in its HELD state: awaiting the owner's review
        // (Stage 7), or the moderator safety review first for
        // reference-input jobs (R5). Neither state is primary or public.
        const heldStatus = outputSafety.verdict === 'review' ? 'safety_review' : 'awaiting_review';
        await prisma.avatar_generation_jobs.update({
          where: { id: jobId },
          data: {
            status: heldStatus,
            provider_actual: provider.id,
            provider_attempts: attemptsLog as any,
            safety_verdict: outputSafety.verdict,
            safety_detail: safetyDetail as any,
            output_photo_id: BigInt(outputPhotoId),
            output_url: outputUrl,
            output_sha256: mirrored.sha256,
            user_message: notes.length > 0 ? notes.join(' ') : null,
            last_error: null,
            claimed_by: null,
            claim_expires_at: null,
            heartbeat_at: null,
            completed_at: new Date(),
          },
        });
        await prisma.user_profiles.updateMany({
          where: { user_id: userId },
          data: { avatar_status: heldStatus },
        });

        await AutonomousService.logAction('avatar.job.provider_attempt', 'Completed', {
          job_id: Number(jobId),
          provider: provider.id,
          latency_ms: result.latencyMs,
        });
        await AutonomousService.logAction('avatar.job.safety', 'Completed', {
          job_id: Number(jobId),
          verdict: outputSafety.verdict,
          stage: 'output',
        });
        await AutonomousService.logAction('avatar.job.stored', 'Completed', {
          job_id: Number(jobId),
          provider_actual: provider.id,
          photo_id: outputPhotoId,
          sha256: mirrored.sha256,
        });

        // Stage 7 plumbing: the socket event the frontend listens for, plus
        // the durable notifications row (socket delivery failure degrades
        // to the row + the gallery; it never blocks the job).
        try {
          pushToUser(Number(userId), 'avatar_generated', {
            type: 'avatar_generated',
            job_id: Number(jobId),
            photo_id: outputPhotoId,
            url: outputUrl,
            status: heldStatus,
            provider_actual: provider.id,
            provider_actual_label: provider.label,
            message: notes.length > 0 ? notes.join(' ') : null,
          });
        } catch (err: any) {
          console.error('[AvatarJobs] avatar_generated socket push failed:', err.message);
        }
        await ActivityNotificationService.notify(
          userId,
          heldStatus === 'safety_review' ? 'Your AI avatar is under review' : 'Your AI avatar is ready',
          heldStatus === 'safety_review'
            ? outputSafety.message || 'Your generated avatar is being held for a safety review.'
            : notes.length > 0
              ? notes.join(' ')
              : `${provider.label} finished generating your avatar. Review it to add it to your profile.`,
          {
            type: 'avatar_generated',
            job_id: Number(jobId),
            photo_id: outputPhotoId,
            url: outputUrl,
            status: heldStatus,
            provider_actual: provider.id,
          },
        );
        return;
      } catch (err: any) {
        const classified = classifyProviderError(provider.id, err);
        lastError = classified;
        attempt.finished_at = new Date().toISOString();
        attempt.error_class = classified.errorClass;
        attempt.error = classified.message;
        await AutonomousService.logAction('avatar.job.provider_attempt', 'Failed', {
          job_id: Number(jobId),
          provider: provider.id,
          error_class: classified.errorClass,
        });

        if (classified.errorClass === 'policy_refusal') {
          try {
            await prisma.security_events.create({
              data: {
                event: 'avatar.provider.policy_refusal',
                user_id: userId,
                severity: 'medium',
                context: {
                  job_id: Number(jobId),
                  provider: provider.id,
                  error: classified.message.slice(0, 500),
                } as any,
              },
            });
          } catch {
            /* best-effort ledger */
          }
          await prisma.avatar_generation_jobs.update({
            where: { id: jobId },
            data: {
              status: 'safety_blocked',
              provider_actual: provider.id,
              provider_attempts: attemptsLog as any,
              safety_verdict: 'blocked',
              safety_detail: {
                stage: 'provider',
                reason_codes: ['provider_policy_refusal'],
                requires_human_review: false,
              } as any,
              last_error: classified.message,
              user_message:
                'The AI provider refused this generation under its content policy. Adjust your traits or style and start a new generation.',
              claimed_by: null,
              claim_expires_at: null,
              heartbeat_at: null,
              completed_at: new Date(),
            },
          });
          await AutonomousService.logAction('avatar.job.safety', 'Failed', {
            job_id: Number(jobId),
            verdict: 'blocked',
            stage: 'provider',
            reason_codes: ['provider_policy_refusal'],
          });
          await prisma.user_profiles.updateMany({
            where: { user_id: userId },
            data: { avatar_status: 'failed' },
          });
          return;
        }

        // A 4xx-class rejection is terminal when the user explicitly chose
        // this provider (their model/options belong to it); in the default
        // chain it just moves to the next provider.
        if (classified.errorClass === 'invalid_request' && job.provider_requested === provider.id) {
          await prisma.avatar_generation_jobs.update({
            where: { id: jobId },
            data: {
              status: 'failed_terminal',
              provider_actual: provider.id,
              provider_attempts: attemptsLog as any,
              last_error: classified.message,
              user_message: `${provider.label} rejected the request: ${classified.message}`,
              claimed_by: null,
              claim_expires_at: null,
              heartbeat_at: null,
            },
          });
          await prisma.user_profiles.updateMany({
            where: { user_id: userId },
            data: { avatar_status: 'failed' },
          });
          return;
        }

        if (!RETRYABLE_ERROR_CLASSES.has(classified.errorClass) && classified.errorClass !== 'invalid_request') {
          // Unknown errors are treated as retryable at the JOB level (bounded
          // by the attempt budget) rather than silently terminal.
          // Fall through to chain continuation.
        }
        // Retryable (or chain-continuable): try the next provider.
      }
    }

    // Whole chain failed with retryable-class errors.
    const exhaustedMessage = lastError?.message || 'All avatar providers failed.';
    if (job.attempts >= MAX_JOB_ATTEMPTS) {
      await deadLetter({ ...job, attempts: job.attempts }, exhaustedMessage);
      await prisma.user_profiles.updateMany({
        where: { user_id: userId },
        data: { avatar_status: 'failed' },
      });
    } else {
      const backoff = RETRY_BACKOFF_MS[Math.min(job.attempts - 1, RETRY_BACKOFF_MS.length - 1)] ?? 30_000;
      await prisma.avatar_generation_jobs.update({
        where: { id: jobId },
        data: {
          status: 'failed_retryable',
          provider_attempts: attemptsLog as any,
          last_error: exhaustedMessage,
          next_attempt_at: new Date(Date.now() + backoff),
          user_message: /download|stored output|size limit|no space|disk/i.test(exhaustedMessage)
            ? "The generator's result could not be saved. It will retry automatically — you can leave this page."
            : 'Generation hit a temporary problem with the AI providers. It will retry automatically — you can leave this page.',
          claimed_by: null,
          claim_expires_at: null,
          heartbeat_at: null,
        },
      });
      await AutonomousService.logAction('avatar.job.failed_retryable', 'Failed', {
        job_id: Number(jobId),
        attempts: job.attempts,
        error: exhaustedMessage,
      });
    }
  } finally {
    clearInterval(heartbeat);
  }
}

// ─── Stage 5 human review (reference-input hold, R5) ────────────────────────

/**
 * Record a moderator's safety decision for a job in `safety_review`.
 * A 'passed' decision moves the job to the owner's review gate
 * (`awaiting_review`); a 'blocked' decision is terminal and the output
 * stays private forever. The decision is written to `moderation_actions`
 * (metadata carries the job/photo ids — the table's artifact FK targets
 * proximity artifacts, so avatar jobs ride in metadata) and to
 * `security_events`.
 */
export async function decideSafetyReview(
  reviewerId: bigint,
  jobId: bigint,
  decision: 'passed' | 'blocked',
  reason?: string,
) {
  const reviewer = await prisma.users.findUnique({
    where: { id: reviewerId },
    select: { is_moderator: true, role: true },
  });
  if (!reviewer || !(reviewer.is_moderator || reviewer.role === 'admin' || reviewer.role === 'moderator')) {
    throw new AvatarJobError(403, 'Moderator access required.');
  }
  const job = await prisma.avatar_generation_jobs.findUnique({ where: { id: jobId } });
  if (!job) throw new AvatarJobError(404, 'Generation job not found.');
  if (job.status !== 'safety_review') {
    throw new AvatarJobError(409, 'This generation is not waiting for a safety review.');
  }

  const detail =
    job.safety_detail && typeof job.safety_detail === 'object' ? { ...(job.safety_detail as any) } : {};
  detail.review = {
    decision,
    reviewed_by: Number(reviewerId),
    reviewed_at: new Date().toISOString(),
    reason: reason || null,
  };

  const updated = await prisma.avatar_generation_jobs.update({
    where: { id: jobId },
    data:
      decision === 'passed'
        ? {
            status: 'awaiting_review',
            safety_verdict: 'passed',
            safety_detail: detail as any,
            user_message: 'The safety review is complete. Review your avatar to add it to your profile.',
          }
        : {
            status: 'safety_blocked',
            safety_verdict: 'blocked',
            safety_detail: detail as any,
            user_message:
              'This generation did not pass its safety review and will not be added to your profile. ' +
              'Start a new generation, or contact support if you think this was a mistake.',
          },
  });

  try {
    await prisma.moderation_actions.create({
      data: {
        moderator_id: reviewerId,
        target_user_id: job.user_id,
        action_type: decision === 'passed' ? 'avatar_safety_review_passed' : 'avatar_safety_review_blocked',
        reason: reason || 'Avatar generation safety review',
        metadata: {
          job_id: Number(jobId),
          photo_id: job.output_photo_id ? Number(job.output_photo_id) : null,
        } as any,
      },
    });
  } catch (err: any) {
    console.error('[AvatarJobs] Failed to write safety-review moderation action:', err.message);
  }
  try {
    await prisma.security_events.create({
      data: {
        event: 'avatar.safety.review_decided',
        user_id: job.user_id,
        severity: decision === 'passed' ? 'low' : 'medium',
        context: { job_id: Number(jobId), decision, reviewer_id: Number(reviewerId) } as any,
      },
    });
  } catch {
    /* best-effort ledger */
  }
  await AutonomousService.logAction('avatar.job.safety', 'Completed', {
    job_id: Number(jobId),
    verdict: decision,
    stage: 'human_review',
  });
  await ActivityNotificationService.notify(
    job.user_id,
    decision === 'passed' ? 'Your AI avatar passed its safety review' : 'Your AI avatar did not pass its safety review',
    decision === 'passed'
      ? 'Review your avatar to add it to your profile.'
      : 'The generated avatar was not approved and stays private.',
    { type: 'avatar_safety_review', job_id: Number(jobId), decision },
  );
  return updated;
}

// ─── Stage 7 review gate + Stage 8 atomic promotion ─────────────────────────

/**
 * The owner's review decision for a held generation.
 *
 * 'approved' runs the Stage 8 promotion as ONE transaction: demote the
 * previous primary, promote this photo (and make it public), point the
 * profile's avatar_url at it, and close the job `avatar_set` — all inside
 * `prisma.$transaction`, so a failure mid-request leaves the old avatar
 * fully intact and the job still `awaiting_review`. The photo must be
 * classified `photo_type: 'ai'`: promotion never increments real-photo
 * visibility, never satisfies a face reveal, and never counts toward
 * photo verification — those systems key off real photos, and this is
 * enforced here, in one place.
 *
 * 'rejected' closes the job `rejected_by_user`; the output stays private
 * (retained until the owner deletes the photo, per R4) and is never
 * primary or public.
 */
export async function reviewJob(userId: bigint, jobId: bigint, decision: 'approved' | 'rejected') {
  if (decision === 'rejected') {
    const job = await prisma.avatar_generation_jobs.findFirst({
      where: { id: jobId, user_id: userId },
    });
    if (!job) throw new AvatarJobError(404, 'Generation job not found.');
    if (job.status === 'safety_review') {
      throw new AvatarJobError(
        409,
        'This generation is still under a safety review. It stays private and off your profile either way.',
      );
    }
    if (job.status !== 'awaiting_review') {
      throw new AvatarJobError(409, 'This generation is not waiting for your review.');
    }
    const updated = await prisma.avatar_generation_jobs.update({
      where: { id: jobId },
      data: {
        status: 'rejected_by_user',
        review_decision: 'rejected',
        reviewed_at: new Date(),
        user_message: 'You rejected this avatar. It stays private in your photos unless you delete it.',
      },
    });
    await AutonomousService.logAction('avatar.job.reviewed', 'Completed', {
      job_id: Number(jobId),
      decision: 'rejected',
    });
    return updated;
  }

  const promoted = await prisma.$transaction(async (tx: any) => {
    const job = await tx.avatar_generation_jobs.findFirst({
      where: { id: jobId, user_id: userId },
    });
    if (!job) throw new AvatarJobError(404, 'Generation job not found.');
    if (job.status === 'safety_review') {
      throw new AvatarJobError(
        409,
        'This generation is still under a safety review and cannot be added to your profile yet.',
      );
    }
    if (job.status !== 'awaiting_review') {
      throw new AvatarJobError(409, 'This generation is not waiting for your review.');
    }
    if (!job.output_photo_id || !job.output_url) {
      throw new AvatarJobError(409, 'This generation has no stored output to promote.');
    }
    const photo = await tx.photos.findFirst({
      where: { id: job.output_photo_id, user_id: userId },
    });
    if (!photo) throw new AvatarJobError(404, 'Generated photo not found.');
    if (photo.photo_type !== 'ai') {
      throw new AvatarJobError(409, 'Only an AI-classified generated photo can be promoted here.');
    }

    await tx.photos.updateMany({
      where: { user_id: userId, is_primary: true },
      data: { is_primary: false },
    });
    await tx.photos.update({
      where: { id: photo.id },
      data: { is_primary: true, is_private: false },
    });
    await tx.user_profiles.updateMany({
      where: { user_id: userId },
      data: { avatar_url: job.output_url, avatar_status: 'completed' },
    });
    const updated = await tx.avatar_generation_jobs.update({
      where: { id: jobId },
      data: {
        status: 'avatar_set',
        review_decision: 'approved',
        reviewed_at: new Date(),
        user_message: null,
      },
    });
    return updated;
  });

  await AutonomousService.logAction('avatar.job.reviewed', 'Completed', {
    job_id: Number(jobId),
    decision: 'approved',
  });
  await AutonomousService.logAction('avatar.job.avatar_set', 'Completed', {
    job_id: Number(jobId),
    photo_id: promoted.output_photo_id ? Number(promoted.output_photo_id) : null,
  });
  return promoted;
}

/** Stage 8 export data for an approved generation (owner only). */
export async function getJobExport(userId: bigint, jobId: bigint) {
  const job = await prisma.avatar_generation_jobs.findFirst({
    where: { id: jobId, user_id: userId },
  });
  if (!job) throw new AvatarJobError(404, 'Generation job not found.');
  if (!['approved', 'avatar_set'].includes(job.status) || !job.output_photo_id) {
    throw new AvatarJobError(409, 'Only an approved generation can be exported.');
  }
  const photo = await prisma.photos.findFirst({
    where: { id: job.output_photo_id, user_id: userId },
  });
  if (!photo) throw new AvatarJobError(404, 'Generated photo not found.');
  return {
    job_id: Number(job.id),
    photo_id: Number(photo.id),
    url: job.output_url,
    filename: photo.filename,
    sha256: job.output_sha256 ?? null,
  };
}

// ─── Worker loop ────────────────────────────────────────────────────────────

const inFlight = new Set<Promise<void>>();
let workerTimer: NodeJS.Timeout | null = null;
let tickInFlight = false;

export async function runWorkerTick(workerId: string) {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    await sweepStaleClaims();
    while (inFlight.size < GLOBAL_CONCURRENCY) {
      const job = await claimNextJob(workerId);
      if (!job) break;
      const p: Promise<void> = processClaimedJob(job, workerId)
        .catch((err: any) => {
          console.error('[AvatarJobs] processClaimedJob crashed:', err?.message || err);
        })
        .finally(() => {
          inFlight.delete(p);
        });
      inFlight.add(p);
    }
  } finally {
    tickInFlight = false;
  }
}

/**
 * Start the guarded in-process poller (the codebase's PM2 convention: one
 * fork, in-process loops — see the MaintenanceService heartbeat in index.ts).
 * Disabled in tests and via AVATAR_JOB_WORKER=off.
 */
export function startAvatarJobWorker() {
  if (workerTimer) return;
  if (process.env.NODE_ENV === 'test') return;
  if (process.env.AVATAR_JOB_WORKER === 'off') return;
  const workerId = `avatar-worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  workerTimer = setInterval(() => {
    runWorkerTick(workerId).catch((err: any) => {
      console.error('[AvatarJobs] worker tick failed:', err?.message || err);
    });
  }, WORKER_POLL_MS);
  workerTimer.unref?.();
  console.log(`[AvatarJobs] generation worker started (${workerId})`);
}
