<?php

namespace App\Livewire;

use Livewire\Component;

/** Fixture: parent of a nested pair, with a conditionally mounted child. */
class ParentPanel extends Component
{
    public int $threshold = 5;

    public bool $showChild = true;

    public function raise(): void
    {
        $this->threshold++;
    }

    public function toggleChild(): void
    {
        $this->showChild = ! $this->showChild;
    }

    public function render()
    {
        return view('livewire.parent-panel');
    }
}
