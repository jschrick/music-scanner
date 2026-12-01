/**
 * Minimal HTTP client for the Spotify Web API.
 *
 * Cross-cutting concerns live here so that endpoint wrappers stay one-liners:
 * bearer auth, one transparent token refresh on 401, honouring Retry-After on
 * 429 and mapping Spotify's error bodies to typed errors.
 *
 * @module spotify/api-client
 */

import { HTTP, SPOTIFY_API_URL } from '../config.js';
import { sleep as defaultSleep } from '../core/async.js';
import { NoActiveDeviceError, PremiumRequiredError, RateLimitedError, SpotifyApiError } from './errors.js';

/**
 * @typedef {object} TokenProvider
 * @property {() => Promise<string>} getAccessToken
 * @property {() => Promise<unknown>} refresh
 */

/**
 * @typedef {object} RequestOptions
 * @property {Record<string, string | number | boolean | undefined>} [query]
 * @property {unknown} [body] Serialised as JSON.
 */

export class SpotifyApiClient {
  #auth;
  #fetch;
  #sleep;

  /**
   * @param {object} deps
   * @param {TokenProvider} deps.auth
   * @param {typeof fetch} [deps.fetch]
   * @param {(ms: number) => Promise<void>} [deps.sleep]
   */
  constructor({ auth, fetch = globalThis.fetch.bind(globalThis), sleep = defaultSleep }) {
    this.#auth = auth;
    this.#fetch = fetch;
    this.#sleep = sleep;
  }

  /**
   * Performs a request and returns the parsed JSON body, or `null` for empty responses.
   *
   * @param {'GET' | 'POST' | 'PUT'} method
   * @param {string} path Path below `/v1`, e.g. `/me/player`.
   * @param {RequestOptions} [options]
   * @returns {Promise<any>}
   */
  async request(method, path, { query, body } = {}) {
    const url = buildUrl(path, query);
    let refreshed = false;
    let rateLimitRetries = 0;

    for (;;) {
      const response = await this.#send(method, url, body);

      if (response.status === 401 && !refreshed) {
        refreshed = true;
        await this.#auth.refresh();
        continue;
      }

      if (response.status === 429) {
        const waitSeconds = retryAfterSeconds(response);
        if (rateLimitRetries >= HTTP.maxRateLimitRetries || waitSeconds > HTTP.maxRetryAfterSeconds) {
          throw new RateLimitedError(waitSeconds);
        }
        rateLimitRetries += 1;
        await this.#sleep(waitSeconds * 1000);
        continue;
      }

      const payload = await readJson(response);
      if (!response.ok) throw toApiError(response.status, payload);
      return payload;
    }
  }

  /**
   * @param {string} method
   * @param {string} url
   * @param {unknown} body
   */
  async #send(method, url, body) {
    const token = await this.#auth.getAccessToken();
    /** @type {Record<string, string>} */
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return this.#fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
}

/**
 * @param {string} path
 * @param {RequestOptions['query']} query
 */
function buildUrl(path, query = {}) {
  const url = new URL(SPOTIFY_API_URL + path);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Spotify sends Retry-After in seconds. The header may be hidden by CORS, in
 * which case a conservative default is used.
 *
 * @param {Response} response
 */
function retryAfterSeconds(response) {
  const value = Number.parseInt(response.headers.get('Retry-After') ?? '', 10);
  return Number.isFinite(value) && value >= 0 ? value : HTTP.defaultRetryAfterSeconds;
}

/**
 * Player endpoints answer with 204, an empty 200 or JSON; normalise to JSON or `null`.
 *
 * @param {Response} response
 */
async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * @param {number} status
 * @param {any} payload Spotify error body: `{ error: { status, message, reason? } }`.
 * @returns {SpotifyApiError}
 */
function toApiError(status, payload) {
  const reason = payload?.error?.reason ?? null;
  const message = payload?.error?.message ?? `Spotify request failed with status ${status}`;

  // "Device not found": the device_id sent along is offline. Same remedy as no device at all.
  if (reason === 'NO_ACTIVE_DEVICE' || (status === 404 && /no active device|device not found/i.test(message))) {
    return new NoActiveDeviceError();
  }
  if (reason === 'PREMIUM_REQUIRED') return new PremiumRequiredError();
  return new SpotifyApiError(status, reason, message);
}
