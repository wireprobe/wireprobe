<div class="fixture">
    <h2>Contact form</h2>
    <form wire:submit="submit">
        <label>name <input type="text" wire:model.live="name"></label>
        @error('name') <em>{{ $message }}</em> @enderror
        <label>email <input type="email" wire:model="email"></label>
        @error('email') <em>{{ $message }}</em> @enderror
        <button type="submit">send</button>
    </form>
    <p>live name preview: <strong>{{ $name }}</strong></p>
    @if ($submitted)
        <p role="status">submitted ✔</p>
    @endif
</div>
