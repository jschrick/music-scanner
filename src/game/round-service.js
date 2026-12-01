/**
 * Spotify side of a game round:
 *
 *   IDLE ──startRound──► IN_ROUND ──endRound──► IDLE
 *              ▲            │      (or the card's song ends, see checkRoundEnd)
 *              └─startRound─┘  (another card: new song, same way back)
 *
 * In the background a playlist runs on a Spotify device, and guests may add
 * songs to it or queue songs by hand. Scanning a card starts its song at
 * once. When it ends, the playlist continues at the very song and position
 * where it was interrupted, and hand-queued songs are re-queued if Spotify
 * dropped them.
 *
 * If the interrupted song was a hand-queued one, it is not part of the
 * playlist, and Spotify cannot start the playlist "at" it. The return then
 * starts the playlist at the beginning of the playlist song that was due after
 * the queue; Spotify keeps the rest of the queue, which follows as usual.
 *
 * The card's song is set to repeat. Noticing its end needs the app's timers,
 * which browsers freeze in the background; repeat makes sure that the song
 * then plays on instead of drifting into autoplay or radio.
 *
 * Where to return to is a snapshot taken when a round starts. It lives in
 * localStorage, so a reload in the middle of a round does not lose it. The
 * latest snapshot is also kept after the round, so that it can be played
 * again by hand as a fallback ({@link RoundService#restoreLastContext}).
 *
 * None of the methods return song details.
 *
 * @module game/round-service
 */

import { PLAYBACK, ROUND } from '../config.js';
import { sleep as defaultSleep } from '../core/async.js';
import { NO_LOG, describeUri } from '../core/diagnostics.js';
import { findManualQueue, missingFromFront } from '../core/queue.js';
import {
  NoActiveDeviceError,
  PremiumRequiredError,
  RoundWarning,
  SpotifyApiError,
  TrackNotReachedError,
} from '../spotify/errors.js';

/** @typedef {import('../spotify/player-api.js').PlayerApi} PlayerApi */
/** @typedef {import('../spotify/player-api.js').Device} Device */
/** @typedef {import('../spotify/player-api.js').PlaybackState} PlaybackState */
/** @typedef {import('../spotify/player-api.js').RepeatState} RepeatState */
/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */
/** @typedef {import('../storage/json-store.js').JsonStore} JsonStore */
/** @typedef {import('../core/diagnostics.js').Logger} Logger */
/** @typedef {import('../core/card.js').Card} Card */
/** @typedef {'IDLE' | 'IN_ROUND'} RoundState */

/**
 * Where to return to after a round.
 *
 * @typedef {object} Snapshot
 * @property {string | null} contextUri The interrupted playlist; `null` if nothing or no playlist was playing.
 * @property {string | null} itemUri The song that was playing in it.
 * @property {number} progressMs Where that song was interrupted.
 * @property {RepeatState} repeatState
 * @property {boolean} shuffle
 * @property {string[] | null} queueUris The queue as Spotify reported it, `null` if not read.
 * @property {string | null} [playlistNextUri] Only when the interrupted song is not part of the
 *   playlist (a hand-queued song): the playlist song that was due after the queue.
 */

/**
 * @typedef {object} Round
 * @property {Snapshot} snapshot Taken when the round started; kept when another card is scanned.
 * @property {string} trackUri The card's song.
 * @property {string | null} deviceId
 */

/**
 * @typedef {object} RoundOptions
 * @property {boolean} fadeOut
 * @property {number} fadeOutMs
 * @property {number} fadeOutSteps
 * @property {boolean} restoreQueue
 * @property {number} queueSettleMs
 * @property {number} maxPlaylistItems
 * @property {boolean} autoEnd
 * @property {number} crossfadeMs
 * @property {number} endLeadMs
 * @property {number} restartToleranceMs
 * @property {number} minCheckMs
 * @property {number} maxCheckMs
 * @property {number} checkRetryMs
 * @property {number} maxCheckFailures
 */

const STORAGE_KEY = 'round';
const LAST_SNAPSHOT_KEY = 'lastSnapshot';
const PLAYLIST_PREFIX = 'spotify:playlist:';

export class RoundService {
  #player;
  #settings;
  #store;
  #sleep;
  #now;
  #log;
  #whenVisible;
  #options;
  /** @type {Round | null} */
  #round;
  /** @type {Set<(warning: RoundWarning) => void>} */
  #listeners = new Set();
  /**
   * The start or end of a round that is in progress; they never overlap.
   * @type {Promise<unknown> | null}
   */
  #operation = null;
  /**
   * Progress of the card's song at the previous check, to notice that it
   * started over (the end was missed, e.g. while the app was in the background).
   * @type {{ trackUri: string, progressMs: number, remainingMs: number, at: number } | null}
   */
  #lastCheck = null;

  /**
   * @param {object} deps
   * @param {PlayerApi} deps.player
   * @param {SettingsStore} deps.settings Source of the remembered playback device.
   * @param {JsonStore} deps.store Keeps the running round across reloads.
   * @param {(ms: number) => Promise<void>} [deps.sleep]
   * @param {() => number} [deps.now]
   * @param {Logger} [deps.log] Records decisions for on-device diagnosis.
   * @param {() => Promise<void>} [deps.whenVisible] Resolves once the app is in the foreground; pauses polling meanwhile.
   * @param {Partial<RoundOptions>} [deps.options]
   */
  constructor({
    player,
    settings,
    store,
    sleep = defaultSleep,
    now = Date.now,
    log = NO_LOG,
    whenVisible = async () => {},
    options = {},
  }) {
    this.#player = player;
    this.#settings = settings;
    this.#store = store;
    this.#sleep = sleep;
    this.#now = now;
    this.#log = log;
    this.#whenVisible = whenVisible;
    this.#options = { ...ROUND, ...options };
    this.#round = store.get(STORAGE_KEY);
  }

  /** @returns {RoundState} */
  getState() {
    return this.#round ? 'IN_ROUND' : 'IDLE';
  }

  /**
   * Registers a listener for problems that did not stop the game, e.g. the
   * playlist having to start from its first song. Errors that do stop an
   * operation are thrown by that operation instead.
   *
   * @param {(warning: RoundWarning) => void} listener
   * @returns {() => void} Unsubscribes.
   */
  onError(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Plays the card's song right away, on repeat. When no round is running,
   * first remembers what to return to.
   *
   * @param {Card} card
   * @throws {NoActiveDeviceError} If no device is active and the remembered one is unavailable.
   * @throws {TrackNotReachedError} If Spotify did not start the song.
   */
  startRound(card) {
    return this.#exclusive(() => this.#startRound(card));
  }

  /** @param {Card} card */
  async #startRound({ uri }) {
    const fresh = this.#round === null;
    const [state, queueUris] = await Promise.all([
      this.#player.getPlayback(),
      fresh && this.#options.restoreQueue ? this.#player.getQueue().catch(() => null) : null,
    ]);
    this.#rememberDevice(state);
    const snapshot = fresh ? this.#snapshotOf(state, queueUris) : /** @type {Round} */ (this.#round).snapshot;
    // Progress of an earlier round must not count as this song starting over (same card again).
    this.#lastCheck = null;

    // Reading the playlist runs alongside the fade, so the card song does not start later.
    const [, playlistNextUri] = await Promise.all([
      this.#withDeviceRecovery(() => this.#playFaded(uri, state)),
      fresh ? this.#playlistNextAfterQueuedSong(snapshot) : null,
    ]);
    if (playlistNextUri) snapshot.playlistNextUri = playlistNextUri;
    if (fresh) this.#store.set(LAST_SNAPSHOT_KEY, snapshot);

    /** @type {Round} */
    const round = { snapshot, trackUri: uri, deviceId: this.#deviceId() ?? null };
    this.#save(round);

    await this.#setRepeat('track');
    await this.#waitUntilPlaying(uri);
    this.#log.add('round.playing', { track: shortId(uri), fresh });
  }

  /**
   * Returns to the playlist at the song and position where the round
   * interrupted it, restores repeat and shuffle, and re-queues hand-queued
   * songs that Spotify dropped. Without a playlist to return to, pauses.
   */
  endRound() {
    return this.#exclusive(() => this.#endRound());
  }

  /**
   * Fallback for when the automatic return went wrong: plays the playlist
   * again at the song and position where the latest round interrupted it,
   * with its repeat and shuffle settings. Ends a running round the usual way.
   *
   * @returns {Promise<boolean>} Whether the playlist plays again; `false` if nothing was remembered.
   */
  restoreLastContext() {
    return this.#exclusive(async () => {
      if (this.#round) {
        await this.#endRound();
        return true;
      }
      const snapshot = this.#lastSnapshot();
      if (!snapshot?.contextUri) return false;
      this.#log.add('round.restore-last', { item: shortId(snapshot.itemUri), at: `${Math.round(snapshot.progressMs / 1000)}s` });
      return this.#withDeviceRecovery(() => this.#returnTo(snapshot));
    });
  }

  /** @returns {Snapshot | null} */
  #lastSnapshot() {
    return this.#store.get(LAST_SNAPSHOT_KEY) ?? null;
  }

  /**
   * Ends the round once the card's song is about to end (or has started
   * over). Meant to be called repeatedly while a round is running.
   *
   * If something else plays meanwhile (someone took over in the Spotify app),
   * nothing happens; "next card" still returns to the playlist.
   *
   * @returns {Promise<number | null>} Milliseconds until the next check, or
   *   `null` when there is no round (left) to watch.
   */
  async checkRoundEnd() {
    const { autoEnd, minCheckMs } = this.#options;
    if (!autoEnd || !this.#round) return null;
    // A card is being started or the round is ending: look again shortly.
    if (this.#operation) return minCheckMs * 3;
    return this.#exclusive(() => this.#checkRoundEnd());
  }

  async #checkRoundEnd() {
    const round = this.#round;
    if (!round) return null;
    const { crossfadeMs, endLeadMs, restartToleranceMs, minCheckMs, maxCheckMs } = this.#options;
    // With crossfade, Spotify starts the next song (here: the card song again) this much earlier.
    const leadMs = crossfadeMs + endLeadMs;

    const state = await this.#player.getPlayback();
    const now = this.#now();
    const last = this.#lastCheck;
    const onCardSong = state !== null && (state.itemUri === round.trackUri || state.linkedFromUri === round.trackUri);
    if (!onCardSong) {
      this.#lastCheck = null;
      return maxCheckMs;
    }

    const remainingMs = Math.max(0, state.durationMs - state.progressMs);
    const startedOver = last !== null && last.trackUri === round.trackUri && this.#startedOver(last, state, now);
    if (startedOver || (state.isPlaying && remainingMs <= leadMs)) {
      this.#lastCheck = null;
      this.#log.add('round.song-ended', {
        startedOver,
        at: `${Math.round(state.progressMs / 1000)}s`,
        left: `${Math.round(remainingMs / 1000)}s`,
      });
      await this.#endRound();
      return null;
    }

    this.#lastCheck = { trackUri: round.trackUri, progressMs: state.progressMs, remainingMs, at: now };
    this.#log.add('round.check', {
      at: `${Math.round(state.progressMs / 1000)}/${Math.round(state.durationMs / 1000)}s`,
      playing: state.isPlaying,
    });
    if (!state.isPlaying) return maxCheckMs;
    return Math.min(maxCheckMs, Math.max(minCheckMs, remainingMs - leadMs));
  }

  /**
   * Whether the card song started over since the last check, i.e. its end was
   * missed: because of crossfade, seeking close to the end, or the app having
   * been in the background. A position further back than before counts as a
   * restart if the song could have played from its beginning to there since
   * the last check; a seek back to the middle of the song does not.
   *
   * Seeking back to the very beginning looks the same and ends the round too.
   *
   * @param {{ progressMs: number, remainingMs: number, at: number }} last
   * @param {PlaybackState} state
   * @param {number} now
   */
  #startedOver(last, state, now) {
    if (state.progressMs >= last.progressMs) return false;
    const elapsedMs = now - last.at;
    return (
      state.progressMs <= elapsedMs + this.#options.restartToleranceMs ||
      elapsedMs >= last.remainingMs - this.#options.endLeadMs
    );
  }

  async #endRound() {
    const round = this.#round;
    if (!round) return;
    const { snapshot } = round;

    const resumed = await this.#withDeviceRecovery(() => this.#returnTo(snapshot));
    this.#save(null);
    this.#lastCheck = null;
    this.#log.add('round.ended', { resumed });

    if (resumed && this.#options.restoreQueue && snapshot.queueUris?.length) {
      try {
        await this.#restoreQueue(snapshot);
      } catch (error) {
        this.#log.add('queue.failed', describeError(error));
        this.#warn(new RoundWarning('QUEUE_NOT_RESTORED', error));
      }
    }
  }

  /** @returns {Promise<boolean>} Whether Spotify is currently playing. */
  async isPlaying() {
    return Boolean((await this.#player.getPlayback())?.isPlaying);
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
    this.#useDevice(device);
    await this.#sleep(PLAYBACK.transferSettleMs);
  }

  /**
   * @param {PlaybackState | null} state
   * @param {string[] | null} queueUris
   * @returns {Snapshot}
   */
  #snapshotOf(state, queueUris) {
    const contextUri = state?.contextUri?.startsWith(PLAYLIST_PREFIX) ? state.contextUri : null;
    /** @type {Snapshot} */
    const snapshot = {
      contextUri,
      itemUri: contextUri ? state?.itemUri ?? null : null,
      progressMs: contextUri ? state?.progressMs ?? 0 : 0,
      repeatState: state?.repeatState ?? 'off',
      shuffle: state?.shuffle ?? false,
      queueUris: contextUri ? queueUris : null,
    };
    this.#log.add('round.snapshot', {
      context: describeUri(state?.contextUri),
      noContext: !contextUri,
      item: shortId(snapshot.itemUri),
      at: `${Math.round(snapshot.progressMs / 1000)}s`,
      repeat: snapshot.repeatState,
      shuffle: snapshot.shuffle,
      queue: queueUris?.length,
    });
    return snapshot;
  }

  /**
   * Fades the running music out (if any and if the device allows it), starts
   * the song and puts the volume back.
   *
   * @param {string} uri
   * @param {PlaybackState | null} state
   */
  async #playFaded(uri, state) {
    const restoreVolume = await this.#fadeOut(state);
    try {
      await this.#player.playTrack(uri, this.#deviceId());
    } finally {
      if (restoreVolume !== null) {
        await this.#player.setVolume(restoreVolume, this.#deviceId()).catch((error) => {
          this.#log.add('volume.restore-failed', describeError(error));
        });
      }
    }
  }

  /**
   * @param {PlaybackState | null} state
   * @returns {Promise<number | null>} The volume to restore, or `null` if it was not touched.
   */
  async #fadeOut(state) {
    const { fadeOut, fadeOutMs, fadeOutSteps } = this.#options;
    const volume = state?.device?.volumePercent;
    if (!fadeOut || !state?.isPlaying || !state.device?.supportsVolume || !volume) return null;

    for (let step = 1; step <= fadeOutSteps; step += 1) {
      try {
        await this.#player.setVolume(volume * (1 - step / fadeOutSteps), this.#deviceId());
      } catch (error) {
        // Some devices refuse volume changes (403); the fade is a nicety, carry on without it.
        this.#log.add('volume.fade-skipped', describeError(error));
        return step === 1 ? null : volume;
      }
      await this.#sleep(fadeOutMs / fadeOutSteps);
    }
    return volume;
  }

  /**
   * @param {Snapshot} snapshot
   * @returns {Promise<boolean>} Whether the playlist plays again.
   */
  async #returnTo(snapshot) {
    const deviceId = this.#deviceId();
    if (!snapshot.contextUri) {
      await this.#player.pause(deviceId).catch(ignoreAlreadyPaused);
      await this.#setRepeat(snapshot.repeatState);
      return false;
    }

    await this.#player.setShuffle(snapshot.shuffle, deviceId).catch((error) => {
      if (error instanceof NoActiveDeviceError) throw error;
      this.#log.add('shuffle.failed', describeError(error));
    });
    // A hand-queued song is not in the playlist: go on with the playlist song due after it.
    const start = snapshot.playlistNextUri
      ? { itemUri: snapshot.playlistNextUri, positionMs: 0 }
      : { itemUri: snapshot.itemUri ?? undefined, positionMs: snapshot.progressMs };
    try {
      await this.#player.playContext(snapshot.contextUri, { ...start, deviceId });
    } catch (error) {
      if (!isRejectedOffset(error)) throw error;
      // The interrupted song is no longer in the playlist (or never was, e.g. a queued song).
      this.#log.add('round.offset-rejected', describeError(error));
      await this.#player.playContext(snapshot.contextUri, { deviceId });
      this.#warn(new RoundWarning('RESUMED_FROM_START', error));
    }
    await this.#setRepeat(snapshot.repeatState);
    return true;
  }

  /**
   * Whether the interrupted song is missing from the playlist (it was queued
   * by hand), and if so, which playlist song was due after the queue. Never
   * throws: without the answer, the return just works the usual way.
   *
   * @param {Snapshot} snapshot
   * @returns {Promise<string | null>}
   */
  async #playlistNextAfterQueuedSong({ contextUri, itemUri, queueUris }) {
    if (!contextUri || !itemUri || !queueUris?.length) return null;
    try {
      const playlistId = contextUri.slice(PLAYLIST_PREFIX.length);
      const playlistUris = new Set(await this.#player.getPlaylistItemUris(playlistId, this.#options.maxPlaylistItems));
      if (playlistUris.has(itemUri)) return null;
      const next = queueUris.find((uri) => playlistUris.has(uri)) ?? null;
      this.#log.add('round.queued-song', { item: shortId(itemUri), next: shortId(next) });
      return next;
    } catch (error) {
      this.#log.add('round.playlist-failed', describeError(error));
      return null;
    }
  }

  /**
   * @param {Snapshot} snapshot
   */
  async #restoreQueue(snapshot) {
    const playlistId = /** @type {string} */ (snapshot.contextUri).slice(PLAYLIST_PREFIX.length);
    const [playlistUris] = await Promise.all([
      this.#player.getPlaylistItemUris(playlistId, this.#options.maxPlaylistItems),
      this.#sleep(this.#options.queueSettleMs),
    ]);
    const manual = findManualQueue({
      playlistUris,
      currentUri: snapshot.itemUri,
      queueUris: snapshot.queueUris ?? [],
      shuffle: snapshot.shuffle,
      repeatContext: snapshot.repeatState === 'context',
    });
    if (manual.length === 0) return;

    const missing = missingFromFront(manual, await this.#player.getQueue());
    for (const uri of missing) await this.#player.addToQueue(uri, this.#deviceId());
    this.#log.add('queue.restored', { manual: manual.length, requeued: missing.length });
  }

  /** @param {RepeatState} state */
  async #setRepeat(state) {
    try {
      await this.#player.setRepeat(state, this.#deviceId());
    } catch (error) {
      if (error instanceof NoActiveDeviceError) throw error;
      this.#log.add('repeat.failed', { state, ...describeError(error) });
      this.#warn(new RoundWarning('REPEAT_NOT_SET', error));
    }
  }

  /** @param {string} uri */
  async #waitUntilPlaying(uri) {
    let deadline = this.#now() + PLAYBACK.startTimeoutMs;
    for (;;) {
      const hiddenSince = this.#now();
      await this.#whenVisible();
      deadline += this.#now() - hiddenSince;

      await this.#sleep(PLAYBACK.pollIntervalMs);
      const state = await this.#player.getPlayback();
      if (state && (state.itemUri === uri || state.linkedFromUri === uri)) {
        if (!state.isPlaying) await this.#player.resume(this.#deviceId());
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

      this.#log.add('device.recover', { device: device.id.slice(0, 4) });
      await this.#player.transferPlayback(device.id, false);
      this.#useDevice(device);
      await this.#sleep(PLAYBACK.transferSettleMs);
      return operation();
    }
  }

  /** @param {PlaybackState | null} state */
  #rememberDevice(state) {
    if (state?.device) this.#useDevice(state.device);
  }

  /** @param {{ id: string, name: string }} device */
  #useDevice(device) {
    this.#settings.setDevice(device);
    if (this.#round && this.#round.deviceId !== device.id) this.#save({ ...this.#round, deviceId: device.id });
  }

  /** @returns {string | undefined} */
  #deviceId() {
    return this.#settings.getDevice()?.id ?? this.#round?.deviceId ?? undefined;
  }

  /**
   * Runs start and end of rounds one after another, never interleaved.
   *
   * @template T
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   */
  async #exclusive(operation) {
    while (this.#operation) await this.#operation.catch(() => {});
    const running = operation();
    this.#operation = running;
    try {
      return await running;
    } finally {
      if (this.#operation === running) this.#operation = null;
    }
  }

  /** @param {Round | null} round */
  #save(round) {
    this.#round = round;
    if (round) this.#store.set(STORAGE_KEY, round);
    else this.#store.remove(STORAGE_KEY);
  }

  /** @param {RoundWarning} warning */
  #warn(warning) {
    for (const listener of this.#listeners) listener(warning);
  }
}

/**
 * Spotify answers 4xx when `offset.uri` is not part of the context.
 *
 * @param {unknown} error
 */
function isRejectedOffset(error) {
  return (
    error instanceof SpotifyApiError &&
    !(error instanceof NoActiveDeviceError) &&
    !(error instanceof PremiumRequiredError) &&
    [400, 404].includes(error.status)
  );
}

/**
 * Pausing a paused player fails with 403 "Restriction violated"; that is fine here.
 *
 * @param {unknown} error
 */
function ignoreAlreadyPaused(error) {
  if (error instanceof SpotifyApiError && error.status === 403 && !(error instanceof PremiumRequiredError)) return;
  throw error;
}

/**
 * @param {unknown} error
 * @returns {import('../core/diagnostics.js').Details}
 */
function describeError(error) {
  if (error instanceof SpotifyApiError) return { status: error.status, reason: error.reason, message: error.message };
  return { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
}

/** @param {string | null | undefined} uri First characters of the ID only: enough to match log lines, not to look it up. */
function shortId(uri) {
  return uri ? (uri.split(':')[2] ?? uri).slice(0, 4) : 'none';
}
