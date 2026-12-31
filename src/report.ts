import type { Escape } from './escapes.ts'
import type { Notes, Work } from './evidence.ts'

export interface Leftover extends Pick<
  Work,
  'kind' | 'method' | 'target' | 'place' | 'isFromBefore'
> {
  /** After how many clients it went on. */
  clients: number
  times: number
  /** The longest that it went on after the client had left, in milliseconds. */
  longest: number
  /** It had not ended when the app stopped. */
  isOpen: boolean
  /** What came after the clients had left. Null when it can't be known. */
  bytes: number | null
}

/** A route with clients that left before the response was complete. */
export interface Route {
  method: string
  path: string
  clients: number
  /** The most that one of them waited, in milliseconds. */
  waited: number
  /** Empty when everything stopped. */
  leftovers: Leftover[]
}

export interface Report {
  node: string
  requests: number
  routes: Route[]
  unwatched: Escape[]
}

interface ReportOptions {
  /** In milliseconds. */
  grace: number
  /** Parts of targets or of places that may go on. */
  allowed: string[]
  unwatched: Escape[]
}

export function createReport(notes: Notes[], options: ReportOptions): Report {
  const { grace, allowed, unwatched } = options
  const routes = new Map<string, Route>()
  for (const { savedAt, visits } of notes) {
    for (const { method, path, waited, leftAt, works } of visits) {
      const route = getOrAdd(routes, `${method} ${path}`, () => ({
        ...{ method, path, clients: 0, waited: 0, leftovers: [] },
      }))
      route.clients++
      route.waited = Math.max(route.waited, waited)
      for (const work of works) {
        const lasted = work.endedAfter ?? savedAt - leftAt
        if (lasted <= grace || allowed.some((part) => isIn(work, part))) continue
        addWork(route.leftovers, work, lasted)
      }
    }
  }
  const all = [...routes.values()]
  for (const { leftovers } of all) leftovers.sort((a, b) => b.longest - a.longest)
  return {
    node: notes[0]?.node ?? process.versions.node,
    requests: notes.reduce((sum, { requests }) => sum + requests, 0),
    routes: all.sort((a, b) => longestOf(b) - longestOf(a)),
    unwatched,
  }
}

const longestOf = ({ leftovers }: Route) => leftovers[0]?.longest ?? 0

function addWork(leftovers: Leftover[], work: Work, lasted: number): void {
  const { kind, method, target, place, isFromBefore, times, bytes, endedAfter } = work
  const isOpen = endedAfter === null
  const same = leftovers.find(
    (one) =>
      one.kind === kind &&
      one.method === method &&
      one.target === target &&
      one.place === place &&
      one.isFromBefore === isFromBefore,
  )
  if (!same) {
    leftovers.push({
      ...{ kind, method, target, place, isFromBefore },
      ...{ clients: 1, times, longest: lasted, isOpen, bytes },
    })
    return
  }
  same.clients++
  same.times += times
  same.longest = Math.max(same.longest, lasted)
  same.isOpen ||= isOpen
  same.bytes = same.bytes === null || bytes === null ? null : same.bytes + bytes
}

const isIn = ({ target, place }: Work, part: string) =>
  target.includes(part) || Boolean(place?.includes(part.replaceAll('\\', '/')))

function getOrAdd<Value>(map: Map<string, Value>, key: string, create: () => Value): Value {
  let value = map.get(key)
  if (value === undefined) map.set(key, (value = create()))
  return value
}
