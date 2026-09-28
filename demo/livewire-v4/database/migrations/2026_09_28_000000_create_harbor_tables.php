<?php

use Database\Seeders\HarborSeeder;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fixture data for the harbor page: components that query, including the
 * shapes a query inspector has to tell apart. Seeded here rather than by
 * `db:seed` so that a plain `migrate` — what bootstrap and CI run — leaves the
 * page populated, and a second run cannot duplicate the rows.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ships', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('flag');
        });

        Schema::create('voyages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('ship_id')->constrained();
            $table->string('ref');
            $table->string('port');
        });

        Schema::create('harbor_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key')->unique();
            $table->string('value');
        });

        (new HarborSeeder)->run();
    }

    public function down(): void
    {
        Schema::dropIfExists('harbor_settings');
        Schema::dropIfExists('voyages');
        Schema::dropIfExists('ships');
    }
};
