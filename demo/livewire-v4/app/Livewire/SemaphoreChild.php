<?php

namespace App\Livewire;

use Livewire\Attributes\Reactive;
use Livewire\Component;

/** Reactive child whose unchanged `$commit` is skipped by v4. */
class SemaphoreChild extends Component
{
    #[Reactive]
    public int $token = 0;

    public function render()
    {
        return view('livewire.semaphore-child');
    }
}
