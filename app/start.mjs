// What the desktop icon runs. It starts the office in the background and leaves, so no black window stays behind.

import { spawn } from 'node:child_process'
import { mkdirSync, openSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPlace } from '../lib/home.mjs'
import { ask } from './single.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const home = (await readPlace()).home
mkdirSync(home, { recursive: true })
if (await ask(home, 'show')) process.exit(0) // already open, and now in front
const log = openSync(path.join(home, 'office.log'), 'w')

// Started from inside Claude Code, the office would take over that session's private settings instead of your sign-in.
const env = { ...process.env }
if (env.CLAUDECODE && env.OFFICE_USE_API_KEY !== '1') for (const key of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_)/.test(key)) delete env[key]

const child = spawn(process.execPath, [path.join(here, 'main.mjs')], { cwd: home, env, detached: true, windowsHide: true, stdio: ['ignore', log, log, 'ipc'] })
const problem = await new Promise((resolve) => {
  child.on('message', (m) => resolve(m.problem ?? null))
  child.on('error', (error) => resolve(error.message))
  child.on('exit', () => resolve(`The office stopped while it was opening. ${path.join(home, 'office.log')} says more.`))
  setTimeout(() => resolve('The office is taking long to open.'), 40_000).unref()
})
if (problem) {
  console.error(problem)
  // Long enough to read it when this was started from the desktop icon.
  if (process.argv.includes('--from-icon')) await new Promise((r) => setTimeout(r, 15_000))
  process.exit(1)
}
if (child.connected) child.disconnect()
child.unref()
