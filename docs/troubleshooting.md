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
