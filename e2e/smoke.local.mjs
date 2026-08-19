import { chromium } from '@playwright/test';
const [, , DIST, DEMO, OUT, THEME = 'dark', LABEL = 'v4'] = process.argv;
const context = await chromium.launchPersistentContext('', {
  headless: false, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  viewport: { width: 1440, height: 800 },
});
const page = await context.newPage();
for (const other of context.pages()) if (other !== page) await other.close();
await page.goto(DEMO, { waitUntil: 'networkidle' });
await page.click('button:has-text("+")');
await page.waitForTimeout(700);
let worker = context.serviceWorkers()[0];
worker ??= await context.waitForEvent('serviceworker');
const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
const extensionId = new URL(worker.url()).host;
const panel = await context.newPage();
const errors = [];
panel.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
panel.on('pageerror', (e) => errors.push(String(e)));
await panel.setViewportSize({ width: 1150, height: 380 });
await panel.addInitScript(({ id, theme }) => {
  globalThis.chrome ??= {};
  chrome.devtools = { inspectedWindow: { tabId: id }, network: { onNavigated: { addListener() {} } }, panels: { themeName: theme } };
}, { id: tabId, theme: THEME });
await panel.goto(`chrome-extension://${extensionId}/panel.html`);
await panel.waitForTimeout(1400);
await panel.click('nav button:has-text("Diagnostics")');
await panel.waitForTimeout(400);
await panel.screenshot({ path: `${OUT}/${LABEL}-diagnostics.png` });
console.log(JSON.stringify({ errors }));
await context.close();
