# Troubleshooting

## The toolbar icon stays gray

- The page has no Livewire on it, or Livewire hasn't initialized (yet).
- The page runs **Livewire v2 or older** — Wireprobe detects this and the
  panel shows "unsupported", but no features are available for v2.
- The page is one the browser doesn't allow extensions to touch
  (`chrome://…`, `about:…`, the extension stores, PDF viewers).

## The panel says "page inaccessible or not connected"

Wireprobe tried to reach the page and gave up — typical on restricted pages,
or when the tab was mid-navigation. Fix: make sure a normal web page is
loaded, then click **Retry** in the panel (navigating the tab also resets
this state automatically).

## The panel shows "Connecting…" or "Disconnected — reconnecting…"

Transient — Wireprobe reconnects on its own with backoff, including after
the browser suspends the extension's background process. If it persists for
more than a few seconds on a normal page, reload the tab.

## A component I expected is missing

Wireprobe lists one component per `wire:id` root — the marker Livewire
renders for each of its own components. The **Page scan** line, directly
under the component count, reports how many roots the page actually had, so a
short list tells you whether anything was missed:

- `Page scan: 2 wire:id roots · all registered` — the list is the whole page.
- `Page scan: 3 wire:id roots · 1 not registered` — Wireprobe missed one.
  That is a bug; please report it (see below).

Markup that is **not** a Livewire component never appears, however
component-like it looks:

- Blade components (`<x-…>`), anonymous ones included
- Alpine-only markup (`x-data`)
- Component libraries built on Blade. Flux, for example, registers its
  `<flux:…>` tags as anonymous Blade components, so they carry no `wire:id`
  and have no server-side state to inspect.

Alpine state *inside* a Livewire component's subtree is captured, and shows
on that component rather than as a component of its own.

To check the page yourself, in the browser console:

```js
document.querySelectorAll('[wire\\:id]').length
```

If that number is larger than the one Wireprobe shows, it is a bug.

## Events seem missing after a reload

A full page reload starts a fresh session: the panel replaces its state with
the new page's activity and notes `session replaced` in the connection log.
Activity from before the reload belongs to the previous session and is
intentionally cleared.

## Reporting bugs

Please include: browser + version, Livewire version, what the status bar
showed, and the contents of the panel's connection log. Wireprobe never
writes errors to your page's console — if you see one mentioning Wireprobe,
that alone is a bug worth reporting.
