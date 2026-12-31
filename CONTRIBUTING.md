# Contributing

Thanks for helping. Issues and pull requests are welcome in English or Portuguese.

- Did stillcooking accuse something that had stopped, or miss something that went on? Open an issue with the smallest code that shows it. That is the most useful report for this project.
- For a small fix, open the pull request directly. For a new option or a change in behavior, open an issue first.

## Set up

You need Node.js 22.19, 24 or newer and [pnpm](https://pnpm.io/installation).

```sh
git clone https://github.com/YOUR-NAME/stillcooking
cd stillcooking
pnpm install
pnpm run check
```

`pnpm run check` runs the types, the lint and the tests, the same as CI. To run one file: `node --test test/targets.test.ts`.

## Where things are

| File                  | What it does                                                              |
| --------------------- | ------------------------------------------------------------------------- |
| `src/preload.cts`     | What `NODE_OPTIONS` loads in each process. Starts the watching            |
| `src/visits.ts`       | Knows for which request the code runs, and when its client left           |
| `src/work.ts`         | Sees the HTTP calls and the messages to other services, and when they end |
| `src/drivers.ts`      | Keeps who asked for each query while it waits for a connection            |
| `src/watch.ts`        | Puts both together and saves notes                                        |
| `src/evidence.ts`     | What the app writes and the command line reads                            |
| `src/targets.ts`      | Takes what could be private out of the addresses                          |
| `src/places.ts`       | Finds the line of the app that asked, also in TypeScript                  |
| `src/cli.ts`          | The command line                                                          |
| `src/run.ts`          | Runs your command and passes signals and the exit code along              |
| `src/escapes.ts`      | Finds the processes that start without the preload                        |
| `src/node-options.ts` | Adds the preload to `NODE_OPTIONS`                                        |
| `src/notes.ts`        | The temporary folder with what each process wrote                         |
| `src/supported.ts`    | The versions of Node.js where it works                                    |
| `src/report.ts`       | Puts together what was found                                              |
| `src/format.ts`       | The text it prints                                                        |

## Rules that keep it trustworthy

- **The app must not notice.** An error of ours never reaches the app, and its code does the same with and without stillcooking.
- **Never accuse the wrong request.** When it can't know who asked, it says nothing. What is shared between requests, as a connection, is where this goes wrong.
- **What is right stays silent.** `test/apps/cases.mjs` has the correct uses, with names that start with `fine`. A false accusation goes there before it is fixed.
- **No secrets.** What goes through a connection is never written, and addresses lose their ids.
- It has no dependencies and should stay so.

## Pull requests

- One change per pull request.
- Fixing a bug? Add a test that fails without your fix.
