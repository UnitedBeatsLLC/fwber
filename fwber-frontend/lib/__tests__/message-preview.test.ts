/**
 * F4 (validation fix train 2026-12-23): conversation previews must never
 * render ciphertext. Pins for lib/message-preview.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  previewText,
  looksLikeCiphertext,
  ENCRYPTED_PREVIEW,
  UNSENT_PREVIEW,
} from '../message-preview.ts';

const CIPHERTEXT = JSON.stringify({ iv: [1, 2, 3], data: [9, 8, 7] });

test('an encrypted-flagged message previews as the placeholder, not its content', () => {
  assert.equal(previewText({ content: CIPHERTEXT, is_encrypted: true }), ENCRYPTED_PREVIEW);
  assert.equal(previewText({ content: 'anything', is_encrypted: true }), ENCRYPTED_PREVIEW);
});

test('ciphertext-shaped content is caught even without the flag (legacy rows)', () => {
  assert.equal(looksLikeCiphertext(CIPHERTEXT), true);
  assert.equal(previewText({ content: CIPHERTEXT }), ENCRYPTED_PREVIEW);
  assert.equal(previewText({ content: CIPHERTEXT, is_encrypted: false }), ENCRYPTED_PREVIEW);
});

test('plain text previews verbatim; JSON that is not an envelope stays text', () => {
  assert.equal(previewText({ content: 'see you at 7' }), 'see you at 7');
  assert.equal(previewText({ content: '{"iv": 1}' }), '{"iv": 1}');
  assert.equal(looksLikeCiphertext('{"iv": 1}'), false);
  assert.equal(looksLikeCiphertext('plain'), false);
});

test('deleted and missing messages degrade safely', () => {
  assert.equal(previewText({ content: CIPHERTEXT, is_deleted: true }), UNSENT_PREVIEW);
  assert.equal(previewText(null), '');
  assert.equal(previewText(undefined), '');
  assert.equal(previewText({}), '');
});
