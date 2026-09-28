<?php

namespace App\Livewire;

use App\Models\Voyage;
use Livewire\Component;

/**
 * Fixture: a component whose render() method builds its query, and whose
 * template lazy-loads a relation for every row.
 */
class VoyageBoard extends Component
{
    public string $port = '';

    public function render()
    {
        $voyages = Voyage::query()
            ->when($this->port !== '', fn ($query) => $query->where('port', $this->port))
            ->orderBy('ref')
            ->get();

        return view('livewire.voyage-board', ['voyages' => $voyages]);
    }
}
