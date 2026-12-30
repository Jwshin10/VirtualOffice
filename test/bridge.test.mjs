import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'

const code = await readFile(new URL('../public/bridge.js', import.meta.url), 'utf8')

/** The page's side of the window, with a stand-in for the browser. `x()` is the owner closing the window: true when it stays. */
function page() {
  const heard = {}
  const sent = []
  const window = { officeSend: (text) => sent.push(JSON.parse(text)) }
  vm.runInNewContext(code, { window, navigator: {}, setTimeout, document: { addEventListener() {}, hasFocus: () => true }, addEventListener: (name, run) => (heard[name] = run) })
  const x = () => {
    let stays = false
    heard.beforeunload({ preventDefault: () => (stays = true) })
    if (stays) window.officeLeave()
    return stays
  }
  let asked = 0
  window.office.onLeave(() => asked++)
  window.office.onState(() => {})
  return { window, sent, x, press: heard.keydown, asked: () => asked }
}
const quiet = { jobs: [], chat: [], staff: [] }

test('an office nobody opened closes without a question, and an open one asks each time', () => {
  const { window, sent, x, asked } = page()
  window.officeState(quiet, false)
  assert.equal(x(), false)
  window.office.open()
  assert.deepEqual(sent.at(-1), { opens: true })
  assert.equal(x(), true)
  assert.equal(x(), true)
  assert.equal(asked(), 2)
})

test('after a yes the window closes when everyone is out, or at once when it is closed again', async () => {
  const { window, sent, x } = page()
  window.officeState(quiet, true)
  let out
  const closing = window.office.close(new Promise((resolve) => (out = resolve)))
  assert.equal(x(), false)
  assert.equal(sent.some((m) => m.close), false)
  out()
  await closing
  assert.deepEqual(sent.at(-1), { close: true })
})

test('loading the page again asks nothing', () => {
  const { window, x, press } = page()
  window.officeState(quiet, true)
  press({ key: 'F5' })
  assert.equal(x(), false)
})
