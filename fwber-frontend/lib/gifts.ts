/**
 * Gift history normalization (F1, validation fix train 2026-12-23).
 *
 * The history page used to read the gift CATALOG endpoint (/gifts, whose
 * `data` is the available-gifts list) as if it were the sent-history list,
 * and to unwrap /gifts/received as { data: [...] } when the backend returns
 * a bare array. The catalog rows have no gift_type/token_cost fields, which
 * produced "Sent 6", "NaN tokens spent", and a hard crash in
 * gift_type.toLowerCase() when the Sent tab rendered.
 *
 * The backend history endpoints (GET /gifts/received, GET /gifts/sent)
 * return bare arrays shaped:
 *   { id, gift_id, gift_name, gift_emoji, cost_at_time, message,
 *     from_user_id, from_name, from_avatar_url, created_at }   (received)
 *   { id, gift_id, gift_name, gift_emoji, cost_at_time, message,
 *     to_user_id, to_name, to_avatar_url, created_at }         (sent)
 * These normalizers map that shape onto the page's GiftRecord, with every
 * field defended so a malformed row degrades instead of crashing.
 */

export interface GiftRecord {
  id: number;
  gift_type: string;
  gift_name: string;
  token_cost: number;
  message: string | null;
  sender_id: number;
  sender_name: string;
  sender_avatar?: string;
  recipient_id: number;
  recipient_name: string;
  recipient_avatar?: string;
  created_at: string;
  animation_played?: boolean;
}

function asFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function giftTypeOf(raw: any): string {
  const name = String(raw?.gift_name || raw?.gift_type || 'gift').trim().toLowerCase();
  // Icon maps are keyed by single words ('coffee', 'rose', 'teddy', …);
  // multi-word gift names ('Teddy Bear') collapse to their first word.
  return name.split(/\s+/)[0] || 'gift';
}

export function normalizeReceivedGift(raw: any): GiftRecord {
  return {
    id: asFiniteNumber(raw?.id),
    gift_type: giftTypeOf(raw),
    gift_name: String(raw?.gift_name || 'Gift'),
    token_cost: asFiniteNumber(raw?.cost_at_time ?? raw?.token_cost),
    message: raw?.message ? String(raw.message) : null,
    sender_id: asFiniteNumber(raw?.from_user_id ?? raw?.sender_id),
    sender_name: String(raw?.from_name || raw?.sender_name || 'Anonymous'),
    sender_avatar: raw?.from_avatar_url || raw?.sender_avatar || undefined,
    recipient_id: asFiniteNumber(raw?.to_user_id ?? raw?.recipient_id),
    recipient_name: String(raw?.to_name || raw?.recipient_name || ''),
    recipient_avatar: raw?.to_avatar_url || raw?.recipient_avatar || undefined,
    created_at: raw?.created_at ? String(raw.created_at) : '',
  };
}

export function normalizeSentGift(raw: any): GiftRecord {
  return {
    id: asFiniteNumber(raw?.id),
    gift_type: giftTypeOf(raw),
    gift_name: String(raw?.gift_name || 'Gift'),
    token_cost: asFiniteNumber(raw?.cost_at_time ?? raw?.token_cost),
    message: raw?.message ? String(raw.message) : null,
    sender_id: asFiniteNumber(raw?.from_user_id ?? raw?.sender_id),
    sender_name: String(raw?.from_name || raw?.sender_name || ''),
    sender_avatar: raw?.from_avatar_url || raw?.sender_avatar || undefined,
    recipient_id: asFiniteNumber(raw?.to_user_id ?? raw?.recipient_id),
    recipient_name: String(raw?.to_name || raw?.recipient_name || 'Anonymous'),
    recipient_avatar: raw?.to_avatar_url || raw?.recipient_avatar || undefined,
    created_at: raw?.created_at ? String(raw.created_at) : '',
  };
}

/** The history endpoints return bare arrays; tolerate a { data } wrap too. */
export function unwrapGiftList(payload: unknown): any[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object' && Array.isArray((payload as any).data)) {
    return (payload as any).data;
  }
  return [];
}
