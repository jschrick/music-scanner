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

/**
 * OAuth scopes: playback control, plus read access to playlists so the
 * interrupted playlist can be told apart from songs guests queued by hand.
 */
export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
];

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

export const ROUND = Object.freeze({
  /** Fade the background music out before a card's song starts. Ignored by devices without volume control. */
  fadeOut: true,
  /** Duration of that fade. Delays the start of the song by about this much. */
  fadeOutMs: 1_000,
  /** Volume steps of the fade. */
  fadeOutSteps: 4,
  /** Re-queue songs guests had queued, if Spotify dropped them during the round. */
  restoreQueue: true,
  /** Spotify needs a moment after resuming the playlist before the queue reflects it. */
  queueSettleMs: 1_000,
  /** Upper bound for reading the playlist (pages of 50 items), to keep the return fast. */
  maxPlaylistItems: 1_000,
  /**
   * Return to the playlist by itself when the card's song ends. Needs the app
   * in the foreground; in the background the song repeats until it is back.
   */
  autoEnd: true,
  /**
   * Spotify's "Crossfade" setting on the playing device, in milliseconds
   * (Settings → Playback; 0 when off). With crossfade, Spotify starts the next
   * song that much before the end; the app has to switch back before that.
   */
  crossfadeMs: 0,
  /** Return this long before the song ends (or the crossfade starts), so it is not heard restarting. */
  endLeadMs: 700,
  /**
   * Spotify's reported position may lag behind. A song counts as started over
   * if its position is at most this much beyond the time since the last check.
   */
  restartToleranceMs: 3_000,
  /** Bounds between two checks of the song's progress. */
  minCheckMs: 300,
  maxCheckMs: 5_000,
  /** Retry delay after a failed check (e.g. network hiccup). */
  checkRetryMs: 5_000,
  /** Consecutive failed checks after which the automatic return is given up. */
  maxCheckFailures: 3,
});

export const HTTP = Object.freeze({
  /** Retries after a 429 response before giving up. */
  maxRateLimitRetries: 2,
  /** Used when a 429 response carries no readable Retry-After header. */
  defaultRetryAfterSeconds: 2,
  /** Waiting longer than this blocks the game; surface an error instead. */
  maxRetryAfterSeconds: 30,
});
