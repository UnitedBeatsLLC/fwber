import { Router, type Response } from 'express';
import { authenticate, type AuthRequest } from '../middleware/auth.js';
import prisma from '../lib/prisma.js';
import { filePathToUrl } from '../lib/photos.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { listAvatarProviders } from '../lib/avatar-providers.js';
import {
  AvatarJobError,
  createJob,
  attachConsent,
  serializeJob,
  reviewJob,
  decideSafetyReview,
  getJobExport,
} from '../services/AvatarGenerationService.js';

/**
 * AI Avatar Studio Router (`/api/avatar`)
 *
 * Implements Pillar #2 of VISION.md ("The Anti-Catfish Guarantee — AI-generated
 * Avatars until mutual reveal") for `components/AvatarGenerationFlow.tsx`:
 *   - GET  /api/avatar/providers
 *   - GET  /api/avatar/physical-traits
 *   - POST /api/avatar/generate            → creates a generation JOB (202)
 *   - POST /api/avatar/generate-from-photo → creates a generation JOB (202)
 *   - GET  /api/avatar/jobs                → the caller's recent jobs
 *   - GET  /api/avatar/jobs/:id            → one job's live status
 *   - POST /api/avatar/jobs/:id/consent    → attach consent, admit to queue
 *
 * Phase 0 (avatar pipeline, mining/avatar-pipeline-2026-12-18/report.md §6):
 * generation is NO LONGER a synchronous HTTP call. Both generate endpoints
 * create a durable job in `avatar_generation_jobs`; the job worker
 * (AvatarGenerationService) claims it, routes it through the vendor-neutral
 * provider interface (src/lib/avatar-providers.ts) honoring the submitted
 * provider/model/lora_scale, and emits `avatar_generated` + a notifications
 * row on completion. A job without a consent record is never queued — the
 * create response names the missing assertions and the job waits in
 * `consent_pending` until POST /jobs/:id/consent supplies them.
 */
const router = Router();
router.use(authenticate);

/**
 * Job-creation quota (design §3 Stage 3): a small per-hour creation quota,
 * keyed per authenticated user (not per IP — NAT-shared users must not eat
 * each other's quota). Generation is free in Phase 0; this is the abuse
 * ceiling until R2's quota/token metering lands in Phase 1.
 */
const avatarJobCreateLimiter = createRateLimiter({
  name: 'avatar-job-create',
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyFn: (req) => `user:${(req as AuthRequest).user?.id ?? req.ip ?? 'unknown'}`,
});

function requestMeta(req: AuthRequest) {
  return {
    ip: req.ip || null,
    userAgent: req.headers['user-agent'] ? String(req.headers['user-agent']) : null,
  };
}

function sendJobError(res: Response, err: any, fallback: string) {
  if (err instanceof AvatarJobError) {
    return res.status(err.status).json({ message: err.message });
  }
  console.error('[AvatarJobs]', err?.message || err);
  return res.status(500).json({ message: fallback });
}

function jobResponseBody(result: { job: any; missingAssertions: any[] }) {
  return {
    ...serializeJob(result.job),
    missing_assertions: result.missingAssertions.map((a) => ({ key: a.key, label: a.label })),
  };
}

/**
 * GET /api/avatar/providers
 * Existing keys preserved; each entry now also carries its label and the
 * §4 capability set so the UI can be capability-aware instead of guessing.
 */
router.get('/providers', async (_req: AuthRequest, res: Response) => {
  const providers: Record<string, any> = {};
  for (const provider of listAvatarProviders()) {
    providers[provider.id] = {
      model: provider.defaultModel,
      label: provider.label,
      available: provider.isAvailable(),
      capabilities: provider.capabilities,
    };
  }
  res.json({ providers });
});

/**
 * GET /api/avatar/physical-traits
 */
router.get('/physical-traits', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const [profile, photos] = await Promise.all([
      prisma.user_profiles.findFirst({ where: { user_id: userId } }),
      prisma.photos.findMany({
        where: { user_id: userId },
        orderBy: { is_primary: 'desc' },
        take: 24,
      }),
    ]);

    let age: number | undefined;
    const dob = profile?.date_of_birth || profile?.birthdate;
    if (dob) {
      const computed = Math.floor((Date.now() - new Date(dob as any).getTime()) / (365.25 * 24 * 60 * 60 * 1000));
      if (computed >= 18 && computed <= 120) age = computed;
    }

    let interests: string[] = [];
    if (profile?.interests) {
      try {
        interests = Array.isArray(profile.interests)
          ? (profile.interests as string[])
          : JSON.parse(String(profile.interests));
      } catch {
        interests = [];
      }
    }

    res.json({
      traits: {
        age: age ?? 28,
        gender: profile?.gender || '',
        ethnicity: profile?.ethnicity || '',
        body_type: profile?.body_type || '',
        hair_color: profile?.hair_color || '',
        eye_color: profile?.eye_color || '',
        height_cm: profile?.height_cm ? Number(profile.height_cm) : undefined,
        skin_tone: profile?.skin_tone || '',
        facial_hair: profile?.facial_hair || '',
        breast_size: profile?.breast_size || '',
        fitness_level: profile?.fitness_level || '',
        clothing_style: profile?.clothing_style || '',
        occupation: profile?.occupation || '',
        personality_type: profile?.personality_type || '',
        love_language: profile?.love_language || '',
        relationship_style: profile?.relationship_style || '',
        interests,
      },
      has_photos: photos.length > 0,
      photos: photos.map((p: any) => ({
        id: Number(p.id),
        filename: p.filename,
        file_path: filePathToUrl(p.file_path),
        url: filePathToUrl(p.file_path),
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/avatar/physical-traits]', err.message);
    res.status(500).json({ message: 'Failed to load avatar traits' });
  }
});

/**
 * POST /api/avatar/generate — create a traits-mode generation job.
 * Responds 202 with the job; completion arrives via the `avatar_generated`
 * socket event + notifications row, and is pollable at GET /jobs/:id.
 */
router.post('/generate', avatarJobCreateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const body = req.body || {};
    const style = String(body.style || 'realistic');

    // Sync submitted physical traits onto user_profiles when provided (the
    // job prompt is built from the profile, so this snapshot happens first —
    // same as the pre-Phase-0 synchronous route).
    const traitUpdates: Record<string, any> = {};
    for (const key of [
      'gender',
      'ethnicity',
      'body_type',
      'hair_color',
      'eye_color',
      'skin_tone',
      'facial_hair',
      'fitness_level',
      'clothing_style',
      'occupation',
      'personality_type',
      'love_language',
      'relationship_style',
    ]) {
      if (typeof body[key] === 'string' && body[key].trim() !== '') {
        traitUpdates[key] = body[key].trim();
      }
    }
    if (body.height_cm !== undefined && body.height_cm !== null && body.height_cm !== '') {
      const h = Number(body.height_cm);
      if (Number.isFinite(h) && h > 0) traitUpdates.height_cm = h;
    }

    const existingProfile = await prisma.user_profiles.findFirst({ where: { user_id: userId } });
    if (existingProfile && Object.keys(traitUpdates).length > 0) {
      await prisma.user_profiles.update({
        where: { id: existingProfile.id },
        data: traitUpdates,
      });
    } else if (!existingProfile) {
      await prisma.user_profiles.create({
        data: { user_id: userId, ...traitUpdates },
      });
    }

    const result = await createJob(
      userId,
      {
        mode: 'traits',
        style,
        sexyBoost: Boolean(body.sexy_boost),
        provider: body.provider ?? null,
        model: body.model ?? null,
        loraScale: body.lora_scale ?? null,
        consent: body.consent ?? null,
      },
      requestMeta(req),
    );
    return res.status(202).json(jobResponseBody(result));
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to create avatar generation job');
  }
});

/**
 * POST /api/avatar/generate-from-photo — create a photo-mode generation job.
 * Phase 0 honesty note: photo mode still conditions on the profile-trait
 * prompt (the reference photo id is recorded on the job and used as the
 * local-studio seed); true image-to-image conditioning is Phase 2. The
 * reference photo's ownership is verified inside createJob for every path.
 */
router.post('/generate-from-photo', avatarJobCreateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const body = req.body || {};

    const result = await createJob(
      userId,
      {
        mode: 'photo',
        style: String(body.style || 'realistic'),
        sexyBoost: Boolean(body.sexy_boost),
        provider: body.provider ?? null,
        model: body.model ?? null,
        loraScale: body.lora_scale ?? null,
        referencePhotoId: body.photo_id ?? null,
        consent: body.consent ?? null,
      },
      requestMeta(req),
    );
    return res.status(202).json(jobResponseBody(result));
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to create avatar generation job');
  }
});

/**
 * GET /api/avatar/jobs — the caller's recent generation jobs (newest first).
 * This is how a user who closed the tab mid-generation finds their job —
 * and its result — again.
 */
router.get('/jobs', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobs = await prisma.avatar_generation_jobs.findMany({
      where: { user_id: userId },
      orderBy: { created_at: 'desc' },
      take: 25,
    });
    res.json({ jobs: jobs.map((j: any) => serializeJob(j)) });
  } catch (err: any) {
    console.error('[GET /api/avatar/jobs]', err.message);
    res.status(500).json({ message: 'Failed to load generation jobs' });
  }
});

/**
 * GET /api/avatar/jobs/:id — one job's live status (owner only).
 */
router.get('/jobs/:id', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const job = await prisma.avatar_generation_jobs.findFirst({
      where: { id: jobId, user_id: userId },
    });
    if (!job) return res.status(404).json({ message: 'Generation job not found' });
    return res.json({ job: serializeJob(job) });
  } catch (err: any) {
    console.error('[GET /api/avatar/jobs/:id]', err.message);
    return res.status(500).json({ message: 'Failed to load generation job' });
  }
});

/**
 * POST /api/avatar/jobs/:id/approve — Stage 7 approval + Stage 8 promotion
 * in one transaction (Phase 1). Replaces the old two-PUT accept sequence
 * (PUT /profile then PUT /photos/:id), whose partial failure could leave
 * the profile and the photo set disagreeing.
 */
router.post('/jobs/:id/approve', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const job = await reviewJob(userId, jobId, 'approved');
    return res.json({ job: serializeJob(job) });
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to approve avatar generation');
  }
});

/**
 * POST /api/avatar/jobs/:id/reject — Stage 7 rejection. The output stays
 * private and is never primary or public; the job closes as a normal
 * outcome (`rejected_by_user`), not a failure.
 */
router.post('/jobs/:id/reject', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const job = await reviewJob(userId, jobId, 'rejected');
    return res.json({ job: serializeJob(job) });
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to reject avatar generation');
  }
});

/**
 * POST /api/avatar/jobs/:id/safety-review — the moderator decision for a
 * reference-input job held at Stage 5 (R5). Moderators/admins only; the
 * service re-checks the reviewer's role against the database.
 */
router.post('/jobs/:id/safety-review', async (req: AuthRequest, res: Response) => {
  try {
    const reviewerId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const decision = req.body?.decision;
    if (decision !== 'passed' && decision !== 'blocked') {
      return res.status(400).json({ message: 'decision must be "passed" or "blocked".' });
    }
    const job = await decideSafetyReview(
      reviewerId,
      jobId,
      decision,
      req.body?.reason ? String(req.body.reason) : undefined,
    );
    return res.json({ job: serializeJob(job) });
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to record safety review');
  }
});

/**
 * GET /api/avatar/jobs/:id/export — Stage 8 export data for an approved
 * generation (owner only): the mirrored file's URL, name, and checksum.
 */
router.get('/jobs/:id/export', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const data = await getJobExport(userId, jobId);
    return res.json({ export: data });
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to export avatar generation');
  }
});

/**
 * POST /api/avatar/jobs/:id/consent — supply the assertion set for a job in
 * `consent_pending`; on completeness the job is admitted to the queue.
 */
router.post('/jobs/:id/consent', async (req: AuthRequest, res: Response) => {
  try {
    const userId = BigInt(req.user.id);
    const jobId = BigInt(String(req.params.id));
    const assertions = (req.body?.assertions ?? req.body?.consent ?? {}) as Record<string, any>;
    const job = await attachConsent(userId, jobId, assertions, requestMeta(req));
    return res.json({ job: serializeJob(job) });
  } catch (err: any) {
    return sendJobError(res, err, 'Failed to record consent');
  }
});

export default router;
