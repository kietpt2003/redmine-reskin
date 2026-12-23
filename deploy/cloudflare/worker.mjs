// Pages advanced-mode Worker. Only /api/* invokes it (see _routes.json).
// Credentials stay in the Rust gateway; the browser uses the Pages host cookie.
// Longer than the slowest gateway answer (project explorer: 80s in crates/redmine-client),
// shorter than Cloudflare's own 125s proxy read timeout.
const GATEWAY_TIMEOUT_MS = 100_000;

function problem(status, code, message) {
  return Response.json(
    { code, message },
    {
      status,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    },
  );
}

export function parseOrigin(value, local = false) {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.origin !== value ||
    url.username ||
    url.password ||
    !(url.protocol === 'https:' || (local && loopback && url.protocol === 'http:'))
  ) {
    throw new Error('Expected an HTTPS origin without a path, credentials or trailing slash.');
  }
  return url;
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    if (incoming.pathname !== '/api' && !incoming.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    if (env.REDMINE_BACKEND) {
      try {
        const headers = new Headers(request.headers);
        // Service binding is private. Replace any browser-supplied value with the edge address.
        headers.delete('X-Reskin-Client-IP');
        const ip = request.headers.get('CF-Connecting-IP');
        if (ip) headers.set('X-Reskin-Client-IP', ip);
        return await env.REDMINE_BACKEND.fetch(new Request(request, { headers }));
      } catch {
        return problem(
          502,
          'UPSTREAM_UNAVAILABLE',
          'Chưa kết nối được backend Cloudflare Worker. Kiểm tra service binding REDMINE_BACKEND.',
        );
      }
    }
    // Legacy Tunnel configuration remains available when no service binding is supplied.
    let upstream;
    try {
      const local =
        env.LOCAL_DEV === 'true' && ['localhost', '127.0.0.1'].includes(incoming.hostname);
      const publicOrigin = parseOrigin(env.PUBLIC_ORIGIN, local);
      upstream = parseOrigin(env.GATEWAY_ORIGIN, local);
      if (publicOrigin.origin !== incoming.origin || upstream.origin === incoming.origin)
        throw new Error('Origin mismatch');
    } catch {
      return problem(
        503,
        'UPSTREAM_UNAVAILABLE',
        'Chưa cấu hình đúng PUBLIC_ORIGIN/GATEWAY_ORIGIN cho Pages.',
      );
    }
    if (
      !['GET', 'HEAD'].includes(request.method) &&
      request.headers.get('Origin') !== incoming.origin
    ) {
      return problem(
        403,
        'INVALID_ORIGIN',
        'Nguồn truy cập không hợp lệ. Vui lòng mở đúng địa chỉ ứng dụng.',
      );
    }
    upstream.pathname = incoming.pathname;
    upstream.search = incoming.search;
    const headers = new Headers();
    for (const name of ['Accept', 'Content-Type', 'Cookie', 'Origin']) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    // Every Tunnel request reaches the gateway from one address. Report the real client for the
    // login throttle; the secret proves that this Worker, not a direct caller, set the address.
    const clientIp = request.headers.get('CF-Connecting-IP');
    if (incoming.pathname === '/api/auth/login' && env.GATEWAY_PROXY_SECRET && clientIp) {
      headers.set('X-Reskin-Client-IP', clientIp);
      headers.set('X-Reskin-Proxy-Secret', env.GATEWAY_PROXY_SECRET);
    }
    // Do not forward arbitrary auth/host headers or synthesize a valid Origin.
    try {
      const result = await fetch(upstream, {
        method: request.method,
        headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
        cf: { cacheTtl: 0, cacheEverything: false },
      });
      if (result.status >= 300 && result.status < 400) {
        await result.body?.cancel();
        return problem(502, 'UNEXPECTED_RESPONSE', 'Gateway trả về redirect không được hỗ trợ.');
      }
      if (!result.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
        await result.body?.cancel();
        return problem(
          502,
          'UPSTREAM_UNAVAILABLE',
          'Chưa kết nối được API qua Cloudflare Tunnel. Kiểm tra gateway và tunnel.',
        );
      }
      const responseHeaders = new Headers({
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      for (const name of ['Content-Type', 'Retry-After']) {
        const value = result.headers.get(name);
        if (value !== null) responseHeaders.set(name, value);
      }
      // Headers copy preserves separate Set-Cookie fields in Workers and node test runtime.
      for (const value of result.headers.getSetCookie())
        responseHeaders.append('Set-Cookie', value);
      return new Response(result.body, { status: result.status, headers: responseHeaders });
    } catch {
      return problem(
        502,
        'UPSTREAM_UNAVAILABLE',
        'Không kết nối được gateway. Kiểm tra máy chạy server và Cloudflare Tunnel.',
      );
    }
  },
};
