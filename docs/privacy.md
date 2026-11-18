# Privacy

Wireprobe is built so that trusting it requires reading nothing but this
page — and verifying it requires only the manifest.

- **Everything stays in your browser.** Wireprobe makes no network requests
  of its own: no telemetry, no analytics, no update pings, no accounts, no
  license checks. There is nothing to opt out of.
- **Empty permissions.** The extension's `permissions` array is empty — no
  `storage`, no `webRequest`, no `tabs`. Its only footprint is the content
  script that listens for Livewire on the pages you visit, which is what
  auto-detection requires (the same approach as Vue and React DevTools).
- **What the panel shows is already yours.** Everything Wireprobe displays
  comes from the Livewire page in the tab you are inspecting, via Livewire's
  own public JavaScript APIs, and it never leaves your machine.
- **Panel settings stay on your machine.** Split positions, filters, the
  timestamp format and the theme override live in the panel page's own web
  storage. That needs no extension permission, and it holds settings only —
  never anything captured from your page.
- **The on-page outline is ours, not yours.** Highlight and Locate draw
  Wireprobe's own elements on top of the page. Nothing is inserted into your
  components, no element of yours is modified, and the outline cannot receive
  clicks. Turning it off removes every trace of it.
- **Interaction is a trigger, not a recording.** To keep the selected
  component's state current, Wireprobe listens passively for the events your
  components already declare — `wire:model` inputs, `wire:click`, Alpine
  bindings — and uses them only as a signal to re-read that one component's
  state through Livewire's own API. Individual keystrokes never become rows,
  and the listeners never alter, block or delay an event on its way through
  your page.
- **One subscription, on the component you have open.** Some state moves with
  no event at all — a widget behind `wire:ignore` writing through
  `$wire.set`. To notice those, Wireprobe subscribes to the reactive state of
  the **one component the panel has selected**, using Alpine's own public
  `effect`, and does nothing with it but read. It is removed when you select
  something else, and no other component ever has one. It only reads values
  the panel is already showing you, it cannot change your page's behaviour,
  and it is written so that nothing — not even a value your own code cannot
  serialize — can escape it into your page's rendering.
- **Capped values are fetched only when you ask.** A value too large to
  capture is shown as its type and size until you press **Inspect**, which
  reads that one value — Livewire state through Livewire's API, Alpine state
  through Alpine's. Nothing is fetched in the background, and nothing leaves
  your machine either way.
- **A navigation's address is its path.** For a `wire:navigate` visit the
  panel shows the path and query string the page moved to — never the
  fragment — and **Mask values** hides the query string. The site itself (its
  origin) is named in one place: the connection log's first line after the
  tab loads a different site.
- **Large content is measured, not carried.** Responses are summarized: sizes
  are exact, and content is bounded. A file download returned by a component
  contributes only its filename and content type — never the file itself.
- **Open source.** The full source is available to audit, and the built
  manifests are verified in CI to keep the permissions empty.

If a future feature ever needed more than this, it would be opt-in and
documented here first.
