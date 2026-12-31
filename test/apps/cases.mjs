// An app with one route for each case. Clients leave it before the response is complete.
import { once } from 'node:events'
import { createServer, get, request as ask } from 'node:http'
import { connect } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import axios from 'axios'
import mysql from 'mysql2/promise'
import OpenAI from 'openai'
import pg from 'pg'
import { startDatabase, startLines, startModel, startMySql } from './services.mjs'

const [, , name, clients = '1', leaveAfter = '300'] = process.argv
const [modelPort, databasePort, linePort, mysqlPort] = await Promise.all(
  [startModel, startDatabase, startLines, startMySql].map((start) => start()),
)
const model = `http://127.0.0.1:${modelPort}/v1/answers/1200ms?key=secret`
const pool = new pg.Pool({ host: '127.0.0.1', port: databasePort, max: 1 })
const mysqlPool = mysql.createPool({ host: '127.0.0.1', port: mysqlPort, connectionLimit: 1 })
const openai = new OpenAI({ baseURL: `http://127.0.0.1:${modelPort}/v1`, apiKey: 'x' })
const chat = { model: 'x', stream: true, messages: [{ role: 'user', content: 'Hi' }] }

/** A driver that sends the next question when the answer of the one before comes. */
class LineConnection {
  waiting = []
  constructor(port) {
    this.socket = connect(port, '127.0.0.1')
    this.socket.on('data', () => {
      this.waiting.shift()?.()
      this.send()
    })
  }
  ask() {
    return new Promise((resolve) => {
      this.waiting.push(resolve)
      if (this.waiting.length === 1) this.send()
    })
  }
  send() {
    if (this.waiting.length) this.socket.write('?')
  }
}
let connection

const signalOf = (response) => {
  const controller = new AbortController()
  response.on('close', () => controller.abort())
  return controller.signal
}
const copy = async (answer, response) => {
  for await (const piece of answer) response.write(typeof piece === 'object' ? 'x' : piece)
  response.end()
}

const cases = {
  async fetch(request, response) {
    const answer = await fetch(model)
    await copy(answer.body, response)
  },
  http(request, response) {
    get(model, (answer) => answer.pipe(response))
  },
  async axios(request, response) {
    const answer = await axios.get(model, { responseType: 'stream' })
    answer.data.pipe(response)
  },
  async openai(request, response) {
    const answer = await openai.chat.completions.create(chat)
    await copy(answer, response)
  },
  async 'next calls'(request, response) {
    for (let step = 0; step < 6; step++) {
      const answer = await fetch(model.replace('1200', '200')) // next
      await answer.text()
    }
    response.end()
  },
  async 'slow query'(request, response) {
    await pool.query('select 1200')
    response.end()
  },
  async 'slow query in MySQL'(request, response) {
    await mysqlPool.query('select 1200') // mysql
    response.end()
  },
  'a call after a query'(request, response) {
    pool.connect(async (error, client) => {
      await client.query('select 0')
      client.release()
      const answer = await fetch(model) // after
      await copy(answer.body, response)
    })
  },
  async 'never answered'(request, response) {
    await pool.query('select 9000')
    response.end()
  },
  'never stops asking'(request, response) {
    response.write('hi')
    setInterval(() => void pool.query('select 0'), 100)
  },

  async 'fine: stops fetch'(request, response) {
    const answer = await fetch(model, { signal: signalOf(response) })
    await copy(answer.body, response)
  },
  async 'fine: stops http'(request, response) {
    get(model, { signal: signalOf(response) }, (answer) => {
      answer.on('error', () => {})
      answer.pipe(response)
    }).on('error', () => {})
  },
  async 'fine: stops openai'(request, response) {
    const answer = await openai.chat.completions.create(chat, { signal: signalOf(response) })
    await copy(answer, response)
  },
  async 'fine: saves what the client saw'(request, response) {
    try {
      const answer = await fetch(model, { signal: signalOf(response) })
      await copy(answer.body, response)
    } catch {
      await pool.query('select 50')
    }
  },
  async 'fine: goes on after a complete response'(request, response) {
    response.end('ok')
    await fetch(model).then((answer) => answer.text())
  },
  async 'fine: got its answer through onread'(request, response) {
    let answered
    const answer = new Promise((resolve) => (answered = resolve))
    const onread = { buffer: Buffer.alloc(100), callback: () => (answered(), true) }
    connect({ port: linePort, host: '127.0.0.1', onread }).write('?')
    await answer
    response.write('it came')
  },
  // The first client opens the connection that the others use after it leaves.
  async 'fine: uses the connection of who left'(request, response) {
    connection ??= new LineConnection(linePort)
    if (request.url === '/?1') return
    for (let step = 0; step < 6; step++) {
      await Promise.all([connection.ask(), connection.ask()])
    }
    response.end()
  },
  // The first client gives the connection to who is waiting, right after it leaves.
  async 'fine: gives its connection to another one'(request, response) {
    if (request.url === '/?1') {
      const client = await pool.connect()
      await once(response, 'close')
      await sleep(50)
      client.release()
      return
    }
    await pool.query('select 1000')
    response.end()
  },
}

const server = createServer((request, response) => {
  Promise.resolve(cases[name](request, response)).catch(() => {})
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
for (let index = 1; index <= Number(clients); index++) {
  const client = ask({ port: server.address().port, host: '127.0.0.1', path: `/?${index}` })
  client.on('response', (response) => response.resume())
  client.on('error', () => {})
  client.end()
  // In the cases with a connection in common, only the first one leaves.
  if (leaveAfter !== 'never' && (index === 1 || !/connection/.test(name))) {
    setTimeout(() => client.destroy(), Number(leaveAfter))
  }
  await sleep(20)
}
setTimeout(() => process.exit(), 2000)
