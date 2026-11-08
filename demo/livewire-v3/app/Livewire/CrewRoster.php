<?php

namespace App\Livewire;

use App\Models\Ship;
use Livewire\Component;

/**
 * Fixture: a parent that renders one child per ship. rollCall() dispatches an
 * event every child answers: Livewire pools the six answers into one request.
 */
class CrewRoster extends Component
{
    public function rollCall(): void
    {
        $this->dispatch('roll-call');
    }

    public function render()
    {
        return view('livewire.crew-roster', ['shipIds' => Ship::query()->orderBy('id')->pluck('id')]);
    }
}
