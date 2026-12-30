// The desks. Each builder has one permanent copy of the repository with its packages already
// installed, outside the owner's own folder. Between jobs a desk is wiped back to the latest version.

import { exec as execShell, execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { createGitHub, githubRepo } from './github.mjs'
import { mapOf } from './map.mjs'

const run = promisify(execFile)
const shell = promisify(execShell)
const BIG = 64 * 1024 * 1024
const exists = (file) => access(file).then(() => true, () => false)

export const slug = (title) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'work'

/** Which of these files only the owner may approve changes to. An entry ending in / is a whole folder. */
export const touched = (files, list) => files.filter((f) => list.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)))

/** What tools leave behind that nobody wants in a commit, for projects that don't ignore it themselves. */
const LITTER = ['__pycache__/', '.pytest_cache/', '.DS_Store', 'Thumbs.db']
/** What package managers write down about the packages they put in place. */
const INSTALLED = ['node_modules/.package-lock.json', 'node_modules/.modules.yaml', 'node_modules/.yarn-state.yml', 'node_modules/.yarn-integrity', '.venv/pyvenv.cfg']

export function createWorkspace({ root, home, base, install: installs = [], checks = [], map = [] }) {
  const store = path.join(home, 'repo.git')
  // Installed packages stay on a desk between jobs and never end up in a commit, also when the project forgot to ignore them.
  const kept = [...new Set(installs.flatMap((i) => i.keep.map((k) => (k === 'node_modules' ? k : `/${path.posix.join(i.in, k)}`))))]
  const git = async (cwd, ...args) => (await run('git', args, { cwd, maxBuffer: BIG, windowsHide: true })).stdout.trim()

  // Desks share one store, and git refuses two changes to it at the same moment.
  let turn = Promise.resolve()
  const inTurn = (job) => {
    const mine = turn.then(job)
    turn = mine.catch(() => {})
    return mine
  }

  let opened = null
  /** Makes the office's own copy of the repository. It never writes to the owner's. */
  const open = () =>
    (opened ??= (async () => {
      await mkdir(home, { recursive: true })
      const remote = await git(root, 'remote', 'get-url', 'origin')
      if (!(await exists(path.join(store, 'HEAD')))) await git(home, 'clone', '--quiet', '--bare', '--no-hardlinks', root, store)
      await git(store, 'remote', 'set-url', 'origin', remote)
      await git(store, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
      // Folders on Windows can get long, and file names can be in any language.
      for (const [key, value] of [['core.longpaths', 'true'], ['core.quotepath', 'false']]) await git(store, 'config', key, value)
      await mkdir(path.join(store, 'info'), { recursive: true })
      await writeFile(path.join(store, 'info', 'exclude'), `${[...kept, ...LITTER].join('\n')}\n`)
      // Without a name git refuses to commit, and finished work would be stuck on the desk.
      for (const [key, value] of [['user.name', 'Agent office'], ['user.email', 'agent-office@localhost']]) {
        await git(store, 'config', '--get', key).catch(() => git(store, 'config', key, value))
      }
      await git(store, 'worktree', 'prune')
      await latest()
    })().catch((error) => {
      opened = null
      throw error
    }))

  async function latest() {
    await git(store, 'fetch', '--quiet', 'origin', base).catch(async (error) => {
      // Offline: work from what is here, if anything is.
      if (!(await git(store, 'rev-parse', '--verify', `origin/${base}`).catch(() => null))) throw error
    })
    return git(store, 'rev-parse', `origin/${base}`)
  }

  const folder = (name) => path.join(home, 'desks', name)

  async function desk(name) {
    const cwd = folder(name)
    if (!(await exists(path.join(cwd, '.git')))) await git(store, 'worktree', 'add', '--force', '--detach', cwd, `origin/${base}`)
    return cwd
  }

  /** Work left on a desk by a crash is kept on its own branch before the desk is used again. */
  async function keepLeftovers(cwd) {
    const branch = await git(cwd, 'branch', '--show-current')
    if (branch.startsWith('office/') && (await git(cwd, 'status', '--porcelain'))) {
      await git(cwd, 'add', '-A')
      await git(cwd, 'commit', '--no-verify', '-m', 'Unfinished work')
    }
  }

  async function clear(cwd, ...checkout) {
    await keepLeftovers(cwd)
    await git(cwd, 'checkout', '--quiet', '--force', ...checkout)
    await git(cwd, 'clean', '-fdxq', ...kept.flatMap((k) => ['-e', k]))
    if (await exists(path.join(cwd, '.gitmodules'))) await git(cwd, 'submodule', 'update', '--init', '--recursive', '--quiet')
  }

  /** Changes whenever the wanted packages or the installed ones do. */
  async function packageKey(cwd) {
    const hash = createHash('sha256')
    hash.update(JSON.stringify(installs))
    for (const { in: dir, files } of installs) {
      for (const file of [...files, ...INSTALLED]) hash.update(await readFile(path.join(cwd, dir, file)).catch(() => 'none'))
    }
    return hash.digest('hex')
  }

  /** Installs only when the package list changed since this desk was last ready. */
  async function install(cwd) {
    if (!installs.length) return false
    const stamp = `${cwd}.packages`
    if ((await readFile(stamp, 'utf8').catch(() => '')) === (await packageKey(cwd))) return false
    for (const { in: dir, run } of installs) await shell(run, { cwd: path.join(cwd, dir), maxBuffer: BIG, windowsHide: true })
    await writeFile(stamp, await packageKey(cwd))
    return true
  }

  /** Null when the project isn't on GitHub. */
  async function github() {
    const repo = githubRepo(await git(store, 'remote', 'get-url', 'origin'))
    return repo && { ...createGitHub({ cwd: store, repo }), url: repo.url }
  }

  const runChecks = (cwd, due, signal) => Promise.all(due.map(async (c) => {
    const from = Date.now()
    const result = await shell(c.run, { cwd: path.join(cwd, c.in), env: { ...process.env, CI: '1', FORCE_COLOR: '0' }, maxBuffer: BIG, timeout: 10 * 60_000, signal, windowsHide: true })
      .then(() => ({ ok: true }), (error) => ({ ok: false, output: `${error.stdout ?? ''}\n${error.stderr ?? ''}`.trim().slice(-5000) || error.message }))
    return { name: c.name, ms: Date.now() - from, ...result }
  }))

  return {
    open,

    /** Gets a desk ready before anyone needs it. */
    async warm(name) {
      await open()
      const cwd = await inTurn(async () => {
        const at = await desk(name)
        await clear(at, '--detach', `origin/${base}`)
        return at
      })
      return install(cwd)
    },

    /** Puts a job on a desk: its own branch from the latest version, or the branch it already had. */
    async prepare(job, name) {
      await open()
      const place = await inTurn(async () => {
        const cwd = await desk(name)
        if (job.place) {
          await latest()
          await clear(cwd, job.place.branch)
          return { ...job.place, cwd }
        }
        const start = await latest()
        const branch = `office/${job.id}-${slug(job.title)}-${Date.now().toString(36)}`
        await clear(cwd, '-B', branch, start)
        return { cwd, branch, start }
      })
      await install(place.cwd)
      return place
    },

    /** A copy to read from, for people who don't change files. */
    async readingRoom() {
      await open()
      return inTurn(async () => {
        const cwd = await desk('reading')
        const now = await latest()
        if ((await git(cwd, 'rev-parse', 'HEAD')) !== now) await git(cwd, 'checkout', '--quiet', '--force', '--detach', now)
        return cwd
      })
    },

    /** Commits what is on the desk and says what changed. Returns null when nothing did. */
    async finish(job, unfinished = false) {
      const { cwd } = job.place
      if (await git(cwd, 'status', '--porcelain')) {
        await git(cwd, 'add', '-A')
        await git(cwd, 'commit', '--no-verify', '-m', unfinished ? 'Unfinished work' : job.title, '-m', `Made by ${job.by} in the agent office.`)
      }
      // Only this job's own changes, also after the latest version was merged into its branch.
      const range = `origin/${base}...HEAD`
      const files = (await git(cwd, 'diff', '--name-only', range)).split('\n').filter(Boolean)
      if (!files.length) return null
      const [stat, diff, head] = await Promise.all([git(cwd, 'diff', '--stat', range), git(cwd, 'diff', range), git(cwd, 'rev-parse', 'HEAD')])
      return { head, stat, files, diff: diff.length > 60_000 ? `${diff.slice(0, 60_000)}\n… the rest is on the branch` : diff }
    },

    /** What changed on a job's branch after an earlier commit. */
    since: async (job, commit) => (await git(job.place.cwd, 'diff', `${commit}..HEAD`)).slice(0, 60_000),

    /** Runs every check that fits the changed files, all at the same time. */
    check: (job, signal) => runChecks(job.place.cwd, checks.filter((c) => job.change.files.some((f) => c.for.some((p) => f.startsWith(p)))), signal),

    /** Runs every check on the latest version, so setup can tell whether they work at all. */
    checkAll: (name) => runChecks(folder(name), checks),

    /** Sends the branch to GitHub and opens a pull request. Merging is a separate step that only the owner starts. */
    async ship(job) {
      const { branch } = job.place
      await git(store, 'push', '--quiet', 'origin', `refs/heads/${branch}:refs/heads/${branch}`)
      const sha = await git(store, 'rev-parse', `refs/heads/${branch}`)
      if (job.pr?.opened) return { ...job.pr, sha }
      const hub = await github()
      const checked = job.checks?.length ? `Checks passed: ${job.checks.map((c) => c.name.toLowerCase()).join(', ')}.\n\n` : ''
      const review = job.review?.remark ? `${job.review.by} reviewed it: ${job.review.remark}\n\n` : ''
      const body = `${job.summary}\n\n${checked}${review}Made by ${job.by} in the agent office.`
      try {
        if (hub) return { ...(await hub.open({ branch, base, title: job.title, body })), sha }
      } catch (error) {
        console.error('Could not open a pull request:', error.message)
      }
      // The link opens the same page, with one more click.
      return { url: hub && `${hub.url}/compare/${base}...${branch}?expand=1`, opened: false, sha }
    },

    /** Whether this computer's GitHub sign-in can open and merge pull requests. */
    async canMerge() {
      const hub = await github()
      if (!hub) throw new Error('The project is not on GitHub.')
      await hub.ready()
    },

    /** Merges what the owner said yes to: MERGED, or CONFLICT when the main version changed in the same places. */
    async merge(job) {
      return (await github()).merge({ number: job.pr.number, sha: job.pr.sha, title: job.title })
    },

    /** What became of a pull request: OPEN, MERGED or CLOSED. Null when that can't be read. */
    async outcome(job) {
      if (!job.pr?.opened) return null
      return (await github()).state(job.pr.number).catch(() => null)
    },

    /** Leaves the desk clean. The branch stays, so the work can be picked up again. */
    async release(job) {
      if (!job.place) return
      await inTurn(() => clear(job.place.cwd, '--detach', `origin/${base}`))
    },

    async discard(job) {
      if (job.pr?.opened) await (await github()).close(job.pr.number).catch(() => {})
      if (job.place) await inTurn(() => git(store, 'branch', '-D', job.place.branch)).catch(() => {})
      job.place = null
    },

    /** A map of the code: each file and what it offers. Made from the files, so it is never out of date. */
    async describe(cwd) {
      return mapOf((await git(cwd, 'ls-files', '--', ...map)).split('\n').filter(Boolean), (file) => readFile(path.join(cwd, file), 'utf8').catch(() => ''))
    },
  }
}
