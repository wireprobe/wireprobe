<div class="fixture">
    <h2>Voyage board</h2>
    <label>port
        <select wire:model.live="port">
            <option value="">all</option>
            <option value="Piraeus">Piraeus</option>
            <option value="Valletta">Valletta</option>
        </select>
    </label>
    <ul>
        @foreach ($voyages as $voyage)
            {{-- The ship is lazy-loaded here, in the template, once per row. --}}
            <li>{{ $voyage->ref }} — {{ $voyage->ship->name }} ({{ $voyage->port }})</li>
        @endforeach
    </ul>
</div>
