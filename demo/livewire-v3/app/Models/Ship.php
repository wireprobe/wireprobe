<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Ship extends Model
{
    public $timestamps = false;

    protected $fillable = ['name', 'flag'];

    public function voyages(): HasMany
    {
        return $this->hasMany(Voyage::class);
    }
}
