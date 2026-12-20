/**
 * Contract tests for lib/avatar-generation.ts — the Avatar Studio's
 * error-message and provider-selection mappings (Phase 0 live-pass
 * defect fixes, Dec 19, 2026).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/dob-gate-error.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * Defect 1: the generate mutations read `err.response?.data?.message`
 * (the axios shape). The API client throws ApiError — message at
 * `err.message`, body at `err.data`, NO `.response` — so the server's
 * specific creation refusal was always discarded for the generic
 * "Failed to generate avatar".
 *
 * Defect 2: the Studio pre-selected the hardcoded provider 'dalle'
 * regardless of the `available` flags in the /avatar/providers response,
 * so the default first action hit a dead provider on any deployment
 * without OpenAI credentials.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  generationErrorMessage,
  isProviderAvailable,
  resolveProviderSelection,
  type AvatarProviderInfo,
} from '../avatar-generation.ts'

// The exact refusal validateProviderSelection produces for an unavailable
// provider, as served by POST /avatar/generate in a `{ message }` body.
const FAL_UNAVAILABLE =
  'Fal (Flux Pro) is not available right now. Choose another provider or try again later.'

test('defect 1: an ApiError-shaped failure surfaces the server message verbatim', () => {
  // lib/api/client.ts ApiError: message from the body, body at .data, no .response.
  const apiError = { name: 'ApiError', message: FAL_UNAVAILABLE, status: 400, data: { message: FAL_UNAVAILABLE } }
  assert.equal(generationErrorMessage(apiError, 'Failed to generate avatar'), FAL_UNAVAILABLE)
})

test('defect 1: the body at err.data wins even when err.message is generic', () => {
  const err = { message: 'Request failed with status 400', data: { message: FAL_UNAVAILABLE } }
  assert.equal(generationErrorMessage(err, 'Failed to generate avatar'), FAL_UNAVAILABLE)
})

test('defect 1: an axios-shaped failure still surfaces its body message', () => {
  const err = { response: { data: { message: FAL_UNAVAILABLE } } }
  assert.equal(generationErrorMessage(err, 'Failed to generate avatar'), FAL_UNAVAILABLE)
})

test('defect 1: a plain Error message is used rather than the generic fallback', () => {
  assert.equal(
    generationErrorMessage(new Error('Consent is incomplete. Still needed: …'), 'Failed to generate avatar'),
    'Consent is incomplete. Still needed: …',
  )
})

test('defect 1: the generic fallback remains ONLY when no message arrives', () => {
  assert.equal(generationErrorMessage(undefined, 'Failed to generate avatar'), 'Failed to generate avatar')
  assert.equal(generationErrorMessage(null, 'Failed to generate avatar'), 'Failed to generate avatar')
  assert.equal(generationErrorMessage({}, 'Failed to generate avatar'), 'Failed to generate avatar')
  assert.equal(
    generationErrorMessage({ message: '   ', data: {} }, 'Failed to generate avatar'),
    'Failed to generate avatar',
    'a blank message is not a message',
  )
})

// The production /avatar/providers shape from the Dec 19 live pass: every
// cloud provider unavailable (no credentials), the local studio available.
const PROD_PROVIDERS: Record<string, AvatarProviderInfo> = {
  fal: { model: 'fal-ai/flux-pro', label: 'Fal (Flux Pro)', available: false },
  replicate: { model: 'black-forest-labs/flux-schnell', label: 'Replicate (Flux Schnell)', available: false },
  dalle: { model: 'dall-e-3', label: 'OpenAI (DALL-E 3)', available: false },
  local_studio: { model: 'fwber-studio-svg-v2', label: 'FWBer Local Studio', available: true },
}

test('defect 2: the dead default (dalle, unavailable) resolves to the first available provider', () => {
  assert.equal(resolveProviderSelection(PROD_PROVIDERS, 'dalle'), 'local_studio')
})

test('defect 2: no prior selection also resolves to the first available provider', () => {
  assert.equal(resolveProviderSelection(PROD_PROVIDERS), 'local_studio')
  assert.equal(resolveProviderSelection(PROD_PROVIDERS, ''), 'local_studio')
  assert.equal(resolveProviderSelection(PROD_PROVIDERS, null), 'local_studio')
})

test('defect 2: an available current selection is kept (no silent switch)', () => {
  const providers: Record<string, AvatarProviderInfo> = {
    fal: { available: true },
    dalle: { available: true },
    local_studio: { available: true },
  }
  assert.equal(resolveProviderSelection(providers, 'dalle'), 'dalle')
  assert.equal(resolveProviderSelection(providers, 'fal'), 'fal')
})

test('defect 2: first-available follows response order', () => {
  const providers: Record<string, AvatarProviderInfo> = {
    fal: { available: true },
    replicate: { available: true },
    dalle: { available: false },
  }
  assert.equal(resolveProviderSelection(providers, 'dalle'), 'fal')
})

test('defect 2: nothing available resolves to null — nothing honest to pre-select', () => {
  const providers: Record<string, AvatarProviderInfo> = {
    fal: { available: false },
    dalle: { available: false },
  }
  assert.equal(resolveProviderSelection(providers, 'dalle'), null)
  assert.equal(resolveProviderSelection({}, 'dalle'), null)
})

test('defect 2: availability is read from the flag, strictly', () => {
  assert.equal(isProviderAvailable(PROD_PROVIDERS, 'local_studio'), true)
  assert.equal(isProviderAvailable(PROD_PROVIDERS, 'dalle'), false)
  assert.equal(isProviderAvailable(PROD_PROVIDERS, 'midjourney'), false)
  assert.equal(isProviderAvailable(PROD_PROVIDERS, ''), false)
  assert.equal(isProviderAvailable(PROD_PROVIDERS, null), false)
  assert.equal(isProviderAvailable({ x: {} }, 'x'), false, 'a missing flag is not availability')
})
