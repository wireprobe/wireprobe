import { defineConfig } from '@playwright/test';

// Playwright runs NATIVE on the host against the demo container's mapped
// port (spec §5.2). Loading an unpacked extension requires a persistent
// context — configured inside the spec, not here.
//
// Two projects, because they need different things. `extension` is the
// heavyweight lane: a built extension, a running demo app, one Livewire
// version per run. `surface` (M5.4 §4) needs none of that — it boots cached
// Livewire bundles in a blank page, so it can sweep every published release
// and runs standalone with `pnpm e2e:surface`.
export default defineConfig({
  testDir: './specs',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'surface', testMatch: /runtime-surface\.spec\.ts/ },
    { name: 'extension', testIgnore: /runtime-surface\.spec\.ts/ },
  ],
});
