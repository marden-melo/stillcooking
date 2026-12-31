/** Watches the requests of this thread, and writes down what goes on after a client has left. */
import { renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers'
import { threadId } from 'node:worker_threads'
import { DIR_VARIABLE, LEAVE_VARIABLE } from './evidence.ts'
import type { Notes, Visit, Work } from './evidence.ts'
import { placeOf } from './places.ts'
import { NEEDED, isSupported } from './supported.ts'
import { forNobody, now, watchClients, type Client } from './visits.ts'
import { watchWork, type Job } from './work.ts'

/** The least time between two saves. A server is often killed, so it does not wait for the end. */
const SAVE_MS = 250
const MOST_VISITS = 5000
/** Different things in one request. */
const MOST_WORKS = 200

const { now: today } = Date
const folder = process.cwd()
const visits = new Map<Client, { visit: Visit; works: Map<string, Work> }>()
let requests = 0
let file: string
let isWaitingToSave = false

export function watch(): void {
  const { node } = process.versions
  if (!isSupported(node))
    throw new Error(`it ran in Node.js ${node}, and stillcooking needs ${NEEDED}`)
  const { env } = process
  file = join(env[DIR_VARIABLE]!, `${process.pid}-${threadId}.json`)
  const leave = env[LEAVE_VARIABLE]
  watchWork(ended)
  watchClients({ came, left }, leave ? Number(leave) : undefined)
  save()
  process.on('exit', () => quietly(save))
}

function came(): void {
  requests++
  saveSoon()
}

function left(client: Client): void {
  if (visits.size >= MOST_VISITS) return
  const { method, path, cameAt, leftAt } = client
  const visit = { method, path, leftAt: today(), waited: leftAt! - cameAt, works: [] }
  visits.set(client, { visit, works: new Map() })
  for (const task of client.tasks) task.left()
  saveSoon()
}

function ended(job: Job): void {
  const known = visits.get(job.client)
  if (!known) return
  add(known.works, job, now() - job.client.leftAt!)
  saveSoon()
}

function add(works: Map<string, Work>, job: Job, endedAfter: number | null): void {
  const { kind, method, target, frames, isFromBefore } = job
  const place = placeOf(frames, folder)
  const key = JSON.stringify([kind, method, target, place, isFromBefore])
  const total = job.read(job)
  const bytes = total === undefined ? null : total - (job.bytesBefore ?? 0)
  const same = works.get(key)
  if (!same) {
    if (works.size >= MOST_WORKS) return
    works.set(key, {
      ...{ kind, method, target, place, isFromBefore },
      ...{ times: 1, endedAfter, bytes },
    })
    return
  }
  same.times++
  same.bytes = same.bytes === null || bytes === null ? null : same.bytes + bytes
  same.endedAfter =
    same.endedAfter === null || endedAfter === null ? null : Math.max(same.endedAfter, endedAfter)
}

function save(): void {
  const notes: Notes = {
    pid: process.pid,
    node: process.versions.node,
    savedAt: today(),
    requests,
    visits: [...visits].map(([client, { visit, works }]) => {
      if (!client.tasks.size) return { ...visit, works: [...works.values()] }
      const all = new Map([...works].map(([key, work]) => [key, { ...work }]))
      for (const job of client.tasks) add(all, job as Job, null)
      return { ...visit, works: [...all.values()] }
    }),
  }
  writeFileSync(`${file}.tmp`, JSON.stringify(notes), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

function saveSoon(): void {
  if (isWaitingToSave) return
  isWaitingToSave = true
  const timer = forNobody(() =>
    setTimeout(() => {
      isWaitingToSave = false
      quietly(save)
      // How long it has been going on is only known by looking again.
      if ([...visits.keys()].some(({ tasks }) => tasks.size)) saveSoon()
    }, SAVE_MS),
  )
  timer.unref()
}

/** The app matters more than the report. */
function quietly(action: () => void): void {
  try {
    action()
  } catch {
    // The folder can be gone, when the command has already ended.
  }
}
