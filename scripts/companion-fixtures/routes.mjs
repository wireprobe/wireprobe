/**
 * Playwright routes that inject golden companion fixtures into a demo's
 * responses — callers 1 (the e2e suite) and 2 (the headed Chrome launcher)
 * of the one injector. The page, Livewire and the extension all see an
 * ordinary response that happens to carry a payload, exactly as they would
 * from an application running the companion; nothing here runs in the app.
 *
 * `fixtures` is read on EVERY request, so a caller can switch payloads
 * mid-session (`fixtures.update = …`). `boot` is injected into every HTML
 * document and every `wire:navigate` HTML fetch; `update` into every
 * Livewire update response — or, when the request calls a method named in
 * `byCall`, that method's payload instead. `undefined` injects nothing on that
 * channel.
 */

import { injectDocument, injectUpdate, isUpdateRequest, updateFixtureFor } from './inject.mjs';

/** Headers that no longer describe a body we rewrote. */
const STALE = new Set(['content-length', 'content-encoding', 'transfer-encoding']);

const freshHeaders = (headers) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !STALE.has(name.toLowerCase())));

/** A copy of a fixture with a per-response id, as a real companion emits. */
export function withFreshId(fixture, counter) {
  if (fixture === null || typeof fixture !== 'object' || Array.isArray(fixture)) return fixture;
  return { ...fixture, id: `${fixture.id ?? 'fixture'}-${counter}` };
}

export async function installCompanionRoutes(context, fixtures, options = {}) {
  let counter = 0;
  const pick = (fixture) => (options.freshIds ? withFreshId(fixture, ++counter) : fixture);

  await context.route(/^https?:\/\//, async (route) => {
    const request = route.request();
    const method = request.method();
    const url = request.url();

    if (fixtures.update !== undefined && isUpdateRequest(method, url)) {
      const response = await route.fetch();
      const body = await response.text();
      await route.fulfill({
        status: response.status(),
        headers: freshHeaders(response.headers()),
        body: injectUpdate(body, pick(updateFixtureFor(fixtures, request.postData()))),
      });
      return;
    }

    const kind = request.resourceType();
    if (fixtures.boot !== undefined && method === 'GET' && (kind === 'document' || kind === 'fetch')) {
      const response = await route.fetch({ maxRedirects: 0 });
      const type = response.headers()['content-type'] ?? '';
      if (response.status() !== 200 || !type.includes('text/html')) {
        await route.fulfill({ response });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: freshHeaders(response.headers()),
        body: injectDocument(await response.text(), pick(fixtures.boot)),
      });
      return;
    }

    await route.continue();
  });
}
