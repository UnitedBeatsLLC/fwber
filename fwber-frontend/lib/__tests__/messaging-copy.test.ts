import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGING_COPY, composerPlaceholder, openingMoveState } from '../messaging-copy.ts';

test('spec literals match COMPETITIVE_ELEMENT_AUDIT §7.6', () => {
  assert.equal(MESSAGING_COPY.sayHi, 'Say hi...');
  assert.equal(MESSAGING_COPY.sendMessage, 'Send a message...');
  assert.equal(MESSAGING_COPY.seen, 'Seen');
  assert.equal(MESSAGING_COPY.unsent, 'Message unsent');
});

test('composerPlaceholder: Say hi when empty, Send a message once the thread has messages', () => {
  assert.equal(composerPlaceholder({ hasMessages: false }), 'Say hi...');
  assert.equal(composerPlaceholder({ hasMessages: true }), 'Send a message...');
});

test('composerPlaceholder: encrypted variant is the advanced override', () => {
  assert.equal(
    composerPlaceholder({ hasMessages: true, encrypted: true }),
    'Type an encrypted message...',
  );
});

test('opening-move copy literals match COMPETITIVE_ELEMENT_AUDIT row 52', () => {
  assert.equal(MESSAGING_COPY.makeTheFirstMove, 'Make the first move');
  assert.equal(MESSAGING_COPY.sheMessagesFirst, 'She makes the first move');
});

test('openingMoveState: thread with messages is always open', () => {
  assert.equal(
    openingMoveState({ myGender: 'male', theirGender: 'female', hasMessages: true }),
    'open',
  );
});

test('openingMoveState: heterosexual new match gates the man, prompts the woman', () => {
  assert.equal(
    openingMoveState({ myGender: 'male', theirGender: 'female', hasMessages: false }),
    'waiting-for-her',
  );
  assert.equal(
    openingMoveState({ myGender: 'female', theirGender: 'male', hasMessages: false }),
    'make-the-first-move',
  );
});

test('openingMoveState: same-gender and non-binary pairs open freely', () => {
  assert.equal(
    openingMoveState({ myGender: 'female', theirGender: 'female', hasMessages: false }),
    'open',
  );
  assert.equal(
    openingMoveState({ myGender: 'male', theirGender: 'male', hasMessages: false }),
    'open',
  );
  assert.equal(
    openingMoveState({ myGender: 'non-binary', theirGender: 'male', hasMessages: false }),
    'open',
  );
  assert.equal(
    openingMoveState({ myGender: 'male', theirGender: 'non-binary', hasMessages: false }),
    'open',
  );
});

test('openingMoveState: unknown gender fails open (never blocks on missing data)', () => {
  assert.equal(
    openingMoveState({ myGender: null, theirGender: 'female', hasMessages: false }),
    'open',
  );
  assert.equal(
    openingMoveState({ myGender: 'male', theirGender: null, hasMessages: false }),
    'open',
  );
});

test('openingMoveState: superiorMode (noRejectionModel narrative) drops the gate', () => {
  assert.equal(
    openingMoveState({
      myGender: 'male',
      theirGender: 'female',
      hasMessages: false,
      superiorMode: true,
    }),
    'open',
  );
});
