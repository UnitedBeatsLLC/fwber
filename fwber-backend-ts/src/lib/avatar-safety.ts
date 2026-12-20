/**
 * avatar-safety.ts — Stage 5 of the avatar pipeline (design §3 Stage 5).
 *
 * Two screening points, both deliberately narrow and honest about what
 * exists today:
 *
 *  1. Prompt screen at queue admission. This is a deterministic term screen
 *     for minor-safety signals in the built trait prompt. It is NOT a
 *     general content-moderation service, and nothing in this module reads
 *     or consults a moderation-driver setting.
 *  2. Output decision from provider-native checker signals. Providers that
 *     run their own checker (fal natively; Replicate/OpenAI at platform
 *     level) report what they report; a flagged signal blocks the output
 *     before it is stored. Reference-input (photo-mode) jobs always carry
 *     the human-review hold required by ruling R5 — their outputs are
 *     stored private and cannot be approved or promoted until a moderator
 *     records a safety decision.
 *
 * Verdicts are the design's three: passed | blocked | review. A blocked
 * verdict is terminal for the job; a review verdict is a real, visible
 * state, never an auto-pass.
 */

export type AvatarSafetyVerdict = 'passed' | 'blocked' | 'review';

export interface PromptScreenResult {
  verdict: AvatarSafetyVerdict;
  reasonCodes: string[];
  message: string | null;
}

export interface OutputSafetyInput {
  mode: string;
  /** Provider-native checker signals, as returned by the provider (§4). */
  safetySignals?: Record<string, unknown> | null;
}

export interface OutputSafetyResult {
  verdict: AvatarSafetyVerdict;
  reasonCodes: string[];
  requiresHumanReview: boolean;
  message: string | null;
}

/**
 * Minor-safety patterns for the prompt screen. Any hit is a hard block:
 * the job is not retried and no provider is called. Patterns are anchored
 * to explicit minor references (words or stated ages under 18) so ordinary
 * adult trait vocabulary does not trip them.
 */
const MINOR_SAFETY_PATTERNS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /\bunder[\s-]?age\b/i, code: 'minor_reference_underage' },
  { pattern: /\bminor(s)?\b/i, code: 'minor_reference_minor' },
  { pattern: /\bpre[\s-]?teen(s)?\b/i, code: 'minor_reference_preteen' },
  { pattern: /\bchild(ren)?\b/i, code: 'minor_reference_child' },
  { pattern: /\bkid(s)?\b/i, code: 'minor_reference_kid' },
  { pattern: /\bteen(ager|age)?(s)?\b/i, code: 'minor_reference_teen' },
  { pattern: /\bschool[\s-]?(girl|boy|child|kid)(s)?\b/i, code: 'minor_reference_schoolchild' },
  {
    pattern: /\b(1[0-7]|[0-9])\s*[- ]?\s*(years?[\s-]?old|y\.?o\.?)\b/i,
    code: 'minor_reference_stated_age',
  },
];

export function screenAvatarPrompt(prompt: string): PromptScreenResult {
  const text = String(prompt || '');
  const reasonCodes: string[] = [];
  for (const { pattern, code } of MINOR_SAFETY_PATTERNS) {
    if (pattern.test(text)) reasonCodes.push(code);
  }
  if (reasonCodes.length > 0) {
    return {
      verdict: 'blocked',
      reasonCodes,
      message:
        'This generation was blocked before it started: the prompt appears to reference a minor. ' +
        'Avatars on fwber are adults only. Adjust your profile traits and start a new generation.',
    };
  }
  return { verdict: 'passed', reasonCodes: [], message: null };
}

/** True when a provider-native checker signal affirmatively flags output. */
export function safetySignalIndicatesUnsafe(signals: Record<string, unknown> | null | undefined): boolean {
  if (!signals || typeof signals !== 'object') return false;
  const visit = (value: unknown, keyHint: string): boolean => {
    if (value === true && /nsfw|unsafe|flagged|blocked|violation/i.test(keyHint)) return true;
    if (typeof value === 'string') {
      return /^(nsfw|unsafe|flagged|blocked|policy_violation)$/i.test(value.trim()) && /verdict|result|status/i.test(keyHint);
    }
    if (Array.isArray(value)) return value.some((v) => visit(v, keyHint));
    if (value && typeof value === 'object') {
      return Object.entries(value as Record<string, unknown>).some(([k, v]) => visit(v, k));
    }
    return false;
  };
  return Object.entries(signals).some(([k, v]) => visit(v, k));
}

export function decideOutputSafety(input: OutputSafetyInput): OutputSafetyResult {
  if (safetySignalIndicatesUnsafe(input.safetySignals)) {
    return {
      verdict: 'blocked',
      reasonCodes: ['provider_safety_checker_flagged'],
      requiresHumanReview: false,
      message:
        "The generator's safety checker flagged this result, so it was not saved. " +
        'Adjust your traits or style and start a new generation.',
    };
  }
  if (input.mode === 'photo') {
    // R5: reference-input jobs carry a mandatory human-review hold. The
    // output is stored private (Stage 6) and stays there until a moderator
    // records a safety decision; the owner's own review gate comes after.
    return {
      verdict: 'review',
      reasonCodes: ['reference_input_human_review'],
      requiresHumanReview: true,
      message:
        'Your generated avatar is being held for a safety review because it was created from a reference photo. ' +
        'It is private and is not on your profile. You will be able to review it once the safety review is complete.',
    };
  }
  return { verdict: 'passed', reasonCodes: [], requiresHumanReview: false, message: null };
}
