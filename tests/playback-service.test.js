import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { PlaybackService } from '../src/game/playback-service.js';
import { NoActiveDeviceError, TrackNotReachedError } from '../src/spotify/errors.js';
import { JsonStore } from '../src/storage/json-store.js';
import { SettingsStore } from '../src/storage/settings-store.js';
import { MemoryStorage, createFakeClock } from './helpers.js';

const SCANNED = 'SCANNEDxxxxxxxxxxxxxxx';

/**
 * Behavioural model of a Spotify player: a context (playlist), a user queue
 * that takes precedence over it, and the set of available devices.
 */
class SimulatedPlayer {
  constructor() {
    this.current = 'PLAYLIST1xxxxxxxxxxxxx';
    this.context = ['PLAYLIST2xxxxxxxxxxxxx', 'PLAYLIST3xxxxxxxxxxxxx'];
    /** @type {string[]} */
    this.queue = [];
    this.isPlaying = true;
    /** @type {string | null} */
    this.activeDeviceId = 'speaker';
    this.devices = [{ id: 'speaker', name: 'Speaker', type: 'Speaker', isActive: true, isRestricted: false }];
    /** @type {string[]} */
    this.calls = [];
  }

  #requireDevice() {
    if (!this.activeDeviceId) throw new NoActiveDeviceError();
  }

  /** @param {string} uri */
  async addToQueue(uri) {
    this.calls.push('queue');
    this.#requireDevice();
    this.queue.push(uri.replace('spotify:track:', ''));
  }

  async skipToNext() {
    this.calls.push('next');
    this.#requireDevice();
    this.current = this.queue.shift() ?? this.context.shift() ?? null;
  }

  async getCurrentlyPlaying() {
    if (!this.activeDeviceId) return { trackId: null, isPlaying: false };
    return { trackId: this.current, isPlaying: this.isPlaying };
  }

  async getDevices() {
    return this.devices;
  }

  /** @param {string} deviceId @param {boolean} play */
  async transferPlayback(deviceId, play) {
    this.calls.push(`transfer:${deviceId}:${play}`);
    this.activeDeviceId = deviceId;
    this.isPlaying = play;
  }

  async pause() {
    this.calls.push('pause');
    this.#requireDevice();
    this.isPlaying = false;
  }

  async resume() {
    this.calls.push('resume');
    this.#requireDevice();
    this.isPlaying = true;
  }

  /** @param {number} ms */
  async seek(ms) {
    this.calls.push(`seek:${ms}`);
  }
}

describe('PlaybackService', () => {
  /** @type {SimulatedPlayer} */
  let player;
  /** @type {SettingsStore} */
  let settings;
  /** @type {PlaybackService} */
  let service;

  beforeEach(() => {
    const clock = createFakeClock();
    player = new SimulatedPlayer();
    settings = new SettingsStore(new JsonStore(new MemoryStorage()));
    service = new PlaybackService({
      player: /** @type {any} */ (player),
      settings,
      sleep: clock.sleep,
      now: clock.now,
    });
  });

  describe('playTrack', () => {
    it('queues the track and skips to it, keeping the playlist behind it', async () => {
      await service.playTrack(SCANNED);

      assert.equal(player.current, SCANNED);
      assert.deepEqual(player.calls, ['queue', 'next']);
      assert.deepEqual(player.context, ['PLAYLIST2xxxxxxxxxxxxx', 'PLAYLIST3xxxxxxxxxxxxx']);
    });

    it('skips past tracks that were already in the queue', async () => {
      player.queue.push('MANUALxxxxxxxxxxxxxxxx');

      await service.playTrack(SCANNED);

      assert.equal(player.current, SCANNED);
      assert.deepEqual(player.calls, ['queue', 'next', 'next']);
    });

    it('gives up after three skips', async () => {
      player.queue.push('Q1xxxxxxxxxxxxxxxxxxxx', 'Q2xxxxxxxxxxxxxxxxxxxx', 'Q3xxxxxxxxxxxxxxxxxxxx');

      await assert.rejects(service.playTrack(SCANNED), TrackNotReachedError);
      assert.equal(player.calls.filter((c) => c === 'next').length, 3);
    });

    it('resumes playback when the player was paused', async () => {
      player.isPlaying = false;

      await service.playTrack(SCANNED);

      assert.equal(player.isPlaying, true);
    });

    it('works when the scanned track is already playing', async () => {
      player.current = SCANNED;

      await service.playTrack(SCANNED);

      assert.equal(player.current, SCANNED);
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

  describe('replay', () => {
    it('does nothing before the first scan', async () => {
      assert.equal(await service.replay(), false);
      assert.equal(service.hasLastTrack, false);
    });

    it('seeks to the start while the track is still playing', async () => {
      await service.playTrack(SCANNED);
      player.calls = [];

      await service.replay();

      assert.deepEqual(player.calls, ['seek:0']);
    });

    it('queues the track again once the playlist has moved on', async () => {
      await service.playTrack(SCANNED);
      await player.skipToNext();
      player.calls = [];

      await service.replay();

      assert.equal(player.current, SCANNED);
      assert.deepEqual(player.calls, ['queue', 'next']);
    });
  });

  describe('togglePause', () => {
    it('pauses and resumes', async () => {
      assert.equal(await service.togglePause(), false);
      assert.equal(player.isPlaying, false);
      assert.equal(await service.togglePause(), true);
      assert.equal(player.isPlaying, true);
    });
  });

  describe('selectDevice', () => {
    it('transfers playback and remembers the device', async () => {
      const device = { id: 'tv', name: 'TV', type: 'TV', isActive: false, isRestricted: false };

      await service.selectDevice(device);

      assert.ok(player.calls.includes('transfer:tv:true'));
      assert.deepEqual(settings.getDevice(), { id: 'tv', name: 'TV' });
    });
  });
});
