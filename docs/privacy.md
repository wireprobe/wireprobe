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
- **Open source.** The full source is available to audit, and the built
  manifests are verified in CI to keep the permissions empty.

If a future feature ever needed more than this, it would be opt-in and
documented here first.
