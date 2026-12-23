import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}apps/web/dist`;
await mkdir(out, { recursive: true });
await copyFile(`${root}deploy/cloudflare/worker.mjs`, `${out}/_worker.js`);
await writeFile(
  `${out}/_routes.json`,
  JSON.stringify({ version: 1, include: ['/api', '/api/*'], exclude: [] }, null, 2) + '\n',
);
await writeFile(
  `${out}/_headers`,
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'
`,
);
console.log('Prepared Pages assets, API Worker, routes and response headers in apps/web/dist.');
