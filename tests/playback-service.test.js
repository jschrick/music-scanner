import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { RESUME } from '../src/config.js';
import { PlaybackService } from '../src/game/playback-service.js';
import { NoActiveDeviceError, SpotifyApiError, TrackNotReachedError } from '../src/spotify/errors.js';
import { JsonStore } from '../src/storage/json-store.js';
import { SettingsStore } from '../src/storage/settings-store.js';
import { MemoryStorage, createFakeClock } from './helpers.js';

const PLAYLIST = 'spotify:playlist:party';
const SCANNED = 'SCANNEDxxxxxxxxxxxxxxx';
const SCANNED_2 = 'SCANNED2xxxxxxxxxxxxxx';
const DURATION_MS = 180_000;
const uri = (/** @type {string} */ id) => `spotify:track:${id}`;

/**
 * Behavioural model of a Spotify player over time: a context (playlist), a
 * user queue that takes precedence over it, songs that end, and devices.
 */
class SimulatedPlayer {
  /** @param {{ now: () => number }} clock */
  constructor(clock) {
    this.clock = clock;
    /** @type {Record<string, string[]>} */
    this.contexts = { [PLAYLIST]: ['P1', 'P2', 'P3', 'P4'], 'spotify:playlist:other': ['O1', 'O2'] };
    /** @type {string | null} */
    this.contextUri = PLAYLIST;
    /** @type {string | null} */
    this.current = 'P2';
    this.positionMs = 30_000;
    this.startedAt = clock.now();
    this.playing = true;
    /** @type {string[]} Items the user queued manually. */
    this.userQueue = [];
    /** @type {string | null} */
    this.activeDeviceId = 'speaker';
    this.devices = [{ id: 'speaker', name: 'Speaker', type: 'Speaker', isActive: true, isRestricted: false }];
    this.ignorePlayTrack = false;
    /** Spotify variant that stays paused on the last track instead of clearing it. */
    this.stayOnLastTrack = false;
    this.startPaused = false;
    /** @type {string[]} */
    this.calls = [];
    /** @type {{ contextUri: string, itemUri?: string, positionMs?: number }[]} */
    this.contextStarts = [];
  }

  get progressMs() {
    return this.playing ? this.positionMs + (this.clock.now() - this.startedAt) : this.positionMs;
  }

  /** @param {string | null} id @param {number} [positionMs] */
  #start(id, positionMs = 0) {
    this.current = id;
    this.positionMs = positionMs;
    this.startedAt = this.clock.now();
  }

  /** Advances to the next item for every song that has ended by now. */
  #settle() {
    while (this.playing && this.current && this.progressMs >= DURATION_MS) {
      const endedAt = this.startedAt + (DURATION_MS - this.positionMs);
      const items = this.contextUri ? this.contexts[this.contextUri] ?? [] : [];
      const index = items.indexOf(this.current);
      const next = this.userQueue.shift() ?? (index >= 0 ? items[index + 1] : undefined) ?? null;
      if (!next && this.stayOnLastTrack) {
        this.positionMs = 0;
        this.playing = false;
        return;
      }
      this.#start(next);
      this.startedAt = endedAt;
      if (!next) this.playing = false;
    }
  }

  #requireDevice() {
    if (!this.activeDeviceId) throw new NoActiveDeviceError();
  }

  async getPlayback() {
    if (!this.activeDeviceId) return null;
    this.#settle();
    return {
      trackId: this.current,
      itemUri: this.current ? uri(this.current) : null,
      contextUri: this.contextUri,
      progressMs: this.current ? this.progressMs : 0,
      durationMs: this.current ? DURATION_MS : 0,
      isPlaying: this.playing,
    };
  }

  /** @param {string} trackUri */
  async playTrack(trackUri) {
    this.calls.push('playTrack');
    this.#requireDevice();
    if (this.ignorePlayTrack) return;
    this.contextUri = null;
    this.#start(trackUri.replace('spotify:track:', ''));
    this.playing = !this.startPaused;
  }

  /**
   * @param {string} contextUri
   * @param {{ itemUri?: string, positionMs?: number }} [start]
   */
  async playContext(contextUri, { itemUri, positionMs } = {}) {
    this.calls.push('playContext');
    this.#requireDevice();
    const items = this.contexts[contextUri];
    const id = itemUri?.replace('spotify:track:', '');
    if (id && !items.includes(id)) throw new SpotifyApiError(404, null, 'Offset not found');
    this.contextStarts.push({ contextUri, itemUri, positionMs });
    this.contextUri = contextUri;
    this.#start(id ?? items[0], positionMs ?? 0);
    this.playing = true;
  }

  async getDevices() {
    return this.devices;
  }

  /** @param {string} deviceId @param {boolean} play */
  async transferPlayback(deviceId, play) {
    this.calls.push(`transfer:${deviceId}:${play}`);
    this.activeDeviceId = deviceId;
    this.playing = play;
  }

  async pause() {
    this.calls.push('pause');
    this.#requireDevice();
    this.positionMs = this.progressMs;
    this.playing = false;
  }

  /** Seeking in the Spotify app. @param {number} positionMs */
  seek(positionMs) {
    this.positionMs = positionMs;
    this.startedAt = this.clock.now();
  }

  async resume() {
    this.calls.push('resume');
    this.#requireDevice();
    this.startedAt = this.clock.now();
    this.playing = true;
  }
}

describe('PlaybackService', () => {
  /** @type {ReturnType<typeof createFakeClock>} */
  let clock;
  /** @type {SimulatedPlayer} */
  let player;
  /** @type {SettingsStore} */
  let settings;
  /** @type {PlaybackService} */
  let service;

  beforeEach(() => {
    clock = createFakeClock();
    player = new SimulatedPlayer(clock);
    settings = new SettingsStore(new JsonStore(new MemoryStorage()));
    service = new PlaybackService({ player: /** @type {any} */ (player), settings, sleep: clock.sleep, now: clock.now });
  });

  /**
   * Calls checkResume like the scheduler would, advancing time by the returned delays.
   *
   * @returns {Promise<number>} Number of checks made.
   */
  async function runResumeChecks(limit = 200) {
    for (let checks = 1; checks <= limit; checks += 1) {
      const delay = await service.checkResume();
      if (delay === null) return checks;
      clock.advance(delay);
    }
    throw new Error('Resume checks did not finish');
  }

  describe('playTrack', () => {
    it('starts the scanned track directly', async () => {
      await service.playTrack(SCANNED);

      assert.equal(player.current, SCANNED);
      assert.deepEqual(player.calls, ['playTrack']);
    });

    it('leaves the user queue untouched', async () => {
      player.userQueue = ['Q1', 'Q2'];

      await service.playTrack(SCANNED);

      assert.deepEqual(player.userQueue, ['Q1', 'Q2']);
    });

    it('resumes playback when the track starts paused', async () => {
      player.startPaused = true;

      await service.playTrack(SCANNED);

      assert.equal(player.playing, true);
    });

    it('fails when Spotify does not start the track', async () => {
      player.ignorePlayTrack = true;

      await assert.rejects(service.playTrack(SCANNED), TrackNotReachedError);
      assert.equal(service.hasPlayedTrack, false);
    });

    it('activates the remembered device when none is active', async () => {
      player.activeDeviceId = null;
      settings.setDevice({ id: 'speaker', name: 'Speaker' });

      await service.playTrack(SCANNED);

      assert.equal(player.current, SCANNED);
      assert.ok(player.calls.includes('transfer:speaker:false'));
    });

    it('reports a missing device when the remembered one is offline', async () => {
      player.activeDeviceId = null;
      player.devices = [];
      settings.setDevice({ id: 'speaker', name: 'Speaker' });

      await assert.rejects(service.playTrack(SCANNED), NoActiveDeviceError);
    });

    it('reports a missing device when none was remembered', async () => {
      player.activeDeviceId = null;

      await assert.rejects(service.playTrack(SCANNED), NoActiveDeviceError);
    });
  });

  describe('checkResume', () => {
    it('returns to the interrupted playlist position just before the scanned song ends', async () => {
      await service.playTrack(SCANNED);
      const startedAt = clock.now();

      await runResumeChecks();

      assert.deepEqual(player.contextStarts, [{ contextUri: PLAYLIST, itemUri: uri('P2'), positionMs: 30_000 }]);
      const playedFor = clock.now() - startedAt;
      assert.ok(playedFor >= DURATION_MS - RESUME.leadMs - 500 && playedFor < DURATION_MS, `played ${playedFor} ms`);
    });

    it('keeps the user queue for after the playlist track', async () => {
      player.userQueue = ['Q1', 'Q2'];
      await service.playTrack(SCANNED);

      await runResumeChecks();

      assert.equal(player.current, 'P2');
      assert.deepEqual(player.userQueue, ['Q1', 'Q2']);
    });

    it('checks rarely while the song is far from its end', async () => {
      await service.playTrack(SCANNED);

      const checks = await runResumeChecks();

      assert.ok(checks <= Math.ceil(DURATION_MS / RESUME.maxCheckIntervalMs) + 2, `${checks} checks`);
    });

    it('returns to the original playlist when cards are scanned back to back', async () => {
      await service.playTrack(SCANNED);
      clock.advance(20_000);
      await service.playTrack(SCANNED_2);

      await runResumeChecks();

      assert.equal(player.contextStarts[0].itemUri, uri('P2'));
      assert.equal(player.contextStarts[0].contextUri, PLAYLIST);
    });

    it('returns to the playlist when autoplay or radio took over', async () => {
      await service.playTrack(SCANNED);
      await service.checkResume();
      clock.advance(10_000);
      await player.playContext('spotify:playlist:other'); // e.g. autoplay after seeking to the end
      player.contextStarts = [];

      assert.equal(await service.checkResume(), null);
      assert.deepEqual(player.contextStarts, [{ contextUri: PLAYLIST, itemUri: uri('P2'), positionMs: 30_000 }]);
    });

    it('does nothing when the playlist is already playing again', async () => {
      await service.playTrack(SCANNED);
      await service.checkResume();
      await player.playContext(PLAYLIST, { itemUri: uri('P3') });
      player.contextStarts = [];

      assert.equal(await service.checkResume(), null);
      assert.deepEqual(player.contextStarts, []);
    });

    it('keeps the playlist position when returning fails, so a retry can succeed', async () => {
      await service.playTrack(SCANNED);
      await service.checkResume();
      player.seek(DURATION_MS - 500);
      player.activeDeviceId = null;
      clock.advance(1_000);

      await assert.rejects(service.checkResume());
      player.activeDeviceId = 'speaker';
      await runResumeChecks();

      assert.equal(player.contextStarts[0]?.itemUri, uri('P2'));
    });

    it('still resumes when the end was noticed late', async () => {
      await service.playTrack(SCANNED);
      await service.checkResume();
      clock.advance(DURATION_MS + 5_000);

      assert.equal(await service.checkResume(), null);
      assert.equal(player.contextStarts[0].itemUri, uri('P2'));
    });

    it('returns to the playlist after seeking to the end of the scanned song', async () => {
      await service.playTrack(SCANNED);
      await service.checkResume();
      player.seek(DURATION_MS - 500);
      clock.advance(RESUME.maxCheckIntervalMs);

      await runResumeChecks();

      assert.equal(player.contextStarts[0].itemUri, uri('P2'));
    });

    it('notices a seek close to the end in time', async () => {
      await service.playTrack(SCANNED);
      clock.advance(await service.checkResume() ?? 0);
      player.seek(DURATION_MS - 3_000);
      const startedAt = clock.now();

      await runResumeChecks();

      assert.ok(clock.now() - startedAt < 3_000, 'returned before the song ran out');
      assert.equal(player.contextStarts.length, 1);
    });

    it('plays queued songs in full when the scanned song was skipped, then returns', async () => {
      player.userQueue = ['Q1', 'Q2'];
      await service.playTrack(SCANNED);
      await service.checkResume();
      player.seek(DURATION_MS); // skipped: Spotify moves on to the queue
      clock.advance(RESUME.maxCheckIntervalMs);

      assert.notEqual(await service.checkResume(), null);
      assert.equal(player.current, 'Q1');
      assert.deepEqual(player.contextStarts, []);

      await runResumeChecks();

      assert.equal(player.contextStarts[0].itemUri, uri('P2'));
      assert.deepEqual(player.userQueue, ['Q2']);
    });

    it('returns when Spotify stopped on the finished song', async () => {
      player.stayOnLastTrack = true;
      await service.playTrack(SCANNED);
      await service.checkResume();
      clock.advance(60_000);
      await service.checkResume();
      player.seek(DURATION_MS);
      clock.advance(RESUME.maxCheckIntervalMs);

      await runResumeChecks();

      assert.equal(player.contextStarts[0].itemUri, uri('P2'));
    });

    it('keeps waiting while the song is paused', async () => {
      await service.playTrack(SCANNED);
      await player.pause();

      assert.equal(await service.checkResume(), RESUME.maxCheckIntervalMs);
      assert.deepEqual(player.contextStarts, []);
    });

    it('starts the playlist itself if the interrupted track is not part of it', async () => {
      player.current = 'Q1'; // came from the user queue, not from the playlist
      await service.playTrack(SCANNED);

      await runResumeChecks();

      assert.deepEqual(player.contextStarts, [{ contextUri: PLAYLIST, itemUri: undefined, positionMs: undefined }]);
    });

    it('has nothing to resume when nothing was playing from a playlist', async () => {
      player.contextUri = null;
      await service.playTrack(SCANNED);

      assert.equal(await service.checkResume(), null);
    });

    it('has nothing to resume before the first scan', async () => {
      assert.equal(await service.checkResume(), null);
    });
  });

  describe('state and controls', () => {
    it('tracks whether a song was played', async () => {
      assert.equal(service.hasPlayedTrack, false);
      await service.playTrack(SCANNED);
      assert.equal(service.hasPlayedTrack, true);
    });

    it('reports the play state', async () => {
      assert.equal(await service.isPlaying(), true);
      await player.pause();
      assert.equal(await service.isPlaying(), false);
    });

    it('pauses and resumes', async () => {
      assert.equal(await service.togglePause(), false);
      assert.equal(player.playing, false);
      assert.equal(await service.togglePause(), true);
      assert.equal(player.playing, true);
    });

    it('transfers playback to a chosen device and remembers it', async () => {
      const device = { id: 'tv', name: 'TV', type: 'TV', isActive: false, isRestricted: false };

      await service.selectDevice(device);

      assert.ok(player.calls.includes('transfer:tv:true'));
      assert.deepEqual(settings.getDevice(), { id: 'tv', name: 'TV' });
    });
  });
});
