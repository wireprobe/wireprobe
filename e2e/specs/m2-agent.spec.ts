/**
 * M2 e2e: the page agent produces valid, sequenced normalized events on the
 * live pinned demo. Oracle: agent→bridge postMessage traffic is page-observable
 * BY DESIGN (spec §1.2 threat model), so an init script records every
 * `to-panel` frame — no DevTools-panel automation needed (panel rendering is
 * covered by component/store tests + the manual smoke checks).
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;

interface CapturedFrame {
  kind: string;
  data: {
    sessionId?: string;
    seq?: number;
    events?: {
      type: string;
      ts: number;
      commitId?: string;
      componentId?: string;
      componentName?: string;
      durationMs?: number;
      name?: string;
      component?: { id: string; name: string; parentId: string | null; state: Record<string, unknown> };
      scan?: { domRoots: number; registered: number };
    }[];
  };
}

declare global {
  interface Window {
    __wpFrames: CapturedFrame[];
  }
}

const frames = (page: Page) => page.evaluate(() => window.__wpFrames);

const capturedEvents = async (page: Page) => {
  const all = await frames(page);
  return all.filter((f) => f.kind === 'evt').flatMap((f) => f.data.events ?? []);
};

async function launch(): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    window.__wpFrames = [];
    window.addEventListener('message', (e: MessageEvent) => {
      const msg = e.data as { source?: string; dir?: string; frame?: CapturedFrame } | null;
      if (msg && msg.source === '__wireprobe' && msg.dir === 'to-panel' && msg.frame) {
        window.__wpFrames.push(msg.frame);
      }
    });
  });
  const errors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  for (const other of context.pages()) {
    if (other !== page) await other.close();
  }
  return { context, page, errors };
}

test('agent emits sequenced component/commit events through the demo flows', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(`${DEMO_URL}/`, { waitUntil: 'networkidle' });

    // --- initial enumeration: every fixture registers once, child nested.
    await expect
      .poll(async () => (await capturedEvents(page)).filter((e) => e.type === 'component:init').length, {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(5);
    let events = await capturedEvents(page);
    const inits = events.filter((e) => e.type === 'component:init');
    const names = inits.map((e) => e.component!.name);
    for (const expected of ['counter', 'contact-form', 'parent-panel', 'child-badge', 'event-beacon']) {
      expect(names).toContain(expected);
    }
    const parent = inits.find((e) => e.component!.name === 'parent-panel')!.component!;
    const child = inits.find((e) => e.component!.name === 'child-badge')!.component!;
    expect(child.parentId).toBe(parent.id);
    expect(new Set(inits.map((e) => e.component!.id)).size).toBe(inits.length); // no duplicates

    // --- a state-changing commit: one correlated span, refreshed snapshot.
    await page.click('button:has-text("+")');
    await expect
      .poll(async () => (await capturedEvents(page)).some((e) => e.type === 'commit:success'), {
        timeout: 10_000,
      })
      .toBe(true);
    events = await capturedEvents(page);
    const start = events.find((e) => e.type === 'commit:start')!;
    const success = events.find(
      (e) => e.type === 'commit:success' && e.commitId === start.commitId,
    )!;
    expect(start.componentName).toBe('counter');
    expect(success.durationMs).toBeGreaterThanOrEqual(0);
    expect(success.component!.state['count']).toBe(1);

    // --- dispatched effects correlate to their commit.
    await page.click('button:has-text("dispatch beacon-pinged")');
    await expect
      .poll(async () => (await capturedEvents(page)).some((e) => e.type === 'event:dispatched'), {
        timeout: 10_000,
      })
      .toBe(true);
    events = await capturedEvents(page);
    const dispatched = events.find((e) => e.type === 'event:dispatched')!;
    expect(dispatched.name).toBe('beacon-pinged');
    expect(
      events.some((e) => e.type === 'commit:start' && e.commitId === dispatched.commitId),
    ).toBe(true);

    // --- conditional unmount/remount without a reload.
    await page.click('button:has-text("unmount child")');
    await expect
      .poll(
        async () =>
          (await capturedEvents(page)).some(
            (e) => e.type === 'component:destroy' && e.componentId === child.id,
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    await page.click('button:has-text("mount child")');
    await expect
      .poll(
        async () =>
          (await capturedEvents(page)).filter(
            (e) => e.type === 'component:init' && e.component!.name === 'child-badge',
          ).length,
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(2);

    // --- sequencing: monotonic per-batch seq under ONE session id.
    const evtFrames = (await frames(page)).filter((f) => f.kind === 'evt');
    const sessionIds = new Set(evtFrames.map((f) => f.data.sessionId));
    expect(sessionIds.size).toBe(1);
    const seqs = evtFrames.map((f) => f.data.seq!);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);

    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('the page scan census counts the real DOM and agrees with the registry', async () => {
  // The census is the panel's answer to "did you miss anything?", so its
  // domRoots half must come from the document itself — a number derived from
  // the registry would agree with the registry no matter what was missed.
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    const domRoots = await page.evaluate(
      () =>
        new Set(
          [...document.querySelectorAll('[wire\\:id]')].map((el) => el.getAttribute('wire:id')),
        ).size,
    );
    expect(domRoots).toBeGreaterThan(0);

    await expect
      .poll(
        async () => {
          const scans = (await capturedEvents(page)).filter((e) => e.type === 'registry:scan');
          return scans.at(-1)?.scan ?? null;
        },
        { timeout: 10_000 },
      )
      .toEqual({ domRoots, registered: domRoots });

    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('wire:navigate is a soft reload: page:navigated, replaced registry, same session', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(`${DEMO_URL}/`, { waitUntil: 'networkidle' });
    await expect
      .poll(async () => (await capturedEvents(page)).filter((e) => e.type === 'component:init').length, {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(5);
    const sessionBefore = (await frames(page)).find((f) => f.kind === 'evt')!.data.sessionId;

    await page.click('a:has-text("second page")');
    await expect
      .poll(async () => (await capturedEvents(page)).some((e) => e.type === 'page:navigated'), {
        timeout: 10_000,
      })
      .toBe(true);

    const events = await capturedEvents(page);
    const navIndex = events.findIndex((e) => e.type === 'page:navigated');
    // The event says where the visit landed: the path, never the origin.
    expect((events[navIndex] as { path?: string }).path).toBe(new URL(page.url()).pathname + new URL(page.url()).search);
    expect((events[navIndex] as { path?: string }).path).toMatch(/^\/./);
    const reInits = events
      .slice(navIndex)
      .filter((e) => e.type === 'component:init')
      .map((e) => e.component!.name);
    expect(reInits).toContain('counter'); // the replacement DOM's registry

    // Same agent session and still-monotonic seq: wire:navigate never resets.
    const evtFrames = (await frames(page)).filter((f) => f.kind === 'evt');
    expect(new Set(evtFrames.map((f) => f.data.sessionId))).toEqual(new Set([sessionBefore]));

    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
