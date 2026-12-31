/** Writes addresses without what could be private. */
const KNOWN_PORTS: Record<string, string> = {
  1433: 'SQL Server',
  3306: 'MySQL',
  5432: 'PostgreSQL',
  5672: 'RabbitMQ',
  6379: 'Redis',
  9092: 'Kafka',
  27017: 'MongoDB',
}

/** A path keeps its names. Ids, tokens and the query become `:id` or go away. */
export function withoutPrivate(url: string): string {
  const [path = '/'] = url.replace(/^\w+:\/\/[^/]*/, '').split(/[?#]/)
  const parts = path.split('/').map((part) => (isName(part) ? part : ':id'))
  return parts.join('/').slice(0, 120) || '/'
}

const isName = (part: string) =>
  /^(?:v\d{1,2}(?:beta\d?|alpha\d?)?|[a-z][a-z._-]{0,29})?$/i.test(part) &&
  // Random letters have capitals in the middle of them, again and again.
  (part.match(/[a-z][A-Z]/g)?.length ?? 0) < 4

/** An address of the network, with the name of what is usually there. */
export function nameOfAddress(host: string, port: number | string): string {
  const name = KNOWN_PORTS[port]
  const address = host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`
  return name ? `${name} at ${address}` : address
}
