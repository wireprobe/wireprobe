<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/** Fixture: a mail. The demo's mailer is `log`, so sending it writes a log
 * entry and nothing leaves the machine. */
class ArrivalNotice extends Mailable
{
    public function __construct(public string $ship) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "{$this->ship} has arrived");
    }

    public function content(): Content
    {
        return new Content(htmlString: "<p>{$this->ship} is alongside.</p>");
    }
}
