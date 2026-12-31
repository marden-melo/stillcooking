<img src="https://raw.githubusercontent.com/marden-melo/stillcooking/main/assets/cover.webp" alt="A kitchen at night. Two pots boil on the stove, the table is set and the chair is empty. Beside it, the report of stillcooking." width="100%">

# stillcooking

See what your Node.js app keeps doing, and paying for, after the client has left.

[![CI](https://github.com/marden-melo/stillcooking/actions/workflows/ci.yml/badge.svg)](https://github.com/marden-melo/stillcooking/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/stillcooking)](https://www.npmjs.com/package/stillcooking)

[Português](https://github.com/marden-melo/stillcooking/blob/main/README.pt-BR.md)

Somebody asks your chat something and closes the page after one second. Your server doesn't stop: the AI model writes the whole answer, and you pay for all of it. The same happens with a slow report, or with a timer that asks the database for news for a page that is gone. There is no error and nothing in the logs.

```sh
npx stillcooking -- node examples/chat.js
```

This is [a small chat](https://github.com/marden-melo/stillcooking/blob/main/examples/chat.js) with [a pretended model](https://github.com/marden-melo/stillcooking/blob/main/examples/model.js), where the client leaves after one second:

```
The model made 100 tokens, and you pay for them.

stillcooking  Node.js 22.24.0

Went on after the client left
  POST /chat  the client left after 1.0 s
    POST localhost:34413/v1/chat/completions  went on for 4.0 s more, and 1.3 kB more came
      asked at examples/chat.js:9
```

The output is real. When [the same chat tells the model to stop](https://github.com/marden-melo/stillcooking/blob/main/examples/fixed.js), it makes 19 tokens instead of 100.

Nothing changes in your code. Run your app with it, open a page, close it before it ends, and stop the app to see the report.

## Without closing pages by hand

`--leave` closes the connection of each client that is still waiting after some time, as if the person had left:

```sh
npx stillcooking --leave 1s -- npm run dev
```

Now just use the app. Everything that is faster than one second works as before.

## It happens to others

- [An AI gateway kept the whole answer coming](https://github.com/vercel/ai/issues/8325) after the client had stopped: "~200–400 tokens delivered, but billed for ~13k".
- [People had "orphaned processes running until finished / timeout"](https://github.com/vercel/ai/issues/6502) after changing how they stream.
- [In a serverless function](https://github.com/vercel/next.js/issues/77786), it stopped on the developer's computer and went on in production.

## Fix it

Tell the work that the client left, with an `AbortSignal`. In Express, and in anything made with `node:http`:

```js
app.post('/chat', async (request, response) => {
  const controller = new AbortController()
  response.on('close', () => controller.abort())

  const answer = await openai.chat.completions.create(
    { model, messages, stream: true },
    { signal: controller.signal },
  )
  // ...
})
```

`fetch`, axios, got and the SDKs of OpenAI and Anthropic accept a `signal`. In Next.js and Hono, the request already has one: `request.signal` and `c.req.raw.signal`.

For work in steps, look at it between them with `signal.throwIfAborted()`. For a timer, clear it in the same `close`.

Not everything has to stop. To charge a card or to save an order should go on to the end, so tell stillcooking that it is on purpose: `--allow api.stripe.com`.

## Keep it fixed

It exits with 1 when something went on, so it can run in CI in place of the usual command.

| Option           |                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `--leave <time>` | Close the connection of each client after this time, such as `800ms` or `2s`                                   |
| `--grace <time>` | How long the app has to stop after that. `500ms` if not given                                                  |
| `--allow <text>` | What may go on: a part of an address or of a file, such as `api.stripe.com` or `src/audit.ts`. Can be repeated |
| `--json`         | Print the report as JSON. What your command prints then goes to stderr                                         |

| Exit code | Meaning                                                |
| --------- | ------------------------------------------------------ |
| `0`       | Everything stopped when the clients left               |
| `1`       | Something went on                                      |
| `2`       | No client left, or stillcooking could not watch it all |

If your command fails, its own exit code is kept.

## How it knows

It loads before your app, in each process, and follows what is done for each request with `AsyncLocalStorage`. When the connection closes before `response.end()`, the client left. From then on it counts the HTTP calls that were still open, the ones that started, and what was sent to databases and other services. What ends within the grace, as to save what the person already saw, is not in the report.

What starts after your app has already ended its response is on purpose, and is left out too.

## Tested with

- HTTP: `fetch`, `undici`, `node:http`, axios, got, and the SDKs of OpenAI, Anthropic and Vercel AI.
- Databases: `pg`, `postgres`, `ioredis` and `redis` with real servers, and `mysql2` with the server that comes with it.
- Express, Fastify, Koa and Hono, with 20 clients that leave at once, and Next.js 16.5 (`next dev` and `next start`).
- tsx, TypeScript, and Node.js 22.19 to 26.

## Limits

- **It doesn't know what is waste.** It shows what went on, and you decide.
- **HTTP/1.1 only, to your app.** Requests that come by HTTP/2 directly to Node.js and WebSockets are not seen. Neither are the calls that your app makes through `node:http2`, as gRPC does.
- **Only the network.** A long calculation, a file or a child process that goes on is not in the report.
- **For databases, it counts messages,** and doesn't read them. One query can be more than one message. A query that was already running may go on in the database even after your app gives up on it.
- **In some libraries it can't find your line.** Then it has the name of the library that asked.
- **What can't be tied to a request is left out.** So it may miss something, instead of accusing the wrong request.
- **A proxy, or the place where you deploy, can hide that the client left.** This shows what your code does when it knows.
- **A process is not watched** if a script replaces `NODE_OPTIONS` or if it starts with an environment without it. The report lists them under `Not watched`.

Use it in development and in tests. A small Express server with a query to PostgreSQL went from 0.14 to 0.28 ms for each request.

The report has addresses, places in your code, times and sizes. Ids and what comes after `?` are taken out of the addresses, and nothing is sent anywhere. It has no dependencies.

It needs Node.js 22.19, 24 or newer.

## Contributing

[CONTRIBUTING.md](https://github.com/marden-melo/stillcooking/blob/main/CONTRIBUTING.md) shows where things are. If stillcooking accuses something that had stopped, or the wrong request, please open an issue: that is the bug that matters most here.

## Support

stillcooking is free and will stay free. If it helped you, you can [support it on GitHub Sponsors](https://github.com/sponsors/marden-melo), from any country, or [through Mercado Pago](https://link.mercadopago.com.br/hangup) if you are in Brazil.

## License

[MIT](https://github.com/marden-melo/stillcooking/blob/main/LICENSE)
