import { CookieJar, type SerializedCookieJar } from 'tough-cookie';
import type { LoginInput, Profile } from '../../../packages/contracts/src/index.ts';
import { checkStatus, fail, limitedText, positiveId, Problem, record } from './errors.ts';
import { document, named, attr, text, byId, elements, loginForm, twoFactor } from './html.ts';
export const REDMINE_URL = 'https://redmine.estuary.solutions/';
export type SessionData = { jar: SerializedCookieJar; apiKey: string | null; expiresAt: number };
const apiUnavailable = () =>
  fail(
    'PERMISSION_DENIED',
    'Redmine chưa cho tài khoản này dùng REST API. Mở Redmine gốc, vào Tài khoản của tôi để kiểm tra API access key.',
  );

/** Redmine's own reasons, such as "Due date is invalid". */
async function jsonErrors(response: Response): Promise<string | undefined> {
  const body: unknown = await limitedText(response, 64 * 1024)
    .then(JSON.parse)
    .catch(() => null);
  const errors = record(body) && Array.isArray(body.errors) ? body.errors : [];
  return (
    errors
      .filter((error) => typeof error === 'string')
      .join('; ')
      .slice(0, 1500) || undefined
  );
}

export class Redmine {
  readonly base: URL;
  private readonly jar: CookieJar;
  private key: string | null;
  private calls = 0;
  private readonly deadline = Date.now() + 80_000;
  constructor(data?: SessionData, base = REDMINE_URL) {
    this.base = new URL(base);
    if (
      this.base.origin !== new URL(REDMINE_URL).origin &&
      !(this.base.protocol === 'http:' && this.base.hostname === '127.0.0.1')
    )
      fail('INVALID_INPUT');
    this.jar = data ? CookieJar.deserializeSync(data.jar) : new CookieJar();
    this.key = data?.apiKey ?? null;
  }
  snapshot(expiresAt: number): SessionData {
    return { jar: this.jar.serializeSync(), apiKey: this.key, expiresAt };
  }
  endpoint(path: string): URL {
    const target = new URL(path, this.base);
    if (target.origin !== this.base.origin || target.username || target.password)
      fail('UNEXPECTED_RESPONSE');
    return target;
  }
  async send(target: URL, init: RequestInit = {}): Promise<Response> {
    if (++this.calls > 40 || Date.now() >= this.deadline)
      fail(
        'UPSTREAM_UNAVAILABLE',
        'Redmine cần quá nhiều thời gian/yêu cầu. Hãy thu hẹp bộ lọc dự án hoặc ngày tạo rồi thử lại.',
      );
    const headers = new Headers(init.headers);
    headers.set('User-Agent', 'Estuary-Redmine-Worker/0.1.0');
    const cookie = this.jar.getCookieStringSync(target.href);
    if (cookie) headers.set('Cookie', cookie);
    let response: Response;
    try {
      response = await fetch(target, {
        ...init,
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(1, Math.min(25_000, this.deadline - Date.now()))),
      });
    } catch {
      return fail('UPSTREAM_UNAVAILABLE');
    }
    for (const value of response.headers.getSetCookie()) {
      try {
        this.jar.setCookieSync(value, target.href, { ignoreError: true });
      } catch {
        /* Invalid upstream cookies cannot change cookie scope. */
      }
    }
    return response;
  }
  redirect(source: URL, response: Response): URL {
    const location = response.headers.get('Location');
    if (!location) fail('UNEXPECTED_RESPONSE');
    return this.endpoint(new URL(location, source).href);
  }
  async get(path: string | URL, key?: string): Promise<{ response: Response; url: URL }> {
    let url = this.endpoint(String(path));
    for (let i = 0; i < 6; i++) {
      const response = await this.send(url, { headers: key ? { 'X-Redmine-API-Key': key } : {} });
      if (response.status >= 300 && response.status < 400) {
        const next = this.redirect(url, response);
        await response.body?.cancel();
        url = next;
        continue;
      }
      return { response, url };
    }
    return fail('UNEXPECTED_RESPONSE');
  }
  async html(path: string): Promise<string> {
    const { response, url } = await this.get(path);
    if (url.pathname.replace(/\/$/, '') === '/login') fail('SESSION_EXPIRED');
    checkStatus(response.status);
    const body = await limitedText(response, 2 * 1024 * 1024);
    const doc = document(body);
    if (loginForm(doc)) fail('SESSION_EXPIRED');
    if (twoFactor(doc)) fail('TWO_FACTOR_REQUIRED');
    return body;
  }
  async profile(): Promise<Profile> {
    const doc = document(await this.html('my/account'));
    const logged = byId(doc, 'loggedas');
    const account = logged
      ? elements(logged, (e) => e.tagName === 'a' && !!attr(e, 'href'))[0]
      : undefined;
    const match = attr(account, 'href')
      ?.split('?')[0]
      .match(/\/users\/(\d+)\/?$/);
    const login = text(account).trim();
    if (!match || !login) fail('UNEXPECTED_RESPONSE');
    const first = attr(named(doc, 'user[firstname]'), 'value') ?? '';
    const last = attr(named(doc, 'user[lastname]'), 'value') ?? '';
    return { id: positiveId(match[1]), login, displayName: `${first} ${last}`.trim() || login };
  }
  async login(input: LoginInput): Promise<Profile> {
    if (
      typeof input.username !== 'string' ||
      !input.username.trim() ||
      input.username.length > 256 ||
      typeof input.password !== 'string' ||
      !input.password ||
      input.password.length > 4096
    )
      fail('INVALID_INPUT');
    const { response } = await this.get('login');
    checkStatus(response.status);
    const doc = document(await limitedText(response, 2 * 1024 * 1024));
    const token = attr(named(doc, 'authenticity_token'), 'value');
    if (!token) fail('UNEXPECTED_RESPONSE');
    const body = new URLSearchParams({
      utf8: '✓',
      authenticity_token: token,
      username: input.username.trim(),
      password: input.password,
      login: 'Login',
    });
    let posted: Response;
    try {
      posted = await this.send(this.endpoint('login'), {
        method: 'POST',
        headers: {
          Origin: this.base.origin,
          Referer: this.endpoint('login').href,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
    } finally {
      body.set('password', '');
      input.password = '';
    }
    if (posted.status >= 300 && posted.status < 400) {
      const next = this.redirect(this.endpoint('login'), posted);
      await posted.body?.cancel();
      if (/twofa|two_factor|otp/.test(next.pathname)) fail('TWO_FACTOR_REQUIRED');
    } else {
      if (posted.status === 401) fail('INVALID_CREDENTIALS');
      checkStatus(posted.status);
      const page = document(await limitedText(posted, 2 * 1024 * 1024));
      if (twoFactor(page)) fail('TWO_FACTOR_REQUIRED');
      if (loginForm(page) || byId(page, 'flash_error')) fail('INVALID_CREDENTIALS');
    }
    try {
      return await this.profile();
    } catch (error) {
      if (error instanceof Problem && error.code === 'SESSION_EXPIRED') fail('INVALID_CREDENTIALS');
      throw error;
    }
  }
  private async apiKey(rejected?: string): Promise<string> {
    if (this.key && this.key !== rejected) return this.key;
    this.key = null;
    let body: string;
    try {
      body = await this.html('my/api_key');
    } catch (error) {
      if (error instanceof Problem && error.code === 'UNEXPECTED_RESPONSE') return apiUnavailable();
      throw error;
    }
    const key = elements(document(body), (e) => e.tagName === 'pre')
      .map((e) => text(e).trim())
      .find((v) => /^[a-zA-Z0-9]{20,}$/.test(v));
    if (!key) return apiUnavailable();
    this.key = key;
    return key;
  }
  async json<T>(path: string | URL): Promise<T> {
    let key = await this.apiKey();
    let result = await this.get(path, key);
    if (result.response.status === 401) {
      await result.response.body?.cancel();
      key = await this.apiKey(key);
      result = await this.get(path, key);
      if (result.response.status === 401) return apiUnavailable();
    }
    if (result.url.pathname.replace(/\/$/, '') === '/login') fail('SESSION_EXPIRED');
    if (result.response.status === 422)
      fail('VALIDATION_FAILED', await jsonErrors(result.response));
    checkStatus(result.response.status);
    const body = await limitedText(result.response, 16 * 1024 * 1024);
    try {
      return JSON.parse(body) as T;
    } catch {
      return fail('UNEXPECTED_RESPONSE');
    }
  }
  async postJson(path: string, body: unknown): Promise<Response> {
    const key = await this.apiKey();
    // Mutations are never automatically retried, including ambiguous network failures.
    const response = await this.send(this.endpoint(path), {
      method: 'POST',
      headers: { 'X-Redmine-API-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.status === 401) return apiUnavailable();
    return response;
  }
}
