import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ScanGate } from '../src/core/scan-gate.js';
import { createFakeClock } from './helpers.js';

describe('ScanGate', () => {
  it('accepts a payload once within the window', () => {
    const clock = createFakeClock();
    const gate = new ScanGate({ windowMs: 5_000, now: clock.now });

    assert.equal(gate.tryAccept('a'), true);
    clock.advance(4_999);
    assert.equal(gate.tryAccept('a'), false);
  });

  it('accepts the same payload again after the window', () => {
    const clock = createFakeClock();
    const gate = new ScanGate({ windowMs: 5_000, now: clock.now });

    gate.tryAccept('a');
    clock.advance(5_000);
    assert.equal(gate.tryAccept('a'), true);
  });

  it('does not extend the window on rejected repeats', () => {
    const clock = createFakeClock();
    const gate = new ScanGate({ windowMs: 5_000, now: clock.now });

    gate.tryAccept('a');
    clock.advance(3_000);
    gate.tryAccept('a');
    clock.advance(2_000);
    assert.equal(gate.tryAccept('a'), true);
  });

  it('treats different payloads independently', () => {
    const gate = new ScanGate({ windowMs: 5_000, now: createFakeClock().now });

    assert.equal(gate.tryAccept('a'), true);
    assert.equal(gate.tryAccept('b'), true);
  });

  it('forgets everything on reset', () => {
    const gate = new ScanGate({ windowMs: 5_000, now: createFakeClock().now });

    gate.tryAccept('a');
    gate.reset();
    assert.equal(gate.tryAccept('a'), true);
  });
});
