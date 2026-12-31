// Pretends to be the API of an AI model: one token every 50 ms, for 5 seconds.
import { createServer } from 'node:net'

const TOKENS = 100

export async function startModel() {
  const server = createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', () => {
      socket.write(
        'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n',
      )
      let sent = 0
      const timer = setInterval(() => {
        socket.write(`data: token ${++sent}\n\n`)
        if (sent === TOKENS) socket.end()
      }, 50)
      socket.on('close', () => {
        clearInterval(timer)
        console.log(`The model made ${sent} tokens, and you pay for them.`)
      })
    })
  })
  server.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  return `http://localhost:${server.address().port}/v1/chat/completions`
}
