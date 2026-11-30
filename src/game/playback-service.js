/**
 * Game-level playback operations built on top of the raw player endpoints.
 *
 * A scanned card is played **directly** instead of through the queue: the
 * Web API can only append to the queue, never insert at its front, so
 * queueing would force skipping over everything the user had queued. A
 * direct start leaves the user's queue untouched.
 *
 * Starting a track directly replaces the playback context, though. So the
 * service remembers where the playlist was interrupted, and
 * {@link PlaybackService#checkResume} switches back to it just before the
 * scanned song ends.
 *
 * @module game/playback-service
 */

import { PLAYBACK, RESUME } from '../config.js';
import { sleep as defaultSleep } from '../core/async.js';
import { toTrackUri } from '../core/track-id.js';
import { NoActiveDeviceError, SpotifyApiError, TrackNotReachedError } from '../spotify/errors.js';

/** @typedef {import('../spotify/player-api.js').PlayerApi} PlayerApi */
/** @typedef {import('../spotify/player-api.js').Device} Device */
/** @typedef {import('../spotify/player-api.js').PlaybackState} PlaybackState */
/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */

/**
 * @typedef {object} ResumePoint
 * @property {string} contextUri The interrupted playlist (or album, artist, …).
 * @property {string | null} itemUri The track that was playing in it.
 * @property {number} positionMs Where that track was interrupted.
 */

export class PlaybackService {
  #player;
  #settings;
  #sleep;
  #now;
  /** @type {string | null} */
  #lastTrackId = null;
  /** @type {ResumePoint | null} */
  #resumePoint = null;
  /** Remaining time of the scanned song at the last check; tells a natural end from a manual skip. */
  #lastRemainingMs = Number.POSITIVE_INFINITY;
  #lastCheckAt = 0;
  /** True while a scanned track is being started; resume checks wait meanwhile. */
  #starting = false;

  /**
   * @param {object} deps
   * @param {PlayerApi} deps.player
   * @param {SettingsStore} deps.settings Source of the remembered playback device.
   * @param {(ms: number) => Promise<void>} [deps.sleep]
   * @param {() => number} [deps.now]
   */
  constructor({ player, settings, sleep = defaultSleep, now = Date.now }) {
    this.#player = player;
    this.#settings = settings;
    this.#sleep = sleep;
    this.#now = now;
  }

  /** Whether a track has been started in this session. */
  get hasPlayedTrack() {
    return this.#lastTrackId !== null;
  }

  /**
   * Plays the given track immediately and remembers the interrupted playlist.
   *
   * @param {string} trackId
   * @throws {NoActiveDeviceError} If no device is active and the remembered one is unavailable.
   * @throws {TrackNotReachedError} If Spotify did not start the track.
   */
  async playTrack(trackId) {
    this.#starting = true;
    try {
      await this.#withDeviceRecovery(async () => {
        this.#rememberResumePoint(await this.#player.getPlayback());
        await this.#player.playTrack(toTrackUri(trackId));
        await this.#waitUntilPlaying(trackId);
      });
      this.#lastTrackId = trackId;
      this.#lastRemainingMs = Number.POSITIVE_INFINITY;
    } finally {
      this.#starting = false;
    }
  }

  /**
   * Returns to the interrupted playlist once the scanned song is about to end.
   * Meant to be called repeatedly; the return value says when to call again.
   *
   * @returns {Promise<number | null>} Milliseconds until the next check, or
   *   `null` if there is nothing (left) to resume.
   */
  async checkResume() {
    if (this.#starting) return RESUME.minCheckIntervalMs * 3;
    const point = this.#resumePoint;
    if (!point || !this.#lastTrackId) return null;

    const state = await this.#player.getPlayback();
    const checkedAt = this.#now();

    if (state?.trackId !== this.#lastTrackId) {
      // The song is gone. If it was about to end, we were just a little late:
      // resume anyway. Otherwise someone changed the music on purpose; leave it.
      const expectedToHaveEnded = checkedAt - this.#lastCheckAt >= this.#lastRemainingMs - RESUME.leadMs;
      this.#resumePoint = null;
      if (expectedToHaveEnded) await this.#resume(point);
      return null;
    }

    const remainingMs = Math.max(0, state.durationMs - state.progressMs);
    this.#lastRemainingMs = remainingMs;
    this.#lastCheckAt = checkedAt;

    if (remainingMs <= RESUME.leadMs) {
      this.#resumePoint = null;
      await this.#resume(point);
      return null;
    }
    if (!state.isPlaying) return RESUME.maxCheckIntervalMs;
    return clamp(remainingMs - RESUME.leadMs, RESUME.minCheckIntervalMs, RESUME.maxCheckIntervalMs);
  }

  /** @returns {Promise<boolean>} Whether Spotify is currently playing. */
  async isPlaying() {
    return Boolean((await this.#player.getPlayback())?.isPlaying);
  }

  /**
   * Pauses if playing, resumes otherwise.
   *
   * @returns {Promise<boolean>} The new state: `true` if playing now.
   */
  async togglePause() {
    return this.#withDeviceRecovery(async () => {
      if (await this.isPlaying()) {
        await this.#player.pause();
        return false;
      }
      await this.#player.resume();
      return true;
    });
  }

  /** @returns {Promise<Device[]>} */
  listDevices() {
    return this.#player.getDevices();
  }

  /**
   * Activates and remembers a playback device. If music is playing elsewhere,
   * it moves over and keeps playing.
   *
   * @param {Device} device
   */
  async selectDevice(device) {
    const playing = await this.isPlaying();
    await this.#player.transferPlayback(device.id, playing);
    this.#settings.setDevice(device);
    await this.#sleep(PLAYBACK.transferSettleMs);
  }

  /**
   * Remembers where to go back to after the scanned song. While a scanned
   * song is still playing, the playlist position from before it stays valid,
   * so scanning card after card always returns to the original playlist.
   *
   * @param {PlaybackState | null} state
   */
  #rememberResumePoint(state) {
    const scannedSongIsPlaying = state?.trackId != null && state.trackId === this.#lastTrackId;
    if (scannedSongIsPlaying && this.#resumePoint) return;
    this.#resumePoint = state?.contextUri
      ? { contextUri: state.contextUri, itemUri: state.itemUri, positionMs: state.progressMs }
      : null;
  }

  /** @param {ResumePoint} point */
  async #resume(point) {
    try {
      await this.#player.playContext(point.contextUri, { itemUri: point.itemUri ?? undefined, positionMs: point.positionMs });
    } catch (error) {
      // The interrupted item may not belong to the context (e.g. it came from
      // the queue). Starting the context itself is the next best thing.
      const rejected = error instanceof SpotifyApiError && !(error instanceof NoActiveDeviceError) && [400, 404].includes(error.status);
      if (!rejected || !point.itemUri) throw error;
      await this.#player.playContext(point.contextUri);
    }
  }

  /** @param {string} trackId */
  async #waitUntilPlaying(trackId) {
    const deadline = this.#now() + PLAYBACK.startTimeoutMs;
    for (;;) {
      await this.#sleep(PLAYBACK.pollIntervalMs);
      const state = await this.#player.getPlayback();
      if (state?.trackId === trackId) {
        if (!state.isPlaying) await this.#player.resume();
        return;
      }
      if (this.#now() >= deadline) throw new TrackNotReachedError();
    }
  }

  /**
   * Runs an operation; if Spotify reports no active device, activates the
   * remembered device (when it is online) and tries once more.
   *
   * @template T
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   */
  async #withDeviceRecovery(operation) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof NoActiveDeviceError)) throw error;
      const saved = this.#settings.getDevice();
      const devices = saved ? await this.#player.getDevices() : [];
      const device = devices.find((d) => d.id === saved?.id && !d.isRestricted);
      if (!device) throw error;

      await this.#player.transferPlayback(device.id, false);
      await this.#sleep(PLAYBACK.transferSettleMs);
      return operation();
    }
  }
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
