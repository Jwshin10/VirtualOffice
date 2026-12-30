// Puts the office together: settings, saved history, desks, Claude and the opening check.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRunner, readAccount, readPlan } from './agents.mjs'
import { checkOffice } from './health.mjs'
import { readConfig } from './config.mjs'
import { readPlace } from './home.mjs'
import { Office } from './office.mjs'
import { createWorkspace, touched } from './workspace.mjs'

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const MINUTE = 60_000

export async function openOffice({ onState }) {
  // Setup put the project's settings here, and where the project is.
  const { root, home, base } = await readPlace()
  const [config, brief] = [readConfig(await readFile(path.join(here, 'project', 'config.json'), 'utf8')), await readFile(path.join(here, 'project', 'brief.md'), 'utf8')]
  config.base = base
  const saveFile = path.join(home, 'office.json')
  await mkdir(path.join(home, 'no-keys'), { recursive: true })

  const saved = await readFile(saveFile, 'utf8').then(JSON.parse, (error) => {
    if (error.code === 'ENOENT') return null
    throw error
  }).catch((error) => {
    // Starting empty would overwrite the owner's history, so stop and say so.
    throw new Error(`The saved office could not be read: ${error.message}\n\nMove this file away to start fresh:\n${saveFile}`)
  })

  let stateTimer = null
  let saveTimer = null
  let saving = Promise.resolve()

  function save() {
    clearTimeout(saveTimer)
    saveTimer = null
    const text = JSON.stringify(office.toSave())
    // Write beside, then swap, so a crash can't leave half a file.
    saving = saving
      .then(() => writeFile(`${saveFile}.new`, text))
      .then(() => rename(`${saveFile}.new`, saveFile))
      .catch((error) => console.error('Could not save the office:', error.message))
    return saving
  }

  let planRead = null
  let planAt = 0
  const place = { root: home, home }
  const workspace = createWorkspace({ root, home, ...config })
  const office = new Office({
    config,
    brief,
    saved,
    workspace,
    run: createRunner({ ...place, config }),
    guarded: (files) => touched(files, config.sensitive),
    publishes: (files) => touched(files, config.publishes).length > 0,
    checkHealth: () => checkOffice({ home, base: config.base, workspace, account: () => readAccount(place) }),
    readPlan: () => {
      // Finished work asks for this often; once every 20 seconds is plenty.
      if (!planRead || Date.now() - planAt > 20_000) {
        planAt = Date.now()
        planRead = readPlan(place)
      }
      return planRead
    },
    onChange: (state) => {
      stateTimer ??= setTimeout(() => {
        stateTimer = null
        onState(state)
      }, 120)
      saveTimer ??= setTimeout(save, 1000)
    },
  })

  let timers = null

  return {
    office,
    /** Work begins when the owner opens the office, not when the app starts. */
    start() {
      if (timers) return
      timers = [
        setInterval(() => office.pump(), 20_000),
        setInterval(() => office.refreshPlan(), 5 * MINUTE),
        setInterval(() => office.readOutcomes(), 3 * MINUTE),
      ]
      office.open().then(() => office.readOutcomes())
    },
    /** Saves first, then stops everyone. Work under way is picked up again next time. */
    async close() {
      timers?.forEach(clearInterval)
      await save()
      clearTimeout(stateTimer)
      office.onChange = () => {}
      for (const stop of office.stops.values()) stop.abort()
      for (const stop of office.stopChecks?.values() ?? []) stop.abort()
    },
  }
}
