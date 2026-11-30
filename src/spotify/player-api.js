/**
 * Typed wrappers for the Spotify player endpoints used by the game.
 *
 * Responses are reduced to IDs, URIs and numbers. Track names, artists and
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
 * @typedef {object} PlaybackState
 * @property {string | null} trackId ID of the current track, `null` for ads, episodes or nothing.
 * @property {string | null} itemUri URI of the current item.
 * @property {string | null} contextUri Playlist/album/artist the item is played from, if any.
 * @property {number} progressMs
 * @property {number} durationMs
 * @property {boolean} isPlaying
 */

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
    return {
      trackId: item?.type === 'track' ? item.id : null,
      itemUri: item?.uri ?? null,
      contextUri: json.context?.uri ?? null,
      progressMs: json.progress_ms ?? 0,
      durationMs: item?.duration_ms ?? 0,
      isPlaying: Boolean(json.is_playing),
    };
  }

  /**
   * Starts a single track right away, bypassing the user's queue.
   *
   * @param {string} uri `spotify:track:<id>`
   */
  async playTrack(uri) {
    await this.#client.request('PUT', '/me/player/play', { body: { uris: [uri] } });
  }

  /**
   * Starts a context (playlist, album, …), optionally at a given item and position.
   *
   * @param {string} contextUri
   * @param {object} [start]
   * @param {string} [start.itemUri] Item inside the context to start with.
   * @param {number} [start.positionMs] Position inside that item.
   */
  async playContext(contextUri, { itemUri, positionMs } = {}) {
    /** @type {Record<string, unknown>} */
    const body = { context_uri: contextUri };
    if (itemUri) body.offset = { uri: itemUri };
    if (positionMs) body.position_ms = Math.max(0, Math.round(positionMs));
    await this.#client.request('PUT', '/me/player/play', { body });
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

  /** Resumes the current playback where it was paused. */
  async resume() {
    await this.#client.request('PUT', '/me/player/play');
  }
}
