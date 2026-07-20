<div
    class="fixture"
    x-init="(() => {
        let slowActive = false
        $wire.intercept('slow', ({ action, onSend, onFinish }) => {
            if (slowActive) {
                action.cancel()
                return
            }
            onSend(() => { slowActive = true })
            onFinish(() => { slowActive = false })
        })
    })()"
>
    <h2>Semaphore (v4 actions)</h2>
    <p>slow runs: <strong>{{ $runs }}</strong></p>
    <p>bundled marks: <span data-semaphore-marks>{{ $marks }}</span></p>
    <button
        type="button"
        x-on:click="$wire.slow(); setTimeout(() => $wire.slow(), 25)"
    >rapid slow action</button>
    <button type="button" wire:click="$refresh">skip unchanged reactive child</button>
    <button type="button" x-on:click="$wire.mark('one'); $wire.mark('two')">bundle two actions</button>

    <livewire:semaphore-child :token="$token" />
</div>
