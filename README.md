# Wireprobe

Browser DevTools extension for Laravel Livewire (v3 + v4): component tree,
live state editing, commit/request timeline, payload inspector.

- Documentation: [`docs/`](docs/README.md) — installation, getting started, troubleshooting, privacy
- Working on the code (humans and agents): [`AGENTS.md`](AGENTS.md)

## Quickstart

```bash
scripts/bootstrap.sh   # .env files, pnpm install, demo image + composer install
pnpm dev               # WXT dev mode (Chrome), HMR for the panel
scripts/demo up        # demo Laravel 13 + Livewire 3 app on DEMO_PORT (Docker)
```

The host needs Node ≥ 20.19 + pnpm 9 + Docker — no PHP: everything PHP runs
in the demo container via `scripts/php` / `scripts/composer`.

```bash
pnpm build             # production build: chrome + firefox (both MV3) + manifest verification
pnpm run:chrome        # launch Chromium (throwaway profile) with .output/chrome-mv3, opens the demo
pnpm run:firefox       # launch Firefox (throwaway profile) with .output/firefox-mv3, opens the demo
pnpm test              # Vitest unit tests
pnpm typecheck         # vue-tsc
pnpm e2e               # Playwright, native on host, against the demo container
```

## License

MIT — see [LICENSE](LICENSE).
