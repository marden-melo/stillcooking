import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { execute, lineOf, names, reportOf, root, stillcooking, visit } from './helpers.ts'

const isAbout = (ms: number, [from, to]: [number, number]) =>
  assert.ok(ms >= from && ms <= to, `${ms} is not from ${from} to ${to}`)

describe('stillcooking', { concurrency: 4 }, () => {
  for (const [name, mark] of [
    ['fetch', 'const answer = await fetch(model)'],
    ['http', 'get(model, (answer) =>'],
    ['axios', 'await axios.get('],
    ['openai', 'await openai.chat.completions.create(chat)'],
    ['a call after a query', '// after'],
  ] as const) {
    it(`sees a call that goes on: ${name}`, async () => {
      const { route, code } = await visit(name)
      assert.equal(route!.clients, 1)
      isAbout(route!.waited, [200, 700])
      assert.equal(route!.leftovers.length, 1)
      const [leftover] = route!.leftovers
      assert.equal(leftover!.kind, 'http')
      assert.equal(leftover!.isFromBefore, true)
      assert.equal(leftover!.isOpen, false)
      assert.equal(leftover!.place, lineOf(mark))
      isAbout(leftover!.longest, [501, 1500])
      isAbout(leftover!.bytes!, [300, 1500])
      assert.equal(code, 1)
    })
  }

  it('counts the calls that start after the client left', async () => {
    const { route } = await visit('next calls')
    const [leftover] = route!.leftovers
    assert.equal(leftover!.isFromBefore, false)
    isAbout(leftover!.times, [3, 5])
    assert.equal(leftover!.place, lineOf('// next'))
  })

  it('sees who still waits for a database, also when the connection is new', async () => {
    const results = await Promise.all(
      ['slow query', 'slow query in MySQL'].map((one) => visit(one)),
    )
    const places = ["await pool.query('select 1200')", '// mysql'].map(lineOf)
    assert.deepEqual(
      results.map(({ route }) => route!.leftovers.map(({ kind, place }) => ({ kind, place }))),
      places.map((place) => [{ kind: 'messages', place }]),
    )
    for (const { route } of results) isAbout(route!.leftovers[0]!.longest, [501, 1500])
  })

  it('counts the messages of a timer that nobody stopped', async () => {
    const { route } = await visit('never stops asking')
    const [leftover] = route!.leftovers
    isAbout(leftover!.times, [8, 18])
    assert.equal(leftover!.isFromBefore, false)
    isAbout(leftover!.longest, [1200, 2000])
  })

  it('has the time of what had not ended when the app stopped', async () => {
    const { route } = await visit('never answered')
    const [leftover] = route!.leftovers
    assert.equal(leftover!.isOpen, true)
    isAbout(leftover!.longest, [1200, 2100])
  })

  assert.ok(names.length >= 7)
  for (const name of names) {
    it(`accuses nobody when it is ${name}`, async () => {
      const { report, route, code } = await visit(name, [/connection/.test(name) ? '2' : '1'])
      assert.deepEqual(route?.leftovers ?? [], [])
      assert.ok(report.requests >= 1)
      // Without anybody who left there is nothing to say.
      assert.equal(code, route ? 0 : 2)
      assert.equal(Boolean(route), !/complete response/.test(name))
    })
  }

  it('puts the clients of a route together', async () => {
    const { route } = await visit('fetch', ['5'])
    assert.equal(route!.clients, 5)
    assert.deepEqual(
      route!.leftovers.map(({ clients, times }) => ({ clients, times })),
      [{ clients: 5, times: 5 }],
    )
  })

  it('closes the connections with --leave', async () => {
    const { route, code } = await visit('fetch', ['1', 'never'], ['--leave', '200ms'])
    isAbout(route!.waited, [190, 600])
    assert.equal(route!.leftovers.length, 1)
    assert.equal(code, 1)
  })

  it('leaves alone who is faster than --leave', async () => {
    const { report, stderr, code } = await visit('fetch', ['1', 'never'], ['--leave', '1.6s'])
    assert.deepEqual(report.routes, [])
    assert.match(stderr, /all the responses were complete in less than 1\.6s/)
    assert.equal(code, 2)
  })

  it('accepts what goes on for less than --grace, and what is in --allow', async () => {
    const all = [
      ['--grace', '3s'],
      ['--allow', '127.0.0.1'],
      ['--allow', 'other', '--allow', 'cases.mjs'],
    ].map((options) => visit('fetch', [], options))
    for (const { route, code } of await Promise.all(all)) {
      assert.deepEqual(route!.leftovers, [])
      assert.equal(code, 0)
    }
    assert.equal((await visit('fetch', [], ['--allow', 'other'])).code, 1)
  })

  it('never writes what could be private', async () => {
    const { report } = await visit('fetch')
    assert.doesNotMatch(JSON.stringify(report), /secret|key=/)
    assert.equal(report.routes[0]!.path, '/')
  })

  it('prints a report for people, as in the README', async () => {
    const [chat, fixed] = await Promise.all(
      ['chat', 'fixed'].map((name) => stillcooking([], [`examples/${name}.js`])),
    )
    assert.match(
      chat!.stderr,
      /Went on after the client left\n {2}POST \/chat {2}the client left after \d\.\d s\n {4}POST localhost:\d+\/v1\/chat\/completions {2}went on for [345]\.\d s more, and \d\.\d kB more came\n {6}asked at examples\/chat\.js:9/,
    )
    assert.match(chat!.stdout, /The model made 100 tokens/)
    assert.equal(chat!.code, 1)
    assert.match(fixed!.stderr, /Stopped when the client left\n {2}POST \/chat/)
    assert.match(fixed!.stdout, /The model made \d\d? tokens/)
    assert.equal(fixed!.code, 0)
  })

  it('keeps the exit code of the command', async () => {
    const { code, stderr } = await stillcooking([], ['-e', 'process.exit(7)'])
    assert.equal(code, 7)
    assert.match(stderr, /the app got no HTTP request/)
    assert.equal((await stillcooking([], ['-e', '0'])).code, 2)
  })

  it('shows the processes that it could not watch', async () => {
    const program = `require('child_process').spawnSync(process.execPath, ['-e', '0'], { env: {} })`
    const { report, code } = await reportOf(['-e', program])
    assert.equal(report.unwatched.length, 1)
    assert.equal(code, 2)
  })

  it('explains what is wrong with the options', async () => {
    const cli = `${root}/src/cli.ts`
    const runs = await Promise.all([
      execute([cli]),
      execute([cli, '--leave', 'soon', '--', 'node']),
      execute([cli, '--what', '--', 'node']),
      execute([cli, '--', 'no-such-command-here']),
    ])
    assert.deepEqual(
      runs.map(({ code }) => code),
      [2, 2, 2, 127],
    )
    assert.match(runs[1]!.stderr, /--leave needs a time such as 800ms or 2s, and got "soon"/)
  })
})
