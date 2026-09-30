<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Wireprobe demo — Livewire v4 fixtures</title>
    <style>
        body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 40rem; }
        .fixture { border: 1px solid #ccc; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
        .fixture h2 { margin-top: 0; font-size: 1rem; }
        label { display: block; margin: .25rem 0; }
    </style>
</head>
<body>

    {{-- Registered OUTSIDE any component root so a morph never re-runs it.
         `Alpine.data()` is the idiom that gives a scope a name — the fixture's
         other scopes are inline object literals, which are not names.
         On a full load this runs before Livewire injects Alpine, so it waits
         for `alpine:init`. Arriving by wire:navigate, Alpine started long ago
         and `alpine:init` never fires again — but the swap runs this script
         before Alpine initializes the new page, so it registers directly. --}}
    <script>
        (() => {
            const register = () => window.Alpine.data('wireprobeManifest', () => ({
                title: 'manifest',
                crates: Array.from({ length: 40 }, (_, index) => ({ id: index, tag: 'crate-' + index })),
                rename() { this.title = 'renamed manifest' },
            }))
            if (window.Alpine) register()
            else document.addEventListener('alpine:init', register)
        })()
    </script>

    <h1>Wireprobe demo — Livewire v4 fixtures</h1>
    <nav><a href="/second" wire:navigate>second page (wire:navigate)</a></nav>

    <livewire:counter />
    <livewire:contact-form />
    <livewire:parent-panel />
    <livewire:event-beacon />
    <livewire:beacon-relay />
    <livewire:cargo-hold />
    <livewire:widget-bay />

    <livewire:semaphore />

    {{-- A page-level widget handler, of the kind a jQuery plugin installs:
         it lives outside every component so a morph never re-runs it, it
         selects on `mouseup`, and it writes with a DEFERRED `$wire.set` —
         no request, and no event any `wire:`/`x-on:` attribute declared. --}}
    <script>
        document.addEventListener('mouseup', (event) => {
            const option = event.target.closest?.('#widget-bay-picker [data-widget-option]')
            if (! option) return
            const root = option.closest('[wire\\:id]')
            if (! root) return
            const value = option.getAttribute('data-widget-option')
            window.Livewire.find(root.getAttribute('wire:id')).set('form.picked', value, false)
            document.getElementById('widget-bay-label').textContent = value
        })
    </script>

    <div id="alpine-outside-livewire" x-data="{ outside: true }">
        Alpine scope outside every Livewire component (must be ignored)
    </div>
</body>
</html>
