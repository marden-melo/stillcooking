# Changelog

## 0.1.1

- The README has a picture of what it does. The code is the same.

## 0.1.0

First version.

- Run any Node.js command and see what goes on after a client has left: HTTP calls that stay open or start, and messages to databases: `stillcooking -- node server.js`.
- See how long it went on, how much more came, and the line that asked for it.
- Make the clients leave with `--leave 1s`, change the time to stop with `--grace`, and accept what is on purpose with `--allow`.
