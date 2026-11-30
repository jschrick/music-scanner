import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DiagnosticsLog, describeUri } from '../src/core/diagnostics.js';
import { JsonStore } from '../src/storage/json-store.js';
import { MemoryStorage } from './helpers.js';

describe('DiagnosticsLog', () => {
  it('formats entries as lines with key=value details', () => {
    const log = new DiagnosticsLog({ store: new JsonStore(new MemoryStorage()), now: () => 0 });

    log.add('resume.start', { reason: 'song ending', skipped: undefined });

    assert.match(log.toText(), /^\d{2}:\d{2}:\d{2} resume\.start reason=song ending$/);
  });

  it('survives a reload', () => {
    const store = new JsonStore(new MemoryStorage());
    new DiagnosticsLog({ store }).add('app.hidden');

    assert.match(new DiagnosticsLog({ store }).toText(), /app\.hidden/);
  });

  it('keeps only the newest entries', () => {
    const log = new DiagnosticsLog({ store: new JsonStore(new MemoryStorage()), max: 2 });

    log.add('one');
    log.add('two');
    log.add('three');

    assert.deepEqual(log.toText().split('\n').map((line) => line.split(' ')[1]), ['two', 'three']);
  });

  it('can be cleared', () => {
    const log = new DiagnosticsLog({ store: new JsonStore(new MemoryStorage()) });
    log.add('one');
    log.clear();
    assert.equal(log.toText(), '');
  });
});

describe('describeUri', () => {
  it('shows the kind and a short ID prefix only', () => {
    assert.equal(describeUri('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), 'playlist:37i9');
  });

  it('recognises Liked Songs', () => {
    assert.equal(describeUri('spotify:user:someone:collection'), 'liked-songs');
  });

  it('handles a missing URI', () => {
    assert.equal(describeUri(null), 'none');
  });
});
