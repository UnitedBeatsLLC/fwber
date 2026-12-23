/**
 * Pins for the thread history-load path (R1, validation fix train 2).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as the other lib/__tests__ suites.
 *
 * The defect these pins exist for: after the F4 train (v2.3.156) the REST
 * history endpoint returned the full thread (verified live for QA
 * accounts 334/335: messages in both directions, message 225 carrying
 * B's ❤️ reaction), yet the thread view rendered "No messages yet" after
 * any page reload. The thread renders only the socket singleton store;
 * `useWebSocket().loadConversationHistory` was a no-op stub and
 * RealTimeChat's own REST fetch discarded the payload. These tests pin
 * (a) the REST→store mapping for a fixture thread with encrypted
 * messages in BOTH directions plus a reaction, as loaded by EACH
 * participant, and (b) the wiring contracts that keep the load path
 * connected (a stub or a discarded fetch fails the suite).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { mapHistoryMessage, mergeChatMessages } from '../chat-history.ts'
import type { ChatMessage } from '../types/realtime.ts'

const CIPHERTEXT = JSON.stringify({ iv: [5, 138, 164, 165], data: [113, 47, 101, 200] })

// The QA Duo thread (accounts 334/335), shaped exactly as
// GET /api/messages/:partner returns it. Messages 225–227 were written
// by the socket path before it stored the flag, so their rows carry
// ciphertext content with is_encrypted === false.
const FIXTURE = [
  {
    id: 224,
    sender_id: 334,
    receiver_id: 335,
    content: 'Hi B! This is QA Duo A — validation hello 👋',
    message_type: 'text',
    is_encrypted: false,
    is_deleted: false,
    sent_at: '2026-12-23T21:31:00.000Z',
    created_at: '2026-12-23T21:31:00.000Z',
    read_at: '2026-12-23T21:32:00.000Z',
    reactions: [],
  },
  {
    id: 225,
    sender_id: 335,
    receiver_id: 334,
    content: CIPHERTEXT,
    message_type: 'text',
    is_encrypted: false,
    is_deleted: false,
    sent_at: '2026-12-23T21:33:00.000Z',
    created_at: '2026-12-23T21:33:00.000Z',
    read_at: null,
    reactions: [{ emoji: '❤️', user_id: 335, user_name: 'QA Duo B' }],
  },
  {
    id: 226,
    sender_id: 335,
    receiver_id: 334,
    content: CIPHERTEXT,
    message_type: 'text',
    is_encrypted: false,
    is_deleted: false,
    sent_at: '2026-12-23T21:34:00.000Z',
    created_at: '2026-12-23T21:34:00.000Z',
    read_at: null,
    reactions: [],
  },
  {
    id: 227,
    sender_id: 334,
    receiver_id: 335,
    content: CIPHERTEXT,
    message_type: 'text',
    is_encrypted: true, // REST-sent row: the flag was stored
    is_deleted: false,
    sent_at: '2026-12-23T22:28:43.000Z',
    created_at: '2026-12-23T22:28:43.000Z',
    read_at: null,
    reactions: [],
  },
]

test('history mapping: both directions, string ids, chronological payload intact', () => {
  const mapped = FIXTURE.map(mapHistoryMessage)
  assert.equal(mapped.length, 4)
  assert.deepEqual(
    mapped.map((m) => [m.id, m.from_user_id, m.to_user_id]),
    [
      ['224', '334', '335'],
      ['225', '335', '334'],
      ['226', '335', '334'],
      ['227', '334', '335'],
    ],
  )
  // Plaintext stays plaintext; ciphertext content is preserved verbatim
  // for the render-time decryptor (never pre-decrypted, never dropped).
  assert.equal(mapped[0].content, FIXTURE[0].content)
  assert.equal(mapped[1].content, CIPHERTEXT)
  assert.equal(mapped[0].status, 'read')
  assert.equal(mapped[1].status, 'delivered')
})

test('history mapping: encrypted detection survives a false stored flag (socket-written rows)', () => {
  const mapped = FIXTURE.map(mapHistoryMessage)
  assert.equal(mapped[0].is_encrypted, false)
  // 225/226: flag false, content is an E2EE envelope → must be treated
  // as encrypted or the thread renders raw ciphertext / skips decrypt.
  assert.equal(mapped[1].is_encrypted, true)
  assert.equal(mapped[2].is_encrypted, true)
  // 227: flag stored true.
  assert.equal(mapped[3].is_encrypted, true)
})

test("history mapping: B's ❤️ reaction on message 225 rides along with his name", () => {
  const mapped = FIXTURE.map(mapHistoryMessage)
  const m225 = mapped.find((m) => m.id === '225')!
  assert.deepEqual(m225.reactions, [
    { emoji: '❤️', user_id: '335', user_name: 'QA Duo B' },
  ])
  assert.deepEqual(mapped[0].reactions, [])
})

test('merge: persisted rows refresh stale copies, optimistic temp sends survive, order is chronological', () => {
  const stale225: ChatMessage = {
    id: '225',
    from_user_id: '335',
    to_user_id: '334',
    content: CIPHERTEXT,
    timestamp: '2026-12-23T21:33:00.000Z',
    status: 'delivered',
    reactions: [], // stale: reaction not yet known locally
  }
  const optimistic: ChatMessage = {
    id: 'temp-999',
    from_user_id: '334',
    to_user_id: '335',
    content: CIPHERTEXT,
    timestamp: '2026-12-23T22:30:00.000Z',
    status: 'sending',
  }
  const merged = mergeChatMessages([stale225, optimistic], FIXTURE.map(mapHistoryMessage))
  assert.deepEqual(
    merged.map((m) => m.id),
    ['224', '225', '226', '227', 'temp-999'],
  )
  const refreshed225 = merged.find((m) => m.id === '225')!
  assert.equal(refreshed225.reactions?.length, 1)
  assert.equal(refreshed225.reactions?.[0].emoji, '❤️')
})

// ─── Wiring contracts (source pins, landing-canon pattern) ───

const here = dirname(fileURLToPath(import.meta.url))
const frontendRoot = join(here, '..', '..')
const backendRoot = join(frontendRoot, '..', 'fwber-backend-ts')

test('wiring: useWebSocket exposes the REAL loadConversationHistory, not the stub', () => {
  const src = readFileSync(join(frontendRoot, 'lib', 'hooks', 'use-websocket.ts'), 'utf8')
  assert.ok(
    !src.includes('loadConversationHistory: async () => {}'),
    'loadConversationHistory must not be a no-op stub',
  )
  assert.ok(
    src.includes('loadConversationHistory'),
    'useWebSocket must surface loadConversationHistory from the socket logic',
  )
})

test('wiring: socket logic implements history load through the pinned mappers', () => {
  const src = readFileSync(join(frontendRoot, 'lib', 'hooks', 'use-socket-logic.ts'), 'utf8')
  assert.ok(src.includes('mapHistoryMessage'), 'history rows must go through mapHistoryMessage')
  assert.ok(src.includes('mergeChatMessages'), 'history must merge into the singleton store')
  assert.ok(src.includes('loadConversationHistory'), 'socket logic must implement loadConversationHistory')
})

test('wiring: RealTimeChat actually calls loadConversationHistory for the open thread', () => {
  const src = readFileSync(join(frontendRoot, 'components', 'RealTimeChat.tsx'), 'utf8')
  assert.ok(
    src.includes('loadConversationHistory(recipientId)'),
    'RealTimeChat must invoke loadConversationHistory(recipientId) on thread open',
  )
})

test('wiring: socket send path stores the is_encrypted flag (backend)', () => {
  const src = readFileSync(join(backendRoot, 'src', 'socket.ts'), 'utf8')
  assert.ok(
    src.includes('is_encrypted'),
    'socket.ts send_message must persist is_encrypted so history rows tell the truth',
  )
})
