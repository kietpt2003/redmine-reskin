import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const original = join(root, 'docs/logo/favicon.ico');
const publicLogo = join(root, 'apps/web/public/brand/estuary-logo.png');
const output = join(root, 'apps/desktop/src-tauri/icons');
const temp = mkdtempSync(join(tmpdir(), 'redmine-brand-'));

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.status}`);
}

try {
  mkdirSync(dirname(publicLogo), { recursive: true });
  if (process.argv[2]) {
    copyFileSync(process.argv[2], publicLogo);
  } else if (process.platform === 'darwin') {
    // Codec conversion only. Keep the source mark, colors and alpha unchanged.
    run('sips', ['-s', 'format', 'png', original, '--out', publicLogo]);
  } else {
    throw new Error(
      'Pass a PNG export of docs/logo/favicon.ico: npm run icons -- path/to/logo.png',
    );
  }
  copyFileSync(original, join(root, 'apps/web/public/favicon.ico'));
  const png = readFileSync(publicLogo).toString('base64');
  const source = join(temp, 'app-icon.svg');
  writeFileSync(
    source,
    `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><image href="data:image/png;base64,${png}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="xMidYMid meet"/></svg>`,
  );
  const generated = join(temp, 'icons');
  run(process.execPath, [
    join(root, 'node_modules/@tauri-apps/cli/tauri.js'),
    'icon',
    source,
    '--output',
    generated,
  ]);
  mkdirSync(output, { recursive: true });
  for (const name of [
    'icon.png',
    'icon.icns',
    'icon.ico',
    '32x32.png',
    '64x64.png',
    '128x128.png',
    '128x128@2x.png',
  ]) {
    copyFileSync(join(generated, name), join(output, name));
  }
  console.log('Brand synced: original favicon, web logo, macOS ICNS and Windows ICO.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
