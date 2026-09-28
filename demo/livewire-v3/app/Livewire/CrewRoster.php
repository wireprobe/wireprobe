<?php

namespace App\Livewire;

use App\Models\Ship;
use Livewire\Component;

/** Fixture: a parent that renders one child per ship. */
class CrewRoster extends Component
{
    public function render()
    {
        return view('livewire.crew-roster', ['shipIds' => Ship::query()->orderBy('id')->pluck('id')]);
    }
}
