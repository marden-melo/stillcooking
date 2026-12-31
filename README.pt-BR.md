<img src="https://raw.githubusercontent.com/marden-melo/stillcooking/main/assets/cover.webp" alt="Uma cozinha à noite. Duas panelas fervem no fogão, a mesa está posta e a cadeira está vazia. Ao lado, o relatório do stillcooking." width="100%">

# stillcooking

Veja o que o seu app Node.js continua fazendo, e pagando, depois que o cliente foi embora.

[![CI](https://github.com/marden-melo/stillcooking/actions/workflows/ci.yml/badge.svg)](https://github.com/marden-melo/stillcooking/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/stillcooking)](https://www.npmjs.com/package/stillcooking)

[English](https://github.com/marden-melo/stillcooking/blob/main/README.md)

Alguém pergunta algo no seu chat e fecha a página depois de um segundo. O seu servidor não para: o modelo de IA escreve a resposta inteira, e você paga por ela toda. O mesmo acontece com um relatório lento, ou com um timer que pergunta ao banco se há novidades para uma página que já fechou. Não dá erro nenhum e não aparece nada nos logs.

```sh
npx stillcooking -- node examples/chat.js
```

Este é [um chat pequeno](https://github.com/marden-melo/stillcooking/blob/main/examples/chat.js) com [um modelo de mentira](https://github.com/marden-melo/stillcooking/blob/main/examples/model.js), em que o cliente sai depois de um segundo:

```
The model made 100 tokens, and you pay for them.

stillcooking  Node.js 22.24.0

Went on after the client left
  POST /chat  the client left after 1.0 s
    POST localhost:34413/v1/chat/completions  went on for 4.0 s more, and 1.3 kB more came
      asked at examples/chat.js:9
```

A saída é real: o cliente saiu depois de 1 segundo, e a chamada ao modelo continuou por mais 4. Quando [o mesmo chat manda o modelo parar](https://github.com/marden-melo/stillcooking/blob/main/examples/fixed.js), são 19 tokens em vez de 100.

Nada muda no seu código. Rode o app com ele, abra uma página, feche antes de terminar e pare o app para ver o relatório.

## Sem fechar páginas na mão

O `--leave` fecha a conexão de cada cliente que ainda está esperando depois de um tempo, como se a pessoa tivesse ido embora:

```sh
npx stillcooking --leave 1s -- npm run dev
```

Agora é só usar o app. Tudo o que leva menos de um segundo funciona como antes.

## Acontece com os outros

- [Um gateway de IA continuou recebendo a resposta inteira](https://github.com/vercel/ai/issues/8325) depois que o cliente parou: "~200–400 tokens delivered, but billed for ~13k" (entregues de 200 a 400 tokens, cobrados cerca de 13 mil).
- [Havia "orphaned processes running until finished / timeout"](https://github.com/vercel/ai/issues/6502), processos órfãos rodando até o fim, depois de uma mudança na forma de fazer streaming.
- [Em uma função serverless](https://github.com/vercel/next.js/issues/77786), parava no computador de quem programou e continuava em produção.

## Como corrigir

Avise o trabalho de que o cliente saiu, com um `AbortSignal`. No Express, e em tudo o que é feito com `node:http`:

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

O `fetch`, o axios, o got e os SDKs da OpenAI e da Anthropic aceitam um `signal`. No Next.js e no Hono, a requisição já traz um: `request.signal` e `c.req.raw.signal`.

Em um trabalho com várias etapas, confira entre elas com `signal.throwIfAborted()`. Um timer, limpe no mesmo `close`.

Nem tudo tem que parar. Cobrar um cartão ou salvar um pedido deve ir até o fim, então diga ao stillcooking que é de propósito: `--allow api.stripe.com`.

## Mantenha corrigido

Ele sai com 1 quando algo continuou, então pode rodar no CI no lugar do comando de sempre.

| Opção            |                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `--leave <time>` | Fecha a conexão de cada cliente depois deste tempo, como `800ms` ou `2s`                                           |
| `--grace <time>` | Quanto tempo o app tem para parar depois disso. `500ms` se não for informado                                       |
| `--allow <text>` | O que pode continuar: parte de um endereço ou de um arquivo, como `api.stripe.com` ou `src/audit.ts`. Pode repetir |
| `--json`         | Mostra o relatório em JSON. O que o seu comando escreve vai para o stderr                                          |

| Código de saída | Significado                                              |
| --------------- | -------------------------------------------------------- |
| `0`             | Tudo parou quando os clientes saíram                     |
| `1`             | Algo continuou                                           |
| `2`             | Nenhum cliente saiu, ou o stillcooking não pôde ver tudo |

Se o seu comando falhar, o código de saída dele é mantido.

## Como ele sabe

Ele carrega antes do seu app, em cada processo, e acompanha o que é feito para cada requisição com o `AsyncLocalStorage`. Quando a conexão fecha antes do `response.end()`, o cliente foi embora. Dali em diante ele conta as chamadas HTTP que ainda estavam abertas, as que começaram e o que foi enviado a bancos de dados e outros serviços. O que termina dentro do prazo, como salvar o que a pessoa já tinha visto, não entra no relatório.

O que começa depois que o app já terminou a resposta é de propósito, e também fica de fora.

## Testado com

- HTTP: `fetch`, `undici`, `node:http`, axios, got e os SDKs da OpenAI, da Anthropic e o Vercel AI.
- Bancos: `pg`, `postgres`, `ioredis` e `redis` com servidores de verdade, e `mysql2` com o servidor que vem nele.
- Express, Fastify, Koa e Hono, com 20 clientes que saem ao mesmo tempo, e Next.js 16.5 (`next dev` e `next start`).
- tsx, TypeScript e Node.js 22.19 a 26.

## Limites

- **Ele não sabe o que é desperdício.** Ele mostra o que continuou, e você decide.
- **Só HTTP/1.1 na entrada do app.** Requisições que chegam por HTTP/2 direto no Node.js e WebSockets não são vistos. As chamadas que o app faz pelo `node:http2`, como as do gRPC, também não.
- **Só a rede.** Um cálculo demorado, um arquivo ou um processo filho que continua não aparece no relatório.
- **Nos bancos, ele conta mensagens** e não lê o que há nelas. Uma consulta pode ser mais de uma mensagem. Uma consulta que já estava rodando pode continuar no banco mesmo depois que o app desiste dela.
- **Em algumas bibliotecas ele não acha a sua linha.** Aí mostra o nome da biblioteca que pediu.
- **O que não dá para ligar a uma requisição fica de fora.** Ele pode deixar passar algo, em vez de acusar a requisição errada.
- **Um proxy, ou o lugar em que você publica, pode esconder que o cliente saiu.** Aqui você vê o que o seu código faz quando fica sabendo.
- **Um processo não é visto** se um script troca o `NODE_OPTIONS` ou se ele começa com um ambiente sem essa variável. O relatório lista esses em `Not watched`.

Use em desenvolvimento e nos testes. Um servidor Express pequeno, com uma consulta ao PostgreSQL, foi de 0,14 para 0,28 ms em cada requisição.

O relatório tem endereços, lugares do seu código, tempos e tamanhos. Os ids e o que vem depois de `?` saem dos endereços, e nada é enviado a lugar nenhum. Ele não tem dependências.

Precisa do Node.js 22.19, 24 ou mais novo.

## Como contribuir

O [CONTRIBUTING.md](https://github.com/marden-melo/stillcooking/blob/main/CONTRIBUTING.md) mostra onde está cada coisa. Se o stillcooking acusar algo que já tinha parado, ou a requisição errada, abra uma issue: esse é o erro que mais importa aqui.

## Apoie

O stillcooking é grátis e vai continuar sendo. Se ele ajudou você, dá para [apoiar pelo Mercado Pago](https://link.mercadopago.com.br/hangup) no Brasil, ou [pelo GitHub Sponsors](https://github.com/sponsors/marden-melo) de qualquer país.

## Licença

[MIT](https://github.com/marden-melo/stillcooking/blob/main/LICENSE)
