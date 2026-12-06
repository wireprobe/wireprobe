# Wireprobe Livewire v4 fixture app

Laravel 13 test harness pinned to `livewire/livewire` 4.4.11. It mirrors the
v3 app's Counter, ContactForm, ParentPanel/ChildBadge, EventBeacon, and
CargoHold behavior, adds the v4-only Semaphore action/skip fixture, and
contains the shared Alpine-in-context markup used by M4 browser coverage.

Use the repository wrappers from the Wireprobe root; the host does not need
PHP or Composer:

```bash
scripts/composer v4 install
scripts/php v4 artisan migrate --force
scripts/demo up v4
```

Routes: `/` for fixtures, `/second` for `wire:navigate`, and `/plain` for the
non-Livewire detection case.
