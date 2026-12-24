import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Highest version among commit subjects written as `[1.2.3][branch] - Description`. */
export function versionFromSubjects(subjects) {
  const versions = subjects
    .map((subject) => /^\[(\d+)\.(\d+)\.(\d+)\]\[/.exec(subject)?.slice(1, 4).map(Number))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return versions.at(-1)?.join('.') ?? null;
}

/** Version and commit shown in the UI. Git is the source; package.json is used without history. */
export function appVersion({ cwd = root, env = process.env, fallback } = {}) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 60_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  const packageVersion =
    fallback ?? JSON.parse(readFileSync(`${root}package.json`, 'utf8')).version;
  try {
    // Hosted builds clone only the latest commit, which may be a merge without a version.
    if (
      (env.CI || env.CF_PAGES || env.WORKERS_CI) &&
      git('rev-parse', '--is-shallow-repository') === 'true'
    ) {
      try {
        git('fetch', '--unshallow', '--quiet');
      } catch {
        console.warn('Git history is incomplete; the version falls back to package.json.');
      }
    }
    const shallow = git('rev-parse', '--is-shallow-repository') === 'true';
    const version = shallow ? null : versionFromSubjects(git('log', '--format=%s').split('\n'));
    return {
      version: version ?? packageVersion,
      commit: git('rev-parse', '--short=7', 'HEAD'),
    };
  } catch {
    const commit = env.CF_PAGES_COMMIT_SHA || env.WORKERS_CI_COMMIT_SHA || env.GITHUB_SHA || '';
    return { version: packageVersion, commit: commit.slice(0, 7) };
  }
}
