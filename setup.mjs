// Installs the office for a project, or updates it. Work and settings are kept. SETUP.md explains the steps.
//
//   node setup.mjs draft <project>     writes a first version of .office/ in the project
//   node setup.mjs test <project>      tries the settings: installs the packages and runs every check once
//   node setup.mjs <project>           installs or updates the office for this project, and opens it
//   node setup.mjs                     updates every office on this computer
//
// --no-open leaves the office closed. --replace installs over an office that has improvements of its own, and drops them.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { ask } from './app/single.mjs'
import { FOLDER, readBrief, readConfig, UNFINISHED } from './lib/config.mjs'
import { detect, draft } from './lib/detect.mjs'
import { githubRepo } from './lib/github.mjs'
import { CUSTOM, homeOf, installed, madeElsewhere } from './lib/home.mjs'
import { createWorkspace } from './lib/workspace.mjs'

const from = path.dirname(fileURLToPath(import.meta.url))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const attempt = (run) => {
  try {
    return run()
  } catch {
    return null
  }
}

/** The project around a folder: where it is and what it is called on GitHub. */
function projectAt(folder) {
  const at = path.resolve(folder)
  if (!existsSync(at)) throw new Error(`There is no folder ${at}`)
  if (attempt(() => git(at, '--version')) === null) throw new Error('Git is not installed. Get it from https://git-scm.com and try again.')
  const top = attempt(() => git(at, 'rev-parse', '--show-toplevel'))
  if (!top) throw new Error(`${at} is not a git repository. The office works on projects that are on GitHub.`)
  // As it is written, or as git reads it when the owner uses short forms.
  const remotes = [['config', '--get', 'remote.origin.url'], ['remote', 'get-url', 'origin']]
  const repo = remotes.map((args) => githubRepo(attempt(() => git(top, ...args)) ?? '')).find(Boolean)
  if (!repo) throw new Error(`${top} has no "origin" on github.com. Put the project on GitHub first.`)
  if (path.relative(from, top) === '') throw new Error('That is the office itself. Give the folder of the project it should work on.')
  return { root: path.resolve(top), repo, home: homeOf(repo) }
}

/** The branch GitHub calls the main one. */
function mainBranch(root) {
  const answer = attempt(() => git(root, 'ls-remote', '--symref', 'origin', 'HEAD'))
  if (answer === null) throw new Error('Git could not reach the project on GitHub. In a terminal in the project folder, run "git fetch" and sign in when it asks.')
  const branch = answer.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m)?.[1]
  if (!branch) throw new Error('The project on GitHub is still empty. Push a first commit, then try again.')
  return branch
}

async function writeDraft(folder) {
  const { root, repo } = projectAt(folder)
  const to = path.join(root, FOLDER)
  if (existsSync(path.join(to, 'config.json'))) throw new Error(`${to} is already there. Change it by hand, or delete it to start over.`)
  const found = await detect(root)
  const config = draft({ project: repo.name, base: mainBranch(root), found })
  await mkdir(to, { recursive: true })
  await writeFile(path.join(to, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)
  if (!existsSync(path.join(to, 'brief.md'))) await writeFile(path.join(to, 'brief.md'), `${UNFINISHED}\n\n${await readFile(path.join(from, 'lib', 'brief-template.md'), 'utf8')}`)
  console.log(`Found: ${found.kinds.join(', ') || 'no kind of project I know, so nothing to install or check is filled in'}.`)
  console.log(`Wrote a draft to ${to}\n\nFinish config.json and brief.md there. SETUP.md explains every setting. Then run:\n  node setup.mjs test "${root}"`)
}

/** A project's settings, checked, with the branch the office works from. */
async function settings(root) {
  const read = (name) => readFile(path.join(root, FOLDER, name), 'utf8').catch(() => {
    throw new Error(`There is no ${FOLDER}/${name} in ${root}\n\nMake a first version with:\n  node setup.mjs draft "${root}"\n\nOr open Claude Code in that folder and ask it to read ${path.join(from, 'SETUP.md')} and set up the office.`)
  })
  const [json, brief] = [await read('config.json'), await read('brief.md')]
  const config = readConfig(json)
  readBrief(brief)
  return { config, json, brief, base: config.base ?? mainBranch(root) }
}

async function refuseIfOpen(home, title) {
  if (await ask(home, 'hello')) throw new Error(`${title} is open. Close its window first, then run this again.`)
}

async function tryOut(folder) {
  const { root, home } = projectAt(folder)
  const { config, base } = await settings(root)
  await refuseIfOpen(home, config.name)
  const space = createWorkspace({ root, home, ...config, base })
  console.log(`The settings are fine. Making a desk from ${base} and installing packages. This can take a few minutes.`)
  await space.warm('ravi') // a builder's own desk, so none of this is wasted
  const results = await space.checkAll('ravi')
  for (const { name, ok, ms, output } of results) console.log(ok ? `PASS  ${name} (${Math.round(ms / 1000)} s)` : `FAIL  ${name}\n${output.split('\n').map((l) => `      ${l}`).join('\n')}`)
  if (!results.length) console.log('There are no checks, so only a colleague\'s review stands between a change and you.')
  const lines = (await space.describe(path.join(home, 'desks', 'ravi'))).split('\n').filter(Boolean)
  console.log(`The agents' map of the code covers ${lines.length} folder${lines.length === 1 ? '' : 's'}.`)
  if (results.some((r) => !r.ok)) throw new Error('A check that fails now would fail for every change. Fix the project or the check first.')
  console.log(`\nAll good. Install the office with:\n  node setup.mjs "${root}"`)
}

function step(to, text, command) {
  console.log(text)
  if (spawnSync(command, { cwd: to, shell: true, stdio: 'inherit' }).status !== 0) throw new Error('Setup did not finish. The message above says why.')
}

async function install({ root, home, config, json, brief, base }) {
  await refuseIfOpen(home, config.name)
  const offices = await installed()
  const before = offices.find((o) => path.relative(o.home, home) === '')?.place
  if (madeElsewhere(before, from) && !process.argv.includes('--replace')) {
    throw new Error(`${config.name} has improvements of its own, made in ${before.source}\nInstall it from there:\n  node "${path.join(before.source, 'setup.mjs')}" "${root}"\n\nTo drop them and use the plain office, add --replace.`)
  }
  // Two offices with one name would share one desktop icon.
  const twin = offices.find((o) => path.relative(o.home, home) !== '' && fileName(o.title).toLowerCase() === fileName(config.name).toLowerCase())
  if (twin) throw new Error(`Another office on this computer is already called ${config.name}. Give this one another "name" in ${FOLDER}/config.json.`)
  const custom = existsSync(path.join(from, CUSTOM))
  const to = path.join(home, 'app')
  await mkdir(path.join(to, 'project'), { recursive: true })
  for (const part of ['app', 'lib', 'public']) {
    await rm(path.join(to, part), { recursive: true, force: true })
    await cp(path.join(from, part), path.join(to, part), { recursive: true })
  }
  for (const file of ['package.json', 'package-lock.json']) await cp(path.join(from, file), path.join(to, file))
  await writeFile(path.join(to, 'project', 'config.json'), json)
  await writeFile(path.join(to, 'project', 'brief.md'), brief)
  await writeFile(path.join(to, 'place.json'), JSON.stringify({ root, home, base, source: from, custom }))

  const [wanted, present] = await Promise.all(['package-lock.json', 'node_modules/.installed'].map((f) => readFile(path.join(to, f), 'utf8').catch(() => '')))
  if (wanted !== present) {
    step(to, 'Setting up the office. This can take a few minutes the first time.', 'npm ci --no-audit --no-fund')
    await writeFile(path.join(to, 'node_modules', '.installed'), wanted)
  }
  const start = path.join(to, 'app', 'start.mjs')
  if (process.platform === 'win32') makeIcon({ home, to, start, title: config.name })
  else console.log(`${config.name} is ready. Open it any time with:\n  node "${start}"`)
  return start
}

/** A name that Windows accepts for a file. */
const fileName = (title) => title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim() || 'Agent office'

/**
 * The desktop icon. It is made in the temp folder and then moved, because Windows' own shortcut maker
 * can't write to a desktop whose name has letters outside the PC's old code page, such as Korean ones.
 */
function makeIcon({ home, to, start, title }) {
  const script = `
    $ErrorActionPreference = 'Stop'
    $made = Join-Path $env:TEMP 'agent-office.lnk'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($made)
    $link.TargetPath = $env:ICON_NODE
    $link.Arguments = '"' + $env:ICON_APP + '" --from-icon'
    $link.WorkingDirectory = $env:ICON_HOME
    $link.IconLocation = $env:ICON_FILE
    $link.WindowStyle = 7
    $link.Description = 'Agent office'
    $link.Save()
    Move-Item -LiteralPath $made -Destination (Join-Path ([Environment]::GetFolderPath('Desktop')) ($env:ICON_NAME + '.lnk')) -Force`
  const { status } = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ICON_NODE: process.execPath, ICON_APP: start, ICON_HOME: home, ICON_FILE: path.join(to, 'app', 'icon.ico'), ICON_NAME: fileName(title) },
  })
  console.log(status === 0 ? `${title} is on your desktop.` : `The desktop icon could not be made. You can still open the office with:\n  node "${start}"`)
}

async function updateAll() {
  const all = (await installed()).filter((o) => o.ours)
  // A copy changed for one project only updates what was installed from it.
  const own = existsSync(path.join(from, CUSTOM))
  const ours = all.filter((o) => (own ? o.place.source && path.relative(o.place.source, from) === '' : !madeElsewhere(o.place, from)))
  for (const { title, place } of all.filter((o) => !ours.includes(o))) console.log(`\nLeft alone: ${title}. It is updated from ${place.source ?? 'the plain office'}`)
  let failed = false
  for (const { home, place, title } of ours) {
    console.log(`\n${title}`)
    try {
      // The project may have moved or be on another disk. Then the settings from last time still hold.
      const own = path.join(home, 'app', 'project')
      const moved = !existsSync(path.join(place.root, FOLDER, 'config.json'))
      if (moved) console.log(`${place.root} has no ${FOLDER} folder now, so the settings stay as they were.`)
      const [json, brief] = moved ? await Promise.all(['config.json', 'brief.md'].map((f) => readFile(path.join(own, f), 'utf8'))) : []
      const now = moved ? { json, brief, config: readConfig(json), base: place.base } : await settings(place.root)
      await install({ ...place, ...now })
    } catch (error) {
      failed = true
      console.error(error.message)
    }
  }
  if (failed) process.exitCode = 1
  return all.length
}

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const open = !process.argv.includes('--no-open')

try {
  if (words[0] === 'draft') await writeDraft(words[1] ?? '.')
  else if (words[0] === 'test') await tryOut(words[1] ?? '.')
  else {
    let folder = words[0]
    if (!folder && !(await updateAll()) && process.stdin.isTTY) {
      const line = createInterface({ input: process.stdin, output: process.stdout })
      folder = (await line.question('Which project is the office for? Drag its folder here and press Enter: ')).trim().replace(/^"|"$/g, '')
      line.close()
    } else if (!folder && process.exitCode === undefined) console.log('\nDone. Give the folder of a project to install an office for it: node setup.mjs <folder>')
    if (folder) {
      const project = projectAt(folder)
      const start = await install({ ...project, ...(await settings(project.root)) })
      if (open) {
        console.log('Opening the office.')
        process.exitCode = spawnSync(process.execPath, [start], { stdio: 'inherit' }).status ?? 1
      }
    }
  }
} catch (error) {
  console.error(`\n${error.message}`)
  process.exitCode = 1
}
