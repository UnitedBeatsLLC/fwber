/**
 * Messages Routes Tests
 *
 * WHY: Messaging is the core of a dating platform — conversations, read
 * receipts, and translation are the highest-traffic routes. These tests lock
 * the contracts that the 2026-12-06 code-quality pass touched (removed dead
 * duplicate /mark-all-read/:id registration, fixed 4 silent catch blocks).
 *
 * COVERAGE:
 * - POST /mark-all-read/:id: marks messages read scoped to {sender, receiver}
 *   (the security property — cannot mark another pair's messages), returns
 *   marked_count, best-effort success on DB error
 * - POST /read: marks a specific message read, idempotent success on error
 * - POST /translate: 400 (missing text), fallback to bracketed original when
 *   the AI translator fails (must never return empty), 200 happy path
 * - POST /mark-all-read/:id registered ONCE (regression guard for the
 *   duplicate-registration bug found this session)
 *
 * MOCKS: Prisma + AI text generation mocked (no MySQL/Ollama needed), using
 * the same minimal Express-router harness as EmailRoutes/NotificationsRoutes.
 */

import { jest } from '@jest/globals';

const mockUpdateMany = jest.fn();
const mockFindMany = jest.fn();
const mockFindFirst = jest.fn();
const mockUpdate = jest.fn();
const mockCreate = jest.fn();
const mockGenerateText = jest.fn();
const mockProfileFindFirst = jest.fn();
const mockFriendFindFirst = jest.fn();
const mockMatchFindFirst = jest.fn();

const mockPrisma = {
  messages: {
    updateMany: mockUpdateMany,
    findMany: mockFindMany,
    findFirst: mockFindFirst,
    update: mockUpdate,
    create: mockCreate,
  },
  user_profiles: {
    findFirst: mockProfileFindFirst,
  },
  friends: {
    findFirst: mockFriendFindFirst,
  },
  matches: {
    findFirst: mockMatchFindFirst,
  },
};

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: mockPrisma,
}));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  // Seeds req.user and returns — the harness chains handlers without
  // Express `next`, so the mock must NOT call next().
  authenticate: (req: any, _res: any) => {
    req.user = { id: 42 };
  },
}));
jest.unstable_mockModule('../src/lib/wingman-ai.js', () => ({
  generateText: mockGenerateText,
}));

const { default: messagesRouter } = await import('../src/routes/messages.js');

type Handler = (req: any, res: any) => Promise<any> | any;

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

/** Extract a route handler from the Express Router stack by method + path. */
function getHandler(method: string, path: string): Handler {
  const stack = (messagesRouter as any).stack || [];
  for (const layer of stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      const handlers = layer.route.stack.map((s: any) => s.handle);
      return async (req: any, res: any) => {
        for (const h of handlers) {
          await h(req, res);
          if (res.body !== null) return;
        }
      };
    }
  }
  throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
}

/**
 * Return ONLY the core route handler (last in the stack), skipping middleware
 * like multer (`upload.single`) that expects a real Express `next` and a
 * multipart stream. Tests that use this seed `req.user` themselves.
 */
function getCoreHandler(method: string, path: string): Handler {
  const stack = (messagesRouter as any).stack || [];
  for (const layer of stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      const handlers = layer.route.stack.map((s: any) => s.handle);
      return handlers[handlers.length - 1];
    }
  }
  throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
}

/** Count how many times a route is registered (regression guard). */
function countRegistrations(method: string, path: string): number {
  const stack = (messagesRouter as any).stack || [];
  return stack.filter(
    (l: any) => l.route && l.route.path === path && l.route.methods[method]
  ).length;
}

describe('Messages Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('route registration integrity', () => {
    it('registers POST /mark-all-read/:id exactly once (duplicate-registration regression)', async () => {
      // WHY: this session found the handler registered twice — Express matched
      // the first and the second was dead code. If a future merge reintroduces
      // a duplicate, this guard catches it immediately.
      expect(countRegistrations('post', '/mark-all-read/:id')).toBe(1);
    });
  });

  describe('POST /api/messages/mark-all-read/:id', () => {
    it('marks messages read scoped to sender/receiver pair and returns count', async () => {
      mockUpdateMany.mockResolvedValue({ count: 5 } as any);

      const handler = getHandler('post', '/mark-all-read/:id');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { id: '7' } }, res);

      // The where clause must scope to BOTH parties — a user cannot mark
      // another conversation's messages read.
      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: { sender_id: 7n, receiver_id: 42n, is_read: false },
        data: { is_read: true, read_at: expect.any(Date) },
      });
      expect(res.body).toEqual({ success: true, marked_count: 5 });
    });

    it('returns best-effort success with count 0 on DB error', async () => {
      // Read receipts are best-effort: a transient DB blip must not surface
      // as a user-facing error (contract established in the quality pass).
      mockUpdateMany.mockRejectedValue(new Error('db down') as any);

      const handler = getHandler('post', '/mark-all-read/:id');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { id: '7' } }, res);

      expect(res.body).toEqual({ success: true, marked_count: 0 });
    });
  });

  describe('POST /api/messages/read', () => {
    it('marks a specific message read scoped to the receiver', async () => {
      mockUpdateMany.mockResolvedValue({ count: 1 } as any);

      const handler = getHandler('post', '/read');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { message_id: 99 } }, res);

      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: { id: 99n, receiver_id: 42n },
        data: { is_read: true, read_at: expect.any(Date) },
      });
      expect(res.body).toEqual({ success: true });
    });

    it('stays idempotent (success:true) on DB error', async () => {
      mockUpdateMany.mockRejectedValue(new Error('db down') as any);

      const handler = getHandler('post', '/read');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { message_id: 99 } }, res);

      expect(res.body).toEqual({ success: true });
    });
  });

  describe('POST /api/messages/translate', () => {
    it('returns 400 when text is missing', async () => {
      const handler = getHandler('post', '/translate');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: {} }, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/text/i);
    });

    it('falls back to bracketed original when the AI translator fails', async () => {
      // WHY: translation is enhancement-only. If Ollama is down, the user must
      // still get a usable response — never an empty string or a 500. The
      // contract is a bracketed language-tagged echo of the original.
      mockGenerateText.mockRejectedValue(new Error('ollama down') as any);

      const handler = getHandler('post', '/translate');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { text: 'Hello', target_language: 'es' } }, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.original).toBe('Hello');
      expect(res.body.translated).toBe('[ES] Hello');
      expect(res.body.target_language).toBe('es');
    });

    it('returns the AI translation on the happy path', async () => {
      mockGenerateText.mockResolvedValue('Hola' as any);

      const handler = getHandler('post', '/translate');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { text: 'Hello', target_language: 'es' } }, res);

      expect(res.body.translated).toBe('Hola');
      expect(res.body.original).toBe('Hello');
    });
  });

  describe('DELETE /api/messages/message/:messageId (unsend, parity §7.6)', () => {
    it('soft-deletes a sent message: keeps the row, blanks content/media', async () => {
      mockFindFirst.mockResolvedValue({
        id: 55n,
        sender_id: 42n,
        is_deleted: false,
        content: 'hello',
        media_url: '/uploads/a.png',
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getHandler('delete', '/message/:messageId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { messageId: '55' } }, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Message unsent');
      expect(res.body.unsend).toEqual({ message_id: 55, is_deleted: true });

      // Soft-delete, NOT a row delete: the update must keep the row and blank
      // the payload so reports/audit survive.
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      const args = mockUpdate.mock.calls[0][0] as any;
      expect(args.where).toEqual({ id: 55n });
      expect(args.data.is_deleted).toBe(true);
      expect(args.data.deleted_at).toBeInstanceOf(Date);
      expect(args.data.content).toBe('');
      expect(args.data.media_url).toBeNull();
      expect(args.data.media_type).toBeNull();
    });

    it('404s when the caller is not the sender (ownership boundary)', async () => {
      // findFirst is scoped to sender_id, so a foreign row simply misses.
      mockFindFirst.mockResolvedValue(null as any);

      const handler = getHandler('delete', '/message/:messageId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { messageId: '55' } }, res);

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toMatch(/not found/i);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('is idempotent: already-unsent rows skip the write and still 200', async () => {
      mockFindFirst.mockResolvedValue({ id: 55n, sender_id: 42n, is_deleted: true } as any);

      const handler = getHandler('delete', '/message/:messageId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { messageId: '55' } }, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('accepts the uuid as well as the numeric row id', async () => {
      mockFindFirst.mockResolvedValue({ id: 55n, sender_id: 42n, is_deleted: false } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getHandler('delete', '/message/:messageId');
      const res = makeRes();
      await handler(
        { user: { id: 42 }, params: { messageId: '9f1c2e3a-uuid-token' } },
        res
      );

      expect(res.statusCode).toBe(200);
      const where = (mockFindFirst.mock.calls[0][0] as any).where;
      // Non-numeric param must not be parsed as an id; it matches on uuid.
      expect(where.OR).toEqual([{ uuid: '9f1c2e3a-uuid-token' }]);
    });

    it('returns 500 on a DB throw', async () => {
      mockFindFirst.mockRejectedValue(new Error('db down') as any);

      const handler = getHandler('delete', '/message/:messageId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { messageId: '55' } }, res);

      expect(res.statusCode).toBe(500);
    });
  });

  describe('POST /api/messages opening-move gate (parity §7.6 row 52)', () => {
    const sendBody = { receiver_id: '7', content: 'hi' };

    function seedGenders(myGender: string | null, theirGender: string | null) {
      mockProfileFindFirst.mockImplementation(async (args: any) => {
        const uid = args?.where?.user_id;
        if (uid === 42n) return { gender: myGender } as any;
        return { gender: theirGender } as any;
      });
      mockFindFirst.mockResolvedValue(null as any); // no prior message
      mockFriendFindFirst.mockResolvedValue(null as any); // not friends
      mockMatchFindFirst.mockResolvedValue(null as any); // no match row = no first-move window
    }

    it('403s a heterosexual male trying to send the first message', async () => {
      seedGenders('male', 'female');
      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({
        error: 'Opening move required',
        message: 'She makes the first move',
        code: 'opening_move_gate',
      });
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it('lets her make the first move (female -> male, empty thread)', async () => {
      seedGenders('female', 'male');
      mockCreate.mockResolvedValue({
        id: 1n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('lifts the gate once any message already exists between the pair', async () => {
      seedGenders('male', 'female');
      mockFindFirst.mockResolvedValue({ id: 9n } as any); // prior message
      mockCreate.mockResolvedValue({
        id: 2n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('never gates friend chats (friendship is not a match thread)', async () => {
      seedGenders('male', 'female');
      mockFriendFindFirst.mockResolvedValue({ id: 3n } as any);
      mockCreate.mockResolvedValue({
        id: 3n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('same-gender pairs open freely (male -> male)', async () => {
      seedGenders('male', 'male');
      mockCreate.mockResolvedValue({
        id: 4n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('non-binary and unknown genders fail open (never blocks on missing data)', async () => {
      seedGenders('non-binary', 'female');
      mockCreate.mockResolvedValue({
        id: 5n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();

      jest.clearAllMocks();
      seedGenders(null, 'female');
      mockCreate.mockResolvedValue({
        id: 6n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const res2 = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res2);
      expect(res2.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });
  });

  describe('POST /api/messages first-move window (parity §7.6 row 53)', () => {
    const sendBody = { receiver_id: '7', content: 'hi' };
    const DAY_MS = 24 * 60 * 60 * 1000;

    function seedWindow(match: any) {
      mockMatchFindFirst.mockResolvedValue(match as any);
      mockFindFirst.mockResolvedValue(null as any); // no prior message
      mockFriendFindFirst.mockResolvedValue(null as any); // not friends
      mockProfileFindFirst.mockResolvedValue({ gender: 'female' } as any);
    }

    it('403s a send into a match whose 24h first-move window has lapsed', async () => {
      seedWindow({ id: 11n, created_at: new Date(Date.now() - DAY_MS - 1000) });

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({
        error: 'Match expired',
        message: 'This match expired before anyone made the first move.',
        code: 'match_expired',
      });
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it('lets a send through while the window is still open', async () => {
      seedWindow({ id: 12n, created_at: new Date(Date.now() - 1000) });
      mockCreate.mockResolvedValue({
        id: 20n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('never expires a match that already has a message (any message opens the thread)', async () => {
      seedWindow({ id: 13n, created_at: new Date(Date.now() - 10 * DAY_MS) });
      mockFindFirst.mockResolvedValue({ id: 99n } as any); // prior message
      mockCreate.mockResolvedValue({
        id: 21n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('never expires friend chats (they have no first-move window)', async () => {
      seedWindow({ id: 14n, created_at: new Date(Date.now() - 10 * DAY_MS) });
      mockFriendFindFirst.mockResolvedValue({ id: 3n } as any); // accepted friends
      mockCreate.mockResolvedValue({
        id: 22n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });

    it('fails OPEN when the match has no usable created_at', async () => {
      seedWindow({ id: 15n, created_at: null });
      mockCreate.mockResolvedValue({
        id: 23n,
        sender_id: 42n,
        receiver_id: 7n,
        content: 'hi',
        sent_at: new Date(),
        created_at: new Date(),
        is_read: false,
      } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getCoreHandler('post', '/');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: sendBody }, res);

      expect(res.statusCode).toBe(200);
      expect(mockCreate).toHaveBeenCalled();
    });
  });
});

describe('GET /api/messages/:id — thread history (R1 fixture, fix train 2)', () => {
  // WHY: after the F4 train the thread view rendered "No messages yet"
  // after reload. The REST half of that path is pinned here: for EACH
  // participant, the history payload must carry the full thread —
  // encrypted messages in both directions (with their stored flags) and
  // reactions serialized with the reactor's name. Fixture mirrors the
  // QA Duo thread (plaintext one way, ciphertext both ways, a ❤️ on the
  // middle message). Prisma returns newest-first; the handler reverses
  // to chronological.
  const CIPHERTEXT = JSON.stringify({ iv: [5, 138, 164], data: [113, 47, 101] });
  const t = (iso: string) => new Date(iso);
  const rowsDesc = [
    {
      id: 227n, uuid: null, sender_id: 42n, receiver_id: 77n,
      content: CIPHERTEXT, is_encrypted: true, media_url: null, media_type: null,
      media_duration: null, message_type: 'text', is_read: false, is_deleted: false,
      deleted_at: null, sent_at: t('2026-12-23T22:28:43.000Z'), read_at: null,
      created_at: t('2026-12-23T22:28:43.000Z'), message_reactions: [],
    },
    {
      id: 225n, uuid: null, sender_id: 77n, receiver_id: 42n,
      content: CIPHERTEXT, is_encrypted: false, media_url: null, media_type: null,
      media_duration: null, message_type: 'text', is_read: true, is_deleted: false,
      deleted_at: null, sent_at: t('2026-12-23T21:33:00.000Z'), read_at: t('2026-12-23T21:35:00.000Z'),
      created_at: t('2026-12-23T21:33:00.000Z'),
      message_reactions: [
        { emoji: '❤️', user_id: 77n, users: { name: 'QA Duo B' } },
      ],
    },
    {
      id: 224n, uuid: null, sender_id: 42n, receiver_id: 77n,
      content: 'Hi B! This is QA Duo A — validation hello 👋', is_encrypted: false,
      media_url: null, media_type: null, media_duration: null, message_type: 'text',
      is_read: true, is_deleted: false, deleted_at: null,
      sent_at: t('2026-12-23T21:31:00.000Z'), read_at: t('2026-12-23T21:32:00.000Z'),
      created_at: t('2026-12-23T21:31:00.000Z'), message_reactions: [],
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    // Fresh array per call: the handler reverses the result in place.
    mockFindMany.mockImplementation(async () => [...rowsDesc] as any);
    mockUpdateMany.mockResolvedValue({ count: 1 } as any);
    mockProfileFindFirst.mockResolvedValue(null as any);
  });

  it.each([
    ['sender side (42 viewing 77)', 42, '77'],
    ['receiver side (77 viewing 42)', 77, '42'],
  ])('returns the full thread to %s', async (_label, me, partner) => {
    // Core handler only: the harness auth stub hard-seeds user 42, which
    // would make the receiver-side case meaningless. Seed req.user here.
    const handler = getCoreHandler('get', '/:id');
    const res = makeRes();
    await handler({ user: { id: me }, params: { id: partner }, query: {} }, res);

    expect(res.statusCode).toBe(200);
    const msgs = res.body.messages;
    expect(msgs.map((m: any) => m.id)).toEqual([224, 225, 227]);
    // Both directions present with their stored encryption flags.
    expect(msgs[0]).toMatchObject({ sender_id: 42, receiver_id: 77, is_encrypted: false });
    expect(msgs[1]).toMatchObject({ sender_id: 77, receiver_id: 42, is_encrypted: false });
    expect(msgs[2]).toMatchObject({ sender_id: 42, receiver_id: 77, is_encrypted: true });
    // The ❤️ reaction serializes with the reactor's display name.
    expect(msgs[1].reactions).toEqual([
      { emoji: '❤️', user_id: 77, user_name: 'QA Duo B' },
    ]);
    // The query must include reactions — without the include the
    // serializer has nothing to attach and badges silently vanish.
    const findManyArg = mockFindMany.mock.calls[0][0] as any;
    expect(findManyArg.include?.message_reactions).toBeTruthy();
  });
});
