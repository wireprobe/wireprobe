<div class="fixture">
    <h2>Parent / child</h2>
    <p>threshold: <strong>{{ $threshold }}</strong></p>
    <button wire:click="raise">raise threshold</button>
    <button wire:click="toggleChild">{{ $showChild ? 'unmount child' : 'mount child' }}</button>
    {{-- Keyed swap: raising the threshold replaces the child (destroy + init). --}}
    {{-- The toggle covers conditional unmount/remount without a reload. --}}
    @if ($showChild)
        <livewire:child-badge :threshold="$threshold" :key="'child-'.$threshold" />
    @endif
</div>
