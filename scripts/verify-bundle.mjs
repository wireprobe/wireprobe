#!/usr/bin/env node
/**
 * Built-bundle scan. Runs in `pnpm build` after both targets are built.
 *
 * The extension is free and has no network side: no licence, key,
 * activation, entitlement or phone-home logic, and no network API in any
 * context. A source-level test can miss what a dependency brings in, so this
 * scans every built .js and .html file of both targets.
 *
 * One dependency site is allowed: Pinia ships a file-saver helper for its
 * devtools state export that uses XMLHttpRequest. Nothing calls it — the
 * minifier just cannot prove that. It is recognised by Pinia's own error
 * string next to the hit, so any other XMLHttpRequest still fails.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TARGETS = ['chrome-mv3', 'firefox-mv3'];

/**
 * Licensing and phone-home vocabulary, matched case-insensitively and with
 * no word boundaries, so camelCase and SNAKE_CASE identifiers are caught.
 */
export const BANNED_TERMS = [
  /licen[cs](?:e|ing)/i,
  /activation/i,
  /entitle/i,
  /(?:product|serial|activation|api|unlock)[ _-]?keys?/i,
  /phone[ _-]?home/i,
  /telemetry/i,
  /analytic/i,
  /paywall/i,
  /purchase/i,
];

/** Network APIs, matched case-sensitively (they are identifiers). */
export const BANNED_APIS = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bsendBeacon\b/,
  /\bRTCPeerConnection\b/,
  /\bWebTransport\b/,
  /\bimportScripts\b/,
];

const ALLOWED = [
  {
    why: "Pinia's unused file-saver helper",
    pattern: /\bXMLHttpRequest\b/,
    anchor: 'could not download file',
    window: 600,
  },
];

function allowed(text, index, pattern) {
  return ALLOWED.some(
    (entry) =>
      entry.pattern.source === pattern.source &&
      text.slice(Math.max(0, index - entry.window), index + entry.window).includes(entry.anchor),
  );
}

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.(?:js|mjs|html)$/.test(name)) out.push(path);
  }
  return out;
}

/** Every banned hit under `dir`, as `file: match`. */
export function scanDir(dir) {
  const violations = [];
  for (const file of files(dir)) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of [...BANNED_TERMS, ...BANNED_APIS]) {
      const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
      for (const match of text.matchAll(global)) {
        if (allowed(text, match.index, pattern)) continue;
        violations.push(`${relative(dir, file)}: "${match[0]}" (${pattern.source})`);
      }
    }
  }
  return violations;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = [];
  for (const target of TARGETS) {
    const dir = resolve(process.cwd(), '.output', target);
    for (const violation of scanDir(dir)) failures.push(`${target}/${violation}`);
  }
  if (failures.length > 0) {
    console.error('bundle scan FAILED — licensing or network terms in the built extension:');
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    process.exit(1);
  }
  console.log(`bundle scan passed: no licensing or network terms in ${TARGETS.join(' + ')}`);
}
