/**
 * Test doubles shared by the unit tests.
 */

/** In-memory implementation of the Web Storage interface. */
export class MemoryStorage {
  #data = new Map();

  get length() {
    return this.#data.size;
  }

  /** @param {number} index */
  key(index) {
    return [...this.#data.keys()][index] ?? null;
  }

  /** @param {string} key */
  getItem(key) {
    return this.#data.has(key) ? this.#data.get(key) : null;
  }

  /** @param {string} key @param {string} value */
  setItem(key, value) {
    this.#data.set(key, String(value));
  }

  /** @param {string} key */
  removeItem(key) {
    this.#data.delete(key);
  }

  clear() {
    this.#data.clear();
  }
}

/**
 * A clock whose `sleep` advances time instantly, so polling code runs without real delays.
 */
export function createFakeClock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    /** @param {number} ms */
    sleep: async (ms) => {
      now += ms;
    },
    /** @param {number} ms */
    advance: (ms) => {
      now += ms;
    },
  };
}

/**
 * Builds a JSON response like the Spotify API would send.
 *
 * @param {number} status
 * @param {unknown} [body]
 * @param {Record<string, string>} [headers]
 */
export function jsonResponse(status, body, headers = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
