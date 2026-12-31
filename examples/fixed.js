// The same chat as chat.js, but it stops the model when the client leaves.
import { createServer, request as ask } from 'node:http'
import { startModel } from './model.js'

const model = await startModel()

const server = createServer(async (request, response) => {
  const controller = new AbortController()
  response.on('close', () => controller.abort())
  const { signal } = controller
  try {
    const answer = await fetch(model, { method: 'POST', body: '{"stream":true}', signal })
    for await (const token of answer.body) response.write(token)
    response.end()
  } catch (error) {
    if (!signal.aborted) throw error
  }
})

server.listen(0, () => {
  const client = ask({ port: server.address().port, path: '/chat', method: 'POST' })
  client.on('response', (answer) => answer.resume())
  client.on('error', () => {})
  client.end()
  setTimeout(() => client.destroy(), 1000)
  // The server is stopped later.
  setTimeout(() => process.exit(), 6000)
})
