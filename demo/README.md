# Demo fixture apps

Test harness for the extension — not a product (spec §5.1). `livewire-v3/`
is a Laravel 13 + Livewire 3 app with six fixture components:

- **Counter** — simple state
- **ContactForm** — `wire:model` binding
- **ParentPanel / ChildBadge** — nested parent/child pair
- **EventBeacon** — dispatches a Livewire event
- **CargoHold** — deep/oversized state, size-warning flows, and a deterministic failure

`livewire-v4/` is added alongside the v4 adapter (per-version directory layout, spec §5.2).

## Running — wrapper scripts ONLY (the host has no PHP)

```bash
scripts/demo up        # serve on DEMO_PORT (from .env; default 8080)
scripts/demo logs      # follow logs
scripts/demo down      # stop
scripts/php artisan …  # any artisan command, inside the container
scripts/composer …     # composer, inside the container
```

Routes: `/` (all fixtures on one page), `/plain` (no Livewire — used by e2e
as the negative detection case).
