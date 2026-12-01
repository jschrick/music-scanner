/**
 * Spotify login via the Authorization Code Flow with PKCE.
 *
 * No client secret is involved: the app is a public client. The Client ID is
 * read from the settings store at call time, so it never appears in the code.
 *
 * @module spotify/auth
 */

import { SPOTIFY_ACCOUNTS_URL, SPOTIFY_SCOPES } from '../config.js';
import { AuthRequiredError } from './errors.js';
import { createCodeChallenge, createRandomString } from './pkce.js';

/** @typedef {import('../storage/json-store.js').JsonStore} JsonStore */

/**
 * @typedef {object} TokenSet
 * @property {string} accessToken
 * @property {string} refreshToken
 * @property {number} expiresAt Epoch milliseconds.
 * @property {string} clientId The Client ID the tokens were issued for.
 * @property {string} [scope] Space-separated scopes granted. Missing in sessions of older app versions.
 */

/**
 * @typedef {object} PendingLogin
 * @property {string} verifier PKCE code verifier.
 * @property {string} state Anti-CSRF value echoed back by Spotify.
 * @property {string} clientId
 * @property {string} scope Space-separated scopes requested.
 */

const KEY_TOKENS = 'tokens';
/**
 * Kept in localStorage rather than sessionStorage: on Android, an installed
 * PWA may receive the redirect in a different browsing context than the one
 * that started the login.
 */
const KEY_PENDING = 'pending-login';
/** Refresh slightly before the real expiry to avoid racing it. */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * Derives the redirect URI from the page address. `index.html` is stripped so
 * that `/repo/` and `/repo/index.html` map to the same registered URI.
 *
 * @param {Pick<Location, 'origin' | 'pathname'>} location
 * @returns {string}
 */
export function redirectUriFor(location) {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export class SpotifyAuth {
  #store;
  #getClientId;
  #redirectUri;
  #fetch;
  #now;
  /** @type {Promise<TokenSet> | null} */
  #refreshInFlight = null;

  /**
   * @param {object} deps
   * @param {JsonStore} deps.store
   * @param {() => string | null} deps.getClientId
   * @param {string} deps.redirectUri
   * @param {typeof fetch} [deps.fetch]
   * @param {() => number} [deps.now]
   */
  constructor({ store, getClientId, redirectUri, fetch = globalThis.fetch.bind(globalThis), now = Date.now }) {
    this.#store = store;
    this.#getClientId = getClientId;
    this.#redirectUri = redirectUri;
    this.#fetch = fetch;
    this.#now = now;
  }

  get redirectUri() {
    return this.#redirectUri;
  }

  /**
   * @returns {boolean} Whether tokens exist for the currently configured
   *   Client ID and cover all scopes the app needs. After the app started
   *   needing more scopes, older sessions have to log in once more.
   */
  isLoggedIn() {
    const tokens = this.#readTokens();
    return tokens !== null && tokens.clientId === this.#getClientId() && hasAllScopes(tokens.scope);
  }

  /**
   * Builds the Spotify authorize URL and remembers the PKCE verifier.
   * The caller is responsible for navigating there.
   *
   * @returns {Promise<string>}
   */
  async createLoginUrl() {
    const clientId = this.#requireClientId();
    const verifier = createRandomString(64);
    const state = createRandomString(24);
    /** @type {PendingLogin} */
    const pending = { verifier, state, clientId, scope: SPOTIFY_SCOPES.join(' ') };
    this.#store.set(KEY_PENDING, pending);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope: pending.scope,
      redirect_uri: this.#redirectUri,
      code_challenge_method: 'S256',
      code_challenge: await createCodeChallenge(verifier),
      state,
    });
    return `${SPOTIFY_ACCOUNTS_URL}/authorize?${params}`;
  }

  /**
   * Finishes a login if the given URL is a Spotify redirect.
   *
   * @param {URL} url The current page URL.
   * @returns {Promise<boolean>} `true` if the URL was an auth redirect and was handled.
   * @throws {AuthRequiredError} If Spotify reported an error or the state does not match.
   */
  async handleRedirect(url) {
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    if (!code && !error) return false;

    /** @type {PendingLogin | null} */
    const pending = this.#store.get(KEY_PENDING);
    this.#store.remove(KEY_PENDING);

    if (error) throw new AuthRequiredError(`Spotify authorization failed: ${error}`);
    if (!pending || pending.state !== url.searchParams.get('state')) {
      throw new AuthRequiredError('Login state mismatch; please try again');
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: /** @type {string} */ (code),
      redirect_uri: this.#redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.verifier,
    });
    await this.#requestTokens(body, pending.clientId, { scope: pending.scope });
    return true;
  }

  /**
   * Returns a valid access token, refreshing it transparently when needed.
   *
   * @returns {Promise<string>}
   * @throws {AuthRequiredError} If there is no session or it can no longer be refreshed.
   */
  async getAccessToken() {
    const tokens = this.#readTokens();
    if (!tokens || tokens.clientId !== this.#getClientId()) throw new AuthRequiredError();
    if (tokens.expiresAt - EXPIRY_MARGIN_MS > this.#now()) return tokens.accessToken;
    return (await this.refresh()).accessToken;
  }

  /**
   * Exchanges the refresh token for a new token set. Concurrent callers share
   * one request, because Spotify rotates refresh tokens on every use.
   *
   * @returns {Promise<TokenSet>}
   */
  refresh() {
    this.#refreshInFlight ??= this.#doRefresh().finally(() => {
      this.#refreshInFlight = null;
    });
    return this.#refreshInFlight;
  }

  /** Forgets the session on this device. */
  logout() {
    this.#store.remove(KEY_TOKENS);
    this.#store.remove(KEY_PENDING);
  }

  async #doRefresh() {
    const tokens = this.#readTokens();
    if (!tokens) throw new AuthRequiredError();
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: tokens.clientId,
    });
    return this.#requestTokens(body, tokens.clientId, tokens);
  }

  /**
   * @param {URLSearchParams} body
   * @param {string} clientId
   * @param {{ refreshToken?: string, scope?: string }} previous Kept where Spotify's answer leaves them out
   *   (refresh token not rotated, scope not repeated).
   * @returns {Promise<TokenSet>}
   */
  async #requestTokens(body, clientId, previous) {
    const response = await this.#fetch(`${SPOTIFY_ACCOUNTS_URL}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      // 400 invalid_grant means the refresh token was revoked or already used.
      if (response.status === 400) this.logout();
      throw new AuthRequiredError(`Token request failed with status ${response.status}`);
    }

    const json = await response.json();
    /** @type {TokenSet} */
    const tokens = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? previous.refreshToken,
      expiresAt: this.#now() + json.expires_in * 1000,
      clientId,
      scope: json.scope ?? previous.scope,
    };
    this.#store.set(KEY_TOKENS, tokens);
    return tokens;
  }

  /** @returns {TokenSet | null} */
  #readTokens() {
    return this.#store.get(KEY_TOKENS);
  }

  #requireClientId() {
    const clientId = this.#getClientId();
    if (!clientId) throw new AuthRequiredError('No Spotify Client ID configured');
    return clientId;
  }
}

/** @param {string | undefined} granted */
function hasAllScopes(granted) {
  const scopes = new Set((granted ?? '').split(' '));
  return SPOTIFY_SCOPES.every((scope) => scopes.has(scope));
}
