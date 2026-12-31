/** The folder where the processes of the app write what they see. */
export const DIR_VARIABLE = 'STILLCOOKING_DIR'
/** After how many milliseconds to close the connection of each client, if asked for. */
export const LEAVE_VARIABLE = 'STILLCOOKING_LEAVE'

export interface Frame {
  file: string
  line: number
  column: number
}

/** Something that the app asked of another service because of a request. */
export interface Work {
  /** `http` is one call. `messages` is what went through another connection, as to a database. */
  kind: 'http' | 'messages'
  /** The HTTP method, or an empty text. */
  method: string
  /** The host and port, and for HTTP the path without what could be private. */
  target: string
  /** The line of the app that asked for it. */
  place: string | null
  /** It was already going on when the client left. */
  isFromBefore: boolean
  times: number
  /** When the last one ended, in milliseconds after the client left. Null when it did not. */
  endedAfter: number | null
  /** What came after the client had left. Null when it can't be known. */
  bytes: number | null
}

/** A client that left before its response was complete. */
export interface Visit {
  method: string
  path: string
  /** In milliseconds since 1970. */
  leftAt: number
  /** How long the client waited, in milliseconds. */
  waited: number
  /** What went on after that, even if it ended right away, and what has not ended yet. */
  works: Work[]
}

/** What a process or a worker thread writes. */
export interface Notes {
  pid: number
  node: string
  /** In milliseconds since 1970. What had not ended was still going on then. */
  savedAt: number
  /** How many requests the app got. */
  requests: number
  visits: Visit[]
}
