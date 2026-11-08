<div class="fixture">
    <h2>Crew roster</h2>
    <button wire:click="rollCall">roll call</button>
    <ul>
        @foreach ($shipIds as $shipId)
            <li><livewire:crew-badge :ship-id="$shipId" :key="'crew-'.$shipId" /></li>
        @endforeach
    </ul>
</div>
