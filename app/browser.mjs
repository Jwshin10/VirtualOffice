// The window. It is Edge or Chrome, already on the computer and trusted by Windows, showing only the office.
// The two talk over private pipes. Nothing listens on the network, and there is no localhost.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

/** `.invalid` can never be a real site. Every request to it is answered here, and every other request is refused. */
export const ORIGIN = 'https://agent-office.invalid'

const { env, platform } = process
const PLACES = {
  win32: [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean).flatMap((dir) => [path.join(dir, 'Microsoft/Edge/Application/msedge.exe'), path.join(dir, 'Google/Chrome/Application/chrome.exe')]),
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/microsoft-edge', '/usr/bin/chromium'],
}

export function findBrowser() {
  const found = [env.OFFICE_BROWSER, ...(PLACES[platform] ?? [])].find((file) => file && existsSync(file))
  if (!found) throw new Error('The office needs Microsoft Edge or Google Chrome for its window. Install one of them and try again.')
  return found
}

/** Speaks the browser's own control language over two pipes: one message, then a zero byte. */
export function createPipe(input, output, { onEvent, onClose }) {
  const waiting = new Map()
  let nextId = 1
  let rest = Buffer.alloc(0)
  let open = true

  function closed() {
    if (!open) return
    open = false
    for (const { reject } of waiting.values()) reject(new Error('The window closed.'))
    waiting.clear()
    onClose()
  }

  output.on('data', (chunk) => {
    // Cut before decoding: a chunk can end in the middle of a letter.
    rest = Buffer.concat([rest, chunk])
    for (let end = rest.indexOf(0); end >= 0; end = rest.indexOf(0)) {
      const message = JSON.parse(rest.subarray(0, end).toString('utf8'))
      rest = rest.subarray(end + 1)
      const asked = waiting.get(message.id)
      if (!asked) {
        if (message.method) onEvent(message)
        continue
      }
      waiting.delete(message.id)
      if (message.error) asked.reject(new Error(message.error.message))
      else asked.resolve(message.result)
    }
  })
  for (const stream of [input, output]) stream.on('error', closed).on('close', closed)

  return function send(method, params = {}, sessionId) {
    if (!open) return Promise.reject(new Error('The window closed.'))
    const id = nextId++
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`)
    })
  }
}

/**
 * Opens the window. `files(pathname)` gives { type, body } or null, and `onMessage` hears what the page sends
 * with `officeSend`. When the owner closes the window and the page wants to ask first, the window stays and
 * `onLeave` hears it. The page's side of this is public/bridge.js.
 */
export async function openWindow({ profile, files, onMessage, onLeave, onClose }) {
  const child = spawn(findBrowser(), [
    `--app=${ORIGIN}/`, `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--window-size=1440,900',
    '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-extensions', '--disable-sync', '--hide-crash-restore-bubble',
    ...(env.OFFICE_BROWSER_FLAGS?.split(' ') ?? []),
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })

  let session = null
  let target = null
  let gone = false
  const finish = () => {
    if (gone) return
    gone = true
    onClose()
  }

  const send = createPipe(child.stdio[3], child.stdio[4], {
    onClose: finish,
    onEvent({ method, params, sessionId }) {
      if (method === 'Target.targetDestroyed' && params.targetId === target) finish()
      if (sessionId !== session) return
      if (method === 'Runtime.bindingCalled' && params.name === 'officeSend') onMessage(JSON.parse(params.payload))
      // The browser's own "Leave?" box is answered with no at once. The page asks in its own words.
      if (method === 'Page.javascriptDialogOpening' && params.type === 'beforeunload') page('Page.handleJavaScriptDialog', { accept: false }).then(onLeave, () => {})
      if (method === 'Fetch.requestPaused') answer(params).catch(() => {}) // the page was reloaded or closed meanwhile
    },
  })
  const page = (method, params) => send(method, params, session)

  async function answer({ requestId, request }) {
    const url = new URL(request.url)
    if (url.origin !== ORIGIN) return page('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
    const file = await files(decodeURIComponent(url.pathname))
    await page('Fetch.fulfillRequest', {
      requestId,
      responseCode: file ? 200 : 404,
      responseHeaders: [{ name: 'Content-Type', value: file?.type ?? 'text/plain' }, { name: 'Cache-Control', value: 'no-store' }],
      body: Buffer.from(file?.body ?? 'Not found').toString('base64'),
    })
  }

  await new Promise((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', (error) => reject(new Error(`The window could not open: ${error.message}`)))
  })
  await send('Target.setDiscoverTargets', { discover: true })
  for (let tries = 0; !target; tries++) {
    if (tries > 100) {
      child.kill()
      throw new Error('The window did not open in time.')
    }
    const { targetInfos } = await send('Target.getTargets')
    target = targetInfos.find((t) => t.type === 'page')?.targetId ?? null
    if (!target) await new Promise((r) => setTimeout(r, 100))
  }
  session = (await send('Target.attachToTarget', { targetId: target, flatten: true })).sessionId
  await Promise.all([
    page('Fetch.enable', { patterns: [{ urlPattern: '*' }] }),
    page('Runtime.enable'),
    page('Page.enable'),
    page('Runtime.addBinding', { name: 'officeSend' }),
    send('Browser.grantPermissions', { origin: ORIGIN, permissions: ['notifications'] }).catch(() => {}),
  ])
  await page('Page.navigate', { url: `${ORIGIN}/` })

  return {
    /** Calls one of bridge.js's functions in the page. It counts as a click, because a browser lets only a page that was clicked ask before it closes. */
    call: (name, ...args) => page('Runtime.evaluate', { expression: `window.${name}?.(${args.map((a) => JSON.stringify(a ?? null)).join(',')})`, userGesture: true }).catch(() => {}),
    async show() {
      const { windowId, bounds } = await send('Browser.getWindowForTarget', { targetId: target })
      if (bounds.windowState === 'minimized') await send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
      await page('Page.bringToFront')
    },
    close: () => send('Browser.close').catch(() => {}),
  }
}
