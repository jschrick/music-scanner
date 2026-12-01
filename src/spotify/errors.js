/**
 * Error types for everything that can go wrong while talking to Spotify.
 *
 * The UI maps these classes to user-facing messages; the classes themselves
 * never carry track metadata, so they are safe to log.
 *
 * @module spotify/errors
 */

/** A Web API request failed with a non-2xx status. */
export class SpotifyApiError extends Error {
  /**
   * @param {number} status HTTP status code.
   * @param {string | null} reason Spotify's machine-readable reason, e.g. `NO_ACTIVE_DEVICE`.
   * @param {string} message
   */
  constructor(status, reason, message) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.reason = reason;
  }
}

/** No Spotify Connect device is currently active for this account. */
export class NoActiveDeviceError extends SpotifyApiError {
  constructor() {
    super(404, 'NO_ACTIVE_DEVICE', 'No active Spotify device');
    this.name = 'NoActiveDeviceError';
  }
}

/** Playback control requires Spotify Premium. */
export class PremiumRequiredError extends SpotifyApiError {
  constructor() {
    super(403, 'PREMIUM_REQUIRED', 'Spotify Premium required');
    this.name = 'PremiumRequiredError';
  }
}

/** Spotify asked us to back off for longer than we are willing to wait. */
export class RateLimitedError extends SpotifyApiError {
  /** @param {number} retryAfterSeconds */
  constructor(retryAfterSeconds) {
    super(429, 'RATE_LIMITED', `Rate limited for ${retryAfterSeconds}s`);
    this.name = 'RateLimitedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** There is no usable session; the user has to log in (again). */
export class AuthRequiredError extends Error {
  /** @param {string} [message] */
  constructor(message = 'Spotify login required') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

/** The scanned track could not be brought to play within the allowed skip attempts. */
export class TrackNotReachedError extends Error {
  constructor() {
    super('Scanned track did not start playing');
    this.name = 'TrackNotReachedError';
  }
}

/**
 * @typedef {'RESUMED_FROM_START' | 'QUEUE_NOT_RESTORED' | 'REPEAT_NOT_SET'} RoundWarningCode
 */

/**
 * Something went wrong that did not stop the game, e.g. the playlist had to
 * start from the top. Reported through `RoundService#onError`, never thrown.
 */
export class RoundWarning extends Error {
  /**
   * @param {RoundWarningCode} code
   * @param {unknown} [cause]
   */
  constructor(code, cause) {
    super(`Round warning: ${code}`, { cause });
    this.name = 'RoundWarning';
    this.code = code;
  }
}
