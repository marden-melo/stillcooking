# Security

Please report vulnerabilities in private, through [Report a vulnerability](https://github.com/marden-melo/stillcooking/security/advisories/new), and not in a public issue.

Fixes go into the latest version.

stillcooking is a development tool that runs inside your app. It watches the connections that your app gets and opens, and keeps addresses, places in your code, times and sizes. It never writes what goes through them. Ids and what comes after `?` are taken out of the addresses, and it sends nothing anywhere. While a command runs, its notes stay in a temporary folder that only your user can read and that is deleted at the end.
