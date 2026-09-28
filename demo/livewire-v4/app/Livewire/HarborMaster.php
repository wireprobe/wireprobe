<?php

namespace App\Livewire;

use App\Jobs\ProvisionShip;
use App\Mail\ArrivalNotice;
use Illuminate\Support\Facades\Mail;
use Livewire\Component;

/** Fixture: a job dispatch and a mail send. */
class HarborMaster extends Component
{
    public int $provisioned = 0;

    public int $notified = 0;

    public function provision(): void
    {
        ProvisionShip::dispatch('Albatross');
        $this->provisioned++;
    }

    public function notify(): void
    {
        Mail::to('harbor@example.com')->send(new ArrivalNotice('Albatross'));
        $this->notified++;
    }

    public function render()
    {
        return view('livewire.harbor-master');
    }
}
