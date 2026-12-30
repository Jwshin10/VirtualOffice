import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { childEnv, checkRules, describeTool, finishedWell, onlyOwn, planFrom, plainError, translator } from '../lib/agents.mjs'
import { Inbox } from '../lib/inbox.mjs'
import { githubRepo } from '../lib/github.mjs'
import { createWorkspace, slug, touched } from '../lib/workspace.mjs'

test('an answer that arrives in pieces is counted once', () => {
  const events = []
  const read = translator((e) => events.push(e))
  const usage = { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 5, cache_read_input_tokens: 100 }
  const piece = (content, u) => read({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', usage: u, content } })
  piece([{ type: 'thinking' }], usage)
  piece([{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'C:\\app\\src\\Map.tsx' } }], { ...usage, output_tokens: 40 })
  assert.deepEqual(events.filter((e) => e.type === 'tokens').at(-1).tokens, { input: 10, output: 40, cacheWrite: 5, cacheRead: 100 })
  assert.deepEqual(events.at(-1), { type: 'tool', helper: null, name: 'Read', detail: 'Map.tsx' })
  assert.equal(events.findLast((e) => e.type === 'tokens').context, 115)
})

test('a refused command does not throw away finished work, and real errors still count', () => {
  const refused = { subtype: 'success', is_error: true, terminal_reason: 'completed', api_error_status: null, permission_denials: [{ tool_name: 'Bash', auto_mode_unchecked: 'no_verdict' }] }
  assert.equal(finishedWell(refused), true)
  assert.equal(finishedWell({ subtype: 'success', is_error: false }), true)
  assert.equal(finishedWell({ ...refused, permission_denials: [] }), false)
  assert.equal(finishedWell({ ...refused, terminal_reason: 'api_error' }), false)
  assert.equal(finishedWell({ ...refused, api_error_status: 401 }), false)
  assert.equal(finishedWell({ subtype: 'error_max_turns', is_error: true }), false)
})

test('helpers start, act under their own name, and end', () => {
  const events = []
  const read = translator((e) => events.push(e))
  read({ type: 'assistant', parent_tool_use_id: null, message: { id: 'a', content: [{ type: 'tool_use', id: 'h1', name: 'Agent', input: { subagent_type: 'Explore', description: 'Look' } }] } })
  read({ type: 'assistant', parent_tool_use_id: 'h1', message: { id: 'b', content: [{ type: 'tool_use', id: 't', name: 'Grep', input: { pattern: 'x' } }] } })
  read({ type: 'system', subtype: 'task_notification', tool_use_id: 'h1' })
  assert.deepEqual(events.map((e) => [e.type, e.helper ?? e.id]), [['helper-start', 'h1'], ['tool', null], ['tool', 'h1'], ['helper-end', 'h1']].map(([t, h]) => [t, h ?? undefined]))
})

test('speech bubbles name the thing being touched', () => {
  assert.equal(describeTool('WebFetch', { url: 'https://docs.expo.dev/a' }), 'docs.expo.dev')
  assert.equal(describeTool('Bash', { command: 'npm test\nrm x' }), 'npm test')
})

test('plan limits are read, and missing ones are said plainly', () => {
  const plan = planFrom({ rate_limits_available: true, subscription_type: 'max', rate_limits: { five_hour: { utilization: 40, resets_at: '2026-12-28T15:00:00Z' }, seven_day: { utilization: null } } }, 1)
  assert.deepEqual(plan.windows, [{ name: '5-hour limit', percent: 40, resetsAt: Date.parse('2026-12-28T15:00:00Z') }])
  assert.equal(planFrom({ rate_limits_available: false, rate_limits: null }, 1).available, false)
  assert.match(plainError('Authentication error'), /not signed in/)
})

test('branch names and links are safe to use', () => {
  assert.equal(slug('Fix: the "map" & pins!'), 'fix-the-map-pins')
  assert.equal(slug('지도 고치기'), 'work')
  assert.equal(githubRepo('git@github.com:me/app.git')?.url, 'https://github.com/me/app')
  assert.equal(githubRepo('https://github.com/me/app\n')?.url, 'https://github.com/me/app')
  assert.equal(githubRepo('/some/folder'), null)
})

test('agents get no way to reach GitHub', () => {
  const env = childEnv('/none', { PATH: 'x', GH_TOKEN: 'a', GITHUB_TOKEN: 'b', EXPO_TOKEN: 'c', ANTHROPIC_API_KEY: 'd' })
  assert.deepEqual([env.GH_TOKEN, env.GITHUB_TOKEN, env.EXPO_TOKEN, env.ANTHROPIC_API_KEY], [undefined, undefined, undefined, undefined])
  assert.equal(env.PATH, 'x')
  const helpers = execFileSync('git', ['config', '--get-all', 'credential.helper'], { env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' }).split('\n')
  assert.equal(helpers.at(-2), '', 'the empty helper comes last and clears the rest')
})

test('messages reach an agent at work, and none are taken once it has finished', async () => {
  const inbox = new Inbox()
  const read = inbox.messages('start')
  assert.equal((await read.next()).value.message.content, 'start')
  setTimeout(() => inbox.push('hello'), 5)
  assert.equal((await read.next()).value.message.content, 'hello')
  setTimeout(() => inbox.close(), 5)
  assert.equal((await read.next()).done, true)
  assert.equal(inbox.push('late'), false)
})

test('protected files are found by folder and by name', () => {
  assert.deepEqual(touched(['supabase/a.sql', 'mobile/package.json', 'mobile/src/package.json'], ['supabase/', 'mobile/package.json']), ['supabase/a.sql', 'mobile/package.json'])
})

test('desks are reused, keep their packages, and only shipping reaches the remote', async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), 'office-'))
  t.after(() => rmSync(box, { recursive: true, force: true }))
  const [remote, root] = [path.join(box, 'remote'), path.join(box, 'repo')]
  // No name or email anywhere, like the owner's computer the first time.
  for (const [k, v] of Object.entries({ HOME: box, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(box, 'none') })) process.env[k] = v
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  git(box, 'init', '-q', '--bare', '-b', 'main', remote)
  git(box, 'init', '-q', '-b', 'main', root)
  git(root, 'remote', 'add', 'origin', remote)
  mkdirSync(path.join(root, 'app'))
  writeFileSync(path.join(root, 'app', 'a.ts'), 'export function walk() {}\nexport const a = 1\n')
  writeFileSync(path.join(root, 'app', 'package.json'), '{"name":"x","version":"1.0.0"}')
  writeFileSync(path.join(root, 'app', 'package-lock.json'), '{"name":"x","version":"1.0.0","lockfileVersion":3,"packages":{"":{"name":"x","version":"1.0.0"}}}')
  writeFileSync(path.join(root, '.gitignore'), 'node_modules\nsecret\n')
  git(root, 'add', '-A')
  git(root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first')
  git(root, 'push', '-q', 'origin', 'main')
  const before = git(root, 'for-each-ref')

  const checks = [{ name: 'Good', in: 'app', run: 'node -e "setTimeout(()=>{},300)"', for: ['app/'] }, { name: 'Bad', in: 'app', run: 'node -e "console.log(42);process.exit(1)"', for: ['app/'] }, { name: 'Other', in: 'app', run: 'exit 1', for: ['server/'] }]
  const space = createWorkspace({ root, home: path.join(box, 'home'), base: 'main', install: [{ in: 'app', run: 'npm ci --prefer-offline --no-audit --no-fund', files: ['package-lock.json'], keep: ['node_modules'] }], checks, map: ['app'] })
  assert.equal(await space.warm('ravi'), true, 'installs the first time')
  assert.equal(await space.warm('ravi'), false, 'and not again')

  const job = { id: 'j1', title: 'Change a', by: 'Ravi', summary: 'Changed.' }
  job.place = await space.prepare(job, 'ravi')
  assert.match(await space.describe(job.place.cwd), /app\/: a\.ts \(walk\)/)
  assert.equal(await space.finish(job), null)
  writeFileSync(path.join(job.place.cwd, 'app', 'a.ts'), 'two\n')
  writeFileSync(path.join(job.place.cwd, 'secret'), 'left behind')
  job.change = await space.finish(job)
  assert.deepEqual(job.change.files, ['app/a.ts'])
  assert.match(job.change.diff, /\+two/)
  const results = await space.check(job)
  assert.deepEqual(results.map((c) => [c.name, c.ok]), [['Good', true], ['Bad', false]])
  assert.match(results[1].output, /42/)

  assert.doesNotMatch(git(remote, 'branch'), /office/)
  await space.release(job)
  assert.ok(!existsSync(path.join(job.place.cwd, 'secret')))
  assert.match(readFileSync(path.join(job.place.cwd, 'app', 'a.ts'), 'utf8'), /walk/)
  await space.ship(job)
  assert.match(git(remote, 'branch'), /office\/j1-change-a/)
  assert.equal(git(remote, 'log', '--format=%s', 'main'), 'first')

  // A crash in the middle of the next job must not lose what was on the desk.
  const second = { id: 'j2', title: 'Second', by: 'Ravi' }
  second.place = await space.prepare(second, 'ravi')
  writeFileSync(path.join(second.place.cwd, 'app', 'b.ts'), 'half done\n')
  await space.warm('ravi')
  second.place = await space.prepare(second, 'elle')
  assert.equal(readFileSync(path.join(second.place.cwd, 'app', 'b.ts'), 'utf8'), 'half done\n')

  // Merging a newer main version into the branch must not make its changes look like this job's.
  const other = path.join(box, 'other')
  git(box, 'clone', '-q', remote, other)
  writeFileSync(path.join(other, 'app', 'a.ts'), 'theirs\n')
  writeFileSync(path.join(other, 'app', 'new.ts'), 'theirs\n')
  git(other, 'add', '-A')
  git(other, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qm', 'second')
  git(other, 'push', '-q', 'origin', 'main')
  job.place = await space.prepare(job, 'ravi')
  assert.throws(() => git(job.place.cwd, 'merge', 'origin/main'))
  writeFileSync(path.join(job.place.cwd, 'app', 'a.ts'), 'both\n')
  job.change = await space.finish(job)
  assert.deepEqual(job.change.files, ['app/a.ts'])
  assert.equal(git(job.place.cwd, 'rev-list', '--count', 'HEAD..origin/main'), '0')

  assert.equal(git(root, 'for-each-ref'), before, "the owner's own copy is untouched")
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('a tool that everyone sees is refused when it is not part of the work', async () => {
  const guard = onlyOwn(['Read', 'mcp__office__sign_off'])
  const decision = async (tool_name) => (await guard({ tool_name })).hookSpecificOutput?.permissionDecision
  for (const name of ['Edit', 'Write', 'Agent', 'mcp__office__pitch_idea']) assert.equal(await decision(name), 'deny', name)
  for (const name of ['Read', 'mcp__office__sign_off', 'ToolSearch']) assert.equal(await decision(name), undefined, name)
})

test('the checks of a project run without a safety review of each one', () => {
  assert.deepEqual(checkRules({ checks: [{ run: 'npm run lint' }, { run: 'npm run lint' }], commands: ['npx vitest run *', 'go test'] }), ['Bash(npm run lint *)', 'Bash(npx vitest run *)', 'Bash(go test *)'])
  assert.deepEqual(checkRules({}), [])
})
