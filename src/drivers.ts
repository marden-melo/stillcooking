/**
 * The drivers of databases keep what they are asked, and send it when a connection is free. By
 * then the code that runs is the one of another request, and what is sent would be for the wrong
 * client. This keeps who asked. Nothing changes for the app.
 */
import Module from 'node:module'
import { remember } from './visits.ts'

type Callback = (this: unknown, ...args: unknown[]) => unknown
type Class = (new (...args: unknown[]) => object) & { prototype: Record<string, Callback> }

/** What the main file of each part exports. */
const PARTS: [pattern: RegExp, change: (part: Class) => Class][] = [
  [/[\\/]pg-pool[\\/]index\.js$/, (pool) => keepInCallback(pool, 'connect')],
  [/[\\/]pg[\\/]lib[\\/]query\.js$/, (query) => keepSinceCreation(query, 'submit')],
  [/[\\/]mysql2[\\/]lib[\\/]base[\\/]pool\.js$/, (pool) => keepInCallback(pool, 'getConnection')],
  [
    /[\\/]mysql2[\\/]lib[\\/]commands[\\/]command\.js$/,
    (command) => keepSinceCreation(command, 'execute'),
  ],
]

export function watchDrivers(): void {
  const prototype = Module.prototype as unknown as {
    load: (this: NodeJS.Module, file: string) => unknown
  }
  const { load } = prototype
  prototype.load = function (file) {
    const result = Reflect.apply(load, this, [file])
    const [, change] = PARTS.find(([pattern]) => pattern.test(file)) ?? []
    if (change && typeof this.exports === 'function') {
      try {
        this.exports = change(this.exports as Class)
      } catch {
        // What it sends is still seen, with less certainty of who asked.
      }
    }
    return result
  }
}

function keepInCallback(part: Class, name: string): Class {
  const original = part.prototype[name]!
  part.prototype[name] = function (...args) {
    const callback = args.at(-1)
    if (typeof callback === 'function') {
      const resume = remember()
      args[args.length - 1] = function (this: unknown, ...results: unknown[]) {
        return resume(() => Reflect.apply(callback as Callback, this, results))
      }
    }
    return Reflect.apply(original, this, args)
  }
  return part
}

function keepSinceCreation(part: Class, name: string): Class {
  const resumes = new WeakMap<object, ReturnType<typeof remember>>()
  const original = part.prototype[name]!
  part.prototype[name] = function (...args) {
    const call = () => Reflect.apply(original, this, args)
    const resume = resumes.get(this as object)
    return resume ? resume(call) : call()
  }
  return new Proxy(part, {
    construct(target, args, newTarget) {
      const made = Reflect.construct(target, args, newTarget) as object
      // To log in is for everybody who will use the connection.
      if (!/Handshake/.test((newTarget as Class).name)) resumes.set(made, remember())
      return made
    },
  })
}
