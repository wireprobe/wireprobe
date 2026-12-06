/**
 * Class C runtime pins (M5.4 §5, ADR-0009 §4) — behavioural properties of the
 * shipped Livewire/Alpine runtime that load-bearing code depends on, asserted
 * against the real demo on both lanes instead of stated in a comment.
 *
 * These are the properties ADR-0009 calls undetectable by construction: there
 * is nothing to feature-test, so the only honest options are to measure them
 * or to design so they do not matter. Three of the four are measured here; the
 * fourth (`flushJobs` has no try/catch) is deliberately NOT measured, because
 * the defence M5.3 chose does not depend on the answer — what is pinned
 * instead is the consequence, that a hostile value cannot wedge the page.
 *
 * Each test names the source that depends on it. When one fails, the failure
 * is not "the test is stale" — it is that a runtime assumption moved and the
 * code resting on it needs re-reading.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openPanelPeer, send } from './peer';


const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;

/** Read rather than imported: Playwright's loader wants an import attribute
 * for JSON, and the corpus is data this spec compares against, not a module. */
const corpus = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../scripts/runtime-pins/corpus.json', import.meta.url)), 'utf8'),
) as { releases: Record<string, { alpine: string; sizes: { js: number } }> };

// ---------------------------------------------------------------------------
// Runtime-only pins. No extension: these are facts about Livewire and Alpine,
// and loading the panel to observe them would only add a way to be wrong.

test.describe('Class C — the runtime behaves the way the code assumes', () => {
  test('Alpine.$data returns a merge proxy that enumerates EMPTY', async ({ page }) => {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    // `src/shared/alpine/capture.ts` walks scopes with `proxyKeys`, not
    // `Object.keys`, for exactly this reason. If `Object.keys` ever started
    // answering, the walk would still be correct — but M5.3 finding 6's
    // reasoning about why a reactive effect cannot replace the event observer
    // rests on this being empty, so it is pinned rather than assumed.
    const scope = await page.evaluate(() => {
      const alpine = (window as typeof window & { Alpine: { $data: (el: Element) => Record<string, unknown> } }).Alpine;
      const nested = document.getElementById('alpine-nested-scope');
      if (!nested) return null;
      const data = alpine.$data(nested);
      return {
        ownKeys: Object.keys(data).length,
        // ...yet both its own and its inherited keys read through fine.
        ownValue: data['nested'],
        inheritedValue: data['label'],
      };
    });

    expect(scope, '#alpine-nested-scope is missing from the demo').not.toBeNull();
    expect(scope!.ownKeys, 'Object.keys on the merge proxy').toBe(0);
    expect(scope!.ownValue, 'an own key still reads').toBe(true);
    expect(scope!.inheritedValue, 'an inherited key still reads').toBe('initial');
  });

  test("a component's reactive object keeps its identity across a real commit", async ({ page }) => {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    // The M5.1 state subscription holds this object. If a commit REPLACED it,
    // the subscription would be watching a detached object from then on and
    // would silently report nothing — the quietest failure in the class.
    await page.evaluate(() => {
      const scope = window as typeof window & {
        Livewire: { all: () => { name?: string; reactive?: unknown }[] };
        __pinned?: { component: { reactive?: unknown }; before: unknown };
      };
      const component = scope.Livewire.all().find((entry) => entry.name?.includes('counter'))!;
      scope.__pinned = { component, before: component.reactive };
    });

    await page.getByRole('button', { name: '+' }).first().click();
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            (window as typeof window & { __pinned: { component: { reactive?: Record<string, number> } } })
              .__pinned.component.reactive?.['count'],
        ),
      )
      .toBe(1);

    const identical = await page.evaluate(
      () =>
        (window as typeof window & { __pinned: { component: { reactive?: unknown }; before: unknown } })
          .__pinned.component.reactive ===
        (window as typeof window & { __pinned: { before: unknown } }).__pinned.before,
    );
    expect(identical, 'the reactive object survived the commit and its morph').toBe(true);
  });

  test('$wire.$get reads THROUGH the reactive proxy, so a subscription sees writes', async ({ page }) => {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    // If `$get` read a detached snapshot, `LiveStateWatcher`'s effect would
    // register no dependency and never run again — it would subscribe to
    // nothing and report nothing, with no error anywhere.
    await page.evaluate(() => {
      const scope = window as typeof window & {
        Alpine: { effect: (fn: () => void) => unknown };
        Livewire: { all: () => { name?: string; $wire: { $get: (path: string) => unknown } }[] };
        __runs?: number;
      };
      const component = scope.Livewire.all().find((entry) => entry.name?.includes('counter'))!;
      scope.__runs = 0;
      scope.Alpine.effect(() => {
        component.$wire.$get('count');
        scope.__runs! += 1;
      });
    });

    const runs = () => page.evaluate(() => (window as typeof window & { __runs: number }).__runs);
    expect(await runs(), 'the effect body ran once to subscribe').toBe(1);

    await page.getByRole('button', { name: '+' }).first().click();
    await expect.poll(runs, { timeout: 10_000 }).toBeGreaterThan(1);
  });
});

// ---------------------------------------------------------------------------
// The consequence pin. This one needs the extension, because the property
// under test is that OUR watcher cannot wedge the page.

interface PeerFrame {
  kind: string;
  data?: { components?: { id: string; name: string }[]; events?: StateEvent[] };
}
interface StateEvent {
  type: string;
  component?: { id: string; state?: Record<string, unknown> };
}

const frames = (peer: Page): Promise<PeerFrame[]> =>
  peer.evaluate(() => (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames as never);

const stateValues = async (peer: Page, key: string): Promise<unknown[]> =>
  (await frames(peer))
    .filter((frame) => frame.kind === 'evt')
    .flatMap((frame) => frame.data?.events ?? [])
    .filter((event) => event.type === 'component:state')
    .map((event) => event.component?.state?.[key]);

const clearFrames = (peer: Page): Promise<void> =>
  peer.evaluate(() => {
    (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames = [];
  });

/** A deferred, event-less write from page script — the M5.3 shape. */
const write = (page: Page, value: unknown): Promise<void> =>
  page.evaluate((next) => {
    const scope = window as typeof window & {
      Livewire: { all: () => { name?: string; $wire: { set: (p: string, v: unknown, d: boolean) => void } }[] };
    };
    const component = scope.Livewire.all().find((entry) => entry.name?.includes('contact-form'))!;
    // `undefined` is the sentinel for "build the cyclic value in-page" — a
    // cyclic object cannot cross the evaluate boundary to get here.
    let payload = next;
    if (payload === undefined) {
      const cyclic: Record<string, unknown> = {};
      cyclic['self'] = cyclic;
      payload = cyclic;
    }
    component.$wire.set('name', payload, false);
  }, value);

test('a cyclic value written into watched state leaves both Alpine and the watch alive', async () => {
  const context: BrowserContext = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  try {
    const page = await context.newPage();
    for (const other of context.pages()) if (other !== page) await other.close();
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer: Page = await openPanelPeer(context);

    await send(peer, { pv: 1, kind: 'sync:request', data: {} });
    await expect
      .poll(async () => (await frames(peer)).some((frame) => frame.kind === 'sync:full'))
      .toBe(true);
    const componentId = ([...(await frames(peer))].reverse().find((frame) => frame.kind === 'sync:full')
      ?.data?.components ?? []).find((component) => component.name.includes('contact-form'))?.id;
    expect(componentId, 'contact-form is missing from the registry').toBeTruthy();

    await send(peer, { pv: 1, kind: 'cmd:watch', data: { id: 'pin-watch', componentId } });
    await expect
      .poll(async () => (await stateValues(peer, 'name')).length > 0, { timeout: 10_000 })
      .toBe(true);
    await clearFrames(peer);

    // 1. The watch is LIVE. Without this the rest of the test would pass with
    //    the watcher deleted — nothing subscribed means nothing to wedge, and
    //    a test that passes with and without the feature tests neither
    //    (M5.3's own lesson, applied to its own regression gate).
    await write(page, 'before-the-hostile-write');
    await expect
      .poll(async () => (await stateValues(peer, 'name')).includes('before-the-hostile-write'), {
        timeout: 10_000,
      })
      .toBe(true);
    await clearFrames(peer);

    // 2. The hostile write: a cyclic value into that live watch, deferred, so
    //    no commit ever serializes it. Under `$wire.$watch` this throws inside
    //    Alpine's flush — which has no try/catch — leaving `flushing` true and
    //    every binding on the page frozen (measured, ADR-0007 finding 2).
    await write(page, undefined);
    await page.waitForTimeout(300);

    // 3. Alpine is alive: the oracle is an UNRELATED binding in a different
    //    component. A wedged flush still writes through `x-model` but never
    //    repaints `x-text`.
    await page.getByLabel('Alpine-only value').fill('still alive');
    await expect(page.locator('[data-alpine-value]')).toHaveText('still alive', { timeout: 5_000 });

    // 4. ...and so is the watch. Alpine surviving is not enough: the effect
    //    could have deactivated itself and left the pane silently stale.
    await write(page, 'after-the-hostile-write');
    await expect
      .poll(async () => (await stateValues(peer, 'name')).includes('after-the-hostile-write'), {
        timeout: 10_000,
      })
      .toBe(true);
  } finally {
    await context.close();
  }
});

/**
 * §7's inverse: on a runtime that HAS the capability, nothing must be
 * reported missing. The threshold logic runs on every morph, so a wrong one
 * would mark `morphDurations` unavailable on a perfectly good 3.8.6 — a false
 * degradation is worse than the silence it replaced, and only a real runtime
 * firing real morphs can catch it.
 */
test('a supported runtime reports nothing unavailable, after real morphs', async () => {
  const context: BrowserContext = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  try {
    const page = await context.newPage();
    for (const other of context.pages()) if (other !== page) await other.close();
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer: Page = await openPanelPeer(context);

    // Well past the unavailability threshold, and every one of them completes.
    for (let click = 0; click < 4; click += 1) {
      await page.getByRole('button', { name: '+' }).first().click();
      await page.waitForTimeout(250);
    }

    await clearFrames(peer);
    await send(peer, { pv: 1, kind: 'sync:request', data: {} });
    await expect
      .poll(async () => (await frames(peer)).some((frame) => frame.kind === 'sync:full'))
      .toBe(true);

    const snapshot = [...(await frames(peer))].reverse().find((frame) => frame.kind === 'sync:full') as
      | { data?: { coverage?: string[] } }
      | undefined;
    expect(snapshot?.data?.coverage, 'sync:full carries a coverage report').toStrictEqual([]);

    // ...and no event ever claimed otherwise during the run.
    const claimed = (await frames(peer))
      .filter((frame) => frame.kind === 'evt')
      .flatMap((frame) => (frame as { data?: { events?: { type: string }[] } }).data?.events ?? [])
      .filter((event) => event.type === 'runtime:coverage');
    expect(claimed.flatMap((event) => (event as { unavailable?: string[] }).unavailable ?? [])).toStrictEqual([]);
  } finally {
    await context.close();
  }
});

/**
 * §10 end to end: the panel names the release the demo actually runs, with the
 * extension making no network request of its own to learn it (ADR-0010).
 */
test('the runtime is identified from the bundle it loaded, with zero requests for it', async () => {
  const context: BrowserContext = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  try {
    const page = await context.newPage();
    for (const other of context.pages()) if (other !== page) await other.close();

    // An independent oracle: every request for the bundle, counted from the
    // browser rather than from the extension's own account of itself.
    let bundleRequests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/livewire/livewire.js')) bundleRequests += 1;
    });

    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer: Page = await openPanelPeer(context);
    const afterLoad = bundleRequests;

    await send(peer, { pv: 1, kind: 'hello', data: {} });
    await expect
      .poll(async () => (await frames(peer)).some((frame) => frame.kind === 'agent:announce'))
      .toBe(true);

    const announced = [...(await frames(peer))]
      .reverse()
      .find((frame) => frame.kind === 'agent:announce') as
      | { data?: { bundleBytes?: number; alpineVersion?: string } }
      | undefined;

    // The demo serves the unminified bundle (app.debug), so the size is the
    // one the corpus recorded for the pinned release.
    const pinned = process.env['DEMO_LIVEWIRE'] === '4' ? '4.4.11' : '3.8.13';
    expect(announced?.data?.bundleBytes, `${pinned} bundle size`).toBe(corpus.releases[pinned]!.sizes.js);
    expect(announced?.data?.alpineVersion).toBe(corpus.releases[pinned]!.alpine);
    // ADR-0010 amendment 1: the second key, read off the script URL, which is
    // what still answers when a cached response hides the real byte length.
    expect(announced?.data?.bundleAssetId, `${pinned} asset id`).toBe(corpus.releases[pinned]!.assetId);

    // The size came from a request the PAGE made. The extension made none.
    expect(bundleRequests, 'the extension fetched the bundle').toBe(afterLoad);
  } finally {
    await context.close();
  }
});
