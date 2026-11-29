# Installation

Wireprobe is a browser DevTools extension for [Laravel Livewire](https://livewire.laravel.com).

## Requirements

| Browser | Minimum version |
|---|---|
| Chrome / Edge (Chromium) | 111 |
| Firefox | 128 |

Wireprobe works with Livewire **v3 and v4** applications. Livewire v2 and
older are detected but not supported.

### Which Livewire releases

Every 3.x and 4.x release, on a best-effort basis — including ones published
after the version of Wireprobe you installed.

That is a deliberate choice rather than a boast. Livewire publishes no version
number to the browser. Wireprobe can usually work the release out from the
bundle your app loaded ([below](#the-release-diagnostics-shows)), but not always: not for a release published
after your copy of Wireprobe, and not when your app bundles Livewire through
its own build step. A "requires Livewire ≥ X" gate would refuse to help exactly
those apps. So nothing is decided from the version. Wireprobe runs, and where
the runtime in the page does not provide something it needs, the feature is
missing rather than broken — and **Diagnostics says which**, under
*Runtime coverage*.

Two known cases, both on older Livewire 3:

| Below | What is missing |
|---|---|
| 3.4.10 | `livewire:navigate` / `alpine:navigate` rows in the Events view |
| 3.5.11 | Morph durations on the timeline — Livewire does not report when a morph finishes |

Nothing else in the panel changes, and neither affects Livewire 4.

### The release Diagnostics shows

Diagnostics reports a **Livewire release** alongside the major. Livewire still
publishes no version to the browser; the release is identified from what your
app already loaded — the byte length of the bundle, and the `?id=` value on its
script URL — both of which the browser recorded when it fetched the page.
Wireprobe makes no request of its own to work this out.

Three answers are possible, and it will not give a fourth:

- **an exact release**, for example `4.4.2`;
- **a range**, for example `3.7.5–3.7.9` — those releases ship a byte-identical
  bundle, because a release with no JavaScript changes reuses the previous one.
  They are the same runtime under different version numbers, and nothing the
  browser can see tells them apart;
- **not identified** — the size matches nothing this build knows. Expected when
  your app bundles Livewire through its own build step, when the asset is
  served from another origin, or simply when the release is newer than the
  version of Wireprobe you installed. It is not a defect, and Wireprobe will
  not guess a nearby release instead.

## From the browser stores

Wireprobe is in review at the Chrome Web Store and at Firefox Add-ons. The
links will be here when the listings are live.

Until then, each [release](https://github.com/wireprobe/wireprobe/releases)
carries the same builds the stores receive, as `wireprobe-<version>-chrome.zip`
and `wireprobe-<version>-firefox.zip`. Unpack the archive for your browser and
load it as described under [From source](#from-source), without the build
step. The third archive, `-sources.zip`, is the source the Firefox build is
reviewed from.

## From source

You'll need Node.js ≥ 20.19 and pnpm 9:

```bash
pnpm install
pnpm build
```

This produces two ready-to-load builds, `.output/chrome-mv3` and
`.output/firefox-mv3`. An unpacked release archive is the same directory.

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
