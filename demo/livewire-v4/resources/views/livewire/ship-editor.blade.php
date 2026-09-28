<div class="fixture">
    <h2>Ship editor</h2>
    <form wire:submit="rename">
        <label>name <input type="text" wire:model="name"></label>
        @error('name') <em>{{ $message }}</em> @enderror
        <button type="submit">rename</button>
    </form>
    <p>editing: <strong>{{ $ship?->name ?? 'no ship' }}</strong></p>
</div>
