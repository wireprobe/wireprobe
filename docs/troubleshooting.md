# Troubleshooting

## The toolbar icon stays gray

- The page has no Livewire on it, or Livewire hasn't initialized (yet).
- The page runs **Livewire v2 or older** — Wireprobe detects this and the
  panel shows "unsupported", but no features are available for v2.
- The page is one the browser doesn't allow extensions to touch
  (`chrome://…`, `about:…`, the extension stores, PDF viewers).

## The panel says "page inaccessible or not connected"

Nothing of Wireprobe is listening in that tab. The message is about the
extension's connection to the page and says nothing about your app — an
expired login or a failing Livewire request looks quite different, and shows
up in **Requests** rather than here. The connection log carries the same line,
so **Diagnostics** confirms which state you are in.

Usual causes:

- The page is one the browser does not allow extensions to touch.
- The tab was mid-navigation when the panel connected.
- The extension was reloaded or updated while the tab was already open — the
  common one during development, and the one **Retry** cannot fix.

For the first two: make sure a normal web page is loaded, then click
**Retry** in the panel (navigating the tab also resets this state
automatically).

### After reloading the extension

Reloading an extension orphans the content scripts already injected into open
tabs. The old ones are still in the page but no longer belong to the live
extension, and browsers do not inject the new ones into tabs that are already
open — only a navigation does that.

Reload the page and the panel recovers by itself; there is nothing to press.
**Retry** does not help here, because it re-attempts the same connection into
a tab that still has nothing listening.

To avoid it altogether, reload in this order: the extension, then the pages
you want to inspect, then DevTools.

Wireprobe cannot re-inject for you — that needs the `scripting` permission,
and Wireprobe ships with an empty permission list on purpose. See
[Privacy](privacy.md).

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
on that component rather than as a component of its own — under **Alpine
scopes** in its detail pane. If your page is one Livewire component built
from several Blade partials, each with its own `x-data`, that scope tree is
where the structure you wrote is visible; the component list is still right
to show one component.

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

## Diagnostics says the Livewire release is "not identified"

The release is worked out from the byte length of the bundle your app loaded,
which the browser records for every request it makes. The row says which of
three things happened, and they have different causes:

**"this page reported no bundle size."** The browser gave no measurement to
read. Expected when your app bundles Livewire through its own build step
rather than loading `/livewire/livewire.js`, and when the asset is served from
another origin. If neither applies, reload the page — a tab that was already
open when the extension was updated keeps the older agent until it reloads.

**"…below the smallest known bundle — a cached response can report its
compressed size."** The browser reported a number far too small to be a
Livewire bundle: the *compressed* length of the gzipped asset rather than its
real size.

This **can** happen in Firefox when the bundle comes from its cache, which is
the normal state on every visit after the first. Not every cached response
behaves this way, so it may come and go. To get the release, open the Network
panel, tick **Disable cache**, and reload — the same browser then reports the
real size and the release resolves. Chromium reports it correctly either way.

Nothing is wrong with your app, and it is not a gap in Wireprobe's data. The
real size simply is not available to read while the cached value is what the
browser reports, so Wireprobe says the reading is unusable rather than guessing
a release from it.

**"…matches none of the N releases this build knows."** A real bundle size
arrived and no release Wireprobe knows ships it. Almost always a Livewire
release newer than the version of Wireprobe you installed. Nothing is broken —
the panel declines to guess a nearby release rather than name the wrong one.

## A feature in the docs does not appear in my panel

Open **Diagnostics** and look at **Runtime coverage** first.

Wireprobe works with every Livewire 3.x and 4.x release, but not every release
provides everything it reads. Where one does not, the feature is absent rather
than broken, and that section names it — for example *morph durations: this
runtime does not report when a morph completes*, which is what you see on
Livewire below 3.5.11.

Two things that section deliberately does **not** do. It never tells you to
upgrade, because Wireprobe cannot read your Livewire version and will not
guess one from what it can see. And it never claims a value on screen is out of
date: a change the panel never observed is one it cannot know it missed, so a
"possibly stale" warning would be a guess wearing the clothes of a fact.

An empty section means nothing has been observed to be missing. That is not the
same as a promise that everything works — only that nothing has shown otherwise.

## Reporting bugs

Please include: browser + version, Livewire version, what the status bar
showed, and the contents of the panel's connection log. Wireprobe never
writes errors to your page's console — if you see one mentioning Wireprobe,
that alone is a bug worth reporting.
