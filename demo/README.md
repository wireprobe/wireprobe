# Demo fixture apps

Test harness for the extension — not a product (spec §5.1). Both apps use
Laravel 13 and expose equivalent core fixtures:

- **Counter** — simple state
- **ContactForm** — `wire:model` binding
- **ParentPanel / ChildBadge** — nested parent/child pair
- **EventBeacon** — dispatches a Livewire event
- **CargoHold** — deep/oversized state, size-warning flows, and a deterministic failure
- **Alpine-in-context markup** — nested scopes, getter/function/large values,
  pure `x-model` state, `$wire` binding, and an observed CustomEvent. All three
  `x-data` shapes a real app produces are present: an inline object literal, a
  named `Alpine.data()` scope (`wireprobeManifest`), and a bare `x-data`
  wrapper that owns nothing and exists only to host an `x-init`.

A second page, `/harbor`, holds components that query the database, kept
apart so the main fixtures page stays exactly as the existing specs read it:

- **ShipLog** — a repeated identical query, an N+1 in an action, a raw
  statement with an inlined number in a loop, and one slow query
- **VoyageBoard** — a query built in `render()`, and a relation lazy-loaded
  from the Blade template once per row
- **ShipEditor** — a model-bound public property (re-read on every update) and
  a validation failure
- **CrewRoster / CrewBadge** — a parent rendering one child per ship, each
  child loading its own model in `mount()` plus one lookup every child repeats
- **HarborMaster** — a queued job dispatch and a mail send (the demo runs the
  database queue with no worker, and the `log` mailer)

Its tables and rows come from one migration, so a plain `artisan migrate`
leaves the page populated.

`livewire-v4/` pins Livewire 4.4.11 and additionally includes **Semaphore** for
v4 action cancellation, skipped-message, and multi-action coverage.

## Running — wrapper scripts ONLY (the host has no PHP)

```bash
scripts/demo up [v3|v4|all]        # defaults to v3; v4 defaults to port 8081
scripts/demo logs [v3|v4|all]      # follow one or both services
scripts/demo down [v3|v4|all]      # stop one or both services
scripts/php [v3|v4] artisan …      # PHP inside the selected app container
scripts/composer [v3|v4] …         # Composer inside the selected app container
```

Routes in both apps: `/` (all fixtures), `/second` (wire:navigate replacement),
`/harbor` (the components that query), and `/plain` (no Livewire — the
negative detection case).
