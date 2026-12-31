import assert from 'node:assert/strict'
import { it } from 'node:test'
import { nameOfAddress, withoutPrivate } from '../src/targets.ts'
import { NEEDED, isSupported } from '../src/supported.ts'

it('keeps the names of a path and hides the rest', () => {
  const paths = {
    '/v1/chat/completions?key=abc': '/v1/chat/completions',
    '/users/42/orders': '/users/:id/orders',
    '/reset/eyJhbGciOiJIUzI1NiJ9.e30.x': '/reset/:id',
    '/bot123456:AAH-secret/sendMessage': '/:id/sendMessage',
    '/hooks/QxVbTzLmWkRpYs': '/hooks/:id',
    '/mail/ana@example.com': '/mail/:id',
    'http://user:pass@host/a': '/a',
    '/': '/',
    '': '/',
  }
  for (const [path, expected] of Object.entries(paths)) assert.equal(withoutPrivate(path), expected)
})

it('names the usual databases', () => {
  assert.equal(nameOfAddress('db', 5432), 'PostgreSQL at db:5432')
  assert.equal(nameOfAddress('::1', '6379'), 'Redis at [::1]:6379')
  assert.equal(nameOfAddress('db', 1234), 'db:1234')
})

it('knows where it works', () => {
  const versions = ['20.19.0', '22.18.0', '22.19.0', '23.11.0', '24.0.0', '26.1.0']
  assert.deepEqual(versions.map(isSupported), [false, false, true, false, true, true])
  assert.match(NEEDED, /22\.19/)
})
