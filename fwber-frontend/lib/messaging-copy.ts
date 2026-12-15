/**
 * Parity §7.6 messaging copy literals (COMPETITIVE_ELEMENT_AUDIT.md).
 * Kept in one place so the spec copy is testable and not drift-prone.
 */
export const MESSAGING_COPY = {
  /** Empty-thread composer placeholder */
  sayHi: 'Say hi...',
  /** Composer placeholder once the thread has messages */
  sendMessage: 'Send a message...',
  /** Read-receipt label under the last own message */
  seen: 'Seen',
  /** Typing indicator suffix (dots are visual) */
  typing: 'typing...',
  /** Tombstone shown in place of an unsent message (parity §7.6 "unsend") */
  unsent: 'Message unsent',
  /** Opening-move gate (parity §7.6 row 52): prompt for the opener */
  makeTheFirstMove: 'Make the first move',
  /** Opening-move gate: gated-composer label for the non-opener */
  sheMessagesFirst: 'She makes the first move',
  /** Opening-move gate: hint under the gated composer */
  sheMessagesFirstHint: 'You can reply once she messages you.',
  /** First-move window lapsed (parity row 53) — the match expires, it does not linger */
  matchExpired: 'This match expired',
  /** First-move window lapsed: why it is gone */
  matchExpiredHint: 'Neither of you made the first move in time.',
} as const;

export type MessagingCopyKey = keyof typeof MESSAGING_COPY;

/**
 * Spec placeholder for a thread: "Say hi" when empty, "Send a message" otherwise.
 * The encrypted variant is an advanced (intimacyTiers) refinement, not the parity default.
 */
export function composerPlaceholder(opts: {
  hasMessages: boolean;
  encrypted?: boolean;
}): string {
  if (opts.encrypted) return 'Type an encrypted message...';
  return opts.hasMessages ? MESSAGING_COPY.sendMessage : MESSAGING_COPY.sayHi;
}

type GenderClass = 'male' | 'female' | 'other' | 'unknown';

function classifyGender(g?: string | null): GenderClass {
	if (!g) return 'unknown';
	const v = g.trim().toLowerCase();
	if (v === 'male' || v === 'm' || v === 'man') return 'male';
	if (v === 'female' || v === 'f' || v === 'woman') return 'female';
	return 'other';
}

export type OpeningMoveState = 'open' | 'make-the-first-move' | 'waiting-for-her';

/**
 * Opening-move gate (parity §7.6 row 52). In a NEW match thread the woman
 * messages first: heterosexual male→female first contact is hers. Woman/woman,
 * man/man, non-binary and unknown-gender pairs open freely. Once the thread has
 * any message the gate lifts. `superiorMode` (the noRejectionModel interest-unlock
 * narrative) drops the gate entirely — the advanced story replaces the parity one.
 */
export function openingMoveState(opts: {
	myGender?: string | null;
	theirGender?: string | null;
	hasMessages: boolean;
	superiorMode?: boolean;
}): OpeningMoveState {
	if (opts.hasMessages) return 'open';
	if (opts.superiorMode) return 'open';
	const me = classifyGender(opts.myGender);
	const them = classifyGender(opts.theirGender);
	if (me === 'male' && them === 'female') return 'waiting-for-her';
	if (me === 'female' && them === 'male') return 'make-the-first-move';
	return 'open';
}
