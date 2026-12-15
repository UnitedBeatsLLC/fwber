/**
 * First-move window (parity spec rows 52-53).
 *
 * A fresh match has 24 hours to produce its first message. If none arrives the
 * match lapses. "Extend match" (one free/day, more paid) is deliberately NOT in
 * this module: without a real extend endpoint an "Extend" affordance would be a
 * lie, and paid extends are T3 billing.
 *
 * Honesty rules baked in here:
 *  - once a message exists the window is over — never keep counting down
 *  - a lapsed window renders as "Expired", never a countdown stuck at zero
 *  - a match with no usable `createdAt` fails OPEN (no expiry)
 */

export const MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;

export type MatchWindowState = 'open' | 'window' | 'expired';

export interface MatchWindow {
  state: MatchWindowState;
  /** Milliseconds left in the first-move window. 0 when not in the `window` state. */
  msRemaining: number;
  /** Server/UI label. `null` when there is nothing honest to show (already open). */
  label: string | null;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Spec literal is "Expires in 23:59" (HH:MM). Under an hour, MM:SS carries the
 * urgency the copy promises. Never render a countdown once the window is gone.
 */
export function formatWindowLabel(msRemaining: number): string {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return 'Expired';
  const totalSeconds = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours >= 1) return `Expires in ${pad(hours)}:${pad(minutes)}`;
  return `Expires in ${pad(minutes)}:${pad(seconds)}`;
}

export function matchWindow(params: {
  createdAt?: string | number | Date | null;
  hasMessages?: boolean;
  now?: number | Date;
}): MatchWindow {
  const { createdAt, hasMessages } = params;
  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : typeof params.now === 'number'
        ? params.now
        : Date.now();

  // The window is about the FIRST message. A thread with any message is open.
  if (hasMessages) {
    return { state: 'open', msRemaining: 0, label: null };
  }

  const createdMs = createdAt instanceof Date
    ? createdAt.getTime()
    : typeof createdAt === 'number'
      ? createdAt
      : typeof createdAt === 'string'
        ? Date.parse(createdAt)
        : NaN;

  // No usable timestamp = fail open. Never expire on missing data.
  if (!Number.isFinite(createdMs)) {
    return { state: 'open', msRemaining: 0, label: null };
  }

  const expiresAt = createdMs + MATCH_WINDOW_MS;
  const msRemaining = expiresAt - nowMs;

  if (msRemaining <= 0) {
    return { state: 'expired', msRemaining: 0, label: formatWindowLabel(0) };
  }

  return { state: 'window', msRemaining, label: formatWindowLabel(msRemaining) };
}
