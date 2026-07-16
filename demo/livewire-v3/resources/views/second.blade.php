<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Wireprobe demo — second page</title>
    <style>
        body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 40rem; }
        .fixture { border: 1px solid #ccc; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
        .fixture h2 { margin-top: 0; font-size: 1rem; }
    </style>
</head>
<body>
    {{-- wire:navigate target (M2 acceptance #5): the agent must emit
         page:navigated, replace its registry from this DOM, and keep the
         same session and timeline history. --}}
    <h1>Wireprobe demo — second page</h1>
    <nav><a href="/" wire:navigate>back to fixtures (wire:navigate)</a></nav>

    <livewire:counter />
</body>
</html>
