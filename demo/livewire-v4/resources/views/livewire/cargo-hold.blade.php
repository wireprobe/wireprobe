<div class="fixture">
    <h2>Cargo hold</h2>
    <p>ballast: <strong>{{ strlen($ballast) }} bytes</strong></p>
    <p>cargo scans: <strong>{{ $scans }}</strong></p>
    <button wire:click="inflate">inflate cargo ballast</button>
    <button wire:click="jettison">jettison cargo ballast</button>
    <button wire:click="breach">breach cargo hold</button>
    <button wire:click="divert">divert cargo (redirect)</button>
    <button wire:click="offload">offload manifest (download)</button>
    <button wire:click="scan">slow cargo scan</button>
</div>
