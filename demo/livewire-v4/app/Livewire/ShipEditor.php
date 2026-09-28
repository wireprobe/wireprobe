<?php

namespace App\Livewire;

use App\Models\Ship;
use Livewire\Component;

/**
 * Fixture: a model-bound public property. Livewire re-reads the model from
 * the database on every update, before any of the component's own code runs.
 */
class ShipEditor extends Component
{
    public ?Ship $ship = null;

    public string $name = '';

    public function mount(): void
    {
        $this->ship = Ship::query()->orderBy('id')->first();
        $this->name = $this->ship?->name ?? '';
    }

    public function rename(): void
    {
        $this->validate(['name' => 'required|min:3']);
        $this->ship?->update(['name' => $this->name]);
    }

    public function render()
    {
        return view('livewire.ship-editor');
    }
}
