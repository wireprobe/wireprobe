<?php

namespace App\Livewire;

use Livewire\Component;
use RuntimeException;

/** Fixture: deep and oversized state plus deterministic request failures. */
class CargoHold extends Component
{
    public array $manifest = [
        'deck' => [
            'bay' => [
                'rack' => [
                    'shelf' => [
                        'crate' => [
                            'parcel' => [
                                'label' => 'deep cargo',
                            ],
                        ],
                    ],
                ],
            ],
        ],
    ];

    public string $ballast;

    public function mount(): void
    {
        $this->jettison();
    }

    public function inflate(): void
    {
        $this->ballast = str_repeat('W', 132 * 1024);
    }

    public function jettison(): void
    {
        $this->ballast = str_repeat('w', 16 * 1024);
    }

    public function breach(): void
    {
        throw new RuntimeException('Cargo hold breach fixture');
    }

    public function render()
    {
        return view('livewire.cargo-hold');
    }
}
