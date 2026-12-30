// Only one office may be open at a time. The open one listens on a private pipe, so a second one can ask it to come forward.

import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'

const address = (home) => (process.platform === 'win32' ? `\\\\.\\pipe\\agent-office-${createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0, 16)}` : path.join(home, 'open'))

/** Sends a word to the open office. False when none is open. */
export const ask = (home, word) => new Promise((resolve) => {
  const socket = net.connect(address(home), () => socket.end(word, () => resolve(true)))
  socket.on('error', () => resolve(false))
})

/** Makes this the open office and gives its server, or null when another one is open. */
export async function claim(home, onWord) {
  if (await ask(home, 'show')) return null
  if (process.platform !== 'win32') rmSync(address(home), { force: true })
  return new Promise((resolve) => {
    const server = net.createServer((socket) => socket.on('data', (data) => onWord(String(data))).on('error', () => {}))
    server.on('error', () => resolve(null))
    server.listen(address(home), () => resolve(server))
  })
}
