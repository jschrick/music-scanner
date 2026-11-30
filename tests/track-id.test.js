import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseTrackId, toTrackUri } from '../src/core/track-id.js';

const ID = '7qpvLstF3L1UgyEDBV4pjx';

describe('parseTrackId', () => {
  const accepted = {
    'share link with si and utm parameters': `https://open.spotify.com/track/${ID}?si=ComEvQcYTtSPPNt2Ds5fJg&utm_source=copy-link`,
    'localised link': `https://open.spotify.com/intl-de/track/${ID}`,
    'spotify URI': `spotify:track:${ID}`,
    'plain link': `https://open.spotify.com/track/${ID}`,
    'trailing slash': `https://open.spotify.com/track/${ID}/`,
    'region-specific locale': `https://open.spotify.com/intl-pt-br/track/${ID}`,
    'embed link': `https://open.spotify.com/embed/track/${ID}`,
    'bare t parameter': `?t=${ID}`,
    't parameter on another URL': `https://example.com/card?t=${ID}`,
    'surrounding whitespace': `  spotify:track:${ID}\n`,
  };

  for (const [name, payload] of Object.entries(accepted)) {
    it(`accepts ${name}`, () => {
      assert.equal(parseTrackId(payload), ID);
    });
  }

  const rejected = {
    'empty string': '',
    'unrelated text': 'Happy Birthday!',
    'album link': `https://open.spotify.com/album/${ID}`,
    'playlist URI': `spotify:playlist:${ID}`,
    'ID that is too short': 'spotify:track:abc123',
    'ID with invalid characters': 'spotify:track:7qpvLstF3L1UgyEDBV4pj!',
    'track path on a foreign host': `https://evil.example/track/${ID}`,
    'non-http scheme': `javascript:alert(1)//?t=${ID}`,
    'invalid t parameter': '?t=nope',
    'bare ID': ID,
  };

  for (const [name, payload] of Object.entries(rejected)) {
    it(`rejects ${name}`, () => {
      assert.equal(parseTrackId(payload), null);
    });
  }

  it('rejects non-string input', () => {
    assert.equal(parseTrackId(/** @type {any} */ (undefined)), null);
  });
});

describe('toTrackUri', () => {
  it('builds a Spotify track URI', () => {
    assert.equal(toTrackUri(ID), `spotify:track:${ID}`);
  });
});
