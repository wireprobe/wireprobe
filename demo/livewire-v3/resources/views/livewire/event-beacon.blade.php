<div class="fixture">
    <h2>Event beacon</h2>
    <p>pings heard: <strong>{{ $pings }}</strong></p>
    <button wire:click="ping">dispatch beacon-pinged</button>

    <div
        id="alpine-livewire-scope"
        x-data="{
            label: 'initial',
            large: 'x'.repeat(12288),
            helper() { return this.label.toUpperCase() },
            get doubled() { return this.label + this.label },
            entangled: $wire.entangle('pings')
        }"
        x-on:wireprobe-alpine="$wire.ping()"
        style="margin-top: .75rem; padding-top: .75rem; border-top: 1px dashed #ccc"
    >
        <label>Alpine-only value <input aria-label="Alpine-only value" x-model="label"></label>
        <span data-alpine-value x-text="label"></span>
        <button type="button" x-on:click="$dispatch('wireprobe-alpine', { value: label })">
            dispatch Alpine beacon
        </button>
        <div id="alpine-nested-scope" x-data="{ nested: true }">
            nested Alpine scope
        </div>
    </div>
</div>
