import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { collectArtifacts } from '../../scripts/collect-desktop-artifacts.mjs';

test('collects only native installers and writes matching build metadata and checksums', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'redmine-artifacts-'));
  try {
    const bundleDirectory = join(directory, 'bundle');
    const outputDirectory = join(directory, 'collected');
    await mkdir(join(bundleDirectory, 'nsis'), { recursive: true });
    await writeFile(
      join(bundleDirectory, 'nsis', 'Estuary_0.1.0_x64-setup.exe'),
      'fixture-installer',
    );
    await writeFile(join(bundleDirectory, 'notes.txt'), 'ignore');
    const args = {
      target: 'x86_64-pc-windows-msvc',
      profile: 'debug',
      bundleDirectory,
      outputDirectory,
      version: '0.1.0',
      commit: 'fixture-sha',
      buildId: '123.2',
    };
    const manifest = await collectArtifacts(args);
    assert.equal(manifest.files.length, 1);
    assert.equal(manifest.commit, 'fixture-sha');
    assert.equal(manifest.buildId, '123.2');
    assert.equal(manifest.profile, 'debug');
    assert.equal(
      manifest.files[0].sha256,
      createHash('sha256').update('fixture-installer').digest('hex'),
    );
    assert.match(
      await readFile(join(outputDirectory, 'SHA256SUMS.txt'), 'utf8'),
      /Estuary_0.1.0_x64-setup.exe/,
    );
    assert.equal(
      JSON.parse(await readFile(join(outputDirectory, 'manifest.json'), 'utf8')).target,
      args.target,
    );
    await assert.rejects(
      collectArtifacts({ ...args, target: 'aarch64-apple-darwin' }),
      /No .dmg installers/,
    );
    await assert.rejects(collectArtifacts({ ...args, profile: 'invalid' }), /profile/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
