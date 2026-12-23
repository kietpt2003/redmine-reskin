import pkg from '../../../package.json' with { type: 'json' };
import type { Env } from './session.ts';
import { REDMINE_URL } from './redmine.ts';
import { errorResponse, fail, json, requestJson, exactKeys } from './errors.ts';
export { RedmineSessionObject } from './session.ts';
const COOKIE = 'reskin_session';
export function sessionId(request: Request): string | null {
  const raw = request.headers
    .get('Cookie')
    ?.split(';')
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  return raw && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)
    ? raw
    : null;
}
function cookie(id: string, origin: URL): string {
  return `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${id ? 8 * 60 * 60 : 0}${origin.protocol === 'https:' ? '; Secure' : ''}`;
}
export function throttleKey(raw: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(raw);
  if (mapped) return mapped[1];
  if (!raw.includes(':')) return raw || 'unknown';
  try {
    const normalized = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
    const [left, right] = normalized.split('::');
    const a = left ? left.split(':') : [];
    const b = right ? right.split(':') : [];
    const words =
      right === undefined
        ? a
        : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
    return `${words
      .slice(0, 4)
      .map((w) => w.padStart(4, '0'))
      .join(':')}::/64`;
  } catch {
    return 'unknown';
  }
}
function session(env: Env, name: string): DurableObjectStub {
  return env.REDMINE_SESSIONS.get(env.REDMINE_SESSIONS.idFromName(name));
}
async function internal(stub: DurableObjectStub, path: string, body?: unknown): Promise<Response> {
  return stub.fetch(`https://session.internal/internal/${path}`, {
    method: 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
function validateOrigin(request: Request, env: Env): URL {
  let origin: URL;
  try {
    origin = new URL(env.PUBLIC_ORIGIN);
  } catch {
    return fail('INVALID_ORIGIN', 'Chưa cấu hình PUBLIC_ORIGIN cho backend Worker.');
  }
  const local =
    env.LOCAL_DEV === 'true' &&
    origin.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(origin.hostname);
  if (
    origin.origin !== env.PUBLIC_ORIGIN ||
    origin.username ||
    origin.password ||
    !(origin.protocol === 'https:' || local) ||
    new URL(request.url).origin !== origin.origin
  )
    fail('INVALID_ORIGIN');
  if (request.method !== 'GET' && request.headers.get('Origin') !== origin.origin)
    fail('INVALID_ORIGIN');
  return origin;
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/api/health' && request.method === 'GET')
        return json({ status: 'ok', version: pkg.version, runtime: 'cloudflare-worker' });
      const origin = validateOrigin(request, env);
      const oldId = sessionId(request);
      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        const input = await requestJson(request);
        exactKeys(input, ['username', 'password']);
        const bucket = session(
          env,
          `rate:${throttleKey(request.headers.get('X-Reskin-Client-IP') ?? request.headers.get('CF-Connecting-IP') ?? 'unknown')}`,
        );
        const limited = await internal(bucket, 'throttle');
        if (!limited.ok) return limited;
        const id = crypto.randomUUID();
        const response = await internal(session(env, id), 'login', input);
        if (!response.ok) return response;
        if (oldId) {
          const revoke = await internal(session(env, oldId), 'logout');
          if (!revoke.ok) {
            await internal(session(env, id), 'logout');
            return revoke;
          }
        }
        const headers = new Headers(response.headers);
        headers.set('Set-Cookie', cookie(id, origin));
        return new Response(response.body, { status: response.status, headers });
      }
      if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
        if (oldId) {
          const revoke = await internal(session(env, oldId), 'logout');
          if (!revoke.ok) return revoke;
        }
        return json({ profile: null, redmineUrl: REDMINE_URL }, 200, {
          'Set-Cookie': cookie('', origin),
        });
      }
      if (url.pathname === '/api/auth/me' && request.method === 'GET' && !oldId)
        return json({ profile: null, redmineUrl: REDMINE_URL });
      if (!oldId) fail('SESSION_EXPIRED');
      if (!url.pathname.startsWith('/api/'))
        return json({ code: 'INVALID_INPUT', message: 'API không tồn tại.' }, 404);
      return session(env, oldId).fetch(request);
    } catch (error) {
      return errorResponse(error);
    }
  },
};
