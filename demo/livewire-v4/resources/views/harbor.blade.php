<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Wireprobe demo — Livewire v4 harbor</title>
    <style>
        body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 40rem; }
        .fixture { border: 1px solid #ccc; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
        .fixture h2 { margin-top: 0; font-size: 1rem; }
        label { display: block; margin: .25rem 0; }
    </style>
</head>
<body>
    {{-- Components that query, kept on a page of their own so the fixtures
         page every other spec reads stays exactly as it was. --}}
    <h1>Wireprobe demo — Livewire v4 harbor</h1>
    <nav>
        <a href="/" wire:navigate>fixtures (wire:navigate)</a>
        · <a href="/second" wire:navigate>second page (wire:navigate)</a>
    </nav>

    <livewire:ship-log />
    <livewire:voyage-board />
    <livewire:ship-editor />
    <livewire:crew-roster />
    <livewire:harbor-master />
</body>
</html>
