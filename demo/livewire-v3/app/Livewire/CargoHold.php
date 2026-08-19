<?php

namespace App\Livewire;

use Livewire\Component;
use RuntimeException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Fixture: deep and oversized state, deterministic request failures, and the
 * three M5 response effects — redirect, download, and a deliberately slow
 * action for the slow-request indicator.
 */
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

    public int $scans = 0;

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

    /** Fixture: a documented `redirect` effect. `navigate: true` keeps it a
     * soft navigation, so the page agent's session survives it. */
    public function divert(): void
    {
        $this->redirect('/second', navigate: true);
    }

    /** Fixture: a documented `download` effect. Only its identity — filename
     * and content type — may ever cross the protocol boundary. */
    public function offload(): StreamedResponse
    {
        return response()->streamDownload(
            fn () => print("sku,qty\nWB-2041,14\n"),
            'manifest.csv',
            ['Content-Type' => 'text/csv'],
        );
    }

    /** Fixture: a deliberately slow action, past the default 1000 ms
     * slow-request threshold, so the indicator is deterministic. */
    public function scan(): void
    {
        usleep(1_200_000);
        $this->scans++;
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
