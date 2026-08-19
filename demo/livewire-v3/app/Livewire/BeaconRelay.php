<?php

namespace App\Livewire;

use Livewire\Attributes\On;
use Livewire\Component;

/** Fixture: a SECOND listener for `beacon-pinged`, so one dispatch — or one
 * replay from the panel — observably fans out to more than one component. */
class BeaconRelay extends Component
{
    public int $relayed = 0;

    #[On('beacon-pinged')]
    public function onPinged(string $at): void
    {
        $this->relayed++;
    }

    public function render()
    {
        return view('livewire.beacon-relay');
    }
}
