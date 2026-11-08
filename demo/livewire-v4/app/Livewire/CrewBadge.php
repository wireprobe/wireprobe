<?php

namespace App\Livewire;

use App\Models\HarborSetting;
use App\Models\Ship;
use Livewire\Attributes\On;
use Livewire\Component;

/**
 * Fixture: a child that loads its own model in mount() — one query per
 * child — plus one identical lookup that every child repeats.
 */
class CrewBadge extends Component
{
    public int $shipId;

    public string $label = '';

    public int $answered = 0;

    public function mount(int $shipId): void
    {
        $this->shipId = $shipId;
        $ship = Ship::find($shipId);
        $flag = HarborSetting::where('key', 'flag')->value('value');
        $this->label = ($ship?->name ?? 'unknown').' · '.$flag;
    }

    #[On('roll-call')]
    public function answer(): void
    {
        $this->answered++;
    }

    public function render()
    {
        return view('livewire.crew-badge');
    }
}
