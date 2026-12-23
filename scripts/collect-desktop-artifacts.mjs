import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? walk(join(directory, entry.name))
        : entry.isFile()
          ? [join(directory, entry.name)]
          : [],
    ),
  );
  return nested.flat();
}
export async function collectArtifacts({
  target,
  profile,
  bundleDirectory,
  outputDirectory,
  version,
  commit,
  buildId,
}) {
  if (!['debug', 'release'].includes(profile)) throw new Error('profile must be debug or release');
  const extension = target.endsWith('apple-darwin')
    ? '.dmg'
    : target.endsWith('pc-windows-msvc')
      ? '.exe'
      : null;
  if (!extension) throw new Error('Unsupported installer target');
  const installers = (await walk(bundleDirectory))
    .filter((path) => path.endsWith(extension))
    .sort();
  if (!installers.length) throw new Error(`No ${extension} installers found in ${bundleDirectory}`);
  await mkdir(outputDirectory, { recursive: true });
  const names = new Set();
  const files = [];
  for (const path of installers) {
    const name = basename(path);
    if (names.has(name)) throw new Error(`Duplicate artifact name: ${name}`);
    names.add(name);
    const body = await readFile(path);
    files.push({
      name,
      bytes: body.byteLength,
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    await copyFile(path, join(outputDirectory, name));
  }
  const manifest = {
    version,
    buildId,
    commit,
    target,
    profile,
    signingExpected: extension === '.dmg' ? 'ad-hoc; not Developer ID/notarized' : 'unsigned',
    files,
  };
  await writeFile(join(outputDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(
    join(outputDirectory, 'SHA256SUMS.txt'),
    files.map((file) => `${file.sha256}  ${file.name}\n`).join(''),
  );
  return manifest;
}
async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const [target, profile = 'debug'] = process.argv.slice(2);
  const pkg = JSON.parse(await readFile(`${root}package.json`, 'utf8'));
  const tauri = JSON.parse(await readFile(`${root}apps/desktop/src-tauri/tauri.conf.json`, 'utf8'));
  if (pkg.version !== tauri.version)
    throw new Error('package.json and tauri.conf.json versions must match');
  if (!['aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-pc-windows-msvc'].includes(target))
    throw new Error('Pass a supported target triple');
  const targetDir = resolve(root, process.env.CARGO_TARGET_DIR || 'target');
  const manifest = await collectArtifacts({
    target,
    profile,
    version: pkg.version,
    commit:
      process.env.GITHUB_SHA ||
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    buildId: process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_RUN_ID}.${process.env.GITHUB_RUN_ATTEMPT || '1'}`
      : new Date().toISOString(),
    bundleDirectory: join(targetDir, target, profile, 'bundle'),
    outputDirectory: `${root}artifacts/desktop/${target}/${profile}`,
  });
  console.log(
    `Collected ${manifest.files.length} installer(s), manifest and SHA256SUMS for ${target}/${profile}.`,
  );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
