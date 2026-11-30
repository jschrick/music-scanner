/**
 * Static application configuration.
 *
 * Deliberately contains no credentials: the Spotify Client ID is entered on
 * the device in the settings screen and only ever lives in localStorage.
 *
 * @module config
 */

export const SPOTIFY_ACCOUNTS_URL = 'https://accounts.spotify.com';
export const SPOTIFY_API_URL = 'https://api.spotify.com/v1';

/** OAuth scopes required to control playback. Nothing that can read the library. */
export const SPOTIFY_SCOPES = ['user-modify-playback-state', 'user-read-playback-state'];

/** Namespace for every localStorage key written by this app. */
export const STORAGE_PREFIX = 'hitster-scanner:';

export const SCAN = Object.freeze({
  /** The same QR payload is ignored for this long after it was last handled. */
  duplicateWindowMs: 5_000,
  /** Time the "now playing" confirmation stays visible before scanning resumes. */
  cooldownMs: 2_000,
  /** Minimum time between two detection attempts (keeps the tablet cool). */
  frameIntervalMs: 150,
});

export const PLAYBACK = Object.freeze({
  /** How often "next" may be sent until the scanned track is actually playing. */
  maxSkipAttempts: 3,
  /** Polling of the player state after a skip, until it reflects the change. */
  pollIntervalMs: 350,
  pollTimeoutMs: 3_000,
  /** Spotify needs a moment after a device transfer before it accepts commands. */
  transferSettleMs: 800,
});

export const HTTP = Object.freeze({
  /** Retries after a 429 response before giving up. */
  maxRateLimitRetries: 2,
  /** Used when a 429 response carries no readable Retry-After header. */
  defaultRetryAfterSeconds: 2,
  /** Waiting longer than this blocks the game; surface an error instead. */
  maxRetryAfterSeconds: 30,
});
