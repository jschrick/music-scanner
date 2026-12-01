/**
 * Drives {@link import('./round-service.js').RoundService#checkRoundEnd}
 * with self-adjusting timers: rarely while the card's song is far from its
 * end, then precisely when it is about to finish.
 *
 * Runs independently of which screen is visible, so the playlist returns
 * even while someone is in the settings. Browsers freeze timers in the
 * background; {@link RoundWatcher#kick} catches up once the app is back.
 *
 * @module game/round-watcher
 */

import { ROUND } from '../config.js';
import { NO_LOG } from '../core/diagnostics.js';
import { AuthRequiredError } from '../spotify/errors.js';

export class RoundWatcher {
  #check;
  #setTimeout;
  #clearTimeout;
  #log;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #timer;
  #failures = 0;

  /**
   * @param {object} deps
   * @param {() => Promise<number | null>} deps.check Returns the delay until the next check, or `null` when done.
   * @param {typeof setTimeout} [deps.setTimeout]
   * @param {typeof clearTimeout} [deps.clearTimeout]
   * @param {import('../core/diagnostics.js').Logger} [deps.log]
   */
  constructor({
    check,
    // Wrapped: browsers throw "Illegal invocation" when timer functions are called as methods.
    setTimeout = (callback, delay) => globalThis.setTimeout(callback, delay),
    clearTimeout = (handle) => globalThis.clearTimeout(handle),
    log = NO_LOG,
  }) {
    this.#check = check;
    this.#setTimeout = setTimeout;
    this.#clearTimeout = clearTimeout;
    this.#log = log;
  }

  /** (Re)starts watching, e.g. right after a card's song started or the app came back. */
  kick() {
    this.#failures = 0;
    this.#schedule(ROUND.minCheckMs);
  }

  stop() {
    this.#clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  /** @param {number} delayMs */
  #schedule(delayMs) {
    this.stop();
    this.#timer = this.#setTimeout(() => void this.#run(), delayMs);
  }

  async #run() {
    this.#timer = undefined;
    try {
      const next = await this.#check();
      this.#failures = 0;
      if (next !== null) this.#schedule(next);
    } catch (error) {
      this.#failures += 1;
      this.#log.add('round.check-failed', {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        attempt: this.#failures,
      });
      // Without a session or after repeated failures, give up quietly: the song
      // keeps repeating and "next card" still returns to the playlist.
      if (error instanceof AuthRequiredError || this.#failures >= ROUND.maxCheckFailures) return;
      this.#schedule(ROUND.checkRetryMs);
    }
  }
}
