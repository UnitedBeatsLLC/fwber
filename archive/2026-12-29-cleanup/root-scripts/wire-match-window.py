import sys

MATCH_WINDOW_MS = 24 * 60 * 60 * 1000

# ---------- matches.ts: annotate /established with the first-move window ----------
p1 = r'C:\Users\hyper\workspace\fwber\fwber-backend-ts\src\routes\matches.ts'
b1 = open(p1, 'rb').read()
E1 = '\r\n' if b'\r\n' in b1 else '\n'
t1 = b1.decode('utf-8')

def must_replace(text, old, new, label):
    n = text.count(old)
    if n != 1:
        print('FAIL', label, 'count=', n)
        sys.exit(1)
    return text.replace(old, new, 1)

# helper, inserted just above GET /established
helper = E1.join([
    '/**',
    ' * First-move window (parity spec rows 52-53): a fresh match has 24h to',
    ' * produce its first message or it lapses. Mirrors',
    " * fwber-frontend/lib/match-window.ts — keep the rule identical.",
    ' *',
    ' * Friend chats have no first-move window. A thread with any message is open.',
    ' * A missing/unparseable created_at fails OPEN — never expire on missing data.',
    ' *',
    ' * "Extend match" is deliberately not modelled here: without a real extend',
    ' * endpoint an Extend affordance would be a lie, and paid extends are T3 billing.',
    ' */',
    "const MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;",
    '',
    'function firstMoveWindow(entry: { relationship_type?: string; created_at?: string | null; last_message?: unknown }) {',
    "  const closed = { expires_at: null, is_expired: false, first_move_window_ms: null };",
    "  if (entry.relationship_type !== 'match') return closed;",
    '  if (entry.last_message) return closed;',
    '  const createdMs = entry.created_at ? Date.parse(entry.created_at) : NaN;',
    '  if (!Number.isFinite(createdMs)) return closed;',
    '  const expiresAt = createdMs + MATCH_WINDOW_MS;',
    '  const msRemaining = expiresAt - Date.now();',
    '  return {',
    '    expires_at: new Date(expiresAt).toISOString(),',
    '    is_expired: msRemaining <= 0,',
    '    first_move_window_ms: Math.max(0, msRemaining),',
    '  };',
    '}',
    '',
])
t1 = must_replace(
    t1,
    "/**" + E1 + " * GET /api/matches/established",
    helper + "/**" + E1 + " * GET /api/matches/established",
    'firstMoveWindow helper insert',
)

t1 = must_replace(
    t1,
    '    const data = entries' + E1
    + '      .map(([, entry]) => entry)' + E1
    + '      .sort((a, b) => {',
    '    const data = entries' + E1
    + '      .map(([, entry]) => ({ ...entry, ...firstMoveWindow(entry) }))' + E1
    + '      .sort((a, b) => {',
    'data assembly annotate',
)
open(p1, 'wb').write(t1.encode('utf-8'))
print('OK matches.ts /established window fields')

# ---------- messages.ts: reject send into an expired first-move window ----------
p2 = r'C:\Users\hyper\workspace\fwber\fwber-backend-ts\src\routes\messages.ts'
b2 = open(p2, 'rb').read()
E2 = '\r\n' if b'\r\n' in b2 else '\n'
t2 = b2.decode('utf-8')

gate_anchor = E2.join([
    '    // Opening-move gate (parity',
])
# find the exact opening-move comment start; the file has mojibake in that
# comment so anchor on the stable code line that follows the block check.
block_end = E2.join([
    '    if (await isBlockedBetween(userId, receiverBigId)) {',
    '      res.status(403).json({',
    "        error: 'Cannot message a blocked user',",
    "        message: 'Cannot message this user',",
    '      });',
    '      return;',
    '    }',
])
expiry_block = E2.join([
    '',
    '    // First-move window (parity spec rows 52-53): a match with no first',
    '    // message lapses after 24h. Friend chats are exempt, and any prior',
    '    // message (including a tombstone) opens the thread forever. Only the',
    '    // late path pays the extra lookups.',
    '    const windowMatch = await prisma.matches.findFirst({',
    '      where: {',
    '        OR: [',
    '          { user1_id: userId, user2_id: receiverBigId },',
    '          { user1_id: receiverBigId, user2_id: userId },',
    '        ],',
    '        is_active: true,',
    '      },',
    '      select: { id: true, created_at: true },',
    '    });',
    '    if (windowMatch?.created_at) {',
    '      const expiresAt = new Date(windowMatch.created_at).getTime() + 24 * 60 * 60 * 1000;',
    '      if (Date.now() > expiresAt) {',
    '        const priorMessage = await prisma.messages.findFirst({',
    '          where: {',
    '            OR: [',
    '              { sender_id: userId, receiver_id: receiverBigId },',
    '              { sender_id: receiverBigId, receiver_id: userId },',
    '            ],',
    '          },',
    '          select: { id: true },',
    '        });',
    '        const friendship = await prisma.friends.findFirst({',
    '          where: {',
    '            OR: [',
    '              { user_id: userId, friend_id: receiverBigId },',
    '              { user_id: receiverBigId, friend_id: userId },',
    '            ],',
    '          },',
    '          select: { id: true },',
    '        });',
    '        if (!priorMessage && !friendship) {',
    '          res.status(403).json({',
    "            error: 'Match expired',",
    "            message: 'This match expired before anyone made the first move.',",
    "            code: 'match_expired',",
    '          });',
    '          return;',
    '        }',
    '      }',
    '    }',
])
t2 = must_replace(t2, block_end, block_end + expiry_block, 'expiry block after block-check')
open(p2, 'wb').write(t2.encode('utf-8'))
print('OK messages.ts match_expired gate')
