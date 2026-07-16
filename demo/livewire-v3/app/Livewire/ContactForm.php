<?php

namespace App\Livewire;

use Livewire\Component;

/** Fixture: wire:model bindings. */
class ContactForm extends Component
{
    public string $name = '';

    public string $email = '';

    public bool $submitted = false;

    public function submit(): void
    {
        $this->validate([
            'name' => 'required|min:2',
            'email' => 'required|email',
        ]);

        $this->submitted = true;
    }

    public function render()
    {
        return view('livewire.contact-form');
    }
}
