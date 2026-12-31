// Where each project's office is kept. Setup and the desktop icon use this too, before any package is installed.

import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** In the user's home folder, away from OneDrive and the like, which would try to sync every package. */
export const homes = () => path.resolve(process.env.OFFICE_HOMES ?? path.join(homedir(), '.agent-office'))

/** One folder for each GitHub repository. An owner's name can't hold two dashes in a row, so no two repositories share one. */
export const homeOf = ({ owner, name }) => path.join(homes(), `${owner}--${name}`.toLowerCase())

/** An installed office knows its own folder, its project's folder, and the branch it works from. */
export async function readPlace() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'place.json')
  return JSON.parse(await readFile(file, 'utf8').catch(() => {
    throw new Error('This is the source of the office. Install it for a project first: node setup.mjs <folder of the project>')
  }))
}

/** The file that marks a copy of this repository as changed for one project. It says what was changed and why. */
export const CUSTOM = 'CUSTOM.md'

/** Whether an office has improvements of its own, made in another copy than `from`. Installing from here would undo them. */
export const madeElsewhere = (place, from) => Boolean(place?.custom) && path.relative(place.source, from) !== ''

/** Every office installed on this computer, by any version. */
export async function installed() {
  const names = await readdir(homes()).catch(() => [])
  const read = (file) => readFile(file, 'utf8').then(JSON.parse, () => null)
  const all = await Promise.all(names.map(async (name) => {
    const home = path.join(homes(), name)
    const place = await read(path.join(home, 'app', 'place.json'))
    // The first office, made for one project, kept its settings elsewhere. It is only listed, never touched.
    const config = (await read(path.join(home, 'app', 'project', 'config.json'))) ?? (await read(path.join(home, 'app', 'office.config.json')))
    return config && { home, place, title: config.name, ours: Boolean(place?.home) }
  }))
  return all.filter(Boolean)
}
