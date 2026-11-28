# Security

## Reporting a vulnerability

Report it privately, through GitHub's private vulnerability reporting: on this
repository's **Security** tab, choose **Report a vulnerability**
([direct link](https://github.com/wireprobe/wireprobe/security/advisories/new)).

Please do not open a public issue for a security problem, and do not include
data from a real application in a report.

You will get an answer in the advisory itself. There is no other channel and
no bounty.

## Supported versions

The latest release is the supported one. A fix is released as a new version;
older versions are not patched.

## What counts

Wireprobe runs in the browser, on the pages a developer inspects, and asks for
no permission. Things worth reporting include:

- a page being able to make the extension do something outside its own tab;
- data from an inspected page reaching anywhere outside the browser;
- the panel running or rendering content from a page as code;
- a request to any remote endpoint from any part of the extension.

[docs/privacy.md](docs/privacy.md) says what the extension does and does not
do with what it reads.

A vulnerability in the server-side companion package is reported in
[its own repository](https://github.com/wireprobe/companion/security/advisories/new).
