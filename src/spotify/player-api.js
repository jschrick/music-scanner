/**
 * Typed wrappers for the Spotify endpoints used by the game.
 *
 * Responses are reduced to IDs, URIs and numbers. Track names, artists and
 * artwork are dropped right here, so they cannot leak into the UI or logs.
 *
 * Every command takes the target device ID: without it, Spotify acts on
 * whatever device it considers active, which is not always the speaker.
 *
 * @module spotify/player-api
 */

/** @typedef {import('./api-client.js').SpotifyApiClient} SpotifyApiClient */

/**
 * @typedef {object} Device
 * @property {string} id
 * @property {string} name
 * @property {string} type e.g. `Smartphone`, `Speaker`, `Computer`.
 * @property {boolean} isActive
 * @property {boolean} isRestricted Restricted devices do not accept Web API commands.
 */

/** @typedef {'off' | 'track' | 'context'} RepeatState */

/**
 * @typedef {object} PlaybackState
 * @property {string | null} trackId ID of the current track, `null` for ads, episodes or nothing.
 * @property {string | null} itemUri URI of the current item.
 * @property {string | null} linkedFromUri URI that was requested, if Spotify substituted a regional version.
 * @property {string | null} contextUri Playlist/album/artist the item is played from, if any.
 * @property {number} progressMs
 * @property {number} durationMs
 * @property {boolean} isPlaying
 * @property {RepeatState} repeatState
 * @property {boolean} shuffle
 * @property {{ id: string, name: string, volumePercent: number | null, supportsVolume: boolean } | null} device
 */

const PAGE_SIZE = 50;

export class PlayerApi {
  #client;

  /** @param {SpotifyApiClient} client */
  constructor(client) {
    this.#client = client;
  }

  /**
   * @returns {Promise<PlaybackState | null>} `null` if no device is active.
   */
  async getPlayback() {
    const json = await this.#client.request('GET', '/me/player', { query: { market: 'from_token' } });
    if (!json) return null;
    const item = json.item;
    const device = json.device;
    return {
      trackId: item?.type === 'track' ? item.id : null,
      itemUri: item?.uri ?? null,
      linkedFromUri: item?.linked_from?.uri ?? null,
      contextUri: json.context?.uri ?? null,
      progressMs: json.progress_ms ?? 0,
      durationMs: item?.duration_ms ?? 0,
      isPlaying: Boolean(json.is_playing),
      repeatState: json.repeat_state ?? 'off',
      shuffle: Boolean(json.shuffle_state),
      device: device?.id
        ? {
            id: device.id,
            name: device.name,
            volumePercent: typeof device.volume_percent === 'number' ? device.volume_percent : null,
            supportsVolume: device.supports_volume !== false,
          }
        : null,
    };
  }

  /**
   * Starts a single track right away, bypassing the user's queue.
   *
   * @param {string} uri `spotify:track:<id>`
   * @param {string} [deviceId]
   */
  async playTrack(uri, deviceId) {
    await this.#client.request('PUT', '/me/player/play', { query: { device_id: deviceId }, body: { uris: [uri] } });
  }

  /**
   * Starts a context (playlist, album, …), optionally at a given item and position.
   *
   * @param {string} contextUri
   * @param {object} [start]
   * @param {string} [start.itemUri] Item inside the context to start with; the first item if omitted.
   * @param {number} [start.positionMs] Position inside that item.
   * @param {string} [start.deviceId]
   */
  async playContext(contextUri, { itemUri, positionMs, deviceId } = {}) {
    /** @type {Record<string, unknown>} */
    const body = { context_uri: contextUri, offset: itemUri ? { uri: itemUri } : { position: 0 } };
    if (positionMs) body.position_ms = Math.max(0, Math.round(positionMs));
    await this.#client.request('PUT', '/me/player/play', { query: { device_id: deviceId }, body });
  }

  /**
   * @param {RepeatState} state
   * @param {string} [deviceId]
   */
  async setRepeat(state, deviceId) {
    await this.#client.request('PUT', '/me/player/repeat', { query: { state, device_id: deviceId } });
  }

  /**
   * @param {boolean} on
   * @param {string} [deviceId]
   */
  async setShuffle(on, deviceId) {
    await this.#client.request('PUT', '/me/player/shuffle', { query: { state: on, device_id: deviceId } });
  }

  /**
   * @param {number} percent 0–100
   * @param {string} [deviceId]
   */
  async setVolume(percent, deviceId) {
    const volume = Math.min(100, Math.max(0, Math.round(percent)));
    await this.#client.request('PUT', '/me/player/volume', { query: { volume_percent: volume, device_id: deviceId } });
  }

  /**
   * @returns {Promise<string[]>} URIs of the upcoming items, as far as Spotify reports them (about 20).
   */
  async getQueue() {
    const json = await this.#client.request('GET', '/me/player/queue');
    return (json?.queue ?? []).map((/** @type {any} */ item) => item?.uri).filter(Boolean);
  }

  /**
   * @param {string} uri
   * @param {string} [deviceId]
   */
  async addToQueue(uri, deviceId) {
    await this.#client.request('POST', '/me/player/queue', { query: { uri, device_id: deviceId } });
  }

  /**
   * Reads a playlist's item URIs in playlist order. Uses `/items`: the older
   * `/tracks` endpoint answers 403 for apps in development mode.
   *
   * @param {string} playlistId
   * @param {number} max Stop after this many items.
   * @returns {Promise<string[]>}
   */
  async getPlaylistItemUris(playlistId, max) {
    /** @type {string[]} */
    const uris = [];
    for (let offset = 0; offset < max; offset += PAGE_SIZE) {
      const json = await this.#client.request('GET', `/playlists/${encodeURIComponent(playlistId)}/items`, {
        query: { limit: PAGE_SIZE, offset, market: 'from_token' },
      });
      const items = json?.items ?? [];
      for (const entry of items) {
        // The item moved from `track` to `item` with the endpoint rename; accept both.
        const uri = (entry?.item ?? entry?.track)?.uri;
        if (uri) uris.push(uri);
      }
      if (items.length < PAGE_SIZE || !json?.next) break;
    }
    return uris.slice(0, max);
  }

  /** @returns {Promise<Device[]>} */
  async getDevices() {
    const json = await this.#client.request('GET', '/me/player/devices');
    return (json?.devices ?? [])
      .filter((/** @type {any} */ d) => d.id)
      .map((/** @type {any} */ d) => ({
        id: d.id,
        name: d.name,
        type: d.type,
        isActive: Boolean(d.is_active),
        isRestricted: Boolean(d.is_restricted),
      }));
  }

  /**
   * Makes the given device the active one.
   *
   * @param {string} deviceId
   * @param {boolean} play Whether to start playing on the new device right away.
   */
  async transferPlayback(deviceId, play) {
    await this.#client.request('PUT', '/me/player', { body: { device_ids: [deviceId], play } });
  }

  /** @param {string} [deviceId] */
  async pause(deviceId) {
    await this.#client.request('PUT', '/me/player/pause', { query: { device_id: deviceId } });
  }

  /**
   * Resumes the current playback where it was paused.
   *
   * @param {string} [deviceId]
   */
  async resume(deviceId) {
    await this.#client.request('PUT', '/me/player/play', { query: { device_id: deviceId } });
  }
}
