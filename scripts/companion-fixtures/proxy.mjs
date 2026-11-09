#!/usr/bin/env node
/**
 * Local dev proxy — caller 3 of the one injector.
 *
 * Sits in front of a demo and injects golden companion fixtures into its
 * responses, so a browser the e2e suite cannot drive gets a payload:
 * Playwright cannot load an extension into Firefox, and `web-ext` (behind
 * `scripts/run-extension`) cannot rewrite a response. It holds no Laravel or
 * Livewire hook and runs in no application; it applies `inject.mjs` to text.
 *
 *   node scripts/companion-fixtures/proxy.mjs --upstream 8080 --port 8090 --major v3
 *
 * What passes through untouched: every request, body and headers — except
 * `Accept-Encoding`, which asks upstream for an uncompressed body so there is
 * text to insert into — and every response that is not a complete HTML
 * document or a complete JSON Livewire update: redirects, assets, errors, and
 * streamed (`wire:stream`) updates are piped as they arrive.
 *
 * The browser's `Host` header is forwarded as-is, so Laravel builds its
 * absolute URLs (Livewire 4's asset and update URIs among them) on the
 * proxy's origin and every later request comes back through here. The
 * session cookie is scoped to the host name, not the port, so it carries
 * over too.
 *
 * Every injected payload gets a fresh id, as a real companion's would; the
 * boot payload after a `wire:navigate` therefore reads as a new one.
 */

import { readFileSync } from 'node:fs';
import http from 'node:http';
import { resolve } from 'node:path';
import { injectDocument, injectUpdate, isUpdateRequest, updateFixtureFor } from './inject.mjs';
import { withFreshId } from './routes.mjs';

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback;
}

const upstreamPort = Number(argument('upstream', '8080'));
const port = Number(argument('port', String(upstreamPort + 10)));
const major = argument('major', 'v3');
if (!['v3', 'v4'].includes(major)) {
  console.error('usage: proxy.mjs --upstream <port> --port <port> --major v3|v4');
  process.exit(64);
}

const FIXTURES = resolve(import.meta.dirname, '../../tests/fixtures/companion/valid');
const load = (name) => JSON.parse(readFileSync(resolve(FIXTURES, name), 'utf8'));
const fixtures = {
  boot: load(`${major}-boot.json`),
  update: load(`${major}-update.json`),
  // The Harbor master's buttons get their own payloads (a job, a mail).
  byCall: { provision: load(`${major}-update-provision.json`), notify: load(`${major}-update-notify.json`) },
};
let counter = 0;

/** Headers that no longer describe a body we rewrote. */
const STALE = new Set(['content-length', 'content-encoding', 'transfer-encoding']);

function injectable(method, url, upstream) {
  if (upstream.statusCode !== 200) return null;
  const type = String(upstream.headers['content-type'] ?? '');
  if (upstream.headers['x-livewire-stream'] !== undefined) return null;
  if (isUpdateRequest(method, url) && type.includes('application/json')) return 'update';
  if (method === 'GET' && type.includes('text/html')) return 'document';
  return null;
}

const server = http.createServer((request, response) => {
  // The request body is read whole first: the update payload depends on the
  // method it calls. It is then sent upstream byte for byte.
  const sent = [];
  request.on('data', (chunk) => sent.push(chunk));
  request.on('end', () => forward(request, Buffer.concat(sent), response));
});

function forward(request, requestBody, response) {
  const outgoing = { ...request.headers, 'accept-encoding': 'identity' };
  const upstreamRequest = http.request(
    { host: '127.0.0.1', port: upstreamPort, method: request.method, path: request.url, headers: outgoing },
    (upstream) => {
      const kind = injectable(request.method, request.url, upstream);
      if (kind === null) {
        response.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.pipe(response);
        return;
      }
      const chunks = [];
      upstream.on('data', (chunk) => chunks.push(chunk));
      upstream.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        counter += 1;
        const body =
          kind === 'update'
            ? injectUpdate(text, withFreshId(updateFixtureFor(fixtures, requestBody.toString('utf8')), counter))
            : injectDocument(text, withFreshId(fixtures.boot, counter));
        const headers = Object.fromEntries(
          Object.entries(upstream.headers).filter(([name]) => !STALE.has(name.toLowerCase())),
        );
        headers['content-length'] = String(Buffer.byteLength(body));
        response.writeHead(200, headers);
        response.end(body);
      });
    },
  );
  upstreamRequest.on('error', (error) => {
    response.writeHead(502, { 'content-type': 'text/plain' });
    response.end(`fixture proxy: upstream localhost:${upstreamPort} unreachable (${error.message})\n`);
  });
  upstreamRequest.end(requestBody);
}

server.listen(port, '127.0.0.1', () => {
  console.log(
    `fixture proxy: http://localhost:${port} → localhost:${upstreamPort}, injecting ${major} fixtures`,
  );
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
