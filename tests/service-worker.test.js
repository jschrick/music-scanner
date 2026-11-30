import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * Lists all files below a directory as `./`-prefixed paths relative to the repository root.
 *
 * @param {string} dir
 */
async function listFiles(dir) {
  const entries = await readdir(join(ROOT, dir), { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => `./${relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/')}`);
}

describe('service worker', () => {
  it('precaches every app file, so the installed app never mixes versions', async () => {
    const source = await readFile(join(ROOT, 'sw.js'), 'utf8');
    const shell = new Set([...source.matchAll(/'(\.\/[^']*)'/g)].map((match) => match[1]));

    const appFiles = [...(await listFiles('src')), ...(await listFiles('assets'))];
    const missing = appFiles.filter((file) => !shell.has(file));

    assert.deepEqual(missing, []);
  });
});
