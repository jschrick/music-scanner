/**
 * Namespaced JSON persistence on top of the Web Storage API.
 *
 * @module storage/json-store
 */

import { STORAGE_PREFIX } from '../config.js';

export class JsonStore {
  #storage;
  #prefix;

  /**
   * @param {Storage} storage Usually `window.localStorage`; any Storage implementation works.
   * @param {string} [prefix] Namespace for all keys.
   */
  constructor(storage, prefix = STORAGE_PREFIX) {
    this.#storage = storage;
    this.#prefix = prefix;
  }

  /**
   * @template T
   * @param {string} key
   * @returns {T | null} The stored value, or `null` if missing or unreadable.
   */
  get(key) {
    const raw = this.#storage.getItem(this.#prefix + key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  /**
   * @param {string} key
   * @param {unknown} value Must be JSON-serialisable.
   */
  set(key, value) {
    this.#storage.setItem(this.#prefix + key, JSON.stringify(value));
  }

  /** @param {string} key */
  remove(key) {
    this.#storage.removeItem(this.#prefix + key);
  }
}
