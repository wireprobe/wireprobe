<?php

use Illuminate\Support\Facades\Route;

Route::view('/', 'fixtures');
Route::view('/second', 'second');
Route::view('/plain', 'plain');
Route::view('/harbor', 'harbor');
