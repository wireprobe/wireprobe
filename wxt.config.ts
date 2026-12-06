import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// Spec §5.3: per-worktree ports come from .env (WXT_PORT). WXT does not map
// that automatically, so resolve it here — shell env wins over the .env file;
// unset/invalid falls back to WXT's own port selection.
function wxtPortFromEnv(): number | undefined {
  let raw = process.env['WXT_PORT'];
  if (!raw) {
    try {
      raw = /^WXT_PORT=(.+)$/m
        .exec(readFileSync(new URL('.env', import.meta.url), 'utf8'))?.[1]
        ?.trim();
    } catch {
      // no .env yet (fresh worktree before scripts/bootstrap.sh)
    }
  }
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 ? port : undefined;
}

const wxtPort = wxtPortFromEnv();

// Spec §4 + §5.2: publicDir is set explicitly because WXT's default location
// has moved between releases; the frozen layout keeps icons at root public/.
// manifestVersion pins MV3 for ALL targets — WXT's Firefox default is MV2 and
// an MV2 Firefox artifact is a build failure (verified by scripts/verify-manifests.mjs).
export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  modules: ['@wxt-dev/module-vue'],
  manifestVersion: 3,
  ...(wxtPort !== undefined ? { dev: { server: { port: wxtPort } } } : {}),
  // The sources archive is what Firefox Add-ons builds the extension from.
  // The demos (and the vendor trees Composer installs into them), the Docker
  // setup that serves them and local-only files are not part of that build.
  // scripts/release/zip.mjs fails the archive if an untracked file is in it.
  zip: {
    excludeSources: ['demo/**', 'docker/**', 'compose.yaml', 'AGENTS.local.md'],
  },
  vite: () => ({
    plugins: [tailwindcss()],
    // Vite's modulepreload polyfill re-fetches chunks with fetch(); both
    // targets' minimum browsers support modulepreload natively, and the
    // built-bundle scan (scripts/verify-bundle.mjs) allows no fetch() at all.
    build: { modulePreload: { polyfill: false } },
  }),
  manifest: ({ browser }) => ({
    name: 'Wireprobe — Livewire DevTools',
    description:
      'DevTools for Laravel Livewire: components, live state, events, requests and a timeline. Free, open source, no permissions.',
    minimum_chrome_version: '111',
    // Required for chrome.action.setIcon()/setBadgeText(). The popup is the
    // `popup` entrypoint; WXT adds `default_popup` for it.
    action: {
      default_icon: {
        '16': 'icons/16-gray.png',
        '32': 'icons/32-gray.png',
      },
    },
    icons: {
      '16': 'icons/16-color.png',
      '32': 'icons/32-color.png',
      '48': 'icons/48-color.png',
      '128': 'icons/128-color.png',
    },
    // Hard constraint #1: empty permissions in production output (spec §4).
    permissions: [],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'wireprobe@wireprobe.dev',
              // Firefox ≥128 enforced — no older-Firefox fallback path exists (spec §4).
              strict_min_version: '128.0',
              // AMO requirement for store submission; declared already to
              // match the no-collection privacy model (spec §4).
              data_collection_permissions: {
                required: ['none'],
              },
            },
          },
        }
      : {}),
  }),
});
