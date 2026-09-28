<?php

namespace Database\Seeders;

use App\Models\HarborSetting;
use App\Models\Ship;
use Illuminate\Database\Seeder;

/** Six ships with two voyages each, and three harbor settings. */
class HarborSeeder extends Seeder
{
    public function run(): void
    {
        $ports = ['Piraeus', 'Valletta'];
        $names = ['Albatross', 'Brigantine', 'Corsair', 'Dauntless', 'Endeavour', 'Fairwind'];

        foreach ($names as $index => $name) {
            $ship = Ship::create(['name' => $name, 'flag' => 'GR']);
            foreach ($ports as $leg => $port) {
                $ship->voyages()->create([
                    'ref' => sprintf('AB-%d', 1041 + $index * 2 + $leg),
                    'port' => $port,
                ]);
            }
        }

        foreach (['tide' => 'high', 'flag' => 'GR', 'locale' => 'en'] as $key => $value) {
            HarborSetting::create(['key' => $key, 'value' => $value]);
        }
    }
}
