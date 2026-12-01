import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CardError } from '../src/core/card.js';
import { NoActiveDeviceError, RoundWarning, SpotifyApiError } from '../src/spotify/errors.js';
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

  it('tells unknown game cards apart from foreign QR codes', () => {
    assert.equal(describeError(new CardError('unknown-card', 'de/1')).title, 'Karte unbekannt');
    assert.equal(describeError(new CardError('invalid')).title, 'Kein Spotify-Song');
  });

  it('has a message for every round warning', () => {
    for (const code of /** @type {const} */ (['RESUMED_FROM_START', 'QUEUE_NOT_RESTORED', 'REPEAT_NOT_SET'])) {
      assert.ok(describeError(new RoundWarning(code)).text, code);
    }
  });
});
