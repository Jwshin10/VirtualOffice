// The desktop app: the office, and one window around it. Started by start.mjs.

import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPlace } from '../lib/home.mjs'
import { openOffice } from '../lib/host.mjs'
import { openWindow } from './browser.mjs'
import { claim } from './single.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const pages = path.join(here, '..', 'public')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' }

const home = (await readPlace()).home
mkdirSync(home, { recursive: true })
let window = null
let host = null
let latest = null
let closing = false
/** The owner has pressed "Open the Office" */
let opened = false

/** What start.mjs waits for: the window is open, or why it isn't. */
const report = (message) => process.connected && process.send(message, () => process.connected && process.disconnect())

async function files(name) {
  const file = name === '/icon.png' ? path.join(here, 'icon.png') : path.join(pages, name === '/' ? 'index.html' : name)
  if (!file.startsWith(pages + path.sep) && name !== '/icon.png') return null
  const body = await readFile(file).catch(() => null)
  return body && { type: TYPES[path.extname(file)] ?? 'application/octet-stream', body }
}

/** Opens a web page in the owner's usual browser. */
function openLink(link) {
  const url = new URL(link)
  if (url.protocol !== 'https:') return
  const [command, ...args] = { win32: ['rundll32', 'url.dll,FileProtocolHandler'], darwin: ['open'] }[process.platform] ?? ['xdg-open']
  spawn(command, [...args, url.href], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

const comeForward = () => window?.show().catch((error) => console.error('The window did not come forward:', error.message))

async function onMessage({ id, act, ready, show, open, opens, close: closes }) {
  if (opens) {
    opened = true
    host?.start()
  }
  if (ready && latest) window?.call('officeState', latest, opened)
  if (show) comeForward()
  if (closes) return close()
  if (open) openLink(open)
  if (!act) return
  let answer = {}
  try {
    if (!host) throw new Error('The office is still opening.')
    await host.office.act(act)
  } catch (error) {
    answer = { error: error.message }
  }
  window?.call('officeAnswer', id, answer)
}

async function close() {
  if (closing) return
  closing = true
  await host?.close()
  await window?.close()
  // A moment for the agents to stop.
  setTimeout(() => process.exit(0), 500)
}

if (!(await claim(home, (word) => word === 'show' && comeForward()))) {
  report({ open: true })
  setTimeout(() => process.exit(0), 200)
} else {
  try {
    window = await openWindow({ profile: path.join(home, 'window'), files, onMessage, onLeave: () => { comeForward(); window?.call('officeLeave') }, onClose: close })
    report({ open: true })
  } catch (error) {
    console.error(error.message)
    report({ problem: error.message })
    setTimeout(() => process.exit(1), 200)
  }
  if (window) {
    try {
      host = await openOffice({
        onState: (state) => {
          latest = state
          window.call('officeState', state, opened)
        },
      })
      latest ??= host.office.state
      window.call('officeState', latest, opened)
    } catch (error) {
      console.error(error)
      window.call('officeProblem', error.message)
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, close)
}
