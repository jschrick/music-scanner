import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CardError, gameCardId, parseCard } from '../src/core/card.js';

const ID = '4uLU6hMCjMI75M1A2tKUQC';
const URI = `spotify:track:${ID}`;

describe('parseCard', () => {
  it('accepts Spotify URIs', () => {
    assert.deepEqual(parseCard(URI), { uri: URI });
  });

  it('accepts open.spotify.com links with locale segment and query', () => {
    assert.deepEqual(parseCard(`https://open.spotify.com/intl-de/track/${ID}?si=abc`), { uri: URI });
  });

  it('resolves game cards through the mapping', () => {
    const mapping = { 'de/00118': { uri: URI } };
    assert.deepEqual(parseCard('http://www.hitstergame.com/de/00118', mapping), { uri: URI });
  });

  it('reports game cards missing from the mapping with their ID', () => {
    assert.throws(
      () => parseCard('https://hitstergame.com/de-aaaa0012/00001'),
      (error) => error instanceof CardError && error.reason === 'unknown-card' && error.cardId === 'de-aaaa0012/00001',
    );
  });

  it('rejects mapping entries without a valid track URI', () => {
    assert.throws(
      () => parseCard('http://www.hitstergame.com/de/00118', { 'de/00118': { uri: 'spotify:album:x' } }),
      (error) => error instanceof CardError && error.reason === 'unknown-card',
    );
  });

  it('does not treat inherited object keys as cards', () => {
    assert.throws(() => parseCard('http://www.hitstergame.com/constructor'), CardError);
  });

  it('rejects anything else as invalid', () => {
    for (const payload of ['hello', 'https://example.com/track/1', '', 'spotify:album:4uLU6hMCjMI75M1A2tKUQC']) {
      assert.throws(
        () => parseCard(payload),
        (error) => error instanceof CardError && error.reason === 'invalid',
        payload,
      );
    }
  });
});

describe('gameCardId', () => {
  it('normalises the path', () => {
    assert.equal(gameCardId('HTTP://WWW.HITSTERGAME.COM/DE/00118/'), 'de/00118');
  });

  it('ignores other hosts', () => {
    assert.equal(gameCardId('https://nothitstergame.com/de/1'), null);
  });
});
