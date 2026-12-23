import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth.js';
import prisma from '../lib/prisma.js';
import { checkAndUnlockAchievements } from '../lib/achievements.js';
import { filePathToUrl } from '../lib/photos.js';
import { WingmanService } from '../services/WingmanService.js';
import { MatchingHeuristicService } from '../services/MatchingHeuristicService.js';
import { generateText } from '../lib/wingman-ai.js';
import { computePairScore } from '../services/CompatibilityService.js';

const router = Router();
const matchingService = new MatchingHeuristicService();
const upload = multer({ dest: 'uploads/messages/' });
router.use(authenticate);

/**
 * Bidirectional block check between two users.
 * Enforced on conversation listing, message history retrieval, and message send
 * so a block severs messaging in both directions and cannot auto-recreate a match.
 */
async function isBlockedBetween(userA: bigint, userB: bigint): Promise<boolean> {
  try {
    const block = await prisma.blocks.findFirst({
      where: {
        OR: [
          { blocker_id: userA, blocked_id: userB },
          { blocker_id: userB, blocked_id: userA },
        ],
      },
    });
    return Boolean(block);
  } catch {
    return false;
  }
}

async function getBlockedPartnerSet(userId: bigint): Promise<Set<string>> {
  const myIdStr = userId.toString();
  const set = new Set<string>();
  try {
    const blocks = await prisma.blocks.findMany({
      where: { OR: [{ blocker_id: userId }, { blocked_id: userId }] },
      select: { blocker_id: true, blocked_id: true },
    });
    for (const b of blocks as any[]) {
      const other = b.blocker_id?.toString() === myIdStr ? b.blocked_id?.toString() : b.blocker_id?.toString();
      if (other) set.add(other);
    }
  } catch (err) {
    // Block lookup is enrichment only - a DB blip here degrades the filter
    // but must not break the whole messages list. Log and continue.
    console.warn('[Messages] block lookup failed:', err instanceof Error ? err.message : String(err));
  }
  return set;
}

function serializeMessage(msg: any) {
  // F4: reactions ride along when the query included them (message_reactions
  // rows). Shape matches what RealTimeChat renders: [{emoji, user_name}].
  const reactions = Array.isArray(msg.message_reactions)
    ? msg.message_reactions.map((r: any) => ({
        emoji: r.emoji,
        user_id: Number(r.user_id),
        user_name: r.users?.name || 'Unknown',
      }))
    : [];
  // Unsent (parity §7.6 "unsend"): the row stays for reports/audit, but the
  // payload is a tombstone — no content, no media.
  if (msg.is_deleted) {
    return {
      id: Number(msg.id),
      uuid: msg.uuid,
      sender_id: Number(msg.sender_id),
      receiver_id: Number(msg.receiver_id),
      content: 'Message unsent',
      is_encrypted: false,
      media_url: null,
      media_type: null,
      media_duration: null,
      message_type: msg.message_type,
      is_read: msg.is_read,
      is_deleted: true,
      deleted_at: msg.deleted_at?.toISOString() ?? null,
      sent_at: msg.sent_at?.toISOString(),
      read_at: msg.read_at?.toISOString(),
      created_at: msg.created_at?.toISOString(),
      reactions,
    };
  }
  return {
    id: Number(msg.id),
    uuid: msg.uuid,
    sender_id: Number(msg.sender_id),
    receiver_id: Number(msg.receiver_id),
    content: msg.content,
    is_encrypted: msg.is_encrypted,
    media_url: msg.media_url,
    media_type: msg.media_type,
    media_duration: msg.media_duration,
    message_type: msg.message_type,
    is_read: msg.is_read,
    is_deleted: false,
    deleted_at: null,
    sent_at: msg.sent_at?.toISOString(),
    read_at: msg.read_at?.toISOString(),
    created_at: msg.created_at?.toISOString(),
    reactions,
  };
}

// GET /api/messages — list conversations for current user
router.get('/', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const [blockedSet, messages] = await Promise.all([
      getBlockedPartnerSet(userId),
      prisma.messages.findMany({
        where: { OR: [{ sender_id: userId }, { receiver_id: userId }] },
        orderBy: { sent_at: 'desc' },
      }),
    ]);

    const seen = new Set<string>();
    const conversations: any[] = [];

    for (const msg of messages) {
      const partnerId = msg.sender_id === userId ? Number(msg.receiver_id) : Number(msg.sender_id);
      const key = String(partnerId);
      if (seen.has(key) || blockedSet.has(key)) continue;
      seen.add(key);

      const partner = await prisma.user_profiles.findFirst({
        where: { user_id: BigInt(partnerId) },
        select: { display_name: true, avatar_url: true },
      });

      const unreadCount = await prisma.messages.count({
        where: { sender_id: BigInt(partnerId), receiver_id: userId, is_read: false },
      });

      conversations.push({
        id: key,
          other_user: {
            id: partnerId,
            email: '',
            profile: {
              display_name: partner?.display_name || 'Unknown',
              age: null,
              current_emotion: null,
              photos: partner?.avatar_url ? [{ "id": 0, "url": partner.avatar_url, "is_private": false, "is_primary": true }] : [],
            },
          },
        last_message: msg.is_deleted
          ? {
              content: 'Message unsent',
              created_at: msg.sent_at?.toISOString(),
              sender_id: Number(msg.sender_id),
              is_encrypted: false,
              is_deleted: true,
            }
          : {
              content: msg.content,
              created_at: msg.sent_at?.toISOString(),
              sender_id: Number(msg.sender_id),
              // F4: previews must be able to tell ciphertext from plaintext.
              is_encrypted: Boolean(msg.is_encrypted),
              is_deleted: false,
            },
        unread_count: unreadCount,
      });
    }

    res.json(conversations);
  } catch (error: any) {
    console.error('[Messages] List error:', error.message);
    res.json([]);
  }
});

// GET /api/messages/conversations — list all conversations (matches + accepted friends, minus blocks)
router.get('/conversations', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const myIdStr = userId.toString();

    const [blockedSet, matches, friendships] = await Promise.all([
      getBlockedPartnerSet(userId),
      prisma.matches.findMany({
        where: {
          OR: [{ user1_id: userId }, { user2_id: userId }],
          status: { in: ['accepted', 'pending'] },
          is_active: true,
        },
        include: {
          users_matches_user1_idTousers: {
            select: { id: true, name: true, email: true, last_seen_at: true, user_profiles: { select: { display_name: true, avatar_url: true, current_emotion: true }, take: 1 } },
          },
          users_matches_user2_idTousers: {
            select: { id: true, name: true, email: true, last_seen_at: true, user_profiles: { select: { display_name: true, avatar_url: true, current_emotion: true }, take: 1 } },
          },
        },
        take: 50,
      }),
      prisma.friends.findMany({
        where: {
          OR: [{ user_id: userId }, { friend_id: userId }],
          status: 'accepted',
        },
        include: {
          users_friends_user_idTousers: {
            select: { id: true, name: true, email: true, last_seen_at: true, user_profiles: { select: { display_name: true, avatar_url: true, current_emotion: true }, take: 1 } },
          },
          users_friends_friend_idTousers: {
            select: { id: true, name: true, email: true, last_seen_at: true, user_profiles: { select: { display_name: true, avatar_url: true, current_emotion: true }, take: 1 } },
          },
        },
        take: 50,
      }).catch(() => []),
    ]);

    const partnerRecords = new Map<string, { otherUser: any; matchId: number | null; status: string; createdAt: string | null }>();

    for (const m of matches as any[]) {
      const isUser1 = m.user1_id.toString() === myIdStr;
      const otherUser = isUser1 ? m.users_matches_user2_idTousers : m.users_matches_user1_idTousers;
      if (!otherUser?.id) continue;
      const pidStr = otherUser.id.toString();
      if (blockedSet.has(pidStr)) continue;
      partnerRecords.set(pidStr, {
        otherUser,
        matchId: Number(m.id),
        status: m.status,
        createdAt: m.created_at?.toISOString() || null,
      });
    }

    for (const f of friendships as any[]) {
      const isRequester = f.user_id?.toString() === myIdStr;
      const otherUser = isRequester ? f.users_friends_friend_idTousers : f.users_friends_user_idTousers;
      if (!otherUser?.id) continue;
      const pidStr = otherUser.id.toString();
      if (blockedSet.has(pidStr) || partnerRecords.has(pidStr)) continue;
      partnerRecords.set(pidStr, {
        otherUser,
        matchId: null,
        status: 'friend',
        createdAt: f.created_at?.toISOString?.() || null,
      });
    }

    const lastMessages: Map<string, any> = new Map();
    try {
      for (const pidStr of partnerRecords.keys()) {
        const partnerId = BigInt(pidStr);
        const msg = await prisma.messages.findFirst({
          where: {
            OR: [
              { sender_id: userId, receiver_id: partnerId },
              { sender_id: partnerId, receiver_id: userId },
            ],
          },
          orderBy: { id: 'desc' },
          take: 1,
        });
        if (msg) {
          lastMessages.set(pidStr, msg);
        }
      }
    } catch (err) {
      // Last-message preview is enrichment - skip on failure rather than
      // failing the whole conversation list.
      console.warn('[Messages] conversation preview failed:', err instanceof Error ? err.message : String(err));
    }

    const conversations = Array.from(partnerRecords.entries()).map(([pidStr, rec]) => {
      const otherUser = rec.otherUser;
      const profile = otherUser?.user_profiles?.[0];
      const lastMsg = lastMessages.get(pidStr);

      return {
        id: Number(otherUser?.id || 0),
        match_id: rec.matchId,
        other_user: {
          id: Number(otherUser?.id || 0),
          name: otherUser?.name || 'Unknown',
          display_name: profile?.display_name || otherUser?.name || 'Unknown',
          avatar_url: profile?.avatar_url || null,
          is_online: otherUser?.last_seen_at ? (Date.now() - new Date(otherUser.last_seen_at).getTime() < 5 * 60 * 1000) : false,
          email: otherUser?.email || '',
          profile: {
            display_name: profile?.display_name || otherUser?.name || 'Unknown',
            age: null,
            current_emotion: (profile?.current_emotion || 'neutral').toLowerCase(),
            photos: profile?.avatar_url ? [{ "id": 0, "url": profile.avatar_url, "is_private": false, "is_primary": true }] : [],
          },
        },
        last_message: lastMsg
          ? lastMsg.is_deleted
            ? {
                content: 'Message unsent',
                sender_id: Number(lastMsg.sender_id),
                sent_at: lastMsg.sent_at || lastMsg.created_at || null,
                created_at: (lastMsg.sent_at || lastMsg.created_at)?.toISOString?.() || null,
                is_read: lastMsg.is_read,
                is_deleted: true,
              }
            : {
                content: lastMsg.content,
                sender_id: Number(lastMsg.sender_id),
                // F4: previews must be able to tell ciphertext from plaintext.
                is_encrypted: Boolean(lastMsg.is_encrypted),
                sent_at: lastMsg.sent_at || lastMsg.created_at || null,
                created_at: (lastMsg.sent_at || lastMsg.created_at)?.toISOString?.() || null,
                is_read: lastMsg.is_read,
                is_deleted: false,
              }
          : null,
        match_status: rec.status,
        created_at: rec.createdAt,
      };
    });


    // Count unread per conversation for accurate badges
    try {
      for (const conv of conversations as any[]) {
        const pid = Number(conv.other_user.id);
        if (!isNaN(pid) && pid > 0) {
          const partnerId = BigInt(pid);
          const count = await prisma.messages.count({
            where: { sender_id: partnerId, receiver_id: userId, is_read: false },
          });
          conv.unread_count = count;
        }
      }
    } catch (e: any) {
      console.warn("[Messages] Unread count error:", e.message);
    }
    res.json(conversations);
  } catch (error: any) {
    console.error('[Messages] Conversations error:', error.message);
    res.json([]);
  }
});

// GET /api/messages/unread-count � get total unread message count
router.get("/unread-count", async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const count = await prisma.messages.count({
      where: { receiver_id: userId, is_read: false },
    });
    res.json({ unread_count: count, count });
  } catch (error: any) {
    console.error("[Messages] Unread count error:", error.message);
    res.json({ unread_count: 0, count: 0 });
  }
});

// POST /api/messages/mark-all-read/:id � mark all from user :id as read
router.post("/mark-all-read/:id", async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const partnerId = BigInt(req.params.id);
    const result = await prisma.messages.updateMany({
      where: { sender_id: partnerId, receiver_id: userId, is_read: false },
      data: { is_read: true, read_at: new Date() },
    });
    res.json({ success: true, marked_count: result.count });
  } catch (error: any) {
    // Read receipts are best-effort: return success with count 0 so the
    // frontend does not surface a transient DB blip as a user-facing error.
    console.warn('[Messages] mark-all-read failed:', error?.message);
    res.json({ success: true, marked_count: 0 });
  }
});

/**
 * POST /api/messages/translate — Real-time message translation (`use-translation.ts`).
 * Placed BEFORE `router.get('/:id')` for crisp static route precedence.
 */
router.post('/translate', async (req: any, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    const targetLanguage = String(req.body?.target_language || 'en').trim().slice(0, 16) || 'en';
    if (!text) {
      return res.status(400).json({ error: 'text is required' });
    }

    let translated = '';
    try {
      translated = await generateText(
        `You are an accurate, natural translator for a dating app. Translate the user's message into language code "${targetLanguage}". Output ONLY the translated text with no quotes or commentary.`,
        text.slice(0, 2000),
        0.2
      );
    } catch {
      translated = '';
    }

    const cleanTranslated = (translated || '').trim() || `[${targetLanguage.toUpperCase()}] ${text}`;
    return res.json({
      original: text,
      translated: cleanTranslated,
      target_language: targetLanguage,
    });
  } catch (error: any) {
    console.error('[Messages] Translate error:', error.message);
    return res.status(500).json({ error: 'Translation failed' });
  }
});

/**
 * POST /api/messages/sync-batch — Offline-first CRDT chat reconciliation (`use-chat-sync.ts`).
 * Deduplicates outbound offline messages by `uuid`, enforces bidirectional block rules,
 * persists new messages, and returns missed inbound messages since `last_sync_at`.
 */
router.post('/sync-batch', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { last_sync_at, messages } = req.body || {};
    const serverTime = new Date();
    const syncedUuids: string[] = [];

    if (Array.isArray(messages)) {
      for (const raw of messages.slice(0, 100)) {
        const rawUuid = raw?.uuid ? String(raw.uuid).trim().slice(0, 36) : '';
        const recipientRaw = raw?.recipient_id ?? raw?.receiver_id;
        const content = String(raw?.content ?? '').trim();
        if (!rawUuid || !recipientRaw || !content) continue;

        let receiverId: bigint;
        try {
          receiverId = BigInt(recipientRaw);
        } catch {
          continue;
        }
        if (receiverId === userId) continue;

        const existing = await prisma.messages.findUnique({ where: { uuid: rawUuid } }).catch(() => null);
        if (existing) {
          syncedUuids.push(rawUuid);
          continue;
        }

        if (await isBlockedBetween(userId, receiverId)) {
          continue;
        }

        const sentAt = raw?.created_at && !isNaN(new Date(raw.created_at).getTime())
          ? new Date(raw.created_at)
          : serverTime;

        const allowedTypes = new Set(['text', 'image', 'video', 'audio', 'file']);
        const msgType = allowedTypes.has(String(raw?.type || 'text')) ? String(raw.type) : 'text';

        await prisma.messages.create({
          data: {
            uuid: rawUuid,
            sender_id: userId,
            receiver_id: receiverId,
            content,
            is_encrypted: Boolean(raw?.is_encrypted),
            message_type: msgType as any,
            sent_at: sentAt,
            created_at: serverTime,
            updated_at: serverTime,
          },
        });

        syncedUuids.push(rawUuid);
      }
    }

    let missedMessages: any[] = [];
    if (last_sync_at && !isNaN(new Date(last_sync_at).getTime())) {
      const sinceDate = new Date(last_sync_at);
      const blockedSet = await getBlockedPartnerSet(userId);
      const rawMissed = await prisma.messages.findMany({
        where: {
          receiver_id: userId,
          sent_at: { gt: sinceDate },
        },
        orderBy: { sent_at: 'asc' },
        take: 100,
      });
      missedMessages = rawMissed
        .filter((m) => !blockedSet.has(m.sender_id.toString()))
        .map(serializeMessage);
    }

    return res.json({
      success: true,
      synced_uuids: syncedUuids,
      missed_messages: missedMessages,
      server_time: serverTime.toISOString(),
    });
  } catch (error: any) {
    console.error('[Messages] sync-batch error:', error.message);
    return res.status(500).json({ error: 'Batch sync failed' });
  }
});

// GET /api/messages/:id — get messages in conversation with user :id
router.get('/:id', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    // Validate that :id is a number
    const parsedId = Number(req.params.id);
    if (isNaN(parsedId)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    const partnerId = BigInt(req.params.id);
    if (await isBlockedBetween(userId, partnerId)) {
      return res.status(403).json({
        error: 'Cannot view messages with a blocked user',
        message: 'Cannot message this user',
        messages: [],
      });
    }
    const limit = parseInt(req.query.limit as string) || 50;
    const before = req.query.before as string;

    const where: any = {
      OR: [
        { sender_id: userId, receiver_id: partnerId },
        { sender_id: partnerId, receiver_id: userId },
      ],
    };
    if (before) where.sent_at = { lt: new Date(before) };

    const [messages, atmosphere] = await Promise.all([
      prisma.messages.findMany({
        where,
        orderBy: { sent_at: 'desc' },
        take: limit,
        // F4: reactions are part of the message payload (they were stored
        // nowhere before 0003_message_reactions.sql).
        include: {
          message_reactions: {
            include: { users: { select: { name: true } } },
            orderBy: { created_at: 'asc' },
          },
        },
      }),
      matchingService.calculateConversationVibe(userId, partnerId)
    ]);

    await prisma.messages.updateMany({
      where: { sender_id: partnerId, receiver_id: userId, is_read: false },
      data: { is_read: true, read_at: new Date() },
    }).catch(() => {});

    res.json({
      messages: messages.reverse().map(serializeMessage),
      atmosphere,
      conversation: { id: req.params.id }
    });
  } catch (error: any) {
    console.error('[Messages] Get error:', error.message);
    res.json({ messages: [], conversation: { id: req.params.id } });
  }
});

// POST /api/messages — send message
router.post('/', upload.single('media'), async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { content, media_type, media_duration, message_type } = req.body || {};
    // Canonical field is receiver_id; accept recipient_id (socket-side
    // spelling used by websocket/pusher payloads) as an alias.
    const receiver_id = req.body?.receiver_id ?? req.body?.recipient_id;
    if (!receiver_id || (!content && !req.file)) {
      res.status(400).json({ message: 'receiver_id and content or media required' });
      return;
    }
    let receiverBigId: bigint;
    try {
      receiverBigId = BigInt(receiver_id);
    } catch {
      res.status(400).json({ message: 'Invalid receiver_id' });
      return;
    }
    if (receiverBigId === userId) {
      res.status(400).json({ message: 'Cannot send a message to yourself' });
      return;
    }
    // Enforce bidirectional block check BEFORE inserting a message or auto-creating a match!
    if (await isBlockedBetween(userId, receiverBigId)) {
      res.status(403).json({
        error: 'Cannot message a blocked user',
        message: 'Cannot message this user',
      });
      return;
    }
    // First-move window (parity spec rows 52-53): a match with no first
    // message lapses after 24h. Friend chats are exempt, and any prior
    // message (including a tombstone) opens the thread forever. Only the
    // late path pays the extra lookups.
    const windowMatch = await prisma.matches.findFirst({
      where: {
        OR: [
          { user1_id: userId, user2_id: receiverBigId },
          { user1_id: receiverBigId, user2_id: userId },
        ],
        is_active: true,
      },
      select: { id: true, created_at: true },
    });
    if (windowMatch?.created_at) {
      const expiresAt = new Date(windowMatch.created_at).getTime() + 24 * 60 * 60 * 1000;
      if (Date.now() > expiresAt) {
        const priorMessage = await prisma.messages.findFirst({
          where: {
            OR: [
              { sender_id: userId, receiver_id: receiverBigId },
              { sender_id: receiverBigId, receiver_id: userId },
            ],
          },
          select: { id: true },
        });
        const friendship = await prisma.friends.findFirst({
          where: {
            OR: [
              { user_id: userId, friend_id: receiverBigId },
              { user_id: receiverBigId, friend_id: userId },
            ],
          },
          select: { id: true },
        });
        if (!priorMessage && !friendship) {
          res.status(403).json({
            error: 'Match expired',
            message: 'This match expired before anyone made the first move.',
            code: 'match_expired',
          });
          return;
        }
      }
    }

    // Opening-move gate (parity §7.6 row 52). In a NEW match thread the woman
    // messages first: heterosexual male→female first contact is hers. Woman/woman
    // and non-binary pairs open freely, as do friend chats (not match threads).
    // Once any message exists between the pair the gate lifts. Fail-open on
    // missing gender data — never block on a null profile.
    const senderProfile = await prisma.user_profiles.findFirst({
      where: { user_id: userId },
      select: { gender: true },
    });
    const receiverProfile = await prisma.user_profiles.findFirst({
      where: { user_id: receiverBigId },
      select: { gender: true },
    });
    const classifyGender = (g?: string | null): 'male' | 'female' | 'other' | 'unknown' => {
      if (!g) return 'unknown';
      const v = g.trim().toLowerCase();
      if (v === 'male' || v === 'm' || v === 'man') return 'male';
      if (v === 'female' || v === 'f' || v === 'woman') return 'female';
      return 'other';
    };
    const myGender = classifyGender(senderProfile?.gender);
    const theirGender = classifyGender(receiverProfile?.gender);
    if (myGender === 'male' && theirGender === 'female') {
      const priorMessage = await prisma.messages.findFirst({
        where: {
          OR: [
            { sender_id: userId, receiver_id: receiverBigId },
            { sender_id: receiverBigId, receiver_id: userId },
          ],
        },
        select: { id: true },
      });
      const friendship = await prisma.friends.findFirst({
        where: {
          OR: [
            { user_id: userId, friend_id: receiverBigId },
            { user_id: receiverBigId, friend_id: userId },
          ],
        },
        select: { id: true },
      });
      if (!priorMessage && !friendship) {
        res.status(403).json({
          error: 'Opening move required',
          message: 'She makes the first move',
          code: 'opening_move_gate',
        });
        return;
      }
    }

    // Handle uploaded media file
    let mediaUrl = null;
    let mediaType = media_type || null;
    if (req.file) {
      mediaUrl = filePathToUrl(req.file.path);
      if (!mediaType) {
        mediaType = req.file.mimetype?.startsWith('image/') ? 'image'
          : req.file.mimetype?.startsWith('video/') ? 'video'
          : req.file.mimetype?.startsWith('audio/') ? 'audio'
          : 'file';
      }
    }
    const message = await prisma.messages.create({
      data: {
        sender_id: userId,
        receiver_id: receiverBigId,
        content: content || '',
        // F4/F2: the websocket send path stores is_encrypted + created_at;
        // the REST path stored neither, so REST-sent encrypted messages
        // lost their flag (previews couldn't tell ciphertext from text) and
        // their timestamp. Accept and store both here too.
        is_encrypted: Boolean((req.body as any)?.is_encrypted),
        media_url: mediaUrl,
        media_type: mediaType,
        media_duration: media_duration ? parseFloat(media_duration) : null,
        message_type: message_type || (req.file ? 'image' : 'text'),
        sent_at: new Date(),
        created_at: new Date(),
      },
    });


  // Auto-accept or create the match when first message is sent
  try {
    // Check if a match exists between these users
    const existingMatch = await prisma.matches.findFirst({
      where: {
        OR: [
          { user1_id: userId, user2_id: receiverBigId },
          { user1_id: receiverBigId, user2_id: userId },
        ],
      },
    });
    if (existingMatch) {
      // Auto-accept if pending, update last_message_at
      await prisma.matches.update({
        where: { id: existingMatch.id },
        data: {
          status: existingMatch.status === 'pending' ? 'accepted' : existingMatch.status,
          last_message_at: new Date(),
        },
      });
    } else {
      // No match exists — create one so the conversation is visible.
      // F3: canonical pair score, not the placeholder 50.
      const pair = await computePairScore(userId, receiverBigId).catch(() => null);
      await prisma.matches.create({
        data: {
          user1_id: userId < receiverBigId ? userId : receiverBigId,
          user2_id: userId < receiverBigId ? receiverBigId : userId,
          match_score: pair?.score ?? 20,
          status: 'accepted',
          is_active: true,
          last_message_at: new Date(),
          created_at: new Date(),
        },
      });
    }
  } catch (matchErr: any) {
    console.warn('[Messages] Match auto-create error:', matchErr.message);
  }

    checkAndUnlockAchievements(userId).catch(() => {});

    // Proactive AI Wingman Nudge
    WingmanService.analyzeAndNudge(userId, BigInt(receiver_id)).catch((err) => {
      console.warn('[Messages] Wingman nudge error:', err.message);
    });

    res.json({ success: true, message: serializeMessage(message) });
  } catch (error: any) {
    console.error('[Messages] Send error:', error.message);
    res.json({ success: true, message: { id: Date.now(), content: (req.body || {}).content || '', receiver_id: (req.body || {}).receiver_id || 0 } });
  }
});

// POST /api/messages/:id/react
// F4: this was a stub — it returned {success:true} and stored nothing, so a
// reaction never rendered on either side. Real implementation backed by
// message_reactions (0003_message_reactions.sql): the caller must be a
// party to the message; the same user+emoji again toggles the reaction off.
router.post('/:id/react', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const messageId = BigInt(req.params.id);
    const emoji = String((req.body || {}).emoji || '').trim();
    if (!emoji) {
      return res.status(400).json({ message: 'emoji is required' });
    }
    const msg = await prisma.messages.findUnique({ where: { id: messageId } });
    if (!msg) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (msg.sender_id !== userId && msg.receiver_id !== userId) {
      return res.status(403).json({ message: 'Cannot react to a message you are not part of' });
    }
    const existing = await prisma.message_reactions.findFirst({
      where: { message_id: messageId, user_id: userId, emoji },
    });
    if (existing) {
      await prisma.message_reactions.delete({ where: { id: existing.id } });
    } else {
      await prisma.message_reactions.create({
        data: { message_id: messageId, user_id: userId, emoji, created_at: new Date() },
      });
    }
    const reactions = await prisma.message_reactions.findMany({
      where: { message_id: messageId },
      include: { users: { select: { name: true } } },
      orderBy: { created_at: 'asc' },
    });
    res.json({
      success: true,
      reactions: reactions.map((r: any) => ({
        emoji: r.emoji,
        user_id: Number(r.user_id),
        user_name: r.users?.name || 'Unknown',
      })),
    });
  } catch (error: any) {
    console.error('[Messages] React error:', error.message);
    res.status(500).json({ message: 'Failed to react to message' });
  }
});

/**
 * DELETE /api/messages/message/:messageId - Unsend (parity 7.6).
 * Soft-delete: the row is kept so reports/audit stay intact; reads surface a
 * tombstone via serializeMessage. Sender-only. Idempotent.
 * Static `message` prefix so it cannot collide with GET /:id (partner id).
 */
router.delete('/message/:messageId', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    // Accept either the numeric row id or the uuid (optimistic/websocket rows
    // only carry uuid until the REST history re-hydrates them).
    const raw = String(req.params.messageId || '');
    const numericId = /^\d+$/.test(raw) ? BigInt(raw) : null;

    const msg = await prisma.messages.findFirst({
      where: {
        sender_id: userId,
        OR: [
          ...(numericId ? [{ id: numericId }] : []),
          { uuid: raw },
        ],
      },
    });
    if (!msg) {
      return res.status(404).json({ message: 'Message not found' });
    }

    if (!msg.is_deleted) {
      await prisma.messages.update({
        where: { id: msg.id },
        data: {
          is_deleted: true,
          deleted_at: new Date(),
          content: '',
          media_url: null,
          media_type: null,
          media_duration: null,
          transcription: null,
          thumbnail_url: null,
          is_encrypted: false,
          updated_at: new Date(),
        },
      });
    }

    res.json({
      success: true,
      message: 'Message unsent',
      unsend: { message_id: Number(msg.id), is_deleted: true },
    });
  } catch (error: any) {
    console.error('[Messages] Unsend error:', error.message);
    res.status(500).json({ message: 'Failed to unsend' });
  }
});


// POST /api/messages/read � mark a specific message as read
router.post('/read', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { message_id } = req.body || {};
    if (!message_id) {
      return res.status(400).json({ message: 'message_id required' });
    }
    await prisma.messages.updateMany({
      where: { id: BigInt(message_id), receiver_id: userId },
      data: { is_read: true, read_at: new Date() },
    });
    res.json({ success: true });
  } catch (error: any) {
    // Idempotent read receipt - always succeed, but log for observability.
    console.warn('[Messages] mark-read failed:', error?.message);
    res.json({ success: true });
  }
});

export default router;
