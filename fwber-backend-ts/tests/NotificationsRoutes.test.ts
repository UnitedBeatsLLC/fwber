/**
 * Notifications Routes Tests
 *
 * WHY: Push delivery is critical infrastructure — the Expo push token bridge
 * (shipped 2026-12-06) persists tokens through POST /subscribe, and
 * video_call_incoming rings depend on it. A regression here silently stops
 * mobile push delivery. These tests lock the route contracts.
 *
 * COVERAGE:
 * - GET /: the panel envelope + field mapping (avatar-completion row
 *   visible), DB-error fallback (empty envelope)
 * - GET /count: happy path (counts returned), DB-error fallback (zeros)
 * - GET /unread-count: alias shape ({count, unread_count})
 * - POST /subscribe: 400 (missing endpoint), 200 upsert happy path,
 *   Expo-token shape (content_encoding='expo' marker), 500 (throw)
 * - POST /:id/read: marks a single notification read
 *
 * MOCKS: Prisma + auth middleware mocked (no MySQL needed), matching the
 * EmailRoutes.test.ts / AuthService.test.ts harness pattern.
 */

import { jest } from '@jest/globals';

const mockCount = jest.fn();
const mockUpdateMany = jest.fn();
const mockUpsert = jest.fn();
const mockFindFirst = jest.fn();
const mockFindMany = jest.fn();
const mockUpdate = jest.fn();

const mockPrisma = {
  notifications: {
    count: mockCount,
    updateMany: mockUpdateMany,
    findFirst: mockFindFirst,
    findMany: mockFindMany,
    update: mockUpdate,
  },
  push_subscriptions: {
    upsert: mockUpsert,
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

const { default: notifRouter } = await import('../src/routes/notifications.js');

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
  const stack = (notifRouter as any).stack || [];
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

const listHandler = getHandler('get', '/');
const countHandler = getHandler('get', '/count');
const unreadCountHandler = getHandler('get', '/unread-count');
const subscribeHandler = getHandler('post', '/subscribe');
const markOneReadHandler = getHandler('post', '/:id/read');

describe('Notifications Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/notifications (panel list)', () => {
    // WHY (Phase 0 live-pass defect, Dec 19, 2026): a completed avatar
    // generation wrote its "Your AI avatar is ready" row correctly, but
    // the panel read "No notifications yet" — this route returned a bare
    // array of raw rows while both panel consumers read
    // `data.notifications || []` with {timestamp, read, type} fields.
    // These tests pin the envelope + field mapping the panel renders.
    it('returns the envelope with panel-shaped items and the unread count', async () => {
      const created = new Date('2026-12-19T08:14:00.000Z');
      mockFindMany.mockResolvedValue([
        {
          id: 9n,
          user_id: 42n,
          title: 'Your AI avatar is ready',
          body: 'FWBer Local Studio finished generating your avatar.',
          read_at: null,
          created_at: created,
          updated_at: created,
        },
        {
          id: 8n,
          user_id: 42n,
          title: 'Older, read',
          body: 'Already seen.',
          read_at: created,
          created_at: created,
          updated_at: created,
        },
      ] as any);
      mockCount.mockResolvedValue(1 as any);

      const res = makeRes();
      await listHandler({ user: { id: 42 }, query: {} }, res);

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { user_id: 42n } }),
      );
      expect(Array.isArray(res.body)).toBe(false);
      expect(res.body.unread_count).toBe(1);
      expect(res.body.notifications).toHaveLength(2);
      const [first, second] = res.body.notifications;
      expect(first).toMatchObject({
        id: '9',
        title: 'Your AI avatar is ready',
        body: 'FWBer Local Studio finished generating your avatar.',
        timestamp: created.toISOString(),
        read: false,
        type: 'system', // the table stores no type; the panel default applies
      });
      expect(second.read).toBe(true);
    });

    it('returns the empty envelope (not a bare array) when the DB errors', async () => {
      mockFindMany.mockRejectedValue(new Error('db down') as any);

      const res = makeRes();
      await listHandler({ user: { id: 42 }, query: {} }, res);

      expect(res.body).toEqual({ notifications: [], unread_count: 0 });
    });
  });

  describe('GET /api/notifications/count', () => {
    it('returns total and unread counts', async () => {
      mockCount
        .mockResolvedValueOnce(3 as any) // unread
        .mockResolvedValueOnce(10 as any); // total

      const res = makeRes();
      await countHandler({ user: { id: 42 } }, res);

      expect(res.body).toEqual({ count: 10, unread: 3 });
    });

    it('gracefully returns zeros when the DB errors', async () => {
      // WHY: the unread badge drives real-time UI. A DB blip must not 500
      // the request and leave the badge stuck at a stale number.
      mockCount.mockRejectedValue(new Error('db down') as any);

      const res = makeRes();
      await countHandler({ user: { id: 42 } }, res);

      expect(res.body).toEqual({ count: 0, unread: 0 });
    });
  });

  describe('GET /api/notifications/unread-count', () => {
    it('returns the alias shape with unread_count', async () => {
      mockCount.mockResolvedValue(7 as any);

      const res = makeRes();
      await unreadCountHandler({ user: { id: 42 } }, res);

      expect(res.body).toEqual({ count: 7, unread_count: 7 });
    });
  });

  describe('POST /api/notifications/subscribe', () => {
    it('returns 400 when the endpoint is missing', async () => {
      const res = makeRes();
      await subscribeHandler({ user: { id: 42 }, body: {} }, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/endpoint/i);
    });

    it('upserts a Web Push subscription on the happy path', async () => {
      mockUpsert.mockResolvedValue({} as any);

      const res = makeRes();
      await subscribeHandler(
        {
          user: { id: 42 },
          body: {
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
              keys: { p256dh: 'pub', auth: 'auth' },
              contentEncoding: 'aes128gcm',
            },
          },
        },
        res
      );

      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' },
          update: expect.objectContaining({
            content_encoding: 'aes128gcm',
          }),
        })
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ success: true });
    });

    it('persists Expo push tokens with the expo encoding marker', async () => {
      // WHY: the Expo bridge (NativeExpoPushTokenBridge.tsx) sends the Expo
      // token as the endpoint with contentEncoding='expo'. The backend
      // dispatcher branches on this marker to use the Expo push API vs
      // standard Web Push. Losing the marker breaks mobile push delivery.
      mockUpsert.mockResolvedValue({} as any);

      const res = makeRes();
      await subscribeHandler(
        {
          user: { id: 42 },
          body: {
            subscription: {
              endpoint: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]',
              keys: {},
              contentEncoding: 'expo',
            },
          },
        },
        res
      );

      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { endpoint: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' },
          update: expect.objectContaining({ content_encoding: 'expo' }),
        })
      );
      expect(res.body).toEqual({ success: true });
    });

    it('returns 500 when the upsert throws', async () => {
      mockUpsert.mockRejectedValue(new Error('db down') as any);

      const res = makeRes();
      await subscribeHandler(
        {
          user: { id: 42 },
          body: {
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
              keys: {},
            },
          },
        },
        res
      );

      expect(res.statusCode).toBe(500);
    });
  });

  describe('POST /api/notifications/:id/read', () => {
    it('marks a single notification read via updateMany scoped to the user', async () => {
      // The route uses updateMany({where: {id, user_id}}) — the user_id scoping
      // is the security property: a user cannot mark another user's
      // notification read. Assert both keys are present.
      mockUpdateMany.mockResolvedValue({ count: 1 } as any);

      const res = makeRes();
      await markOneReadHandler({ user: { id: 42 }, params: { id: '7' } }, res);

      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: { id: 7n, user_id: 42n },
        data: { read_at: expect.any(Date) },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ success: true });
    });

    it('still returns success:true on DB error (idempotent read receipt)', async () => {
      // The route swallows errors and returns success — read receipts are
      // best-effort; a transient DB blip must not surface as a user error.
      mockUpdateMany.mockRejectedValue(new Error('db down') as any);

      const res = makeRes();
      await markOneReadHandler({ user: { id: 42 }, params: { id: '7' } }, res);

      expect(res.body).toEqual({ success: true });
    });
  });
});
