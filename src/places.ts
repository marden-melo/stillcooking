import { readFileSync } from 'node:fs'
import { SourceMap, findSourceMap } from 'node:module'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Frame } from './evidence.ts'

/** Enough to cross a library and get to the code of the app. */
const DEPTH = 50
const MARK = '//# sourceMappingURL='

export const isOfApp = ({ file }: Frame) => !isLibrary(file)
const isLibrary = (file: string) => /[\\/]node_modules[\\/]/.test(file)
const ownFolders = [import.meta.dirname, new URL('.', import.meta.url).href]
const isOwn = (file: string) => ownFolders.some((folder) => file.startsWith(folder))

/** The calls that led here, without ours and the ones of Node.js. */
export function capture(): Frame[] {
  const { stackTraceLimit } = Error
  const prepare = Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace')
  try {
    Error.stackTraceLimit = DEPTH
    Error.prepareStackTrace = (_, sites) => sites
    const holder: { stack?: unknown } = {}
    Error.captureStackTrace(holder, capture)
    return (holder.stack as NodeJS.CallSite[]).flatMap((site) => {
      const file = site.getFileName()
      const line = site.getLineNumber()
      if (!file || !line || file.startsWith('node:') || isOwn(file)) return []
      return [{ file, line, column: site.getColumnNumber() ?? 1 }]
    })
  } finally {
    Error.stackTraceLimit = stackTraceLimit
    if (prepare) Object.defineProperty(Error, 'prepareStackTrace', prepare)
    else Reflect.deleteProperty(Error, 'prepareStackTrace')
  }
}

/** The line of the app that is closest to the call, or else the one of the library. */
export function placeOf(frames: Frame[], folder: string): string | null {
  const places = frames.map(inSource)
  const place = places.find(isOfApp) ?? places[0]
  return place ? `${shorten(place.file, folder)}:${place.line}` : null
}

const maps = new Map<string, SourceMap | undefined>()

/** The same place in the file that the person wrote. */
function inSource(frame: Frame): Frame {
  // The files that a library was made from are not here, and would look like files of the app.
  if (isLibrary(frame.file)) return frame
  if (!maps.has(frame.file)) maps.set(frame.file, readMap(frame.file))
  const entry = maps.get(frame.file)?.findEntry(frame.line - 1, frame.column - 1)
  if (!entry || !('originalSource' in entry) || !entry.originalSource) return frame
  const { originalSource, originalLine, originalColumn } = entry
  const isAddress = /^[a-z-]+:\/\//.test(originalSource) || isAbsolute(originalSource)
  const file = isAddress ? originalSource : resolve(toPath(frame.file), '..', originalSource)
  return { file, line: originalLine + 1, column: originalColumn + 1 }
}

function readMap(file: string): SourceMap | undefined {
  try {
    // Tools such as tsx only have it in memory.
    const known = findSourceMap(file)
    if (known) return known
    const code = readFileSync(toPath(file), 'utf8')
    const start = code.lastIndexOf(MARK)
    if (start < 0) return undefined
    const [address = ''] = code.slice(start + MARK.length).split(/\s/)
    const inline = /^data:application\/json[^,]*?(;base64)?,/.exec(address)
    const json = inline
      ? Buffer.from(
          decodeURIComponent(address.slice(inline[0].length)),
          inline[1] ? 'base64' : 'utf8',
        ).toString()
      : readFileSync(resolve(dirname(toPath(file)), decodeURIComponent(address)), 'utf8')
    return new SourceMap(JSON.parse(json) as ConstructorParameters<typeof SourceMap>[0])
  } catch {
    // The place in the compiled file is shown instead.
    return undefined
  }
}

/** The path from the folder of the project, with `/` in every system. */
function shorten(file: string, folder: string): string {
  // Bundlers write names such as webpack-internal:///(rsc)/./app/page.tsx
  const clean = file.replace(/^[a-z-]+:\/\/(?!\/?[A-Z]:)[^/]*\/(\([^)]*\)\/)?(\.\/)?/, (start) =>
    start.startsWith('file:') ? start : '',
  )
  const path = toPath(clean)
  const fromHere = isAbsolute(path) ? relative(folder, path) : path
  const isOutside = fromHere.startsWith('..') || isAbsolute(fromHere)
  return (isOutside ? path : fromHere).replaceAll('\\', '/').replace(/\?.*$/, '')
}

function toPath(file: string): string {
  if (!file.startsWith('file:')) return file
  try {
    return fileURLToPath(file)
  } catch {
    return file
  }
}
