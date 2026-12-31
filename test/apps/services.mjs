// Other services. They are made with sockets, so that only the app has HTTP servers.
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import mysql from 'mysql2'

const listen = async (serve) => {
  const server = createServer((socket) => {
    socket.on('error', () => {})
    serve(socket)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

/** Sends a piece of its answer every 50 ms, for as long as the path says. */
export const startModel = () =>
  listen((socket) => {
    socket.once('data', (data) => {
      const [, ms] = /\/(\d+)ms/.exec(String(data)) ?? [0, 1200]
      socket.write(
        'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n',
      )
      const timer = setInterval(() => {
        socket.write('data: {"choices":[{"delta":{"content":"word "}}]}\n\n')
      }, 50)
      const end = setTimeout(() => socket.end('data: [DONE]\n\n'), Number(ms))
      socket.on('close', () => {
        clearInterval(timer)
        clearTimeout(end)
      })
    })
  })

/** Speaks as PostgreSQL does. `select 300` is answered after 300 ms. */
export const startDatabase = () => {
  const message = (type, body = Buffer.alloc(0)) => {
    const head = Buffer.alloc(5)
    head.write(type)
    head.writeInt32BE(body.length + 4, 1)
    return Buffer.concat([head, body])
  }
  const ready = message('Z', Buffer.from('I'))
  return listen((socket) => {
    let hasStarted = false
    socket.on('data', (data) => {
      if (!hasStarted) {
        hasStarted = true
        socket.write(Buffer.concat([message('R', Buffer.alloc(4)), ready]))
        return
      }
      if (data[0] !== 81) return
      const ms = Number(/\d+/.exec(String(data.subarray(5)))?.[0] ?? 0)
      const done = Buffer.concat([message('C', Buffer.from('SELECT 0\0')), ready])
      setTimeout(() => socket.writable && socket.write(done), ms)
    })
  })
}

/** Answers after 100 ms. */
export const startLines = () =>
  listen((socket) => {
    socket.on('data', () => setTimeout(() => socket.write('!'), 100))
  })

/** The one that comes with mysql2, and that is only for tests. */
export async function startMySql() {
  const server = mysql.createServer((connection) => {
    connection.on('error', () => {})
    connection.serverHandshake({
      protocolVersion: 10,
      serverVersion: '8.0',
      connectionId: 1,
      statusFlags: 2,
      characterSet: 33,
      capabilityFlags: 0xffffff ^ 0x800,
      authCallback: (_, done) => done(null),
    })
    connection.on('query', async (sql) => {
      await sleep(Number(/\d+/.exec(sql)))
      connection.writeOk({ affectedRows: 0 })
    })
  })
  server.listen(0)
  await once(server._server, 'listening')
  return server._server.address().port
}
