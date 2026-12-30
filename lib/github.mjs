// Pull requests: opening, merging and closing them, with the GitHub sign-in that git already has on this computer.
// The key is asked for each time and never written down. Agents don't get it (see childEnv in agents.mjs).

import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

/** The owner and name of a GitHub repository, from either form of remote. */
export function githubRepo(remote) {
  const match = remote.trim().match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/)
  return match ? { owner: match[1], name: match[2], url: `https://github.com/${match[1]}/${match[2]}` } : null
}

/** What git itself would use to push. It never opens a sign-in window. */
function readKey(cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['credential', 'fill'], { cwd, windowsHide: true, timeout: 30_000, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' } })
    let text = ''
    child.stdout.on('data', (data) => (text += data))
    child.on('error', reject)
    child.on('close', () => {
      const key = text.match(/^password=(.+)$/m)?.[1].trim()
      if (key) resolve(key)
      else reject(new Error('Git has no saved GitHub sign-in on this computer.'))
    })
    child.stdin.on('error', () => {}).end('protocol=https\nhost=github.com\n\n')
  })
}

const BROKEN = ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure']

export function createGitHub({ cwd, repo, key = () => readKey(cwd), request = fetch, wait = sleep }) {
  const here = `/repos/${repo.owner}/${repo.name}`

  async function call(method, path, body) {
    const response = await request(`https://api.github.com${path}`, {
      method,
      headers: { Authorization: `Bearer ${await key()}`, Accept: 'application/vnd.github+json', 'User-Agent': 'agent-office', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    const answer = await response.json().catch(() => ({}))
    if (response.ok) return answer
    const why = [answer.message, ...(answer.errors ?? []).map((e) => e.message)].filter(Boolean).join(' ')
    throw Object.assign(new Error(`GitHub said no: ${why || response.status}`), { status: response.status })
  }

  const stateOf = (pr) => (pr.merged_at ? 'MERGED' : pr.state.toUpperCase())
  const read = (number) => call('GET', `${here}/pulls/${number}`)

  /** One commit for each piece of work, unless the project doesn't allow that. */
  async function mergeWay() {
    const { allow_squash_merge: squash, allow_merge_commit: merge } = await call('GET', here)
    return squash !== false ? 'squash' : merge !== false ? 'merge' : 'rebase'
  }

  return {
    /** Throws when this sign-in can't open and merge pull requests here. */
    async ready() {
      const { permissions } = await call('GET', here)
      if (!permissions?.push) throw new Error('This GitHub account may not change the project.')
    },

    /** Opens a pull request, or finds the one this branch already has. */
    async open({ branch, base, title, body }) {
      const [known] = await call('GET', `${here}/pulls?state=all&head=${encodeURIComponent(`${repo.owner}:${branch}`)}`)
      const pr = known ?? (await call('POST', `${here}/pulls`, { title, body, base, head: branch }))
      return { number: pr.number, url: pr.html_url, opened: true }
    },

    state: async (number) => stateOf(await read(number)),
    close: (number) => call('PATCH', `${here}/pulls/${number}`, { state: 'closed' }),

    /**
     * Merges exactly the version the owner said yes to, once GitHub's own checks have passed.
     * Gives MERGED, or CONFLICT when the main version changed in the same places.
     */
    async merge({ number, sha, title }) {
      let way = null
      for (let tries = 0; tries < 90; tries++) {
        if (tries) await wait(10_000)
        const pr = await read(number)
        if (stateOf(pr) === 'MERGED') return 'MERGED'
        if (pr.state === 'closed') throw new Error('The pull request was closed on GitHub.')
        if (pr.head.sha !== sha) throw new Error('The pull request on GitHub is not the version you looked at. Someone changed it there.')
        if (pr.mergeable === false) return 'CONFLICT'
        const [{ check_runs: own }, { statuses = [] }] = await Promise.all([call('GET', `${here}/commits/${sha}/check-runs?per_page=100`), call('GET', `${here}/commits/${sha}/status?per_page=100`)])
        // Some services still report in GitHub's older way.
        const runs = [...own, ...statuses.map((s) => ({ name: s.context, status: s.state === 'pending' ? 'in_progress' : 'completed', conclusion: ['failure', 'error'].includes(s.state) ? 'failure' : 'success' }))]
        const failed = runs.filter((r) => BROKEN.includes(r.conclusion))
        if (failed.length) throw new Error(`Not merged: these checks failed on GitHub: ${failed.map((r) => r.name).join(', ')}. Send it back to have it fixed.`)
        // Checks take a moment to appear after a pull request opens, so none at all isn't a pass yet.
        const settled = runs.length ? runs.every((r) => r.status === 'completed') : Date.now() - Date.parse(pr.created_at) > 60_000
        if (!settled || pr.mergeable === null) continue
        try {
          way ??= await mergeWay()
          await call('PUT', `${here}/pulls/${number}/merge`, { merge_method: way, sha, ...(way !== 'rebase' && { commit_title: `${title} (#${number})` }) })
          return 'MERGED'
        } catch (error) {
          // The main version moved in this moment. Look again.
          if (![405, 409].includes(error.status) || tries > 5) throw error
        }
      }
      throw new Error("Not merged: GitHub's checks took too long. Try again in a while.")
    },
  }
}
