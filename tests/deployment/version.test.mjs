import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { appVersion, versionFromSubjects } from '../../scripts/app-version.mjs';
import { selectPeople } from '../../scripts/sync-contributors.mjs';

test('reads the highest version of the commit convention', () => {
  assert.equal(
    versionFromSubjects([
      'Merge pull request #4 from someone/branch',
      'feat(worker): mentions [9.9.9][main]',
      '[0.1.9][main] - Older',
      '[0.1.10][task/A] - Newer',
    ]),
    '0.1.10',
  );
  assert.equal(versionFromSubjects(['Merge']), null);
});

test('uses the repository, or package version and CI commit when Git is unavailable', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'app-version-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  assert.deepEqual(
    appVersion({ cwd, fallback: '1.2.3', env: { CF_PAGES_COMMIT_SHA: 'abcdef0123456789' } }),
    { version: '1.2.3', commit: 'abcdef0' },
  );
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  for (const subject of ['[2.0.1][main] - Add', 'Merge branch'])
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      subject,
    );
  assert.deepEqual(appVersion({ cwd, fallback: '1.2.3', env: {} }), {
    version: '2.0.1',
    commit: git('rev-parse', '--short=7', 'HEAD'),
  });
});

test('the intro lists people only', () => {
  const person = (login, type = 'User') => ({ login, type });
  assert.deepEqual(
    selectPeople([person('a-1'), person('dependabot[bot]', 'Bot'), person('../x')]).map(
      (p) => p.login,
    ),
    ['a-1'],
  );
});
