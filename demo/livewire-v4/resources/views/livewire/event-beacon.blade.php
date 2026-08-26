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

    {{-- The two shapes a real app produces that the fixture did not: a scope
         registered with `Alpine.data()` (a NAME, which is what 40 of 75
         `x-data` attributes in the field-test app are) and a bare `x-data`
         wrapper that owns nothing and exists only to host an `x-init`. Both
         are captured; the panel names the first and renders the second as
         structure. --}}
    <div id="alpine-bare-wrapper" x-data x-init="$nextTick(() => {})">
        <div id="alpine-named-scope" x-data="wireprobeManifest">
            <span data-named-value x-text="title"></span>
            <button type="button" x-on:click="rename()">rename manifest</button>
        </div>
    </div>

</div>
