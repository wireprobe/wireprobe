<?php

namespace App\Livewire;

use Livewire\Component;

/** Fixture: child of the nested pair. */
class ChildBadge extends Component
{
    public int $threshold = 0;

    public function render()
    {
        return view('livewire.child-badge');
    }
}
