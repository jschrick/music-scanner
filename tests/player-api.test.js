import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PlayerApi } from '../src/spotify/player-api.js';

/** Records requests and answers them from a queue of canned bodies. */
function fakeClient(/** @type {unknown[]} */ ...responses) {
  /** @type {{ method: string, path: string, query?: any, body?: any }[]} */
  const requests = [];
  return {
    requests,
    client: /** @type {any} */ ({
      /** @param {string} method @param {string} path @param {{ query?: any, body?: any }} [options] */
      async request(method, path, options = {}) {
        requests.push({ method, path, ...options });
        return responses.shift() ?? null;
      },
    }),
  };
}

describe('PlayerApi', () => {
  it('reads playlist items from /items, page by page, accepting both item shapes', async () => {
    const page1 = { items: Array.from({ length: 50 }, (_, i) => ({ item: { uri: `spotify:track:${i}` } })), next: 'x' };
    const page2 = { items: [{ track: { uri: 'spotify:track:old-shape' } }, { item: null }], next: null };
    const { client, requests } = fakeClient(page1, page2);

    const uris = await new PlayerApi(client).getPlaylistItemUris('abc', 1_000);

    assert.equal(uris.length, 51);
    assert.equal(uris[50], 'spotify:track:old-shape');
    assert.deepEqual(
      requests.map((r) => [r.path, r.query.offset]),
      [
        ['/playlists/abc/items', 0],
        ['/playlists/abc/items', 50],
      ],
    );
  });

  it('sends the device ID with play commands', async () => {
    const { client, requests } = fakeClient();
    const api = new PlayerApi(client);

    await api.playTrack('spotify:track:a', 'dev');
    await api.playContext('spotify:playlist:p', { itemUri: 'spotify:track:b', positionMs: 1234.4, deviceId: 'dev' });
    await api.playContext('spotify:playlist:p', { deviceId: 'dev' });

    assert.deepEqual(
      requests.map((r) => [r.query.device_id, r.body]),
      [
        ['dev', { uris: ['spotify:track:a'] }],
        ['dev', { context_uri: 'spotify:playlist:p', offset: { uri: 'spotify:track:b' }, position_ms: 1234 }],
        ['dev', { context_uri: 'spotify:playlist:p', offset: { position: 0 } }],
      ],
    );
  });

  it('maps the playback state including repeat, shuffle and device volume', async () => {
    const { client } = fakeClient({
      is_playing: true,
      progress_ms: 5,
      repeat_state: 'context',
      shuffle_state: true,
      context: { uri: 'spotify:playlist:p' },
      device: { id: 'dev', name: 'Box', volume_percent: 40, supports_volume: true },
      item: { type: 'track', id: 'a', uri: 'spotify:track:a', duration_ms: 9, linked_from: { uri: 'spotify:track:b' } },
    });

    const state = await new PlayerApi(client).getPlayback();

    assert.equal(state?.repeatState, 'context');
    assert.equal(state?.shuffle, true);
    assert.equal(state?.linkedFromUri, 'spotify:track:b');
    assert.deepEqual(state?.device, { id: 'dev', name: 'Box', volumePercent: 40, supportsVolume: true });
  });
});
