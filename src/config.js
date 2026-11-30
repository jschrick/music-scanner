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
export const STORAGE_PREFIX = 'music-scanner:';

export const SCAN = Object.freeze({
  /** The same QR payload is ignored for this long after it was last handled. */
  duplicateWindowMs: 5_000,
  /** Minimum time between two detection attempts (keeps the tablet cool). */
  frameIntervalMs: 150,
});

export const PLAYBACK = Object.freeze({
  /** Polling of the player state after starting a track, until it reflects the change. */
  pollIntervalMs: 350,
  /** Give up if the scanned track is not playing after this long. */
  startTimeoutMs: 5_000,
  /** Spotify needs a moment after a device transfer before it accepts commands. */
  transferSettleMs: 800,
});

export const RESUME = Object.freeze({
  /** Switch back to the playlist this long before the scanned song ends. */
  leadMs: 1_200,
  /** Upper bound between two checks, so seeks in the Spotify app are noticed in time. */
  maxCheckIntervalMs: 4_000,
  /** Lower bound between two checks. */
  minCheckIntervalMs: 300,
  /** Retry delay after a failed check (e.g. network hiccup). */
  retryDelayMs: 10_000,
  /** Consecutive failed checks after which the resume is abandoned. */
  maxFailures: 3,
});

export const HTTP = Object.freeze({
  /** Retries after a 429 response before giving up. */
  maxRateLimitRetries: 2,
  /** Used when a 429 response carries no readable Retry-After header. */
  defaultRetryAfterSeconds: 2,
  /** Waiting longer than this blocks the game; surface an error instead. */
  maxRetryAfterSeconds: 30,
});
