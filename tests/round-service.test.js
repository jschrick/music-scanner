import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { RoundService } from '../src/game/round-service.js';
import { NoActiveDeviceError, RoundWarning, SpotifyApiError, TrackNotReachedError } from '../src/spotify/errors.js';
import { JsonStore } from '../src/storage/json-store.js';
import { SettingsStore } from '../src/storage/settings-store.js';
import { MemoryStorage, createFakeClock } from './helpers.js';

const PLAYLIST_ID = 'party';
const PLAYLIST = `spotify:playlist:${PLAYLIST_ID}`;
const t = (/** @type {string} */ id) => `spotify:track:${id.padEnd(22, 'x')}`;
const CARD = t('CARD');
const CARD_2 = t('CARD2');

/**
 * Behavioural model of the parts of Spotify the round touches: a playlist
 * context, a hand-made queue in front of it, repeat/shuffle/volume and devices.
 */
class FakeSpotify {
  constructor() {
    /** @type {Record<string, string[]>} */
    this.playlists = { [PLAYLIST_ID]: [t('P1'), t('P2'), t('P3'), t('P4')] };
    /** @type {string | null} */
    this.contextUri = PLAYLIST;
    /** @type {string | null} */
    this.current = t('P2');
    /** Where the playlist stands; differs from `current` while a hand-queued song plays. */
    this.contextItem = t('P2');
    this.progressMs = 42_000;
    this.playing = true;
    /** @type {'off' | 'track' | 'context'} */
    this.repeat = 'context';
    this.shuffle = false;
    this.volume = 60;
    this.supportsVolume = true;
    /** @type {string[]} */
    this.userQueue = [];
    /** Spotify variant that forgets the hand-made queue when a single track is played. */
    this.dropsQueueOnPlayTrack = false;
    this.volumeForbidden = false;
    this.ignorePlayTrack = false;
    /** @type {string | null} */
    this.activeDeviceId = 'speaker';
    this.devices = [{ id: 'speaker', name: 'Speaker', type: 'Speaker', isActive: true, isRestricted: false }];
    /** @type {string[]} */
    this.calls = [];
    /** @type {any[]} */
    this.playContextCalls = [];
    /** @type {number[]} */
    this.volumes = [];
    /** @type {string[]} */
    this.queued = [];
  }

  /** @param {string | undefined} deviceId */
  #require(deviceId) {
    if (!this.activeDeviceId) throw new NoActiveDeviceError();
    if (deviceId && !this.devices.some((d) => d.id === deviceId)) throw new NoActiveDeviceError();
  }

  async getPlayback() {
    this.calls.push('getPlayback');
    if (!this.activeDeviceId) return null;
    return {
      trackId: this.current?.split(':')[2] ?? null,
      itemUri: this.current,
      linkedFromUri: null,
      contextUri: this.contextUri,
      progressMs: this.progressMs,
      durationMs: 200_000,
      isPlaying: this.playing,
      repeatState: this.repeat,
      shuffle: this.shuffle,
      device: { id: this.activeDeviceId, name: 'Speaker', volumePercent: this.volume, supportsVolume: this.supportsVolume },
    };
  }

  /** @param {string} uri @param {string} [deviceId] */
  async playTrack(uri, deviceId) {
    this.calls.push(`playTrack:${deviceId}`);
    this.#require(deviceId);
    if (this.ignorePlayTrack) return;
    if (this.dropsQueueOnPlayTrack) this.userQueue = [];
    this.contextUri = null;
    this.current = uri;
    this.progressMs = 0;
    this.playing = true;
  }

  /** @param {string} contextUri @param {{ itemUri?: string, positionMs?: number, deviceId?: string }} [start] */
  async playContext(contextUri, start = {}) {
    this.calls.push('playContext');
    this.#require(start.deviceId);
    const items = this.playlists[contextUri.split(':')[2]];
    if (start.itemUri && !items.includes(start.itemUri)) throw new SpotifyApiError(404, null, 'Offset not found');
    this.playContextCalls.push({ contextUri, ...start });
    this.contextUri = contextUri;
    this.current = start.itemUri ?? items[0];
    this.contextItem = this.current;
    this.progressMs = start.positionMs ?? 0;
    this.playing = true;
  }

  /** @param {'off' | 'track' | 'context'} state */
  async setRepeat(state) {
    this.calls.push(`repeat:${state}`);
    this.repeat = state;
  }

  /** @param {boolean} on */
  async setShuffle(on) {
    this.calls.push(`shuffle:${on}`);
    this.shuffle = on;
  }

  /** @param {number} percent */
  async setVolume(percent) {
    if (this.volumeForbidden) throw new SpotifyApiError(403, null, 'Cannot control device volume');
    this.volumes.push(Math.round(percent));
    this.volume = Math.round(percent);
  }

  async getQueue() {
    const items = this.contextUri ? this.playlists[this.contextUri.split(':')[2]] : [];
    const index = this.contextItem ? items.indexOf(this.contextItem) : -1;
    return [...this.userQueue, ...items.slice(index + 1)];
  }

  /** @param {string} uri */
  async addToQueue(uri) {
    this.queued.push(uri);
    this.userQueue.push(uri);
  }

  /** @param {string} id */
  async getPlaylistItemUris(id) {
    return [...this.playlists[id]];
  }

  async getDevices() {
    return this.devices;
  }

  /** @param {string} deviceId */
  async transferPlayback(deviceId) {
    this.calls.push(`transfer:${deviceId}`);
    this.activeDeviceId = deviceId;
  }

  async pause() {
    this.calls.push('pause');
    this.playing = false;
  }

  async resume() {
    this.calls.push('resume');
    this.playing = true;
  }
}

describe('RoundService', () => {
  /** @type {FakeSpotify} */
  let spotify;
  /** @type {MemoryStorage} */
  let storage;
  /** @type {SettingsStore} */
  let settings;
  /** @type {ReturnType<typeof createFakeClock>} */
  let clock;
  /** @type {RoundWarning[]} */
  let warnings;

  const createService = () => {
    const service = new RoundService({
      player: /** @type {any} */ (spotify),
      settings,
      store: new JsonStore(storage),
      sleep: clock.sleep,
      now: clock.now,
    });
    service.onError((warning) => warnings.push(warning));
    return service;
  };

  beforeEach(() => {
    spotify = new FakeSpotify();
    storage = new MemoryStorage();
    settings = new SettingsStore(new JsonStore(storage));
    clock = createFakeClock();
    warnings = [];
  });

  it('starts the card song on the active device, on repeat', async () => {
    const rounds = createService();

    const result = await rounds.startRound({ uri: CARD });

    assert.equal(result, undefined);
    assert.equal(rounds.getState(), 'IN_ROUND');
    assert.equal(spotify.current, CARD);
    assert.equal(spotify.repeat, 'track');
    assert.ok(spotify.calls.includes('playTrack:speaker'));
  });

  it('fades the music out and restores the volume', async () => {
    await createService().startRound({ uri: CARD });

    assert.deepEqual(spotify.volumes, [45, 30, 15, 0, 60]);
  });

  it('plays without fading when the device refuses volume changes', async () => {
    spotify.volumeForbidden = true;
    await createService().startRound({ uri: CARD });

    assert.equal(spotify.current, CARD);
    assert.deepEqual(warnings, []);
  });

  it('returns to the same song and position in the playlist, with repeat and shuffle restored', async () => {
    spotify.shuffle = true;
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    spotify.shuffle = false;

    await rounds.endRound();

    assert.equal(rounds.getState(), 'IDLE');
    assert.deepEqual(spotify.playContextCalls, [
      { contextUri: PLAYLIST, itemUri: t('P2'), positionMs: 42_000, deviceId: 'speaker' },
    ]);
    assert.equal(spotify.repeat, 'context');
    assert.equal(spotify.shuffle, true);
    assert.equal(storage.length, 2, 'only the remembered device and the last snapshot are left');
  });

  it('keeps the way back when a second card is scanned in the same round', async () => {
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    await rounds.startRound({ uri: CARD_2 });

    assert.equal(spotify.current, CARD_2);
    await rounds.endRound();
    assert.equal(spotify.current, t('P2'));
    assert.equal(spotify.progressMs, 42_000);
  });

  it('survives a reload in the middle of a round', async () => {
    await createService().startRound({ uri: CARD });

    const reloaded = createService();
    assert.equal(reloaded.getState(), 'IN_ROUND');
    await reloaded.endRound();
    assert.equal(spotify.current, t('P2'));
  });

  it('does not touch the queue when Spotify kept it', async () => {
    spotify.userQueue = [t('M1'), t('M2')];
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    await rounds.endRound();

    assert.deepEqual(spotify.queued, []);
    assert.deepEqual((await spotify.getQueue()).slice(0, 3), [t('M1'), t('M2'), t('P3')]);
  });

  it('re-queues hand-queued songs in order when Spotify dropped them', async () => {
    spotify.userQueue = [t('M1'), t('M2')];
    spotify.dropsQueueOnPlayTrack = true;
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    await rounds.endRound();

    assert.deepEqual(spotify.queued, [t('M1'), t('M2')]);
  });

  it('lets songs added to the playlist during the round play later', async () => {
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    spotify.playlists[PLAYLIST_ID].push(t('NEW'));
    await rounds.endRound();

    assert.equal(spotify.contextUri, PLAYLIST, 'the playlist itself is resumed, not a copy of its songs');
    assert.ok((await spotify.getQueue()).includes(t('NEW')));
  });

  it('starts the playlist from the top and warns when the interrupted song is gone', async () => {
    const rounds = createService();
    await rounds.startRound({ uri: CARD });
    spotify.playlists[PLAYLIST_ID] = [t('P1'), t('P3')];

    await rounds.endRound();

    assert.equal(spotify.current, t('P1'));
    assert.deepEqual(
      warnings.map((w) => w.code),
      ['RESUMED_FROM_START'],
    );
  });

  it('only pauses at the end when no playlist was playing', async () => {
    spotify.contextUri = 'spotify:album:abc';
    spotify.repeat = 'off';
    const rounds = createService();
    await rounds.startRound({ uri: CARD });

    await rounds.endRound();

    assert.equal(rounds.getState(), 'IDLE');
    assert.deepEqual(spotify.playContextCalls, []);
    assert.equal(spotify.playing, false);
    assert.equal(spotify.repeat, 'off');
  });

  it('reports a song that does not start', async () => {
    spotify.ignorePlayTrack = true;
    await assert.rejects(createService().startRound({ uri: CARD }), TrackNotReachedError);
  });

  it('re-activates the remembered device when none is active', async () => {
    settings.setDevice({ id: 'speaker', name: 'Speaker' });
    spotify.activeDeviceId = null;
    const rounds = createService();

    await rounds.startRound({ uri: CARD });

    assert.ok(spotify.calls.includes('transfer:speaker'));
    assert.equal(spotify.current, CARD);
  });

  it('asks for a device when the remembered one is offline', async () => {
    spotify.activeDeviceId = null;
    await assert.rejects(createService().startRound({ uri: CARD }), NoActiveDeviceError);
  });

  describe('when a hand-queued song was interrupted', () => {
    beforeEach(() => {
      // M1 was queued by hand and plays; M2 waits in the queue, then P3 is due.
      spotify.current = t('M1');
      spotify.contextItem = t('P2');
      spotify.userQueue = [t('M2')];
      spotify.progressMs = 61_000;
    });

    it('goes on with the playlist song due after the queue, keeping the rest of the queue', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });

      await rounds.endRound();

      assert.deepEqual(spotify.playContextCalls, [
        { contextUri: PLAYLIST, itemUri: t('P3'), positionMs: 0, deviceId: 'speaker' },
      ]);
      assert.equal(spotify.current, t('P3'));
      assert.deepEqual((await spotify.getQueue()).slice(0, 2), [t('M2'), t('P4')]);
      assert.deepEqual(spotify.queued, [], 'nothing queued twice');
      assert.deepEqual(warnings, []);
    });

    it('re-queues the rest of the queue if Spotify dropped it', async () => {
      spotify.dropsQueueOnPlayTrack = true;
      const rounds = createService();
      await rounds.startRound({ uri: CARD });

      await rounds.endRound();

      assert.equal(spotify.current, t('P3'));
      assert.deepEqual(spotify.queued, [t('M2')]);
    });

    it('also does so via restoreLastContext', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      await rounds.endRound();
      spotify.current = t('P1');
      spotify.playContextCalls = [];

      await rounds.restoreLastContext();

      assert.equal(spotify.current, t('P3'));
      assert.equal(spotify.progressMs, 0);
    });

    it('returns the usual way when the playlist cannot be read', async () => {
      spotify.getPlaylistItemUris = async () => {
        throw new SpotifyApiError(500, null, 'boom');
      };
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      assert.equal(spotify.current, CARD);

      await rounds.endRound();
      assert.ok(!spotify.playContextCalls.some((call) => call.itemUri === t('P3')));
    });
  });

  describe('restoreLastContext', () => {
    it('plays the playlist again where the last round interrupted it, after the round ended', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      await rounds.endRound();
      // The automatic return went somewhere else.
      spotify.current = t('P4');
      spotify.progressMs = 5_000;
      spotify.repeat = 'off';
      spotify.playContextCalls = [];

      assert.equal(await rounds.restoreLastContext(), true);

      assert.deepEqual(spotify.playContextCalls, [
        { contextUri: PLAYLIST, itemUri: t('P2'), positionMs: 42_000, deviceId: 'speaker' },
      ]);
      assert.equal(spotify.repeat, 'context');
    });

    it('survives a reload', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      await rounds.endRound();
      spotify.current = t('P4');

      assert.equal(await createService().restoreLastContext(), true);
      assert.equal(spotify.current, t('P2'));
    });

    it('ends a running round the usual way', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });

      assert.equal(await rounds.restoreLastContext(), true);
      assert.equal(rounds.getState(), 'IDLE');
      assert.equal(spotify.current, t('P2'));
    });

    it('does nothing without a remembered playlist', async () => {
      assert.equal(await createService().restoreLastContext(), false);
      assert.ok(!spotify.calls.includes('playContext'));
    });

    it('remembers the newest round, not the first', async () => {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      await rounds.endRound();
      spotify.current = t('P3');
      spotify.progressMs = 7_000;
      await rounds.startRound({ uri: CARD_2 });
      await rounds.endRound();
      spotify.current = t('P1');

      await rounds.restoreLastContext();
      assert.equal(spotify.current, t('P3'));
      assert.equal(spotify.progressMs, 7_000);
    });
  });

  it('ignores endRound outside a round', async () => {
    await createService().endRound();
    assert.deepEqual(spotify.calls, []);
  });

  describe('when the card song ends', () => {
    const DURATION = 200_000;

    /** Starts a round and moves the card song to the given position. */
    async function roundAt(/** @type {number} */ progressMs, playing = true) {
      const rounds = createService();
      await rounds.startRound({ uri: CARD });
      spotify.progressMs = progressMs;
      spotify.playing = playing;
      return rounds;
    }

    it('checks rarely while the song is far from its end', async () => {
      const rounds = await roundAt(10_000);

      assert.equal(await rounds.checkRoundEnd(), 5_000);
      assert.equal(rounds.getState(), 'IN_ROUND');
    });

    it('checks again just before the end', async () => {
      const rounds = await roundAt(DURATION - 3_000);

      assert.equal(await rounds.checkRoundEnd(), 2_300);
    });

    it('returns to the playlist just before the end', async () => {
      const rounds = await roundAt(DURATION - 500);

      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(rounds.getState(), 'IDLE');
      assert.equal(spotify.current, t('P2'));
      assert.equal(spotify.progressMs, 42_000);
      assert.equal(spotify.repeat, 'context');
    });

    it('returns to where the playlist is now when the same card is scanned again later', async () => {
      const rounds = await roundAt(DURATION - 500);
      await rounds.checkRoundEnd();
      // The playlist moved on to the next song.
      spotify.current = t('P3');
      spotify.progressMs = 20_000;
      clock.advance(60_000);

      await rounds.startRound({ uri: CARD });
      spotify.progressMs = DURATION - 500;
      assert.equal(await rounds.checkRoundEnd(), null);

      assert.equal(spotify.current, t('P3'));
      assert.equal(spotify.progressMs, 20_000);
    });

    it('does not end a new round of the same card because of the progress of the previous round', async () => {
      const rounds = await roundAt(DURATION - 10_000);
      await rounds.checkRoundEnd();
      await rounds.endRound();
      clock.advance(60_000);

      await rounds.startRound({ uri: CARD });
      spotify.progressMs = 2_000;

      assert.notEqual(await rounds.checkRoundEnd(), null);
      assert.equal(rounds.getState(), 'IN_ROUND');
    });

    it('returns to the playlist when the end was missed and the song started over', async () => {
      const rounds = await roundAt(DURATION - 2_000);
      await rounds.checkRoundEnd();
      clock.advance(60_000);
      spotify.progressMs = 58_000;

      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(spotify.current, t('P2'));
    });

    it('returns to the playlist when the song was skipped to its end and started over before the next check', async () => {
      const rounds = await roundAt(10_000);
      await rounds.checkRoundEnd();
      // Seeked to the last seconds in the Spotify app; the song ended and repeats.
      clock.advance(4_000);
      spotify.progressMs = 2_000;

      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(spotify.current, t('P2'));
    });

    it('returns to the playlist when crossfade restarted the song early', async () => {
      const rounds = await roundAt(DURATION - 10_000);
      await rounds.checkRoundEnd();
      // Crossfade of 6 s: the repeat started 6 s before the end, 3.3 s ago.
      clock.advance(9_300);
      spotify.progressMs = 3_300;

      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(spotify.current, t('P2'));
    });

    it('switches back before the crossfade starts when crossfade is configured', async () => {
      const rounds = new RoundService({
        player: /** @type {any} */ (spotify),
        settings,
        store: new JsonStore(storage),
        sleep: clock.sleep,
        now: clock.now,
        options: { crossfadeMs: 6_000 },
      });
      await rounds.startRound({ uri: CARD });
      spotify.progressMs = DURATION - 10_000;

      assert.equal(await rounds.checkRoundEnd(), 3_300);
      spotify.progressMs = DURATION - 6_500;
      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(spotify.current, t('P2'));
    });

    it('keeps the round when someone seeks back in the song', async () => {
      const rounds = await roundAt(100_000);
      await rounds.checkRoundEnd();
      clock.advance(1_000);
      spotify.progressMs = 20_000;

      assert.notEqual(await rounds.checkRoundEnd(), null);
      assert.equal(rounds.getState(), 'IN_ROUND');
    });

    it('waits while the song is paused near its end', async () => {
      const rounds = await roundAt(DURATION - 500, false);

      assert.equal(await rounds.checkRoundEnd(), 5_000);
      assert.equal(rounds.getState(), 'IN_ROUND');
    });

    it('leaves music alone that someone else started meanwhile', async () => {
      const rounds = await roundAt(DURATION - 500);
      spotify.current = t('OTHER');

      assert.equal(await rounds.checkRoundEnd(), 5_000);
      assert.equal(rounds.getState(), 'IN_ROUND');
      assert.deepEqual(spotify.playContextCalls, []);
    });

    it('does not interfere with a card that is just being started', async () => {
      const rounds = await roundAt(DURATION - 500);
      const starting = rounds.startRound({ uri: CARD_2 });

      assert.equal(await rounds.checkRoundEnd(), 900);
      await starting;
      assert.equal(spotify.current, CARD_2);
    });

    it('stops watching without a round', async () => {
      assert.equal(await createService().checkRoundEnd(), null);
    });

    it('can be switched off', async () => {
      const rounds = new RoundService({
        player: /** @type {any} */ (spotify),
        settings,
        store: new JsonStore(storage),
        sleep: clock.sleep,
        now: clock.now,
        options: { autoEnd: false },
      });
      await rounds.startRound({ uri: CARD });
      spotify.progressMs = DURATION - 500;

      assert.equal(await rounds.checkRoundEnd(), null);
      assert.equal(rounds.getState(), 'IN_ROUND');
    });

    it('lets "next card" after the automatic return do nothing more', async () => {
      const rounds = await roundAt(DURATION - 500);
      await rounds.checkRoundEnd();

      await rounds.endRound();
      assert.equal(spotify.playContextCalls.length, 1);
    });
  });
});
