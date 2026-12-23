/**
 * Conversation-preview text (F4, validation fix train 2026-12-23).
 *
 * Conversation lists rendered `last_message.content` raw, so an encrypted
 * last message leaked its ciphertext JSON ({"iv":[...],"data":[...]})
 * into the preview line. A preview must NEVER show ciphertext: when the
 * message is flagged encrypted, or the content merely *looks* like an
 * E2EE payload, the preview is a neutral placeholder. (Decrypting in the
 * list is deliberately not attempted — keys and peer context belong to
 * the thread view.)
 */

export const ENCRYPTED_PREVIEW = '🔒 Encrypted message';
export const UNSENT_PREVIEW = 'Message unsent';

export interface PreviewMessageLike {
  content?: string | null;
  is_encrypted?: boolean | null;
  is_deleted?: boolean | null;
  message_type?: string | null;
}

/** True when a string parses as an E2EE payload envelope ({"iv":…,"data":…}). */
export function looksLikeCiphertext(content: unknown): boolean {
  if (typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return Boolean(parsed) && typeof parsed === 'object' && 'iv' in parsed && 'data' in parsed;
  } catch {
    return false;
  }
}

export function previewText(message: PreviewMessageLike | null | undefined): string {
  if (!message) return '';
  if (message.is_deleted) return UNSENT_PREVIEW;
  if (message.is_encrypted || looksLikeCiphertext(message.content)) {
    return ENCRYPTED_PREVIEW;
  }
  return message.content || '';
}
