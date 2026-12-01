import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findManualQueue, missingFromFront } from '../src/core/queue.js';

const PLAYLIST = ['p1', 'p2', 'p3', 'p4', 'p5'];

/** @param {Partial<Parameters<typeof findManualQueue>[0]>} overrides */
const snapshot = (overrides) => ({
  playlistUris: PLAYLIST,
  currentUri: 'p2',
  queueUris: [],
  shuffle: false,
  repeatContext: false,
  ...overrides,
});

describe('findManualQueue', () => {
  it('takes everything before the next playlist song', () => {
    assert.deepEqual(findManualQueue(snapshot({ queueUris: ['m1', 'm2', 'p3', 'p4'] })), ['m1', 'm2']);
  });

  it('keeps hand-queued songs that are also in the playlist', () => {
    assert.deepEqual(findManualQueue(snapshot({ queueUris: ['p5', 'm1', 'p3', 'p4'] })), ['p5', 'm1']);
  });

  it('returns nothing when the queue starts with the playlist', () => {
    assert.deepEqual(findManualQueue(snapshot({ queueUris: ['p3', 'p4', 'p5'] })), []);
  });

  it('treats a queue without the next playlist song as all manual', () => {
    assert.deepEqual(findManualQueue(snapshot({ queueUris: ['m1', 'm2'] })), ['m1', 'm2']);
  });

  it('wraps around at the end of the playlist when repeating it', () => {
    const result = findManualQueue(snapshot({ currentUri: 'p5', repeatContext: true, queueUris: ['m1', 'p1', 'p2'] }));
    assert.deepEqual(result, ['m1']);
  });

  it('falls back to "not in the playlist" when shuffling', () => {
    const result = findManualQueue(snapshot({ shuffle: true, queueUris: ['m1', 'p4', 'm2', 'p1'] }));
    assert.deepEqual(result, ['m1', 'm2']);
  });

  it('falls back to "not in the playlist" when the current song is not in it', () => {
    const result = findManualQueue(snapshot({ currentUri: 'm0', queueUris: ['m1', 'p3', 'm2'] }));
    assert.deepEqual(result, ['m1', 'm2']);
  });

  it('falls back to "not in the playlist" at the end of a non-repeating playlist', () => {
    const result = findManualQueue(snapshot({ currentUri: 'p5', queueUris: ['m1', 'p1'] }));
    assert.deepEqual(result, ['m1']);
  });
});

describe('missingFromFront', () => {
  it('finds nothing when Spotify kept the queue', () => {
    assert.deepEqual(missingFromFront(['m1', 'm2'], ['m1', 'm2', 'p3']), []);
  });

  it('finds everything when Spotify dropped the queue', () => {
    assert.deepEqual(missingFromFront(['m1', 'm2'], ['p3', 'p4', 'p5']), ['m1', 'm2']);
  });

  it('finds only the dropped songs, in their original order', () => {
    assert.deepEqual(missingFromFront(['m1', 'm2', 'm3'], ['m2', 'p3', 'p4']), ['m1', 'm3']);
  });

  it('counts duplicates', () => {
    assert.deepEqual(missingFromFront(['m1', 'm1'], ['m1', 'p3']), ['m1']);
  });

  it('ignores matches further back than the manual part could reach', () => {
    assert.deepEqual(missingFromFront(['m1'], ['p3', 'm1']), ['m1']);
  });
});
