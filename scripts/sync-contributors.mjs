// Saves the names and avatars of the GitHub contributors for the intro. They are bundled, so
// the page needs no third-party request (blocked by its CSP) and GitHub limits never affect users.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPOSITORY = 'kietpt2003/redmine-reskin';
const root = fileURLToPath(new URL('../', import.meta.url));
const listFile = `${root}apps/web/src/intro/contributors.json`;
const avatarDirectory = `${root}apps/web/public/contributors`;
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** People only, in GitHub's order (most contributions first). */
export function selectPeople(contributors) {
  return contributors.filter(
    (person) => person.type === 'User' && /^[A-Za-z0-9-]{1,39}$/.test(person.login),
  );
}

async function get(url) {
  const headers = { 'User-Agent': 'redmine-reskin-build' };
  if (process.env.GITHUB_TOKEN && url.hostname === 'api.github.com')
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${url.hostname} answered ${response.status}`);
  return response;
}
const api = async (path) => (await get(new URL(path, 'https://api.github.com'))).json();

async function writeIfChanged(path, body) {
  const current = await readFile(path).catch(() => null);
  if (!current?.equals(body)) await writeFile(path, body);
}

async function sync() {
  const people = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/repos/${REPOSITORY}/contributors?per_page=100&page=${page}`);
    people.push(...selectPeople(batch));
    if (batch.length < 100) break;
  }
  if (!people.length) throw new Error('GitHub returned no contributors');

  // Download everything first: a failure must not leave a half-updated snapshot.
  const files = [];
  const list = [];
  for (const { login, avatar_url } of people) {
    const profile = await api(`/users/${login}`);
    const url = new URL(avatar_url);
    if (url.protocol !== 'https:' || url.hostname !== 'avatars.githubusercontent.com')
      throw new Error(`Unexpected avatar address for ${login}`);
    url.searchParams.set('s', '256');
    const image = await get(url);
    const extension = extensions[image.headers.get('Content-Type')?.split(';')[0]];
    if (!extension) throw new Error(`Unexpected avatar type for ${login}`);
    const name = `${login}.${extension}`;
    files.push({ name, body: Buffer.from(await image.arrayBuffer()) });
    list.push({ login, name: profile.name?.trim() || login, avatar: `/contributors/${name}` });
  }

  await mkdir(avatarDirectory, { recursive: true });
  for (const { name, body } of files) await writeIfChanged(`${avatarDirectory}/${name}`, body);
  await writeIfChanged(listFile, Buffer.from(JSON.stringify(list, null, 2) + '\n'));
  for (const name of await readdir(avatarDirectory))
    if (!files.some((file) => file.name === name)) await rm(`${avatarDirectory}/${name}`);
  console.log(`Synced ${list.length} contributor(s) of ${REPOSITORY}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  sync().catch((error) => {
    // Builds keep working offline with the committed snapshot.
    const optional = process.argv.includes('--optional');
    console.warn(
      `Could not sync contributors: ${error.message}.${optional ? ' Using the saved list.' : ''}`,
    );
    if (!optional) process.exitCode = 1;
  });
}
