<div class="fixture">
    <h2>Harbor master</h2>
    <p>provisioned: <strong>{{ $provisioned }}</strong> · notified: <strong>{{ $notified }}</strong></p>
    <button wire:click="provision">dispatch a job</button>
    <button wire:click="notify">send a mail</button>
</div>
