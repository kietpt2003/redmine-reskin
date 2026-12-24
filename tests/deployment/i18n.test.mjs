import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const vietnamese = /[À-ỹ]/;

async function sources(directory) {
  const entries = await readdir(new URL(directory, root), { recursive: true });
  return entries
    .filter((path) => /\.(rs|ts|mjs)$/.test(path) && !/(^|[\\/])tests(\.rs|[\\/])/.test(path))
    .map((path) => directory + path);
}

test('every fixed Vietnamese server text has an English translation', async () => {
  const translations = await readFile(new URL('apps/web/src/i18n/serverMessages.ts', root), 'utf8');
  const files = (
    await Promise.all(
      ['crates/', 'apps/desktop/src-tauri/src/', 'apps/worker/src/', 'deploy/cloudflare/'].map(
        sources,
      ),
    )
  ).flat();
  const missing = [];
  let checked = 0;
  for (const file of files) {
    const code = (await readFile(new URL(file, root), 'utf8'))
      .replace(/^\s*\/\/.*$/gm, '')
      .split('#[cfg(test)]')[0];
    for (const [text] of code.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g)) {
      const value = text.slice(1, -1);
      if (!vietnamese.test(value)) continue;
      checked++;
      if (!translations.includes(`'${value}':`)) missing.push(`${file}: ${value}`);
    }
  }
  assert.ok(checked > 60, `only ${checked} texts were found`);
  assert.deepEqual(missing, []);
});
