/**
 * A real panel-origin Port, shared by the specs that need one.
 *
 * `cmd:*` frames are accepted from the panel Port and nowhere else, so a test
 * that drives a command has to be one — the devtools page is opened as an
 * ordinary tab and connects with the Port name the background routes by.
 */

import type { BrowserContext, Page } from '@playwright/test';

export async function openPanelPeer(context: BrowserContext): Promise<Page> {
  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent('serviceworker');
  const tabId = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab!.id!;
  });
  const extensionId = new URL(worker.url()).host;
  const peer = await context.newPage();
  await peer.goto(`chrome-extension://${extensionId}/devtools.html`);
  await peer.evaluate((id) => {
    const scope = window as typeof window & {
      __wpPeerFrames?: unknown[];
      __wpPeerPort?: chrome.runtime.Port;
    };
    scope.__wpPeerFrames = [];
    scope.__wpPeerPort = chrome.runtime.connect({ name: `wireprobe-panel:${id}` });
    scope.__wpPeerPort.onMessage.addListener((message) => scope.__wpPeerFrames!.push(message));
    scope.__wpPeerPort.postMessage({ pv: 1, kind: 'hello', data: {} });
  }, tabId);
  return peer;
}

/**
 * The real panel UI (`panel.html`) in a tab, pointed at the demo page's tab.
 *
 * Outside DevTools there is no `devtools` API, so the tab gets a stand-in with
 * the three members the panel reads. An extension page has `chrome`, and in
 * newer Chromium a separate native `browser` object as well; the extension
 * uses `browser` when it is there, so the stand-in goes on both.
 */
export async function openPanel(context: BrowserContext): Promise<Page> {
  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent('serviceworker');
  const tabId = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab!.id!;
  });
  const extensionId = new URL(worker.url()).host;
  const panel = await context.newPage();
  await panel.addInitScript((id: number) => {
    const devtools = {
      inspectedWindow: { tabId: id },
      network: { onNavigated: { addListener: () => {} } },
      panels: { themeName: 'default' },
    };
    const native = (globalThis as { browser?: object }).browser;
    for (const api of new Set<object | undefined>([chrome, native])) {
      if (api) Object.defineProperty(api, 'devtools', { value: devtools, configurable: true });
    }
  }, tabId);
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  return panel;
}

export const send = (peer: Page, frame: unknown): Promise<void> =>
  peer.evaluate((f) => {
    (window as typeof window & { __wpPeerPort?: chrome.runtime.Port }).__wpPeerPort!.postMessage(f);
  }, frame);
