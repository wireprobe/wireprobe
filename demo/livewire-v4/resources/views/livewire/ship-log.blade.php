<div class="fixture">
    <h2>Ship log</h2>
    <p>tide: <strong>{{ $tide }}</strong> · cargo: <strong>{{ $cargo }}</strong> · audits: <strong>{{ $audits }}</strong></p>
    <button wire:click="countCargo">count cargo</button>
    <button wire:click="audit">audit ships</button>
    <button wire:click="survey">survey (slow query)</button>
</div>
