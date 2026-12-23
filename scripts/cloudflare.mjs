import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseOrigin } from '../deploy/cloudflare/worker.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));
const wrangler = `${root}node_modules/wrangler/bin/wrangler.js`;
const help = `Cloudflare commands (run npm scripts from this worktree):
  cloudflare:login       Sign in to Wrangler
  cloudflare:whoami      Check active Cloudflare account
  cloudflare:project     Create the Pages project (once)
  cloudflare:configure   Upload origins and GATEWAY_PROXY_SECRET as Pages secrets
  build:pages           Build web + package the Pages API Worker
  dev:pages             Run Pages locally at 127.0.0.1:8790 (Rust on 8788)
  deploy:pages          Build + deploy to CF_PAGES_PROJECT / CF_PAGES_BRANCH
  serve:cloudflare      Run a separate release Rust gateway, default port 8788
  tunnel:quick          Expose that gateway with a temporary free Tunnel
  tunnel:run            Connect a remotely-managed named Tunnel using TUNNEL_TOKEN
Use .env.cloudflare.local (copy deploy/cloudflare.env.example).
Pass --dry-run to this script to print the planned command without executing it.
Cloudflare/GitHub deployment is never triggered just by installing dependencies.`;

export function gatewayBind(env) {
  const bind = env.GATEWAY_BIND || '127.0.0.1:8788';
  const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(bind);
  if (!match || Number(match[1]) < 1024 || Number(match[1]) > 65535) {
    throw new Error('GATEWAY_BIND must be 127.0.0.1:<port> with port 1024–65535.');
  }
  return bind;
}
// Without it every web user shares one login limit, so public deployments must set it.
function proxySecret(env) {
  const value = env.GATEWAY_PROXY_SECRET;
  if (!value || !/^[\x21-\x7e]{32,}$/.test(value))
    throw new Error(
      'Set GATEWAY_PROXY_SECRET (32+ characters, same value for gateway and Pages). Generate: openssl rand -hex 32',
    );
  return value;
}
function projectName(env) {
  const value = env.CF_PAGES_PROJECT;
  if (!value || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
    throw new Error('Set CF_PAGES_PROJECT to your Pages project slug.');
  return value;
}
export function plan(command, env) {
  const pages = (...args) => ({ binary: process.execPath, args: [wrangler, ...args] });
  switch (command) {
    case 'login':
      return pages('login');
    case 'whoami':
      return pages('whoami');
    case 'project':
      return pages(
        'pages',
        'project',
        'create',
        projectName(env),
        '--production-branch',
        env.CF_PAGES_BRANCH || 'main',
      );
    case 'configure': {
      parseOrigin(env.PUBLIC_ORIGIN);
      parseOrigin(env.GATEWAY_ORIGIN);
      if (env.PUBLIC_ORIGIN === env.GATEWAY_ORIGIN)
        throw new Error('Pages and gateway origins must be different.');
      return {
        ...pages('pages', 'secret', 'bulk', '--project-name', projectName(env)),
        stdin: JSON.stringify({
          PUBLIC_ORIGIN: env.PUBLIC_ORIGIN,
          GATEWAY_ORIGIN: env.GATEWAY_ORIGIN,
          GATEWAY_PROXY_SECRET: proxySecret(env),
        }),
      };
    }
    case 'deploy':
      return pages(
        'pages',
        'deploy',
        'apps/web/dist',
        '--project-name',
        projectName(env),
        '--branch',
        env.CF_PAGES_BRANCH || 'main',
      );
    case 'dev':
      return pages(
        'pages',
        'dev',
        'apps/web/dist',
        '--ip',
        '127.0.0.1',
        '--port',
        '8790',
        '--inspector-port',
        '9235',
        '--binding',
        'LOCAL_DEV=true',
        '--binding',
        'PUBLIC_ORIGIN=http://127.0.0.1:8790',
        '--binding',
        `GATEWAY_ORIGIN=http://${gatewayBind(env)}`,
      );
    case 'serve': {
      // Local Pages preview uses HTTP loopback; deployed Pages always uses HTTPS.
      // The gateway inherits the secret from the environment; envPatch is printed by --dry-run.
      if (parseOrigin(env.PUBLIC_ORIGIN, true).protocol === 'https:') proxySecret(env);
      return {
        binary: 'cargo',
        args: ['run', '--release', '--locked', '-p', 'web-gateway'],
        envPatch: {
          PUBLIC_ORIGIN: env.PUBLIC_ORIGIN,
          GATEWAY_BIND: gatewayBind(env),
          CARGO_TARGET_DIR: env.CLOUDFLARE_CARGO_TARGET_DIR || `${root}.cloudflare/gateway-target`,
        },
      };
    }
    case 'quick':
      return {
        binary: 'cloudflared',
        args: ['tunnel', '--no-autoupdate', '--url', `http://${gatewayBind(env)}`],
      };
    case 'tunnel': {
      if (!env.TUNNEL_TOKEN)
        throw new Error(
          'Set TUNNEL_TOKEN for the remotely-managed Tunnel; do not put it in command arguments.',
        );
      return { binary: 'cloudflared', args: ['tunnel', '--no-autoupdate', 'run'] };
    }
    default:
      throw new Error(help);
  }
}
export async function main(args = process.argv.slice(2)) {
  if (args.includes('--help') || !args.length) {
    console.log(help);
    return;
  }
  const envPath = `${root}.env.cloudflare.local`;
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const task = plan(args[0], process.env);
  if (args.includes('--dry-run')) {
    console.log(
      JSON.stringify(
        {
          command: task.binary,
          args: task.args,
          env: task.envPatch,
          uploadsConfig: Boolean(task.stdin),
        },
        null,
        2,
      ),
    );
    return;
  }
  if (['configure', 'deploy'].includes(args[0])) {
    console.log(
      `${args[0]} Pages project: ${projectName(process.env)} (${process.env.CF_PAGES_BRANCH || 'main'}).`,
    );
  }
  await runTask(task);
}

export async function runTask(task) {
  const child = spawn(task.binary, task.args, {
    cwd: root,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      WRANGLER_LOG_PATH: `${root}.cloudflare/logs`,
      WRANGLER_SEND_METRICS: 'false',
      ...task.envPatch,
    },
    stdio: task.stdin ? ['pipe', 'inherit', 'inherit'] : 'inherit',
  });
  if (task.stdin) {
    child.stdin.on('error', () => {});
    child.stdin.end(task.stdin);
  }
  const stop = (signal) => {
    if (child.exitCode !== null || !child.pid) return;
    if (process.platform === 'win32') {
      // Only this invocation's child tree, never global node/cargo processes.
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, signal);
      } catch {
        /* Already exited. */
      }
    }
  };
  const interrupt = () => stop('SIGINT');
  const terminate = () => stop('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) =>
        resolve(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)),
      );
    });
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
  process.exitCode = result;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      error.code === 'ENOENT'
        ? `Missing executable: ${error.path}. Install dependencies/cloudflared first.`
        : error.message,
    );
    process.exitCode = 1;
  });
}
