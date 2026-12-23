import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseOrigin } from '../../deploy/cloudflare/worker.mjs';
import { plan, gatewayBind } from '../../scripts/cloudflare.mjs';

const env = {
  PUBLIC_ORIGIN: 'https://demo.pages.dev',
  GATEWAY_ORIGIN: 'https://demo.trycloudflare.com',
};
const secret = 'fixture-proxy-secret-0123456789abcdef';
const request = (path, options) => new Request(`https://demo.pages.dev${path}`, options);
async function mockFetch(fn, task) {
  const previous = globalThis.fetch;
  globalThis.fetch = fn;
  try {
    await task();
  } finally {
    globalThis.fetch = previous;
  }
}

test('rejects invalid origins, paths, credentials and nonlocal HTTP configuration', () => {
  for (const value of [
    '',
    undefined,
    'http://example.com',
    'https://example.com/',
    'https://user:password@example.com',
    'https://example.com/api',
    'https://example.com?next=1',
    'https://example.com#fragment',
  ]) {
    assert.throws(() => parseOrigin(value));
  }
  assert.equal(parseOrigin('https://api.example.com').origin, 'https://api.example.com');
  assert.equal(parseOrigin('http://127.0.0.1:8788', true).port, '8788');
});

test('API fails closed on missing/mismatched config and never fetches an upstream', async () => {
  await mockFetch(
    () => {
      throw new Error('must not fetch');
    },
    async () => {
      for (const config of [
        {},
        { ...env, PUBLIC_ORIGIN: 'https://other.pages.dev' },
        { ...env, GATEWAY_ORIGIN: env.PUBLIC_ORIGIN },
      ]) {
        const response = await worker.fetch(request('/api/auth/me'), config);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
      }
      const response = await worker.fetch(
        request('/api/auth/login', {
          method: 'POST',
          headers: { Origin: 'https://foreign.example' },
          body: '{}',
        }),
        env,
      );
      assert.equal(response.status, 403);
      const absent = await worker.fetch(request('/api/auth/logout', { method: 'POST' }), env);
      assert.equal(absent.status, 403);
    },
  );
});

test('forwards API path/query, method, body, original Origin and cookies; preserves Set-Cookie', async () => {
  await mockFetch(
    async (url, init) => {
      assert.equal(url.href, 'https://demo.trycloudflare.com/api/auth/login?from=calendar');
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers.get('Origin'), env.PUBLIC_ORIGIN);
      assert.equal(init.headers.get('Cookie'), 'reskin_session=demo');
      assert.equal(init.headers.get('Authorization'), null);
      assert.equal(
        await new Response(init.body).text(),
        '{"username":"demo","password":"fixture"}',
      );
      const headers = new Headers({ 'Content-Type': 'application/json', 'Retry-After': '60' });
      headers.append(
        'Set-Cookie',
        'reskin_session=opaque; Path=/; HttpOnly; SameSite=Strict; Secure',
      );
      headers.append('Set-Cookie', 'second=fixture; Path=/; HttpOnly');
      return new Response('{"profile":null}', { headers });
    },
    async () => {
      const response = await worker.fetch(
        request('/api/auth/login?from=calendar', {
          method: 'POST',
          headers: {
            Origin: env.PUBLIC_ORIGIN,
            'Content-Type': 'application/json',
            Cookie: 'reskin_session=demo',
            Authorization: 'must-not-forward',
          },
          body: '{"username":"demo","password":"fixture"}',
        }),
        env,
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.getSetCookie().length, 2);
      assert.match(response.headers.getSetCookie()[0], /HttpOnly; SameSite=Strict; Secure/);
      assert.equal(response.headers.get('Retry-After'), '60');
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
    },
  );
});

test('reports the real client IP with the shared secret on login only', async () => {
  const sent = [];
  await mockFetch(
    async (url, init) => {
      sent.push([
        init.headers.get('X-Reskin-Client-IP'),
        init.headers.get('X-Reskin-Proxy-Secret'),
      ]);
      return Response.json({});
    },
    async () => {
      const headers = {
        Origin: env.PUBLIC_ORIGIN,
        'CF-Connecting-IP': '203.0.113.7',
        'X-Reskin-Client-IP': '198.51.100.1',
        'X-Reskin-Proxy-Secret': 'spoofed',
      };
      const login = () => request('/api/auth/login', { method: 'POST', headers, body: '{}' });
      const configured = { ...env, GATEWAY_PROXY_SECRET: secret };
      await worker.fetch(login(), configured);
      await worker.fetch(login(), env);
      await worker.fetch(request('/api/calendar', { headers }), configured);
    },
  );
  assert.deepEqual(sent, [
    ['203.0.113.7', secret],
    [null, null],
    [null, null],
  ]);
});

test('waits longer than the 80s explorer budget but less than the 125s Cloudflare limit', async () => {
  const original = AbortSignal.timeout;
  let limit;
  AbortSignal.timeout = (value) => {
    limit = value;
    return original.call(AbortSignal, value);
  };
  try {
    await mockFetch(
      async () => Response.json({}),
      () => worker.fetch(request('/api/projects/explorer'), env),
    );
  } finally {
    AbortSignal.timeout = original;
  }
  assert.ok(limit > 80_000 && limit < 125_000, String(limit));
});

test('does not follow redirects, expose tunnel HTML errors or retry mutations', async () => {
  for (const result of [
    new Response(null, { status: 302, headers: { Location: 'https://foreign.example' } }),
    new Response('<h1>Tunnel unavailable</h1>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    }),
  ]) {
    let count = 0;
    await mockFetch(
      async () => {
        count++;
        return result;
      },
      async () => {
        const response = await worker.fetch(
          request('/api/issues/11', {
            method: 'PATCH',
            headers: { Origin: env.PUBLIC_ORIGIN },
            body: '{}',
          }),
          env,
        );
        assert.equal(response.status, 502);
        assert.match(response.headers.get('Content-Type'), /application\/json/);
        assert.equal(count, 1);
      },
    );
  }
});

test('preserves business errors and translates a disconnected tunnel into JSON', async () => {
  await mockFetch(
    async () => Response.json({ code: 'PERMISSION_DENIED', message: 'Forbidden' }, { status: 403 }),
    async () => {
      const response = await worker.fetch(request('/api/issues/11'), env);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, 'PERMISSION_DENIED');
    },
  );
  await mockFetch(
    async () => {
      throw new Error('connection lost');
    },
    async () => {
      const response = await worker.fetch(request('/api/auth/me'), env);
      assert.equal(response.status, 502);
      assert.equal((await response.json()).code, 'UPSTREAM_UNAVAILABLE');
    },
  );
});

test('local Pages can reach only explicitly enabled loopback HTTP; static assets bypass proxy', async () => {
  const local = new Request('http://127.0.0.1:8790/api/health');
  const bindings = {
    LOCAL_DEV: 'true',
    PUBLIC_ORIGIN: 'http://127.0.0.1:8790',
    GATEWAY_ORIGIN: 'http://127.0.0.1:8788',
  };
  await mockFetch(
    async (url) => {
      assert.equal(url.origin, bindings.GATEWAY_ORIGIN);
      return Response.json({ status: 'ok' });
    },
    async () => {
      assert.equal((await worker.fetch(local, bindings)).status, 200);
      assert.equal((await worker.fetch(local, { ...bindings, LOCAL_DEV: 'false' })).status, 503);
    },
  );
  const response = await worker.fetch(request('/assets/app.js'), {
    ASSETS: { fetch: async () => new Response('static') },
  });
  assert.equal(await response.text(), 'static');
});

test('command plans isolate gateway port, keep Tunnel tokens out of arguments and validate config', () => {
  assert.equal(gatewayBind({}), '127.0.0.1:8788');
  for (const bind of ['0.0.0.0:8787', '127.0.0.1:99999', '127.0.0.1:0'])
    assert.throws(() => gatewayBind({ GATEWAY_BIND: bind }));
  const quick = plan('quick', {});
  assert.ok(quick.args.includes('http://127.0.0.1:8788'));
  const named = plan('tunnel', { TUNNEL_TOKEN: 'fixture-secret' });
  assert.ok(!JSON.stringify(named).includes('fixture-secret'));
  assert.throws(() => plan('tunnel', {}));
  const shared = { ...env, GATEWAY_PROXY_SECRET: secret };
  const config = plan('configure', { ...shared, CF_PAGES_PROJECT: 'demo' });
  assert.deepEqual(JSON.parse(config.stdin), shared);
  assert.ok(!JSON.stringify(config.args).includes(secret));
  for (const value of [undefined, '', 'short', ' '.repeat(40)]) {
    const invalid = { ...env, CF_PAGES_PROJECT: 'demo', GATEWAY_PROXY_SECRET: value };
    assert.throws(() => plan('configure', invalid), /GATEWAY_PROXY_SECRET/);
    assert.throws(() => plan('serve', invalid), /GATEWAY_PROXY_SECRET/);
  }
  assert.ok(plan('serve', { PUBLIC_ORIGIN: 'http://127.0.0.1:8790' }));
  assert.throws(() => plan('configure', { ...shared, CF_PAGES_PROJECT: 'invalid/name' }));
  const serve = plan('serve', shared);
  assert.ok(!JSON.stringify(serve).includes(secret));
  assert.equal(serve.envPatch.GATEWAY_BIND, '127.0.0.1:8788');
  assert.match(serve.envPatch.CARGO_TARGET_DIR, /\.cloudflare\/gateway-target$/);
  assert.ok(serve.args.includes('--locked'));
  const deploy = plan('deploy', { CF_PAGES_PROJECT: 'demo', CF_PAGES_BRANCH: 'main' });
  assert.deepEqual(deploy.args.slice(-4), ['--project-name', 'demo', '--branch', 'main']);
});

test('Pages prefers private Worker service binding without any Tunnel origins or secrets', async () => {
  let requests = 0;
  const response = await worker.fetch(request('/api/auth/me'), {
    REDMINE_BACKEND: {
      fetch: async (incoming) => {
        requests++;
        assert.equal(incoming.url, 'https://demo.pages.dev/api/auth/me');
        return Response.json({ profile: null, redmineUrl: 'https://redmine.estuary.solutions/' });
      },
    },
  });
  assert.equal(response.status, 200);
  assert.equal(requests, 1);
});

test('private binding forwards edge client IP and overwrites a browser-supplied forwarding header', async () => {
  await worker.fetch(
    request('/api/auth/me', {
      headers: { 'CF-Connecting-IP': '203.0.113.7', 'X-Reskin-Client-IP': '198.51.100.9' },
    }),
    {
      REDMINE_BACKEND: {
        fetch: async (incoming) => {
          assert.equal(incoming.headers.get('X-Reskin-Client-IP'), '203.0.113.7');
          return Response.json({ profile: null });
        },
      },
    },
  );
  await worker.fetch(
    request('/api/auth/me', { headers: { 'X-Reskin-Client-IP': '198.51.100.9' } }),
    {
      REDMINE_BACKEND: {
        fetch: async (incoming) => {
          assert.equal(incoming.headers.get('X-Reskin-Client-IP'), null);
          return Response.json({ profile: null });
        },
      },
    },
  );
});
