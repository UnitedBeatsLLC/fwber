/**
 * REST history → thread-store mapping (R1, validation fix train 2, 2026-12-23).
 *
 * The thread view (RealTimeChat) renders ONLY the socket singleton store
 * (use-socket-logic). That store is fed by live `new_message` events and
 * optimistic sends — after a page reload it is empty, and nothing loaded
 * the persisted history into it: `useWebSocket().loadConversationHistory`
 * was a no-op stub, and RealTimeChat's own REST fetch of
 * GET /messages/:partner discarded everything except `atmosphere`.
 * Result: after any reload the thread rendered "No messages yet" even
 * though GET /messages/:id returns the full history (verified live:
 * 200, both directions, reactions attached).
 *
 * These pure functions are the load path's contract: a REST message row
 * becomes a ChatMessage in exactly the shape the socket path produces
 * (string ids, ciphertext content preserved for the render-time
 * decryptor, reactions carried through), and merging is idempotent —
 * persisted rows refresh their in-store copies (fresh reactions/flags),
 * optimistic `temp-` sends are never dropped, and the result is in
 * chronological order.
 */

import type { ChatMessage } from './types/realtime';
import { looksLikeCiphertext } from './message-preview.ts';

export interface HistoryMessageLike {
  id: number | string;
  sender_id: number | string;
  receiver_id: number | string;
  content?: string | null;
  message_type?: string | null;
  media_url?: string | null;
  media_duration?: number | null;
  is_encrypted?: boolean | null;
  is_deleted?: boolean | null;
  sent_at?: string | null;
  created_at?: string | null;
  read_at?: string | null;
  reactions?: Array<{
    emoji: string;
    user_id: number | string;
    user_name?: string | null;
  }> | null;
}

export function mapHistoryMessage(msg: HistoryMessageLike): ChatMessage {
  const content = msg.content ?? '';
  return {
    id: String(msg.id),
    from_user_id: String(msg.sender_id),
    to_user_id: String(msg.receiver_id),
    content,
    timestamp: msg.sent_at || msg.created_at || '',
    status: msg.read_at ? 'read' : 'delivered',
    message_type: msg.message_type || 'text',
    media_url: msg.media_url || undefined,
    media_duration: msg.media_duration ?? undefined,
    // The stored flag is authoritative when set; socket-sent rows written
    // before the flag was stored carry ciphertext with the flag false, so
    // the envelope shape is the fallback witness (same test the
    // conversation preview uses — previews must never show ciphertext,
    // and history must always attempt decryption for real ciphertext).
    is_encrypted: Boolean(msg.is_encrypted) || looksLikeCiphertext(content),
    is_deleted: Boolean(msg.is_deleted),
    reactions: Array.isArray(msg.reactions)
      ? msg.reactions.map((r) => ({
          emoji: r.emoji,
          user_id: String(r.user_id),
          user_name: r.user_name || 'Unknown',
        }))
      : [],
  } as ChatMessage;
}

function timestampMs(m: ChatMessage): number {
  const t = new Date(m.timestamp as any).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Merge persisted history into the live store contents.
 * - Incoming (persisted) rows win over in-store copies with the same id
 *   (reactions and flags refresh from the server truth).
 * - Optimistic `temp-` sends have no server id yet and are always kept.
 * - Result is sorted chronologically (the thread renders in array order).
 */
export function mergeChatMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) {
    if (m.id != null) byId.set(String(m.id), m);
  }
  for (const m of incoming) {
    if (m.id != null) byId.set(String(m.id), m);
  }
  const merged = Array.from(byId.values());
  merged.sort((a, b) => timestampMs(a) - timestampMs(b));
  return merged;
}
