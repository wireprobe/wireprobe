<?php

namespace App\Livewire;

use Livewire\Component;

/** Fixture: parent of a nested pair. */
class ParentPanel extends Component
{
    public int $threshold = 5;

    public function raise(): void
    {
        $this->threshold++;
    }

    public function render()
    {
        return view('livewire.parent-panel');
    }
}
