<div class="fixture">
    <h2>Parent / child</h2>
    <p>threshold: <strong>{{ $threshold }}</strong></p>
    <button wire:click="raise">raise threshold</button>
    <livewire:child-badge :threshold="$threshold" :key="'child-'.$threshold" />
</div>
