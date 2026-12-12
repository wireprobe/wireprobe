<p>
  <img src="docs/images/wireprobe-lockup-any.svg" alt="Wireprobe" height="66">
</p>

Browser DevTools extension for Laravel Livewire (v3 + v4): a component tree
with on-page highlighting, live state editing, an events view with replay, a
commit/request timeline, and a payload inspector — in light and dark, following
your DevTools theme.

<p>
  <img src="docs/images/components.webp" alt="The Wireprobe panel on its Components tab: the component tree, and the selected component's state" width="820">
</p>

Wireprobe is free and open source. It asks the browser for no permission, and
nothing it reads leaves your browser.

## Install

Wireprobe is in the [Chrome Web Store](https://chromewebstore.google.com/detail/dhilkkojoefhemjjpbfgimelhdkiikbe)
and at [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/wireprobe/).

Each [release](https://github.com/wireprobe/wireprobe/releases) also carries
the builds the stores receive, and [Installation](https://wireprobe.dev/docs/installation/) says
how to load one or build your own.

| Browser | Minimum version |
|---|---|
| Chrome / Edge (Chromium) | 111 |
| Firefox | 128 |

It works with Livewire 3 and 4 applications, and needs nothing installed in
them. Open DevTools on a Livewire page and switch to the **Wireprobe** panel.

## Documentation

The documentation is at [wireprobe.dev/docs](https://wireprobe.dev/docs/): installation,
getting started, each tab, troubleshooting and privacy. Its source is in
[`docs/`](docs/README.md).

## The companion package

The optional [companion package](https://wireprobe.dev/docs/companion/) is a separate, free and
open-source Laravel package that adds what a browser cannot see: the database
queries, lifecycle timings and effects behind each response. Without it the
Server tab stays empty and everything else works the same.

## Building from source

You need Node.js 20.19 or newer and pnpm 9 (`npm install -g pnpm@9`).

```bash
pnpm install --frozen-lockfile
pnpm build
```

The builds are written to `.output/chrome-mv3` and `.output/firefox-mv3`.
[Installation](https://wireprobe.dev/docs/installation/#from-source) says how to load one.

## Contributing

Bug reports and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md)
says how to build, test and report. In short:

```bash
scripts/bootstrap.sh   # .env files, pnpm install, demo image + composer install
pnpm dev               # WXT dev mode (Chrome), HMR for the panel
scripts/demo up        # demo Laravel 13 + Livewire 3 app on DEMO_PORT (Docker)
pnpm test              # Vitest unit tests
pnpm e2e               # Playwright, against the running demo
```

You need Node ≥ 20.19, pnpm 9 and Docker. The demo applications and every PHP
command run in containers. The project's constraints, for people and coding
agents alike, are in [`AGENTS.md`](AGENTS.md). A security problem is reported
as [SECURITY.md](SECURITY.md) describes.

## Disclaimer

Wireprobe is an independent project and an original work. It is not affiliated
with Laravel or Livewire.

## License

MIT — see [LICENSE](LICENSE).
