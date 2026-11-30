import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RESUME } from '../src/config.js';
import { ResumeScheduler } from '../src/game/resume-scheduler.js';
import { AuthRequiredError } from '../src/spotify/errors.js';

/** Manually driven replacement for setTimeout. */
function createTimers() {
  /** @type {{ fn: () => void, delay: number } | null} */
  let pending = null;
  return {
    setTimeout: /** @type {any} */ ((/** @type {() => void} */ fn, /** @type {number} */ delay) => {
      pending = { fn, delay };
      return 1;
    }),
    clearTimeout: /** @type {any} */ (() => {
      pending = null;
    }),
    get pendingDelay() {
      return pending?.delay ?? null;
    },
    /** Runs the pending timer and waits for the async work it starts. */
    async fire() {
      const current = pending;
      pending = null;
      current?.fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

describe('ResumeScheduler', () => {
  it('follows the delays returned by the check until it returns null', async () => {
    const timers = createTimers();
    const answers = [5_000, 1_000, null];
    const scheduler = new ResumeScheduler({ check: async () => answers.shift() ?? null, ...timers });

    scheduler.kick();
    assert.equal(timers.pendingDelay, RESUME.minCheckIntervalMs);
    await timers.fire();
    assert.equal(timers.pendingDelay, 5_000);
    await timers.fire();
    assert.equal(timers.pendingDelay, 1_000);
    await timers.fire();
    assert.equal(timers.pendingDelay, null);
  });

  it('retries after failures and gives up after too many', async () => {
    const timers = createTimers();
    const scheduler = new ResumeScheduler({
      check: async () => {
        throw new TypeError('offline');
      },
      ...timers,
    });

    scheduler.kick();
    for (let i = 1; i < RESUME.maxFailures; i += 1) {
      await timers.fire();
      assert.equal(timers.pendingDelay, RESUME.retryDelayMs);
    }
    await timers.fire();
    assert.equal(timers.pendingDelay, null);
  });

  it('stops immediately without a session', async () => {
    const timers = createTimers();
    const scheduler = new ResumeScheduler({
      check: async () => {
        throw new AuthRequiredError();
      },
      ...timers,
    });

    scheduler.kick();
    await timers.fire();
    assert.equal(timers.pendingDelay, null);
  });

  it('restarts cleanly when kicked again', async () => {
    const timers = createTimers();
    const scheduler = new ResumeScheduler({ check: async () => 5_000, ...timers });

    scheduler.kick();
    await timers.fire();
    scheduler.kick();
    assert.equal(timers.pendingDelay, RESUME.minCheckIntervalMs);
  });
});
