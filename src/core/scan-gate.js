/**
 * Suppression of repeated scans.
 *
 * A QR code stays in front of the camera for several frames, so the detector
 * reports it many times per second. The gate lets the first report through and
 * swallows repeats of the same payload for a configurable window.
 *
 * @module core/scan-gate
 */

export class ScanGate {
  /** @type {Map<string, number>} payload -> timestamp of last acceptance */
  #lastSeen = new Map();
  #windowMs;
  #now;

  /**
   * @param {object} options
   * @param {number} options.windowMs How long a payload stays blocked after it was accepted.
   * @param {() => number} [options.now] Clock, injectable for tests.
   */
  constructor({ windowMs, now = Date.now }) {
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /**
   * Returns `true` if the payload should be handled, and records it if so.
   *
   * @param {string} payload
   * @returns {boolean}
   */
  tryAccept(payload) {
    const now = this.#now();
    this.#forgetExpired(now);
    if (this.#lastSeen.has(payload)) return false;
    this.#lastSeen.set(payload, now);
    return true;
  }

  /** Forgets all payloads, e.g. when the user explicitly wants to rescan. */
  reset() {
    this.#lastSeen.clear();
  }

  /** @param {number} now */
  #forgetExpired(now) {
    for (const [payload, seenAt] of this.#lastSeen) {
      if (now - seenAt >= this.#windowMs) this.#lastSeen.delete(payload);
    }
  }
}
