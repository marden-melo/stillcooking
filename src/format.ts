import type { Escape } from './escapes.ts'
import type { Leftover, Report } from './report.ts'

interface FormatOptions {
  color?: boolean
}

export function formatReport(report: Report, { color = false }: FormatOptions = {}): string {
  const paint = painter(color)
  const { node, routes, unwatched } = report
  const lines = [`${paint.bold('stillcooking')}  Node.js ${node}`]
  const bad = routes.filter(({ leftovers }) => leftovers.length)
  const good = routes.filter(({ leftovers }) => !leftovers.length)
  if (bad.length) lines.push('', paint.red('Went on after the client left'))
  for (const { method, path, clients, waited, leftovers } of bad) {
    const who =
      clients === 1
        ? `the client left after ${seconds(waited)}`
        : `${clients} clients left, after up to ${seconds(waited)}`
    lines.push(`  ${paint.bold(`${method} ${path}`)}  ${who}`)
    for (const leftover of leftovers) {
      lines.push(`    ${describe(leftover)}`)
      if (leftover.place) lines.push(`      ${paint.dim(whoAsked(leftover.place))}`)
    }
  }
  if (good.length) {
    lines.push('', paint.green('Stopped when the client left'))
    for (const { method, path, clients } of good) {
      lines.push(`  ${method} ${path}${clients > 1 ? `  ${clients} clients` : ''}`)
    }
  }
  if (unwatched.length) lines.push('', formatUnwatched(unwatched, { color }))
  return lines.join('\n')
}

function describe(leftover: Leftover): string {
  const { kind, method, target, isFromBefore, times, longest, isOpen, bytes } = leftover
  const isHttp = kind === 'http'
  const after = seconds(longest)
  const ending = `${isHttp ? 'ended' : 'answered'} ${isOpen ? 'when the app stopped, ' : ''}${after} later`
  const what = isHttp ? 'call' : 'message'
  const size = bytes ? `, and ${sizeOf(bytes)} more came` : ''
  const start = isHttp ? `${method} ${target}` : target
  if (!isFromBefore) {
    return `${start}  ${count(times, `new ${what}`)}, the last one ${isOpen ? 'not ' : ''}${ending}${size}`
  }
  const who = times > 1 ? `${times} ${what}s ` : ''
  if (isOpen) return `${start}  ${who}not ${ending}${size}`
  return `${start}  ${who}${isHttp ? 'went on for' : 'waited for an answer for'} ${after} more${size}`
}

/** In a library, its name says more than the line. */
function whoAsked(place: string): string {
  const [, name] = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(place) ?? []
  return name ? `asked by ${name}` : `asked at ${place}`
}

export const formatUnwatched = (unwatched: Escape[], { color = false }: FormatOptions = {}) => {
  const width = Math.max(...unwatched.map(({ name }) => name.length))
  return [
    painter(color).yellow('Not watched, so what they do is not here'),
    ...unwatched.map(({ name, reason }) => `    ${name.padEnd(width)}  ${reason}`),
  ].join('\n')
}

const count = (times: number, what: string) => `${times} ${what}${times === 1 ? '' : 's'}`
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`
  return bytes < 1e6 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`
}

function painter(color: boolean) {
  const paint = (code: number) => (text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text)
  return {
    ...{ bold: paint(1), dim: paint(2), red: paint(31), green: paint(32), yellow: paint(33) },
  }
}
