<?php

namespace App\Livewire;

use Livewire\Component;

/** V4-only fixture: action cancellation, skipped child messages, bundling. */
class Semaphore extends Component
{
    public int $runs = 0;

    public int $token = 1;

    public string $marks = '';

    public function slow(): void
    {
        usleep(600_000);
        $this->runs++;
    }

    public function mark(string $value): void
    {
        $this->marks .= $value;
    }

    public function render()
    {
        return view('livewire.semaphore');
    }
}
