<?php

namespace App\Livewire;

use App\Models\HarborSetting;
use App\Models\Ship;
use Illuminate\Support\Facades\DB;
use Livewire\Component;

/**
 * Fixture: a component that queries, in the shapes a query inspector has to
 * tell apart — a repeated identical query, an N+1, a raw statement with an
 * inlined number in a loop, and one slow query.
 */
class ShipLog extends Component
{
    public string $tide = '';

    public int $cargo = 0;

    public int $audits = 0;

    public int $surveyed = 0;

    public function mount(): void
    {
        // The same identical query, three times: repeated, not an N+1.
        foreach (range(1, 3) as $_) {
            $this->tide = (string) HarborSetting::where('key', 'tide')->value('value');
        }
    }

    /** A deliberate N+1: every ship lazy-loads its own voyages. */
    public function countCargo(): void
    {
        $this->cargo = 0;
        foreach (Ship::all() as $ship) {
            $this->cargo += $ship->voyages->count();
        }
    }

    /** A raw statement with the id inlined, in a loop: each one its own
     * statement text, because the number is part of it. */
    public function audit(): void
    {
        foreach (Ship::orderBy('id')->pluck('id') as $id) {
            DB::select("select * from ships where id = {$id}");
        }
        $this->audits++;
    }

    /** One deliberately slow query. */
    public function survey(): void
    {
        $this->surveyed = (int) DB::scalar(
            'with recursive tally(n) as (select 1 union all select n + 1 from tally where n < 200000) select count(*) from tally'
        );
    }

    public function render()
    {
        return view('livewire.ship-log');
    }
}
