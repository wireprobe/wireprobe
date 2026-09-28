<?php

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/** Fixture: a queued job. The demo runs the database queue and no worker, so
 * dispatching it only inserts a row. */
class ProvisionShip implements ShouldQueue
{
    use Queueable;

    public function __construct(public string $ship) {}

    public function handle(): void {}
}
