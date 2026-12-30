import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { createPipe } from '../app/browser.mjs'
import { ask, claim } from '../app/single.mjs'

const settle = () => new Promise((r) => setTimeout(r, 20))

test('messages from the window survive being cut anywhere, even inside a letter', async () => {
  const output = new PassThrough()
  const events = []
  const send = createPipe(new PassThrough(), output, { onEvent: (e) => events.push(e), onClose() {} })
  const answer = send('Page.navigate')
  const bytes = Buffer.from(`${JSON.stringify({ method: 'said', params: '안녕' })}\0${JSON.stringify({ id: 1, result: { ok: true } })}\0`)
  for (const byte of bytes) output.write(Buffer.from([byte]))
  assert.deepEqual(await answer, { ok: true })
  assert.deepEqual(events, [{ method: 'said', params: '안녕' }])
})

test('when the window closes, waiting calls fail and the office hears it once', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  let closed = 0
  const send = createPipe(input, output, { onEvent() {}, onClose: () => closed++ })
  const waiting = assert.rejects(send('Page.navigate'), /closed/)
  input.destroy()
  output.destroy()
  await waiting
  await settle()
  assert.equal(closed, 1)
  await assert.rejects(send('Page.navigate'), /closed/)
})

test('only one office opens, and a second start asks the first to come forward', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'office-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const words = []
  assert.equal(await ask(home, 'hello'), false)
  const server = await claim(home, (word) => words.push(word))
  t.after(() => server.close())
  assert.ok(server)
  assert.equal(await claim(home, () => {}), null)
  await settle()
  assert.deepEqual(words, ['show'])
})
