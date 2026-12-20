/**
 * avatar-providers.ts — vendor-neutral avatar generation provider interface.
 *
 * Implements §4 of the avatar pipeline design
 * (mining/avatar-pipeline-2026-12-18/report.md). All four current backends
 * (fal, Replicate, OpenAI DALL-E, local SVG studio) sit behind ONE interface
 * with declared capabilities, contractual timeouts, and honest labeling:
 *
 *  - Capability honesty: the router consults `capabilities` before attempting
 *    a mode. A selection a provider cannot honor is reported as unsupported —
 *    never silently ignored (that silent ignore was the pre-Phase-0 defect:
 *    the generate routes discarded provider/model/lora_scale entirely).
 *  - Timeout is contractual: `latencyProfile.timeoutMs` is enforced by the
 *    CALLER via AbortSignal + a race, never trusted to the provider client
 *    (fal.subscribe with sync_mode could previously wait indefinitely).
 *  - Substitution is labeled: any fallback changes `provider_actual` on the
 *    job and is surfaced to the user by the job service.
 *  - Training firewall: `trainingUse` defaults to 'never'; no provider here
 *    may route user inputs into training/fine-tuning.
 *
 * Phase 0 scope: text-to-image from the profile-trait prompt. True
 * image-to-image reference conditioning is Phase 2 — `imageToImage` flags
 * describe what each provider family CAN do so Phase 2 wires against reality,
 * but no Phase 0 code path sends reference pixels anywhere.
 */
import OpenAI from 'openai';
import Replicate from 'replicate';
import * as fal from '@fal-ai/serverless-client';
import { generateAvatarPrompt } from './wingman-ai.js';
import { synthesizeLocalAvatar } from './avatar-studio.js';

export type AvatarErrorClass =
  | 'timeout'
  | 'network'
  | 'provider_5xx'
  | 'rate_limit'
  | 'policy_refusal'
  | 'invalid_request'
  | 'unknown';

export const RETRYABLE_ERROR_CLASSES: ReadonlySet<AvatarErrorClass> = new Set([
  'timeout',
  'network',
  'provider_5xx',
  'rate_limit',
]);

export class AvatarProviderError extends Error {
  readonly errorClass: AvatarErrorClass;
  readonly providerId: string;

  constructor(providerId: string, errorClass: AvatarErrorClass, message: string) {
    super(message);
    this.name = 'AvatarProviderError';
    this.providerId = providerId;
    this.errorClass = errorClass;
  }
}

/** Classify a raw provider SDK error into the pipeline's error taxonomy. */
export function classifyProviderError(providerId: string, err: any): AvatarProviderError {
  if (err instanceof AvatarProviderError) return err;
  const message = String(err?.message || err || 'Unknown provider error');
  const status = Number(err?.status || err?.response?.status || err?.statusCode || 0);
  const haystack = `${message} ${JSON.stringify(err?.body || err?.response?.data || '')}`.toLowerCase();

  if (/content policy|safety (checker|filter)|nsfw|policy violation|moderation/.test(haystack)) {
    return new AvatarProviderError(providerId, 'policy_refusal', message);
  }
  if (status === 429 || /rate.?limit|too many requests/.test(haystack)) {
    return new AvatarProviderError(providerId, 'rate_limit', message);
  }
  if (status >= 500 || status === 502 || status === 503 || status === 504) {
    return new AvatarProviderError(providerId, 'provider_5xx', message);
  }
  if (status >= 400 && status < 500) {
    return new AvatarProviderError(providerId, 'invalid_request', message);
  }
  if (/timed out|timeout|etimedout|econnreset|econnrefused|enotfound|fetch failed|network|socket hang up/.test(haystack)) {
    return new AvatarProviderError(providerId, 'network', message);
  }
  return new AvatarProviderError(providerId, 'unknown', message);
}

/**
 * Race a provider call against its contractual timeout and the caller's abort
 * signal. Whichever fires first wins; the loser is abandoned (provider SDKs
 * here do not accept an AbortSignal, so the race IS the enforcement).
 */
export async function withProviderTimeout<T>(
  providerId: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AvatarProviderError(providerId, 'timeout', `${providerId} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    timer.unref?.();
  });
  const aborted = new Promise<never>((_, reject) => {
    if (!signal) return;
    if (signal.aborted) {
      reject(new AvatarProviderError(providerId, 'timeout', `${providerId} aborted by caller`));
      return;
    }
    signal.addEventListener(
      'abort',
      () => reject(new AvatarProviderError(providerId, 'timeout', `${providerId} aborted by caller`)),
      { once: true },
    );
  });
  try {
    return await Promise.race([fn(), timeout, aborted]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface AvatarProviderCapabilities {
  textToImage: boolean;
  /** True reference-image conditioning (Phase 2; not exercised in Phase 0). */
  imageToImage: boolean;
  lora: boolean;
  negativePrompt: boolean;
  safetyChecker: 'native' | 'platform' | 'none';
  trainingUse: 'never' | 'provider_terms';
  outputFormats: string[];
  maxReferenceImages: number;
}

export interface AvatarGenerateRequest {
  userId: bigint;
  mode: 'traits' | 'photo';
  /** Fully built trait prompt (see buildAvatarPromptText). */
  prompt: string;
  style: string;
  model?: string | null;
  loraScale?: number | null;
  sexyBoost?: boolean;
  /** Seed extra for the deterministic local studio (e.g. `photo-<id>`). */
  seedExtra?: string;
}

export interface AvatarArtifact {
  url: string;
  format: string;
  /**
   * Raw output bytes when the provider produces them in-process (the
   * local studio). Stage 6 mirrors bytes directly; cloud artifacts carry
   * only an ephemeral URL, which Stage 6 downloads — the URL itself is
   * never persisted as the photo's location.
   */
  bytes?: Buffer | Uint8Array;
}

export interface AvatarProviderResult {
  artifacts: AvatarArtifact[];
  providerRequestId?: string;
  latencyMs: number;
  /** Non-fatal honesty notes, e.g. an option the chosen model cannot apply. */
  warnings: string[];
  /**
   * Provider-native safety-checker signals, where the provider reports
   * any (Stage 5 records these on the job; a flagged signal blocks the
   * output before storage).
   */
  safetySignals?: Record<string, unknown> | null;
}

export interface AvatarProvider {
  id: string;
  label: string;
  defaultModel: string;
  capabilities: AvatarProviderCapabilities;
  costModel: { unit: 'image' | 'second' | 'job'; estimatedCost: number; currency: 'USD' };
  latencyProfile: { typicalMs: number; timeoutMs: number };
  isAvailable: () => boolean;
  generate: (request: AvatarGenerateRequest, signal?: AbortSignal) => Promise<AvatarProviderResult>;
}

/** Build the trait prompt exactly as the pre-Phase-0 path did. */
export async function buildAvatarPromptText(userId: bigint): Promise<string> {
  return generateAvatarPrompt(userId);
}

function cloudPrompt(request: AvatarGenerateRequest): string {
  return `Photorealistic high-end profile picture. ${request.prompt} Style: ${request.style}. High resolution, 4k, professional lighting.`;
}

// ─── fal ────────────────────────────────────────────────────────────────────

const falProvider: AvatarProvider = {
  id: 'fal',
  label: 'Fal (Flux Pro)',
  defaultModel: 'fal-ai/flux-pro',
  capabilities: {
    textToImage: true,
    imageToImage: true,
    lora: false,
    negativePrompt: false,
    safetyChecker: 'native',
    trainingUse: 'never',
    outputFormats: ['jpeg', 'png', 'webp'],
    maxReferenceImages: 1,
  },
  costModel: { unit: 'image', estimatedCost: 0.05, currency: 'USD' },
  latencyProfile: { typicalMs: 20000, timeoutMs: 90000 },
  isAvailable: () => Boolean(process.env.FAL_KEY || process.env.FAL_API_KEY),
  async generate(request, signal) {
    if (process.env.FAL_KEY && !process.env.FAL_API_KEY) {
      process.env.FAL_API_KEY = process.env.FAL_KEY;
    }
    const started = Date.now();
    try {
      const result: any = await withProviderTimeout('fal', this.latencyProfile.timeoutMs, signal, () =>
        fal.subscribe(request.model || this.defaultModel, {
          input: {
            prompt: cloudPrompt(request),
            image_size: 'square_hd',
            num_images: 1,
            enable_safety_checker: true,
            sync_mode: true,
          },
        }),
      );
      const url = result?.images?.[0]?.url;
      if (!url) throw new AvatarProviderError('fal', 'unknown', 'fal returned no image');
      return {
        artifacts: [{ url, format: 'webp' }],
        providerRequestId: result?.request_id,
        latencyMs: Date.now() - started,
        warnings: [],
        safetySignals: {
          checker: 'native',
          has_nsfw_concepts: result?.has_nsfw_concepts ?? null,
        },
      };
    } catch (err: any) {
      throw classifyProviderError('fal', err);
    }
  },
};

// ─── Replicate ──────────────────────────────────────────────────────────────

const replicateProvider: AvatarProvider = {
  id: 'replicate',
  label: 'Replicate (Flux Schnell)',
  defaultModel: 'black-forest-labs/flux-schnell',
  capabilities: {
    textToImage: true,
    imageToImage: true,
    // LoRA scale is honored only for LoRA-capable models (model name carries
    // 'lora'); for other models the option is reported, not applied — see
    // the warning in generate().
    lora: true,
    negativePrompt: false,
    safetyChecker: 'platform',
    trainingUse: 'never',
    outputFormats: ['webp', 'png', 'jpeg'],
    maxReferenceImages: 1,
  },
  costModel: { unit: 'image', estimatedCost: 0.003, currency: 'USD' },
  latencyProfile: { typicalMs: 15000, timeoutMs: 90000 },
  isAvailable: () => Boolean(process.env.REPLICATE_API_TOKEN),
  async generate(request, signal) {
    const client = new Replicate({ auth: process.env.REPLICATE_API_TOKEN || '' });
    const model = request.model || this.defaultModel;
    const warnings: string[] = [];
    const input: Record<string, any> = {
      prompt: cloudPrompt(request),
      num_outputs: 1,
      aspect_ratio: '1:1',
      output_format: 'webp',
      output_quality: 90,
    };
    if (request.loraScale !== undefined && request.loraScale !== null) {
      if (model.toLowerCase().includes('lora')) {
        input.lora_scale = request.loraScale;
      } else {
        warnings.push(
          `LoRA scale is not supported by ${model} and was not applied. Choose a LoRA model to use it.`,
        );
      }
    }
    const started = Date.now();
    try {
      const output: any = await withProviderTimeout('replicate', this.latencyProfile.timeoutMs, signal, () =>
        client.run(model as any, { input }),
      );
      let url: string | undefined;
      const first = Array.isArray(output) ? output[0] : output;
      if (typeof first === 'string') url = first;
      else if (first && typeof first.url === 'function') url = String(first.url());
      else if (first && typeof first.url === 'string') url = first.url;
      if (!url) throw new AvatarProviderError('replicate', 'unknown', 'Replicate returned no image');
      return {
        artifacts: [{ url, format: 'webp' }],
        latencyMs: Date.now() - started,
        warnings,
        safetySignals: { checker: 'platform' },
      };
    } catch (err: any) {
      throw classifyProviderError('replicate', err);
    }
  },
};

// ─── OpenAI DALL-E ──────────────────────────────────────────────────────────

const dalleProvider: AvatarProvider = {
  id: 'dalle',
  label: 'OpenAI (DALL-E 3)',
  defaultModel: 'dall-e-3',
  capabilities: {
    textToImage: true,
    imageToImage: false,
    lora: false,
    negativePrompt: false,
    safetyChecker: 'platform',
    trainingUse: 'never',
    outputFormats: ['png'],
    maxReferenceImages: 0,
  },
  costModel: { unit: 'image', estimatedCost: 0.04, currency: 'USD' },
  latencyProfile: { typicalMs: 30000, timeoutMs: 90000 },
  isAvailable: () => Boolean(process.env.OPENAI_API_KEY),
  async generate(request, signal) {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const started = Date.now();
    try {
      const response = await withProviderTimeout('dalle', this.latencyProfile.timeoutMs, signal, () =>
        client.images.generate({
          model: request.model || this.defaultModel,
          prompt: cloudPrompt(request),
          n: 1,
          size: '1024x1024',
        }),
      );
      const url = response.data?.[0]?.url;
      if (!url) throw new AvatarProviderError('dalle', 'unknown', 'DALL-E returned no image');
      return {
        artifacts: [{ url, format: 'png' }],
        latencyMs: Date.now() - started,
        warnings: [],
        safetySignals: { checker: 'platform' },
      };
    } catch (err: any) {
      throw classifyProviderError('dalle', err);
    }
  },
};

// ─── Local studio ───────────────────────────────────────────────────────────

const localStudioProvider: AvatarProvider = {
  id: 'local_studio',
  label: 'FWBer Local Studio',
  defaultModel: 'fwber-studio-svg-v2',
  capabilities: {
    textToImage: false,
    imageToImage: false,
    lora: false,
    negativePrompt: false,
    safetyChecker: 'none',
    trainingUse: 'never',
    outputFormats: ['svg'],
    maxReferenceImages: 0,
  },
  costModel: { unit: 'job', estimatedCost: 0, currency: 'USD' },
  latencyProfile: { typicalMs: 500, timeoutMs: 15000 },
  isAvailable: () => true,
  async generate(request, signal) {
    const started = Date.now();
    const result = await withProviderTimeout('local_studio', this.latencyProfile.timeoutMs, signal, () =>
      synthesizeLocalAvatar(request.userId, request.style, request.seedExtra || ''),
    );
    return {
      // Bytes, not a stored photo: the pipeline's safety pass and Stage 6
      // mirror own storage now (Phase 1). The studio no longer writes a
      // photo row or points the profile at its output.
      artifacts: [{ url: '', format: 'svg', bytes: Buffer.from(result.svg, 'utf8') }],
      latencyMs: Date.now() - started,
      warnings: [],
      safetySignals: { checker: 'none' },
    };
  },
};

// ─── Registry + routing ─────────────────────────────────────────────────────

const PROVIDERS: Record<string, AvatarProvider> = {
  fal: falProvider,
  replicate: replicateProvider,
  dalle: dalleProvider,
  local_studio: localStudioProvider,
};

/** Declared fallback order for cloud providers (design §3 Stage 4). */
export const CLOUD_FALLBACK_ORDER = ['fal', 'replicate', 'dalle'] as const;

export function getAvatarProvider(id: string): AvatarProvider | undefined {
  return PROVIDERS[id];
}

export function listAvatarProviders(): AvatarProvider[] {
  return Object.values(PROVIDERS);
}

/**
 * The attempt chain for a job: the explicitly requested provider first, then
 * the declared cloud fallback order, and the local studio LAST — only ever as
 * a labeled outcome (provider_actual records what actually generated).
 * Unavailable providers are skipped here; an explicitly requested provider
 * that is unavailable is rejected earlier, at job creation.
 */
export function resolveAttemptChain(requestedId: string | null | undefined): AvatarProvider[] {
  const ordered: string[] = [];
  if (requestedId) ordered.push(requestedId);
  for (const id of CLOUD_FALLBACK_ORDER) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  if (!ordered.includes('local_studio')) ordered.push('local_studio');

  const chain: AvatarProvider[] = [];
  for (const id of ordered) {
    const provider = PROVIDERS[id];
    if (provider && provider.isAvailable()) chain.push(provider);
  }
  return chain;
}

export interface ProviderSelection {
  provider?: string | null;
  model?: string | null;
  loraScale?: number | null;
}

export type SelectionValidation = { ok: true } | { ok: false; message: string };

/**
 * Creation-time capability validation. An unsupported selection is a visible,
 * synchronous, specific refusal — the job is NOT created and nothing is
 * silently substituted or ignored.
 */
export function validateProviderSelection(sel: ProviderSelection): SelectionValidation {
  if (sel.loraScale !== undefined && sel.loraScale !== null) {
    if (typeof sel.loraScale !== 'number' || !Number.isFinite(sel.loraScale) || sel.loraScale < 0 || sel.loraScale > 1) {
      return { ok: false, message: 'lora_scale must be a number between 0 and 1.' };
    }
  }
  if (!sel.provider) return { ok: true };

  const provider = PROVIDERS[sel.provider];
  if (!provider) {
    return {
      ok: false,
      message: `Unknown AI provider "${sel.provider}". Available providers: ${Object.keys(PROVIDERS).join(', ')}.`,
    };
  }
  if (!provider.isAvailable()) {
    return {
      ok: false,
      message: `${provider.label} is not available right now. Choose another provider or try again later.`,
    };
  }
  if (sel.loraScale !== undefined && sel.loraScale !== null && !provider.capabilities.lora) {
    return {
      ok: false,
      message: `LoRA scale is not supported by ${provider.label}. It is only available with Replicate LoRA models.`,
    };
  }
  return { ok: true };
}
