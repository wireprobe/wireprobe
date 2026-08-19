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
    <h1>Wireprobe demo — Livewire v4 fixtures</h1>
    <nav><a href="/second" wire:navigate>second page (wire:navigate)</a></nav>

    <livewire:counter />
    <livewire:contact-form />
    <livewire:parent-panel />
    <livewire:event-beacon />
    <livewire:beacon-relay />
    <livewire:cargo-hold />

    <livewire:semaphore />

    <div id="alpine-outside-livewire" x-data="{ outside: true }">
        Alpine scope outside every Livewire component (must be ignored)
    </div>
</body>
</html>
