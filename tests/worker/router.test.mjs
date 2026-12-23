import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { sessionId, throttleKey } from '../../apps/worker/src/index.ts';

test('router requires canonical origin and original browser Origin before reaching storage', async () => {
  const env = {
    PUBLIC_ORIGIN: 'https://redmine-reskin.pages.dev',
    REDMINE_SESSIONS: {
      get() {
        throw new Error('must not touch storage');
      },
    },
  };
  for (const request of [
    new Request('https://foreign.example/api/auth/me'),
    new Request('https://redmine-reskin.pages.dev/api/auth/login', { method: 'POST' }),
    new Request('https://redmine-reskin.pages.dev/api/auth/logout', {
      method: 'POST',
      headers: { Origin: 'https://foreign.example' },
    }),
  ]) {
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'INVALID_ORIGIN');
  }
  const anonymous = await worker.fetch(
    new Request('https://redmine-reskin.pages.dev/api/auth/me'),
    env,
  );
  assert.equal(anonymous.status, 200);
  assert.equal((await anonymous.json()).profile, null);
});

test('session IDs are opaque UUIDs and IPv6 throttles a /64 instead of individual addresses', () => {
  const id = '90f1a408-40ca-4b29-8c66-2323334a0801';
  assert.equal(
    sessionId(
      new Request('https://example.com', {
        headers: { Cookie: `unrelated=x; reskin_session=${id}` },
      }),
    ),
    id,
  );
  assert.equal(
    sessionId(new Request('https://example.com', { headers: { Cookie: 'reskin_session=bad' } })),
    null,
  );
  assert.equal(throttleKey('2001:db8:1111:2222::1'), throttleKey('2001:db8:1111:2222:ffff::9'));
  assert.equal(throttleKey('::ffff:192.0.2.1'), '192.0.2.1');
});
