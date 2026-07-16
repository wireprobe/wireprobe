<?php

namespace App\Livewire;

use Livewire\Attributes\On;
use Livewire\Component;

/** Fixture: dispatches (and hears) a Livewire event. */
class EventBeacon extends Component
{
    public int $pings = 0;

    public function ping(): void
    {
        $this->dispatch('beacon-pinged', at: now()->toISOString());
    }

    #[On('beacon-pinged')]
    public function onPinged(string $at): void
    {
        $this->pings++;
    }

    public function render()
    {
        return view('livewire.event-beacon');
    }
}
