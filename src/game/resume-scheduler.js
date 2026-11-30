/**
 * Drives {@link import('./playback-service.js').PlaybackService#checkResume}
 * with self-adjusting timers: rarely while a song is far from its end, then
 * precisely when it is about to finish.
 *
 * Runs independently of which screen is visible, so the playlist resumes
 * even while someone is in the settings.
 *
 * @module game/resume-scheduler
 */

import { RESUME } from '../config.js';
import { NO_LOG } from '../core/diagnostics.js';
import { AuthRequiredError } from '../spotify/errors.js';

export class ResumeScheduler {
  #check;
  #setTimeout;
  #clearTimeout;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #timer;
  #failures = 0;
  #log;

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
    this.#log = log;
    this.#check = check;
    this.#setTimeout = setTimeout;
    this.#clearTimeout = clearTimeout;
  }

  /** (Re)starts checking, e.g. right after a scanned song started. */
  kick() {
    this.#failures = 0;
    this.#schedule(RESUME.minCheckIntervalMs);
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
      this.#log.add('resume.check-failed', {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        attempt: this.#failures,
      });
      // Without a session or after repeated failures, the resume is given up quietly:
      // it is a convenience, not worth interrupting the game for.
      if (error instanceof AuthRequiredError || this.#failures >= RESUME.maxFailures) return;
      this.#schedule(RESUME.retryDelayMs);
    }
  }
}
