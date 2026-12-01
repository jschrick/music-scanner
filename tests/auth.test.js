import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { SPOTIFY_SCOPES } from '../src/config.js';
import { SpotifyAuth, redirectUriFor } from '../src/spotify/auth.js';
import { AuthRequiredError } from '../src/spotify/errors.js';
import { JsonStore } from '../src/storage/json-store.js';
import { MemoryStorage, createFakeClock, jsonResponse } from './helpers.js';

const CLIENT_ID = '0123456789abcdef0123456789abcdef';
const REDIRECT_URI = 'https://example.github.io/music-scanner/';

describe('redirectUriFor', () => {
  it('uses origin and path', () => {
    assert.equal(redirectUriFor({ origin: 'https://a.github.io', pathname: '/repo/' }), 'https://a.github.io/repo/');
  });

  it('strips index.html', () => {
    assert.equal(redirectUriFor({ origin: 'https://a.github.io', pathname: '/repo/index.html' }), 'https://a.github.io/repo/');
  });
});

describe('SpotifyAuth', () => {
  /** @type {JsonStore} */
  let store;
  /** @type {ReturnType<typeof createFakeClock>} */
  let clock;
  /** @type {string | null} */
  let clientId;
  /** @type {{ url: string, body: URLSearchParams }[]} */
  let tokenRequests;
  /** @type {Response[]} */
  let tokenResponses;
  /** @type {SpotifyAuth} */
  let auth;

  beforeEach(() => {
    store = new JsonStore(new MemoryStorage());
    clock = createFakeClock();
    clientId = CLIENT_ID;
    tokenRequests = [];
    tokenResponses = [];
    auth = new SpotifyAuth({
      store,
      getClientId: () => clientId,
      redirectUri: REDIRECT_URI,
      now: clock.now,
      fetch: async (url, init = {}) => {
        tokenRequests.push({ url: String(url), body: new URLSearchParams(String(init.body)) });
        const response = tokenResponses.shift();
        if (!response) throw new Error('Unexpected token request');
        return response;
      },
    });
  });

  /** Runs the full login dance and returns the authorize URL used. */
  async function login() {
    const authorizeUrl = new URL(await auth.createLoginUrl());
    tokenResponses.push(
      jsonResponse(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }),
    );
    const state = authorizeUrl.searchParams.get('state');
    await auth.handleRedirect(new URL(`${REDIRECT_URI}?code=the-code&state=${state}`));
    return authorizeUrl;
  }

  it('builds an authorize URL with PKCE and the configured Client ID', async () => {
    const url = new URL(await auth.createLoginUrl());

    assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
    assert.equal(url.searchParams.get('client_id'), CLIENT_ID);
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('scope'), SPOTIFY_SCOPES.join(' '));
    assert.ok(url.searchParams.get('code_challenge'));
    assert.ok(url.searchParams.get('state'));
  });

  it('refuses to log in without a Client ID', async () => {
    clientId = null;
    await assert.rejects(auth.createLoginUrl(), AuthRequiredError);
  });

  it('ignores URLs that are not auth redirects', async () => {
    assert.equal(await auth.handleRedirect(new URL(REDIRECT_URI)), false);
  });

  it('exchanges the code with the PKCE verifier', async () => {
    await login();

    const { body } = tokenRequests[0];
    assert.equal(body.get('grant_type'), 'authorization_code');
    assert.equal(body.get('code'), 'the-code');
    assert.equal(body.get('client_id'), CLIENT_ID);
    assert.equal(body.get('redirect_uri'), REDIRECT_URI);
    assert.ok(body.get('code_verifier'));
    assert.equal(body.has('client_secret'), false);
    assert.equal(auth.isLoggedIn(), true);
    assert.equal(await auth.getAccessToken(), 'access-1');
  });

  it('rejects a redirect with a mismatching state', async () => {
    await auth.createLoginUrl();
    await assert.rejects(
      auth.handleRedirect(new URL(`${REDIRECT_URI}?code=x&state=forged`)),
      AuthRequiredError,
    );
    assert.equal(tokenRequests.length, 0);
  });

  it('surfaces errors reported by Spotify', async () => {
    await auth.createLoginUrl();
    await assert.rejects(auth.handleRedirect(new URL(`${REDIRECT_URI}?error=access_denied`)), AuthRequiredError);
  });

  it('refreshes an expired token and stores the rotated refresh token', async () => {
    await login();
    clock.advance(3600 * 1000);
    tokenResponses.push(jsonResponse(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }));

    assert.equal(await auth.getAccessToken(), 'access-2');
    assert.equal(tokenRequests[1].body.get('grant_type'), 'refresh_token');
    assert.equal(tokenRequests[1].body.get('refresh_token'), 'refresh-1');
  });

  it('keeps the previous refresh token if Spotify does not rotate it', async () => {
    await login();
    tokenResponses.push(jsonResponse(200, { access_token: 'access-2', expires_in: 3600 }));
    await auth.refresh();
    tokenResponses.push(jsonResponse(200, { access_token: 'access-3', expires_in: 3600 }));
    await auth.refresh();

    assert.equal(tokenRequests[2].body.get('refresh_token'), 'refresh-1');
  });

  it('shares one refresh between concurrent callers', async () => {
    await login();
    tokenResponses.push(jsonResponse(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }));

    await Promise.all([auth.refresh(), auth.refresh(), auth.refresh()]);

    assert.equal(tokenRequests.length, 2);
  });

  it('logs out when the refresh token was revoked', async () => {
    await login();
    tokenResponses.push(jsonResponse(400, { error: 'invalid_grant' }));

    await assert.rejects(auth.refresh(), AuthRequiredError);
    assert.equal(auth.isLoggedIn(), false);
  });

  it('treats tokens of another Client ID as logged out', async () => {
    await login();
    clientId = 'ffffffffffffffffffffffffffffffff';

    assert.equal(auth.isLoggedIn(), false);
    await assert.rejects(auth.getAccessToken(), AuthRequiredError);
  });

  it('asks sessions without the playlist scopes to log in again', async () => {
    await login();
    const tokens = /** @type {any} */ (store.get('tokens'));
    store.set('tokens', { ...tokens, scope: 'user-modify-playback-state user-read-playback-state' });

    assert.equal(auth.isLoggedIn(), false);
  });

  it('keeps the granted scopes across refreshes', async () => {
    await login();
    tokenResponses.push(jsonResponse(200, { access_token: 'access-2', expires_in: 3600 }));
    await auth.refresh();

    assert.equal(auth.isLoggedIn(), true);
  });
});
