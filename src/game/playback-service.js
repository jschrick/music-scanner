/**
 * Game-level playback operations built on top of the raw player endpoints.
 *
 * Playing a scanned card works by *queueing* the track and skipping to it,
 * instead of replacing the playback context. When the track ends, Spotify
 * simply continues with the playlist that was running before.
 *
 * @module game/playback-service
 */

import { PLAYBACK } from '../config.js';
import { sleep as defaultSleep } from '../core/async.js';
import { toTrackUri } from '../core/track-id.js';
import { NoActiveDeviceError, TrackNotReachedError } from '../spotify/errors.js';

/** @typedef {import('../spotify/player-api.js').PlayerApi} PlayerApi */
/** @typedef {import('../spotify/player-api.js').Device} Device */
/** @typedef {import('../spotify/player-api.js').PlaybackSnapshot} PlaybackSnapshot */
/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */

export class PlaybackService {
  #player;
  #settings;
  #sleep;
  #now;
  /** @type {string | null} */
  #lastTrackId = null;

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

  /** Whether a track has been played in this session, i.e. "replay" is possible. */
  get hasLastTrack() {
    return this.#lastTrackId !== null;
  }

  /**
   * Plays the given track immediately while keeping the current context.
   *
   * Steps: queue the track, skip to it and verify via the player state. If
   * something else was already queued, Spotify plays that first, so the skip
   * is repeated (up to {@link PLAYBACK.maxSkipAttempts} times in total).
   *
   * @param {string} trackId
   * @throws {NoActiveDeviceError} If no device is active and the remembered one is unavailable.
   * @throws {TrackNotReachedError} If the track did not come up within the allowed skips.
   */
  async playTrack(trackId) {
    await this.#withDeviceRecovery(() => this.#queueAndSkipTo(trackId));
    this.#lastTrackId = trackId;
  }

  /**
   * Restarts the last scanned track. Seeks to 0 if it is still the current
   * track, otherwise queues it again.
   *
   * @returns {Promise<boolean>} `false` if nothing has been scanned yet.
   */
  async replay() {
    const trackId = this.#lastTrackId;
    if (!trackId) return false;

    const snapshot = await this.#player.getCurrentlyPlaying();
    if (snapshot.trackId !== trackId) {
      await this.playTrack(trackId);
      return true;
    }
    await this.#player.seek(0);
    if (!snapshot.isPlaying) await this.#player.resume();
    return true;
  }

  /**
   * Pauses if playing, resumes otherwise.
   *
   * @returns {Promise<boolean>} The new state: `true` if playing now.
   */
  async togglePause() {
    return this.#withDeviceRecovery(async () => {
      const { isPlaying } = await this.#player.getCurrentlyPlaying();
      if (isPlaying) {
        await this.#player.pause();
        return false;
      }
      await this.#player.resume();
      return true;
    });
  }

  /** @returns {Promise<import('../spotify/player-api.js').PlayerStatus>} */
  getStatus() {
    return this.#player.getStatus();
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
    const { isPlaying } = await this.#player.getCurrentlyPlaying();
    await this.#player.transferPlayback(device.id, isPlaying);
    this.#settings.setDevice(device);
    await this.#sleep(PLAYBACK.transferSettleMs);
  }

  /** @param {string} trackId */
  async #queueAndSkipTo(trackId) {
    let previousTrackId = (await this.#player.getCurrentlyPlaying()).trackId;
    await this.#player.addToQueue(toTrackUri(trackId));

    for (let attempt = 1; attempt <= PLAYBACK.maxSkipAttempts; attempt += 1) {
      await this.#player.skipToNext();
      const snapshot = await this.#waitForSkip(trackId, previousTrackId);
      if (snapshot.trackId === trackId) {
        if (!snapshot.isPlaying) await this.#player.resume();
        return;
      }
      previousTrackId = snapshot.trackId;
    }
    throw new TrackNotReachedError();
  }

  /**
   * The player state lags behind commands by a few hundred milliseconds.
   * Polls until it shows the target or at least a different track than before.
   *
   * @param {string} targetId
   * @param {string | null} previousId
   * @returns {Promise<PlaybackSnapshot>}
   */
  async #waitForSkip(targetId, previousId) {
    const deadline = this.#now() + PLAYBACK.pollTimeoutMs;
    for (;;) {
      await this.#sleep(PLAYBACK.pollIntervalMs);
      const snapshot = await this.#player.getCurrentlyPlaying();
      const settled = snapshot.trackId === targetId || snapshot.trackId !== previousId;
      if (settled || this.#now() >= deadline) return snapshot;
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
