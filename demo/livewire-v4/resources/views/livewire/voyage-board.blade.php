<div class="fixture">
    <h2>Voyage board</h2>
    <label>port
        <select wire:model.live="port">
            <option value="">all</option>
            <option value="Piraeus">Piraeus</option>
            <option value="Valletta">Valletta</option>
        </select>
    </label>
    <button wire:click="find">find voyages</button>
    @if ($searches > 0)
        <p>found {{ count($found) }} voyages (search {{ $searches }})</p>
    @endif
    <ul>
        @foreach ($voyages as $voyage)
            {{-- The ship is lazy-loaded here, in the template, once per row. --}}
            <li>{{ $voyage->ref }} — {{ $voyage->ship->name }} ({{ $voyage->port }})</li>
        @endforeach
    </ul>
</div>
