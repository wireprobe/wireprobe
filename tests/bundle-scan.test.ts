/**
 * The built-bundle scan (scripts/verify-bundle.mjs, M6.3 brief unit 5): it
 * runs in `pnpm build`; these tests prove it fails on a planted term and
 * that its one allowance cannot excuse anything else.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error — a plain .mjs build script, no type declarations
import { scanDir } from '../scripts/verify-bundle.mjs';

const scan = scanDir as (dir: string) => string[];
const dirs: string[] = [];

function bundle(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'wp-bundle-'));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(resolve(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const CLEAN = 'function a(e){return e.isDeactivated?null:e.activated}const t=`eventSourceFilter`;';

describe('the built-bundle scan', () => {
  it('passes a clean bundle — Vue lifecycle names and look-alike identifiers are not hits', () => {
    expect(scan(bundle({ 'chunks/panel.js': CLEAN, 'panel.html': '<script src="x.js"></script>' }))).toEqual([]);
  });

  it.each([
    ['a licence check', 'if(!checkLicense(k))return'],
    ['a licence key', 'const LICENSE_KEY=`x`'],
    ['an activation step', 'showActivation()'],
    ['an entitlement', 'user.entitlements'],
    ['an API key', 'headers:{"api-key":k}'],
    ['phone-home', 'phoneHome()'],
    ['telemetry', 'sendTelemetry(e)'],
    ['fetch()', 'fetch(`https://example.test`)'],
    ['XMLHttpRequest', 'new XMLHttpRequest'],
    ['WebSocket', 'new WebSocket(u)'],
    ['EventSource', 'new EventSource(u)'],
    ['sendBeacon', 'navigator.sendBeacon(u,d)'],
  ])('fails on %s', (_label, planted) => {
    const violations = scan(bundle({ 'content-scripts/page-agent.js': `${CLEAN}${planted};` }));
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]).toContain('content-scripts/page-agent.js');
  });

  it('scans html files and nested chunks too', () => {
    expect(scan(bundle({ 'devtools.html': '<script>fetch(u)</script>' }))).toHaveLength(1);
    expect(scan(bundle({ 'chunks/deep/x.js': 'telemetry' }))).toHaveLength(1);
  });

  it("allows Pinia's unused file-saver XMLHttpRequest, and only next to its own error string", () => {
    const pinia =
      'function Bo(e,t,n){let r=new XMLHttpRequest;r.open(`GET`,e),r.onerror=function(){console.error(`could not download file`)}}';
    expect(scan(bundle({ 'chunks/panel.js': pinia }))).toEqual([]);
    const elsewhere = `${pinia}${' '.repeat(2000)}new XMLHttpRequest`;
    expect(scan(bundle({ 'chunks/panel.js': elsewhere }))).toHaveLength(1);
    // The allowance is for XMLHttpRequest alone.
    expect(scan(bundle({ 'chunks/panel.js': `${pinia};fetch(u)` }))).toHaveLength(1);
  });
});
