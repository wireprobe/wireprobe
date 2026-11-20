#!/usr/bin/env node
/**
 * Design-token verification (M5 §1, acceptance criterion 1).
 *
 * `src/entrypoints/panel/style.css` is the ONLY place colour may exist. This
 * fails the build when panel source reaches around the token set:
 *
 * - a raw Tailwind palette utility (`bg-zinc-900`, `text-violet-300`, …)
 * - a raw colour literal (`#7c3aed`, `rgb(…)`, `hsl(…)`)
 * - a default Tailwind type-scale utility (`text-sm`, `text-[11px]`) — the
 *   scale is micro/small/body/emphasis/title/heading/display and nothing else
 *
 * It also guards the two constraints the design pass is most likely to break
 * by accident: no external asset reference anywhere in the panel, and no
 * `chrome.storage` / storage-permission use.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const PANEL_DIR = resolve(ROOT, 'src/entrypoints/panel');
const TOKEN_FILE = resolve(PANEL_DIR, 'style.css');
/** The toolbar popup borrows the panel's tokens and is held to the same rules. */
const POPUP_DIR = resolve(ROOT, 'src/entrypoints/popup');

/** Tailwind's built-in palette families — none of them may appear in views. */
const PALETTE = [
  'slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber',
  'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue',
  'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
].join('|');

/** Default type-scale steps; the panel's scale replaces them entirely. */
const TYPE_SCALE = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl'].join('|');

const RULES = [
  {
    label: 'raw palette utility (use a semantic token)',
    pattern: new RegExp(String.raw`\b(?:bg|text|border|ring|fill|stroke|from|via|to|decoration|outline|shadow|divide|accent|caret|placeholder)-(?:${PALETTE})-\d{2,3}\b`, 'g'),
  },
  {
    label: 'raw colour literal (add a token instead)',
    pattern: /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/g,
  },
  {
    label: 'default type-scale utility (use text-micro|small|body|emphasis|title|heading|display)',
    pattern: new RegExp(String.raw`\btext-(?:${TYPE_SCALE})\b|\btext-\[[^\]]+\]`, 'g'),
  },
  {
    // A documentation link the user clicks is explicitly allowed (empty states
    // link to our docs); LOADING anything remote into the panel is not.
    label: 'external asset load (constraint: no CDN, no web font, no remote image)',
    pattern:
      /\burl\(\s*['"]?(?:https?:)?\/\/|\bsrc\s*=\s*['"](?:https?:)?\/\/|<link\b[^>]*href\s*=\s*['"](?:https?:)?\/\/|@import\s+(?:url\()?\s*['"](?:https?:)?\/\//gi,
  },
  {
    label: 'network call from the panel (constraint #5: all data stays local)',
    pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|new\s+WebSocket\b|new\s+EventSource\b|\bnavigator\.sendBeacon\b/g,
  },
  {
    label: 'chrome.storage use (panel prefs live in localStorage — constraint #1)',
    pattern: /\b(?:chrome|browser)\s*\.\s*storage\b/g,
  },
];

/** Rules the token sheet is NOT exempt from (it may define colour, nothing else). */
const UNIVERSAL = new Set(RULES.slice(3).map((rule) => rule.label));

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.(vue|ts|css|html)$/.test(entry)) out.push(path);
  }
  return out;
}

const failures = [];

for (const path of [...walk(PANEL_DIR), ...walk(POPUP_DIR)]) {
  const isTokenFile = resolve(path) === TOKEN_FILE;
  const source = readFileSync(path, 'utf8');
  const lines = source.split('\n');

  for (const rule of RULES) {
    // The token sheet is where colour literals are DEFINED; it is exempt from
    // the colour rules only, never from the asset/network/storage rules.
    if (isTokenFile && !UNIVERSAL.has(rule.label)) continue;
    lines.forEach((line, index) => {
      // A `// ` or ` * ` comment may legitimately quote a hex value or a doc URL.
      const code = line.replace(/^\s*(?:\/\/|\*|<!--).*$/, '');
      rule.pattern.lastIndex = 0;
      const hits = code.match(rule.pattern);
      if (hits) {
        failures.push(
          `${relative(ROOT, path)}:${index + 1}  ${rule.label}\n      ${hits.join(', ')}`,
        );
      }
    });
  }
}

if (failures.length > 0) {
  console.error('token verification FAILED:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}
console.log('token verification passed: panel colour lives only in style.css');
