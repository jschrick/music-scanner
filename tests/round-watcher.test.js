import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ROUND } from '../src/config.js';
import { RoundWatcher } from '../src/game/round-watcher.js';
import { AuthRequiredError } from '../src/spotify/errors.js';

/** Manually driven timers: `fire()` runs the pending callback. */
function fakeTimers() {
  /** @type {{ callback: () => void, delay: number } | null} */
  let pending = null;
  return {
    get delay() {
      return pending?.delay ?? null;
    },
    setTimeout: /** @type {any} */ ((/** @type {() => void} */ callback, /** @type {number} */ delay) => {
      pending = { callback, delay };
      return 1;
    }),
    clearTimeout: /** @type {any} */ (() => {
      pending = null;
    }),
    async fire() {
      const current = pending;
      pending = null;
      current?.callback();
      // Let the async check and its rescheduling settle.
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    },
  };
}

describe('RoundWatcher', () => {
  it('schedules the next check with the delay the check asks for', async () => {
    const timers = fakeTimers();
    const delays = [2_000, 300, null];
    const watcher = new RoundWatcher({ check: async () => delays.shift() ?? null, ...timers });

    watcher.kick();
    assert.equal(timers.delay, ROUND.minCheckMs);
    await timers.fire();
    assert.equal(timers.delay, 2_000);
    await timers.fire();
    assert.equal(timers.delay, 300);
    await timers.fire();
    assert.equal(timers.delay, null);
  });

  it('retries after a failure and gives up after several', async () => {
    const timers = fakeTimers();
    const watcher = new RoundWatcher({
      check: async () => {
        throw new TypeError('Failed to fetch');
      },
      ...timers,
    });

    watcher.kick();
    for (let attempt = 1; attempt < ROUND.maxCheckFailures; attempt += 1) {
      await timers.fire();
      assert.equal(timers.delay, ROUND.checkRetryMs);
    }
    await timers.fire();
    assert.equal(timers.delay, null);
  });

  it('gives up at once without a session', async () => {
    const timers = fakeTimers();
    const watcher = new RoundWatcher({
      check: async () => {
        throw new AuthRequiredError();
      },
      ...timers,
    });

    watcher.kick();
    await timers.fire();
    assert.equal(timers.delay, null);
  });
});
