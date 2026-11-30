import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SpotifyApiClient } from '../src/spotify/api-client.js';
import {
  NoActiveDeviceError,
  PremiumRequiredError,
  RateLimitedError,
  SpotifyApiError,
} from '../src/spotify/errors.js';
import { jsonResponse } from './helpers.js';

/**
 * @param {Response[]} responses Returned in order, one per request.
 */
function setup(responses) {
  /** @type {{ url: string, init: RequestInit }[]} */
  const requests = [];
  /** @type {number[]} */
  const sleeps = [];
  let refreshes = 0;
  let token = 'token-1';

  const client = new SpotifyApiClient({
    auth: {
      getAccessToken: async () => token,
      refresh: async () => {
        refreshes += 1;
        token = `token-${refreshes + 1}`;
      },
    },
    fetch: async (url, init = {}) => {
      requests.push({ url: String(url), init });
      const next = responses.shift();
      if (!next) throw new Error('Unexpected request');
      return next;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { client, requests, sleeps, refreshes: () => refreshes };
}

describe('SpotifyApiClient', () => {
  it('sends bearer auth and query parameters, skipping undefined ones', async () => {
    const { client, requests } = setup([jsonResponse(204)]);

    await client.request('POST', '/me/player/queue', { query: { uri: 'spotify:track:x', device_id: undefined } });

    assert.equal(requests[0].url, 'https://api.spotify.com/v1/me/player/queue?uri=spotify%3Atrack%3Ax');
    assert.deepEqual(requests[0].init.headers, { Authorization: 'Bearer token-1' });
  });

  it('serialises JSON bodies', async () => {
    const { client, requests } = setup([jsonResponse(204)]);

    await client.request('PUT', '/me/player', { body: { device_ids: ['d'], play: true } });

    assert.equal(requests[0].init.body, '{"device_ids":["d"],"play":true}');
  });

  it('returns parsed JSON and null for empty bodies', async () => {
    const { client } = setup([jsonResponse(200, { ok: 1 }), jsonResponse(204), new Response('', { status: 200 })]);

    assert.deepEqual(await client.request('GET', '/a'), { ok: 1 });
    assert.equal(await client.request('GET', '/b'), null);
    assert.equal(await client.request('GET', '/c'), null);
  });

  it('refreshes the token once on 401 and retries', async () => {
    const { client, requests, refreshes } = setup([jsonResponse(401), jsonResponse(200, { ok: 1 })]);

    assert.deepEqual(await client.request('GET', '/me/player'), { ok: 1 });
    assert.equal(refreshes(), 1);
    assert.deepEqual(requests[1].init.headers, { Authorization: 'Bearer token-2' });
  });

  it('does not loop on repeated 401', async () => {
    const { client } = setup([jsonResponse(401), jsonResponse(401)]);

    await assert.rejects(client.request('GET', '/me/player'), SpotifyApiError);
  });

  it('waits for Retry-After on 429 and retries', async () => {
    const { client, sleeps } = setup([jsonResponse(429, undefined, { 'Retry-After': '3' }), jsonResponse(204)]);

    await client.request('POST', '/me/player/next');

    assert.deepEqual(sleeps, [3_000]);
  });

  it('gives up when Retry-After is unreasonably long', async () => {
    const { client, sleeps } = setup([jsonResponse(429, undefined, { 'Retry-After': '3600' })]);

    await assert.rejects(client.request('POST', '/me/player/next'), RateLimitedError);
    assert.deepEqual(sleeps, []);
  });

  it('gives up after the maximum number of 429 retries', async () => {
    const { client } = setup([jsonResponse(429), jsonResponse(429), jsonResponse(429)]);

    await assert.rejects(client.request('POST', '/me/player/next'), RateLimitedError);
  });

  it('maps NO_ACTIVE_DEVICE', async () => {
    const { client } = setup([
      jsonResponse(404, { error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } }),
    ]);

    await assert.rejects(client.request('POST', '/me/player/queue'), NoActiveDeviceError);
  });

  it('maps a 404 "no active device" message without reason', async () => {
    const { client } = setup([jsonResponse(404, { error: { status: 404, message: 'No active device found' } })]);

    await assert.rejects(client.request('POST', '/me/player/queue'), NoActiveDeviceError);
  });

  it('maps PREMIUM_REQUIRED', async () => {
    const { client } = setup([
      jsonResponse(403, { error: { status: 403, message: 'Player command failed: Premium required', reason: 'PREMIUM_REQUIRED' } }),
    ]);

    await assert.rejects(client.request('POST', '/me/player/next'), PremiumRequiredError);
  });

  it('keeps status and reason for other errors', async () => {
    const { client } = setup([jsonResponse(403, { error: { status: 403, message: 'Forbidden' } })]);

    await assert.rejects(client.request('GET', '/me/player'), (error) => {
      assert.ok(error instanceof SpotifyApiError);
      assert.equal(error.status, 403);
      assert.equal(error.reason, null);
      return true;
    });
  });
});
