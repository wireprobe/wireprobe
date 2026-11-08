<?php

namespace App\Livewire;

use App\Models\Voyage;
use Livewire\Component;

/**
 * Fixture: a component whose render() method builds its query, and whose
 * template lazy-loads a relation for every row. find() fills a collection of
 * records in one request, beside one plain counter — the shape the Requests
 * tab's Changes groups by property.
 */
class VoyageBoard extends Component
{
    public string $port = '';

    /** @var list<array{ref: string, ship: string, port: string}> */
    public array $found = [];

    public int $searches = 0;

    public function find(): void
    {
        $this->found = Voyage::query()
            ->with('ship')
            ->when($this->port !== '', fn ($query) => $query->where('port', $this->port))
            ->orderBy('ref')
            ->get()
            ->map(fn (Voyage $voyage) => ['ref' => $voyage->ref, 'ship' => $voyage->ship->name, 'port' => $voyage->port])
            ->all();
        $this->searches++;
    }

    public function render()
    {
        $voyages = Voyage::query()
            ->when($this->port !== '', fn ($query) => $query->where('port', $this->port))
            ->orderBy('ref')
            ->get();

        return view('livewire.voyage-board', ['voyages' => $voyages]);
    }
}
