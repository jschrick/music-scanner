import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NoActiveDeviceError, SpotifyApiError } from '../src/spotify/errors.js';
import { describeError } from '../src/ui/error-messages.js';

describe('describeError', () => {
  it('offers the device picker when no device is active', () => {
    assert.equal(describeError(new NoActiveDeviceError()).action, 'choose-device');
  });

  it('treats fetch failures as network problems', () => {
    assert.equal(describeError(new TypeError('Failed to fetch')).title, 'Keine Verbindung');
  });

  it('does not disguise programming errors as network problems', () => {
    const message = describeError(new TypeError('Illegal invocation'));
    assert.equal(message.title, 'Das hat nicht geklappt');
    assert.equal(message.detail, 'TypeError: Illegal invocation');
  });

  it('includes status, reason and message of unexpected Spotify errors', () => {
    const message = describeError(new SpotifyApiError(502, 'UNKNOWN', 'Bad gateway'));
    assert.equal(message.detail, '502 · UNKNOWN · Bad gateway');
  });
});
