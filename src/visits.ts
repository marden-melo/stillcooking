/** Knows which request each piece of work is for, and when its client left. */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingMessage, ServerResponse } from 'node:http'
import http from 'node:http'
import https from 'node:https'
// The app can put fake ones in the place of the globals.
import { setTimeout } from 'node:timers'
import type { Frame } from './evidence.ts'
import { capture, isOfApp } from './places.ts'
import { withoutPrivate } from './targets.ts'

/** One request that the app got. */
export interface Client {
  method: string
  path: string
  cameAt: number
  /** Undefined while the client is there. */
  leftAt: number | undefined
  /** What is going on because of it. */
  tasks: Set<Task>
}

/** One thing that the app asked of another service. */
export interface Task {
  client: Client
  startedAt: number
  left: () => void
}

interface Listener {
  came: () => void
  left: (client: Client) => void
}

const clients = new AsyncLocalStorage<Client | undefined>()

const callers = new AsyncLocalStorage<Frame[] | undefined>()

export const currentClient = () => clients.getStore()

/**
 * The calls that led here. When none of them is of the app, the ones from before the last wait
 * say more.
 */
export function readCallers(): Frame[] {
  const frames = capture()
  return frames.some(isOfApp) ? frames : (callers.getStore() ?? frames)
}

export const withFrames = <Result>(frames: Frame[], action: () => Result): Result =>
  callers.run(frames, action)

/** Keeps for whom and from where something was asked, to go on with it later. */
export function remember(): <Result>(action: () => Result) => Result {
  const client = clients.getStore()
  const frames = client && readCallers()
  return (action) => clients.run(client, () => callers.run(frames, action))
}

/**
 * What is made in the first request and kept for all of them, such as a connection to the
 * database, is for nobody in particular.
 */
export const forNobody = <Result>(action: () => Result): Result => clients.run(undefined, action)

export const now = performance.now.bind(performance)

export function watchClients(listener: Listener, leaveAfter: number | undefined): void {
  for (const { prototype } of [http.Server, https.Server]) {
    const { emit } = prototype as { emit: (...args: unknown[]) => boolean }
    const watched = function (this: http.Server, ...args: unknown[]): boolean {
      if (args[0] !== 'request') return Reflect.apply(emit, this, args)
      let client: Client | undefined
      try {
        client = welcome(args[1], args[2], listener, leaveAfter)
      } catch {
        // The app matters more than the report.
      }
      return clients.run(client, () => Reflect.apply(emit, this, args))
    }
    Object.defineProperty(prototype, 'emit', {
      configurable: true,
      writable: true,
      value: watched,
    })
  }
}

function welcome(
  first: unknown,
  second: unknown,
  listener: Listener,
  leaveAfter: number | undefined,
): Client | undefined {
  // A server can be given classes of its own.
  const request = first as IncomingMessage
  const response = second as ServerResponse
  if (!request?.socket || typeof response?.once !== 'function') return undefined
  const client: Client = {
    method: request.method ?? 'GET',
    path: withoutPrivate(request.url ?? '/'),
    cameAt: now(),
    leftAt: undefined,
    tasks: new Set(),
  }
  listener.came()
  response.once('close', () => {
    // When the app has already said everything, what goes on after it is on purpose.
    if (response.writableEnded) return
    client.leftAt = now()
    listener.left(client)
  })
  if (leaveAfter !== undefined) {
    const { socket } = request
    const leave = () => {
      if (!response.writableEnded && !response.destroyed) socket.destroy()
    }
    const timer = forNobody(() => setTimeout(leave, leaveAfter))
    timer.unref()
    response.once('close', () => clearTimeout(timer))
  }
  return client
}
