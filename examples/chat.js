// A chat that sends the answer of an AI model as it comes. Somebody asks, and closes the page
// after one second.
import { createServer, request as ask } from 'node:http'
import { startModel } from './model.js'

const model = await startModel()

const server = createServer(async (request, response) => {
  const answer = await fetch(model, { method: 'POST', body: '{"stream":true}' })
  for await (const token of answer.body) response.write(token)
  response.end()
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
