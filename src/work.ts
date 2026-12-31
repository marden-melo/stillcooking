/** Sees what the app asks of other services, and when each thing ends. */
import { subscribe } from 'node:diagnostics_channel'
import type { ClientRequest } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import tls from 'node:tls'
import { watchDrivers } from './drivers.ts'
import type { Frame, Work } from './evidence.ts'
import { nameOfAddress, withoutPrivate } from './targets.ts'
import {
  currentClient,
  forNobody,
  now,
  readCallers,
  withFrames,
  type Client,
  type Task,
} from './visits.ts'

export interface Job extends Task, Pick<Work, 'kind' | 'method' | 'target'> {
  frames: Frame[]
  isFromBefore: boolean
  /** How much had come when the client left, or when it started if that was later. */
  bytesBefore: number | undefined
  /** How much has come through the connection. Undefined when it is shared or unknown. */
  read: (job: Job) => number | undefined
}

type Ended = (job: Job) => void
let onEnd: Ended

export function watchWork(ended: Ended): void {
  onEnd = ended
  watchFetch()
  watchUndici()
  watchHttp()
  watchSockets()
  watchDrivers()
}

function start(client: Client, what: Pick<Job, 'kind' | 'method' | 'target' | 'read'>): Job {
  const job: Job = {
    ...what,
    client,
    frames: readCallers(),
    startedAt: now(),
    isFromBefore: client.leftAt === undefined,
    bytesBefore: undefined,
    left: () => (job.bytesBefore = job.read(job)),
  }
  if (!job.isFromBefore) job.left()
  client.tasks.add(job)
  return job
}

function end(job: Job | undefined): void {
  if (job?.client.tasks.delete(job)) onEnd(job)
}

// fetch, and everything made with undici

/** By the time that the request is made, nobody knows anymore who called `fetch`. */
function watchFetch(): void {
  const { fetch } = globalThis
  if (typeof fetch !== 'function') return
  const watched = new Proxy(fetch, {
    apply(target, self, args) {
      const call = () => Reflect.apply(target, self, args) as Promise<Response>
      return currentClient() ? withFrames(readCallers(), call) : call()
    },
  })
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: watched,
  })
}

interface UndiciRequest {
  origin?: string | URL
  method: string
  path: string
}

function watchUndici(): void {
  const jobs = new WeakMap<UndiciRequest, Job>()
  const sockets = new WeakMap<Job, net.Socket>()
  const on = <Message>(name: string, see: (message: Message) => void) =>
    subscribe(name, (message) => quietly(() => see(message as Message)))

  on<{ request: UndiciRequest }>('undici:request:create', ({ request }) => {
    const client = currentClient()
    if (!client) return
    const job = start(client, {
      kind: 'http',
      method: request.method,
      target: hostOf(request.origin) + withoutPrivate(request.path),
      read: (job) => sockets.get(job)?.bytesRead,
    })
    jobs.set(request, job)
  })
  on<{ request: UndiciRequest; socket: net.Socket }>(
    'undici:client:sendHeaders',
    ({ request, socket }) => {
      const job = jobs.get(request)
      if (!job || (socket as tls.TLSSocket).alpnProtocol === 'h2') return
      sockets.set(job, socket)
      job.bytesBefore ??= job.isFromBefore ? undefined : socket.bytesRead
    },
  )
  on<{ socket: net.Socket }>('undici:client:connected', ({ socket }) => carriers.add(socket))
  for (const name of ['undici:request:trailers', 'undici:request:error']) {
    on<{ request: UndiciRequest }>(name, ({ request }) => end(jobs.get(request)))
  }
}

function hostOf(origin: string | URL | undefined): string {
  try {
    return new URL(origin ?? '').host
  } catch {
    return '(unknown)'
  }
}

// node:http, which axios, got and many SDKs use

function watchHttp(): void {
  subscribe('http.client.request.created', (message) =>
    quietly(() => {
      const { request } = message as { request: ClientRequest }
      request.once('socket', (socket) => carriers.add(socket))
      const client = currentClient()
      if (!client) return
      const host = String(request.getHeader('host') ?? request.host)
      const job = start(client, {
        kind: 'http',
        method: request.method,
        target: host + withoutPrivate(request.path),
        read: () => request.socket?.bytesRead,
      })
      request.once('close', () => end(job))
    }),
  )
}

// Everything else that has a connection, as databases do

/** Connections where HTTP goes, which are seen above. */
const carriers = new WeakSet<net.Socket>()
/** Where each connection that the app opened goes. */
const targets = new WeakMap<net.Socket, string>()
/** What was sent through each one, and has no answer yet. */
const unanswered = new WeakMap<net.Socket, Job>()

function answer(socket: net.Socket): void {
  const job = unanswered.get(socket)
  if (!job) return
  unanswered.delete(socket)
  end(job)
}

type Method = (this: net.Socket, ...args: unknown[]) => unknown

function watchSockets(): void {
  const prototype = net.Socket.prototype as unknown as Record<'connect' | 'write' | 'push', Method>
  const { connect, write, push } = prototype
  const change = (name: keyof typeof prototype, value: Method) =>
    Object.defineProperty(prototype, name, { configurable: true, writable: true, value })

  change('connect', function (...args) {
    quietly(() => {
      const target = targetOf(args)
      if (!target) return
      if (!targets.has(this)) this.once('close', () => answer(this))
      targets.set(this, target)
    })
    return forNobody(() => Reflect.apply(connect, this, args))
  })

  change('write', function (...args) {
    quietly(() => {
      const client = currentClient()
      const target = targets.get(this)
      if (!client || !target || carriers.has(this) || unanswered.has(this)) return
      const read = () => undefined
      unanswered.set(this, start(client, { kind: 'messages', method: '', target, read }))
    })
    return Reflect.apply(write, this, args)
  })

  // Node.js calls this when something comes.
  change('push', function (...args) {
    quietly(() => answer(this))
    return Reflect.apply(push, this, args)
  })

  // A TLS connection can go over one that is already open, as `pg` does.
  tls.connect = new Proxy(tls.connect, {
    apply(target, self, args) {
      const own = seeReading(args, () => socket)
      const socket = forNobody(() => Reflect.apply(target, self, own) as tls.TLSSocket)
      quietly(() => {
        const [{ socket: below } = {}] = args as [{ socket?: net.Socket }?]
        const address = below && targets.get(below)
        if (!address) return
        targets.set(socket, address)
        socket.once('close', () => answer(socket))
        if (carriers.has(below)) carriers.add(socket)
      })
      return socket
    },
  })
  for (const name of ['connect', 'createConnection'] as const) {
    net[name] = new Proxy(net[name], {
      apply(target, self, args) {
        const own = seeReading(args, () => socket)
        const socket = Reflect.apply(target, self, own) as net.Socket
        return socket
      },
    })
  }
  syncBuiltinESMExports()
}

/** With `onread`, what comes goes right to the app. */
function seeReading(args: unknown[], socket: () => net.Socket): unknown[] {
  const [options, ...rest] = args as [{ onread?: { callback?: unknown } }?, ...unknown[]]
  const callback = options?.onread?.callback
  if (typeof callback !== 'function') return args
  const seen = new Proxy(callback as Method, {
    apply(target, self, values) {
      quietly(() => answer(socket()))
      return Reflect.apply(target, self, values) as unknown
    },
  })
  return [{ ...options, onread: { ...options!.onread, callback: seen } }, ...rest]
}

function targetOf(args: unknown[]): string | undefined {
  // Node.js itself gives the arguments in a list.
  const [first, second] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args
  if (typeof first === 'object' && first !== null) {
    const { path, host, port } = first as Record<string, string | undefined>
    if (path) return nameOfPath(path)
    return port ? nameOfAddress(host || 'localhost', port) : undefined
  }
  if (typeof first === 'string' && !/^\d+$/.test(first)) return nameOfPath(first)
  return nameOfAddress(typeof second === 'string' ? second : 'localhost', Number(first))
}

const nameOfPath = (path: string) => (/\.PGSQL\.\d+$/.test(path) ? `PostgreSQL at ${path}` : path)

/** The app matters more than the report. */
function quietly(action: () => void): void {
  try {
    action()
  } catch {
    // What could not be understood is left out.
  }
}
