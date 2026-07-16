import { defineConfig } from '@playwright/test';

// Playwright runs NATIVE on the host against the demo container's mapped
// port (spec §5.2). Loading an unpacked extension requires a persistent
// context — configured inside the spec, not here.
export default defineConfig({
  testDir: './specs',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
});
