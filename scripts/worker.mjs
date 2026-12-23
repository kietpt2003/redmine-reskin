import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { root, runTask } from './cloudflare.mjs';
import { parseOrigin } from '../deploy/cloudflare/worker.mjs';

const help = `Cloudflare backend (no Rust server, Tunnel or domain required):
  npm run worker:check       Typecheck serverless API
  npm run worker:build       Bundle Worker locally, do not publish
  npm run worker:dev         Local backend Worker on 8791 for Pages local 8790
  npm run worker:deploy      Deploy backend + SQLite Durable Object migration
  npm run deploy:cloudflare  Deploy backend first, then Pages with service binding
PUBLIC_ORIGIN comes from .env.cloudflare.local or wrangler.worker.json.
Use node scripts/worker.mjs <build|dev|deploy> --dry-run to inspect without executing.`;
try {
  const [command, ...flags] = process.argv.slice(2);
  if (!command || flags.includes('--help') || command === '--help') {
    console.log(help);
  } else {
    if (existsSync(`${root}.env.cloudflare.local`))
      process.loadEnvFile(`${root}.env.cloudflare.local`);
    const config = JSON.parse(await readFile(`${root}wrangler.worker.json`, 'utf8'));
    const args = [`${root}node_modules/wrangler/bin/wrangler.js`];
    if (command === 'build')
      args.push(
        'deploy',
        '--config',
        'wrangler.worker.json',
        '--dry-run',
        '--outdir',
        '.cloudflare/worker-build',
      );
    else if (command === 'deploy') {
      const origin = process.env.PUBLIC_ORIGIN || config.vars.PUBLIC_ORIGIN;
      parseOrigin(origin);
      args.push('deploy', '--config', 'wrangler.worker.json', '--var', `PUBLIC_ORIGIN:${origin}`);
    } else if (command === 'dev')
      args.push(
        'dev',
        '--config',
        'wrangler.worker.json',
        '--port',
        '8791',
        '--inspector-port',
        '9236',
        '--ip',
        '127.0.0.1',
        '--var',
        'LOCAL_DEV:true',
        '--var',
        'PUBLIC_ORIGIN:http://127.0.0.1:8790',
        '--persist-to',
        '.cloudflare/worker-state',
      );
    else throw new Error(help);
    const task = { binary: process.execPath, args };
    if (flags.includes('--dry-run')) console.log(JSON.stringify(task, null, 2));
    else await runTask(task);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
