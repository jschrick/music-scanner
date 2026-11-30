/**
 * User settings that stay on this device: the Spotify Client ID and the
 * preferred playback device.
 *
 * @module storage/settings-store
 */

/** @typedef {import('./json-store.js').JsonStore} JsonStore */

/**
 * @typedef {object} SavedDevice
 * @property {string} id Spotify Connect device ID.
 * @property {string} name Human-readable device name, shown in the UI.
 */

const KEY_CLIENT_ID = 'client-id';
const KEY_DEVICE = 'device';

/** Spotify Client IDs are 32 lowercase hex characters. */
const CLIENT_ID_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Checks the format of a Spotify Client ID (not whether it exists).
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isValidClientId(value) {
  return CLIENT_ID_PATTERN.test(value);
}

export class SettingsStore {
  #store;

  /** @param {JsonStore} store */
  constructor(store) {
    this.#store = store;
  }

  /** @returns {string | null} */
  getClientId() {
    return this.#store.get(KEY_CLIENT_ID);
  }

  /**
   * @param {string} clientId
   * @throws {RangeError} If the value is not a well-formed Client ID.
   */
  setClientId(clientId) {
    const normalized = clientId.trim().toLowerCase();
    if (!isValidClientId(normalized)) throw new RangeError('Invalid Spotify Client ID');
    this.#store.set(KEY_CLIENT_ID, normalized);
  }

  /** @returns {SavedDevice | null} */
  getDevice() {
    return this.#store.get(KEY_DEVICE);
  }

  /** @param {SavedDevice} device */
  setDevice(device) {
    this.#store.set(KEY_DEVICE, { id: device.id, name: device.name });
  }

  /** Removes everything this store owns. */
  clear() {
    this.#store.remove(KEY_CLIENT_ID);
    this.#store.remove(KEY_DEVICE);
  }
}
