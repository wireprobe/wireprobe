# Installation

Wireprobe is a browser DevTools extension for [Laravel Livewire](https://livewire.laravel.com).

## Requirements

| Browser | Minimum version |
|---|---|
| Chrome / Edge (Chromium) | 111 |
| Firefox | 128 |

Wireprobe works with Livewire **v3 and v4** applications. Livewire v2 and
older are detected but not supported.

## From the browser stores

Store listings are coming with the first public release — until then, install
from source below.

## From source

You'll need Node.js ≥ 20.19 and pnpm 9:

```bash
pnpm install
pnpm build
```

This produces two ready-to-load builds:

**Chrome / Edge**

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `.output/chrome-mv3` directory.

**Firefox**

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select
   `.output/firefox-mv3/manifest.json`.

> Firefox temporary add-ons are removed when the browser closes — reload
> them per session, or use `web-ext run` during development.

### Reloading after a rebuild

`pnpm build` writes fresh output, but a browser that already loaded the
extension keeps running the old one until you reload it.

**Chrome / Edge** — on `chrome://extensions`, the circular reload arrow on
the Wireprobe card.

**Firefox** — on `about:debugging#/runtime/this-firefox`, the **Reload**
button on the Wireprobe entry, beside *Inspect* and *Remove*. Only
temporarily-loaded add-ons offer it.

Then **reload the pages you are inspecting**. Reloading an extension orphans
the content scripts already sitting in open tabs, and until the page reloads
the panel reports it as "page inaccessible or not connected" — see
[Troubleshooting](troubleshooting.md).

You can skip all of that during development. `pnpm run:chrome` and
`pnpm run:firefox` (and their `:v4` variants) launch the browser through
`web-ext`, which watches the build output and reloads the extension itself
whenever it changes — so a `pnpm build` in another terminal is the reload.
Pressing `R` in the `web-ext` terminal forces one.

## Verify it works

Visit any Livewire-powered page. The Wireprobe toolbar icon lights up and
shows the detected major version as a badge (for example `3`). Open DevTools
and switch to the **Wireprobe** panel — see [Getting started](getting-started.md).
