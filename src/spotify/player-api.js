/**
 * Typed wrappers for the Spotify player endpoints used by the game.
 *
 * Responses are reduced to the fields the app needs. Track names, artists and
 * artwork are dropped right here, so they cannot leak into the UI or logs.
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

/**
 * @typedef {object} PlaybackSnapshot
 * @property {string | null} trackId ID of the current item, `null` for ads, episodes or nothing.
 * @property {boolean} isPlaying
 */

/**
 * @typedef {object} PlayerStatus
 * @property {boolean} isPlaying
 * @property {string | null} deviceName Name of the active device, `null` if none is active.
 */

export class PlayerApi {
  #client;

  /** @param {SpotifyApiClient} client */
  constructor(client) {
    this.#client = client;
  }

  /**
   * @param {string} uri `spotify:track:<id>`
   * @param {string} [deviceId]
   */
  async addToQueue(uri, deviceId) {
    await this.#client.request('POST', '/me/player/queue', { query: { uri, device_id: deviceId } });
  }

  /** @param {string} [deviceId] */
  async skipToNext(deviceId) {
    await this.#client.request('POST', '/me/player/next', { query: { device_id: deviceId } });
  }

  /**
   * @returns {Promise<PlaybackSnapshot>} Snapshot of what is playing right now.
   */
  async getCurrentlyPlaying() {
    const json = await this.#client.request('GET', '/me/player/currently-playing', {
      query: { market: 'from_token' },
    });
    return {
      trackId: json?.item?.type === 'track' ? json.item.id : null,
      isPlaying: Boolean(json?.is_playing),
    };
  }

  /**
   * @returns {Promise<PlayerStatus>} Active device and play state, without any track data.
   */
  async getStatus() {
    const json = await this.#client.request('GET', '/me/player');
    return {
      isPlaying: Boolean(json?.is_playing),
      deviceName: json?.device?.name ?? null,
    };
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

  async pause() {
    await this.#client.request('PUT', '/me/player/pause');
  }

  /** Resumes the current context where it was paused. */
  async resume() {
    await this.#client.request('PUT', '/me/player/play');
  }

  /** @param {number} positionMs */
  async seek(positionMs) {
    await this.#client.request('PUT', '/me/player/seek', { query: { position_ms: positionMs } });
  }
}
