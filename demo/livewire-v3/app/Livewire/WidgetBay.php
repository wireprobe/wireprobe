<?php

namespace App\Livewire;

use Livewire\Component;

/**
 * Fixture: a `wire:ignore` subtree owned by page JavaScript, which writes back
 * through a DEFERRED `$wire.set` (ADR-0007).
 *
 * The component deliberately declares NOTHING observable — no `wire:model`, no
 * `wire:click`, no Alpine — so an interaction trigger has no attribute to
 * derive a listener from, and the deferred write makes no request. The only
 * thing that can notice the value moving is a reactive subscription to the
 * component's state.
 */
class WidgetBay extends Component
{
    /** Nested on purpose: the reported case wrote `form.client_uuid`. */
    public array $form = ['picked' => null];

    public function render()
    {
        return view('livewire.widget-bay');
    }
}
