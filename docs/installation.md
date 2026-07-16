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

## Verify it works

Visit any Livewire-powered page. The Wireprobe toolbar icon lights up and
shows the detected major version as a badge (for example `3`). Open DevTools
and switch to the **Wireprobe** panel — see [Getting started](getting-started.md).
