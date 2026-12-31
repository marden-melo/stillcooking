export const NEEDED = 'Node.js 22.19, 24 or newer'

export function isSupported(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major === 22 ? minor >= 19 : major >= 24
}
