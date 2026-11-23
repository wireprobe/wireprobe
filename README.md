<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wireprobe-lockup-dark.svg">
    <img src="docs/images/wireprobe-lockup.svg" alt="Wireprobe" height="44">
  </picture>
</p>

Browser DevTools extension for Laravel Livewire (v3 + v4): a component tree
with on-page highlighting, live state editing, an events view with replay, a
commit/request timeline, and a payload inspector — in light and dark, following
your DevTools theme.

- Documentation: [`docs/`](docs/README.md) — installation, getting started, each tab, the companion package, troubleshooting, privacy
- Working on the code (humans and agents): [`AGENTS.md`](AGENTS.md)

## Quickstart

```bash
scripts/bootstrap.sh   # .env files, pnpm install, demo image + composer install
pnpm dev               # WXT dev mode (Chrome), HMR for the panel
scripts/demo up        # demo Laravel 13 + Livewire 3 app on DEMO_PORT (Docker)
```

The host needs Node ≥ 20.19 + pnpm 9 + Docker — no PHP: everything PHP runs
in the demo container via `scripts/php` / `scripts/composer`.

## Build and run

```bash
pnpm build             # chrome + firefox (both MV3), token + manifest verification
pnpm typecheck         # vue-tsc
```

To load a build into a real browser against a running demo, the version
argument picks the demo *and* its port:

```bash
scripts/demo up v4     # Livewire 4 demo on DEMO_V4_PORT   (v3 | v4 | all)
pnpm run:chrome:v4     # Chromium, throwaway profile, .output/chrome-mv3
pnpm run:firefox:v4    # Firefox, throwaway profile, .output/firefox-mv3
```

Drop the `:v4` for the Livewire 3 demo. Ports resolve shell env → `.env` →
default (8080 / 8081), so `DEMO_PORT=9000 pnpm run:chrome` works too.

## Tests

```bash
pnpm test                                # Vitest unit tests
pnpm e2e                                 # Playwright, against the v3 demo
DEMO_PORT=8081 DEMO_LIVEWIRE=4 pnpm e2e  # ... against the v4 demo
```

Playwright runs natively on the host against the demo container, so bring the
matching demo up first. The extension needs a headed Chrome, which runs on a
virtual display (Xvfb) so no window reaches the desktop; `E2E_HEADED=1 pnpm e2e`
runs it on the current display instead, to watch. Both lanes run in CI.

## The name

Wireprobe is this project's name. You are welcome to say that your package,
tool or article is *compatible with Wireprobe* or *works with Wireprobe*.
Please do not call it Wireprobe, or present it in a way that suggests it comes
from this project. The MIT licence covers the code; it does not grant use of
the name.

Wireprobe is an independent project. It is not affiliated with Laravel or
Livewire.

## License

MIT — see [LICENSE](LICENSE).
