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
  comes from the Livewire app in the tab you are inspecting, via Livewire's
  own public JavaScript APIs, and it never leaves your machine.
- **Panel settings stay on your machine.** Split positions, filters, the
  timestamp format and the theme you chose live in the panel page's own web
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

## The companion

Everything above is about the extension, and all of it still holds when the
optional [companion package](companion.md) is installed in your
application: the extension makes no network request, has no permissions and
sends nothing anywhere.

The companion is a different kind of thing, and this page would be
incomplete without saying so. **It is the one part of Wireprobe that
transmits.** It runs on your server, measures each Livewire request there,
and writes what it measured into the response your application was already
sending to the browser. The extension reads it from that response, as it
reads everything else. Nothing is sent to us or to any third party, and the
package stores nothing.

What follows from that:

- **The data is in the page.** A database query's text, its values, your
  file paths and class names, and the exact versions of Livewire, Laravel
  and PHP travel in the response. Anything that can read the page can read
  them: the browser's Network tab, the page's own scripts, a session-replay
  or error-tracking script, a HAR file attached to a bug report, a tunnel,
  a screenshot.
- **Who receives it is decided on the server.** In the `local` environment
  the package sends to every request, unless the application defines a gate
  there too. Anywhere else it sends nothing until
  it is enabled there and the application defines a `viewWireprobe` gate,
  and then only for the requests that gate admits. That gate, not anything
  in this extension, is what keeps the data from your visitors.
- **Framework credentials are never sent.** Values the framework itself
  keeps away from page scripts, such as a session id, a queued job's
  payload or a password-reset token, are withheld on the server before the
  response is built, whatever the environment and whoever is asking.
- **Other query values are sent as they are**, to whoever the gate admits.
  They are not filtered further, on purpose: a developer debugging a query
  needs to see the value it ran with, and a filter that guesses which
  values are sensitive would be trusted further than it deserves. An
  application can name tables whose values should never be sent.
- **Mask values is display only.** It hides values on your screen, for a
  screen share or a screenshot. It does not remove them from the response,
  the Network tab or the console, and it is not a security boundary.

The extension treats what arrives as untrusted: it checks it against the
payload contract, ignores what does not match, and reads nothing larger
than 128 KB. The panel tells you when the data came from an environment
that is not `local`.

The package's documentation has the full account, and it is the place to
read before enabling it anywhere but your own machine:
[What is sent, and what is not](https://github.com/wireprobe/companion/blob/main/docs/what-is-sent.md).
