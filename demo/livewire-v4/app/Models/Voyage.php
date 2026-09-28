<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Voyage extends Model
{
    public $timestamps = false;

    protected $fillable = ['ref', 'port'];

    public function ship(): BelongsTo
    {
        return $this->belongsTo(Ship::class);
    }
}
