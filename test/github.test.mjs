import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createGitHub } from '../lib/github.mjs'

const repo = { owner: 'a', name: 'b' }
/** GitHub, answering from a script: `answer(method, path, body)` gives the data, or [status, data]. */
function hub(answer, more = {}) {
  const calls = []
  const request = async (url, { method, body, headers }) => {
    const asked = [method, url.replace('https://api.github.com/repos/a/b', ''), body && JSON.parse(body)]
    calls.push([...asked, headers.Authorization])
    const reply = answer(...asked)
    const [status, data] = Array.isArray(reply) && typeof reply[0] === 'number' ? reply : [200, reply]
    return { ok: status < 400, status, json: async () => data }
  }
  return { calls, github: createGitHub({ repo, key: async () => 'key', request, wait: async () => {}, ...more }) }
}
const pr = (over = {}) => ({ number: 7, state: 'open', merged_at: null, mergeable: true, head: { sha: 's1' }, created_at: '2020-01-01T00:00:00Z', html_url: 'https://github.com/a/b/pull/7', ...over })
const asked = { number: 7, sha: 's1', title: 'Chime' }

test('a pull request is opened once, and found again after that', async () => {
  let made = null
  const { github, calls } = hub((method) => (method === 'POST' ? (made = pr()) : made ? [made] : []))
  const want = { branch: 'office/x', base: 'main', title: 't', body: 'b' }
  assert.deepEqual(await github.open(want), { number: 7, url: 'https://github.com/a/b/pull/7', opened: true })
  assert.deepEqual(await github.open(want), { number: 7, url: 'https://github.com/a/b/pull/7', opened: true })
  assert.equal(calls.filter(([m]) => m === 'POST').length, 1)
})

test('merging waits for the checks, then merges exactly the version the owner saw', async () => {
  const runs = [[], [{ name: 'Lint', status: 'in_progress', conclusion: null }], [{ name: 'Lint', status: 'completed', conclusion: 'success' }]]
  const { github, calls } = hub((method, at) => (method === 'PUT' ? {} : at.includes('check-runs') ? { check_runs: runs.shift() } : pr({ created_at: new Date().toISOString() })))
  assert.equal(await github.merge(asked), 'MERGED')
  assert.equal(runs.length, 0)
  assert.deepEqual(calls.at(-1), ['PUT', '/pulls/7/merge', { merge_method: 'squash', sha: 's1', commit_title: 'Chime (#7)' }, 'Bearer key'])
})

test('nothing is merged when checks fail, the version differs, or it was closed', async () => {
  const cases = [
    [pr(), [{ name: 'Tests', status: 'completed', conclusion: 'failure' }], /Tests/],
    [pr({ head: { sha: 'other' } }), [], /not the version/],
    [pr({ state: 'closed' }), [], /closed/],
  ]
  for (const [pull, check_runs, why] of cases) {
    const { github, calls } = hub((method, at) => (at.includes('check-runs') ? { check_runs } : pull))
    await assert.rejects(github.merge(asked), why)
    assert.ok(!calls.some(([m]) => m === 'PUT'))
  }
  assert.equal(await hub(() => pr({ mergeable: false })).github.merge(asked), 'CONFLICT')
  assert.equal(await hub(() => pr({ state: 'closed', merged_at: 'x' })).github.merge(asked), 'MERGED')
})

test('the sign-in comes from git, and a missing one is said plainly', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'office-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd })
  git('init', '-q')
  git('config', 'credential.helper', '')
  await assert.rejects(hub(() => ({}), { key: undefined, cwd }).github.ready(), /no saved GitHub sign-in/)
  git('config', '--add', 'credential.helper', '!f() { echo username=u; echo password=secret; }; f')
  const { github, calls } = hub(() => ({ permissions: { push: true } }), { key: undefined, cwd })
  await github.ready()
  assert.equal(calls[0][3], 'Bearer secret')
})

test('older status reports count as checks too', async () => {
  const states = ['pending', 'success']
  const { github, calls } = hub((method, at) => (method === 'PUT' ? {} : at.includes('check-runs') ? { check_runs: [] } : at.includes('/status') ? { statuses: [{ context: 'deploy', state: states.shift() }] } : pr()))
  assert.equal(await github.merge(asked), 'MERGED')
  assert.equal(states.length, 0)
  assert.equal(calls.filter(([m]) => m === 'PUT').length, 1)
  const broken = hub((method, at) => (at.includes('check-runs') ? { check_runs: [] } : at.includes('/status') ? { statuses: [{ context: 'deploy', state: 'error' }] } : pr()))
  await assert.rejects(broken.github.merge(asked), /deploy/)
})

test('a merge follows what the project allows', async () => {
  for (const [rules, way] of [[{}, 'squash'], [{ allow_squash_merge: false }, 'merge'], [{ allow_squash_merge: false, allow_merge_commit: false }, 'rebase']]) {
    const { github, calls } = hub((method, at) => (method === 'PUT' ? {} : at.includes('check-runs') ? { check_runs: [] } : at === '' ? rules : pr()))
    assert.equal(await github.merge(asked), 'MERGED')
    assert.equal(calls.at(-1)[2].merge_method, way)
  }
})
