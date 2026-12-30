import assert from 'node:assert/strict'
import { lookOf } from '../public/people.js'
import { test } from 'node:test'
import { chatOf, emptyTokens, Office, spent } from '../lib/office.mjs'
import { frontDeskPrompt, groupPrompt, talkPrompt } from '../lib/prompts.mjs'

const config = { name: 'Test HQ', project: 'Test', areas: ['map', 'friends', 'capture', 'other'] }
const tokens = (n) => ({ ...emptyTokens(), input: n, cacheRead: n * 10 })
const until = async (check, what) => {
  for (let i = 0; i < 400; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  assert.fail(`never happened: ${what}`)
}
/** The office tools that are part of this run. Everyone is shown the others too. */
const own = (request) => Object.fromEntries(Object.entries(request.officeTools ?? {}).filter(([, t]) => !t.off))
const idea = (over = {}) => ({ title: 'Voice memories', why: 'w', plan: 'p', area: 'capture', size: 'feature', urgent: 'no', ...over })

/** An office whose agents follow a script instead of thinking. */
function setup({ saved, ideas = [], verdicts = [], checks = [], files = ['mobile/a.ts'], build = async () => {}, percent = 10, change = true, health = [], outcome = null, merges = [], group = () => {} } = {}) {
  const log = { calls: [], shipped: [], prepared: [], released: [], finished: [], replies: [] }
  let rounds = 0
  const run = async (request) => {
    log.calls.push(request)
    const { kind } = request
    const t = own(request)
    if (t.sign_off) t.sign_off.run({ decision: verdicts.shift() ?? 'pass', remark: 'Name the button.' })
    else if (t.share_views) for (const idea of t.share_views.fields.idea.values) t.share_views.run({ idea, vera_vote: 'yes', vera_says: 'Safe.', otis_vote: 'no', otis_says: 'Costly.', june_vote: 'yes', june_says: 'Sweet.' })
    else if (t.reply) group(t)
    else if (t.pitch_idea) for (const i of rounds++ ? [] : ideas) log.replies.push(t.pitch_idea.run(i))
    else if (kind === 'build') await build(request)
    return { ok: true, text: 'Done.', sessionId: `s${log.calls.length}`, tokens: tokens(100) }
  }
  const office = new Office({
    config, saved, run,
    readPlan: async () => ({ available: true, windows: [{ name: '5-hour limit', percent, resetsAt: Date.now() + 1e6 }] }),
    checkHealth: async () => health,
    guarded: (list) => list.filter((f) => f.startsWith('supabase/')),
    workspace: {
      warm: async () => {}, readingRoom: async () => '/reading', describe: async () => 'map of code',
      prepare: async (job, name) => (log.prepared.push([job.id, name]), { cwd: `/desks/${name}`, branch: `office/${job.id}`, start: 'abc' }),
      since: async (job, head) => `since ${head}`,
      finish: async (job, unfinished) => (log.finished.push([job.id, unfinished]), change ? { head: 'abc', stat: 'a | 1', files, diff: '+a' } : null),
      check: async () => checks.shift() ?? [{ name: 'Tests', ok: true, ms: 5 }],
      ship: async (job) => (log.shipped.push(job.id), { url: 'https://github.com/a/b/pull/1', opened: true, number: 1, sha: 'abc' }),
      merge: async () => { const r = merges.shift() ?? 'MERGED'; if (r instanceof Error) throw r; return r },
      release: async (job) => log.released.push(job.id), discard: async () => {}, outcome: async () => outcome,
    },
  })
  return { office, ...log }
}
const ask = (office, over = {}) => office.addJob({ title: 'A', brief: 'b', dept: 'coding', lane: 'feature', area: 'map', ...over })

test('every idea, big or small, waits for the owner, and nothing is built before their yes', async () => {
  const { office, shipped, calls } = setup({ ideas: [idea(), idea({ title: 'Broken map', size: 'fix', urgent: 'yes' }), idea({ title: 'Shared walks', size: 'big', area: 'friends' })] })
  await office.open()
  assert.equal(calls.length, 0, 'nothing is spent before autopilot is on')
  office.setting({ autopilot: true })
  await until(() => office.state.pitches.length === 3 && !office.planning, 'three ideas')
  assert.ok(office.state.pitches.every((p) => p.status === 'open'))
  assert.equal(office.state.jobs.length, 0)
  assert.ok(!calls.some((c) => c.kind === 'build'))
  await assert.rejects(office.act({ type: 'plan' }), /waiting for your answer/)
  const small = office.state.pitches.find((p) => p.title === 'Voice memories')
  office.approve({ id: small.id })
  await until(() => shipped.length === 1, 'small one built after the yes')
  office.approve({ id: office.state.pitches.find((p) => p.title === 'Shared walks').id, note: 'Keep it small' })
  await until(() => shipped.length === 2, 'big one built')
  const big = calls.filter((c) => c.kind === 'build').at(-1)
  assert.equal(big.effort, 'high')
  assert.match(big.prompt, /Keep it small/)
})

test('the board gives its view on each idea in one run, and the owner need not wait for it', async () => {
  const { office, calls } = setup()
  const theo = office.person('theo')
  office.takeIdea(theo, 'build', idea())
  office.takeIdea(theo, 'build', idea({ title: 'B' }))
  office.pump()
  assert.equal(office.person('june').status, 'meeting')
  await until(() => !office.meeting, 'meeting over')
  assert.deepEqual(office.openPitches().map((p) => p.views.map((v) => `${v.who} ${v.vote}`)), Array(2).fill(['Vera yes', 'Otis no', 'June yes']))
  assert.equal(calls.length, 1)
  assert.equal(office.person('june').status, 'idle')
  office.pump()
  assert.equal(calls.length, 1, 'the same ideas are not discussed again')
})

test('a yes to a small idea does not cover protected files', async () => {
  const { office, shipped } = setup({ files: ['supabase/schema.sql'] })
  office.takeIdea(office.person('theo'), 'build', idea())
  office.approve({ id: office.state.pitches[0].id })
  await until(() => office.state.jobs[0].status === 'held', 'held')
  assert.deepEqual(shipped, [])
})

test('only a few ideas are shown at a time, and the next one comes up after an answer', () => {
  const { office } = setup()
  const theo = office.person('theo')
  office.setting({ maxIdeas: 2 })
  for (const title of ['A', 'B', 'C']) office.takeIdea(theo, 'build', idea({ title }))
  const shown = () => office.openPitches().map((p) => p.title).sort()
  assert.equal(shown().length, 2)
  office.dismiss({ id: office.openPitches()[0].id })
  assert.equal(shown().length, 2)
  assert.ok(shown().includes('C'))
})

test('ideas the earlier version started by itself come back for a yes', () => {
  const old = (over) => ({ at: 1, dept: 'coding', lane: 'feature', area: 'map', own: true, mode: 'build', urgent: false, status: 'queued', times: {}, notes: [], tokens: emptyTokens(), brief: 'Why: fun\n\nPlan: do it', ...over })
  const { office } = setup({ saved: { nextId: 9, jobs: [
    old({ id: 'j1', title: 'Not begun' }), old({ id: 'j2', title: 'Half done', status: 'working', phase: 'building', phaseAt: 1, place: { cwd: '/x' } }), old({ id: 'j3', title: 'Asked for', own: false }),
  ] } })
  assert.deepEqual(office.openPitches().map((p) => [p.title, p.why, p.plan]), [['Not begun', 'fun', 'do it']])
  assert.deepEqual(office.state.jobs.map((j) => [j.title, j.status]), [['Half done', 'stopped'], ['Asked for', 'queued']])
})

test('the switch decides which ideas are taken, and approved work goes on in either mode', () => {
  const { office } = setup()
  const theo = office.person('theo')
  assert.match(office.takeIdea(theo, 'build', idea({ size: 'fix' })).text, /on Build/)
  assert.match(office.takeIdea(theo, 'polish', idea()).text, /Name the existing feature/)
  assert.ok(office.takeIdea(theo, 'build', idea({ size: 'fix', urgent: 'yes' })).taken)
  office.state.health = { checking: true, lines: [] }
  ask(office)
  office.approve({ id: office.openPitches()[0].id })
  office.setting({ mode: 'polish' })
  assert.deepEqual(office.queue().map((j) => j.urgent), [true, false], 'urgent work goes first')
})

test('nothing agents read says they are "on Polish", which they took for the language', () => {
  const { office } = setup()
  office.setting({ mode: 'polish' })
  assert.match(office.situation(), /improving what already exists/)
  assert.doesNotMatch(office.situation(), /on Polish/)
  const said = { who: office.person('mina'), config: { project: 'Test', about: 'a test', areas: [] }, work: [], colleagues: [], members: [], ideas: [], status: '', room: 'Everyone', history: ['Mina: Dzień dobry'], message: 'hi' }
  for (const prompt of [frontDeskPrompt(said), talkPrompt(said), groupPrompt(said)]) assert.match(prompt, /language of the owner's message above/)
})

test('switching modes sends Theo to plan for the new one', async () => {
  const { office, calls } = setup()
  office.state.settings.autopilot = true
  office.state.planAfter = Infinity
  office.setting({ mode: 'polish' })
  await until(() => calls.length === 1, 'planned')
  assert.match(calls[0].prompt, /improving what already exists/)
  assert.doesNotMatch(calls[0].prompt, /on Polish/, 'read as the language')
  assert.ok(calls[0].officeTools.pitch_idea.fields.improves)
})

test('Opus reviews what Sonnet wrote, and Sonnet steps in when Opus gives no review', async () => {
  const { office, calls } = setup({ saved: { settings: { models: { builder: 'sonnet', scout: 'sonnet', talk: 'haiku' } } } })
  await office.open()
  const run = office.run
  office.run = async (request) => {
    if (request.kind !== 'read' || request.model !== 'opus' || !/^Reviewing: B/.test(request.title)) return run(request)
    calls.push(request)
    return { ok: false, text: '', error: 'Weekly Opus limit', tokens: tokens(10) }
  }
  const [a, b] = [ask(office), ask(office, { title: 'B', area: 'friends' })]
  await until(() => a.status === 'ready' && b.status === 'ready', 'both ready')
  const models = (title) => calls.filter((c) => c.title === title || c.title === `Reviewing: ${title}`).map((c) => [c.kind, c.model])
  assert.deepEqual(models('A'), [['build', 'sonnet'], ['read', 'opus']])
  assert.deepEqual(models('B'), [['build', 'sonnet'], ['read', 'opus'], ['read', 'sonnet']])
  assert.equal(b.review.decision, 'pass')
})

test('checks and review run once each, and a failure goes back to the same builder with the output', async () => {
  const { office, calls } = setup({ checks: [[{ name: 'Tests', ok: false, output: 'expected 1' }]], verdicts: ['send_back'] })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  const builds = calls.filter((c) => c.kind === 'build')
  assert.equal(builds.length, 2)
  assert.match(builds[1].prompt, /expected 1/)
  assert.match(builds[1].prompt, /Name the button/)
  assert.equal(builds[1].resume, 's1')
  assert.equal(builds[1].cwd, builds[0].cwd)
})

test('work whose checks keep failing is put aside, never shipped, and the next job goes on', async () => {
  const bad = [{ name: 'Tests', ok: false, output: 'x' }]
  const { office, shipped, finished, released } = setup({ checks: [bad, bad, bad] })
  office.setting({ maxJobs: 1 })
  const job = ask(office)
  const next = ask(office, { title: 'B', area: 'friends' })
  await until(() => next.status === 'ready', 'next one done')
  assert.equal(job.status, 'failed')
  assert.match(job.problem, /still fail/)
  assert.deepEqual(shipped, [next.id])
  assert.ok(finished.some(([id, unfinished]) => id === job.id && unfinished), 'kept on its branch')
  assert.ok(released.includes(job.id))
})

test('a change to protected files waits for the owner even when the idea was called small', async () => {
  const { office, shipped } = setup({ files: ['supabase/schema.sql', 'mobile/a.ts'] })
  const job = ask(office, { lane: 'fix' })
  await until(() => job.status === 'held', 'held')
  assert.deepEqual(shipped, [])
  assert.deepEqual(job.sensitive, ['supabase/schema.sql'])
  await office.act({ type: 'allow', id: job.id })
  assert.equal(job.status, 'ready')
  assert.deepEqual(shipped, [job.id])
})

test('three builders work at once, each at their own desk and never in the same area', async () => {
  let open
  const gate = new Promise((r) => (open = r))
  const { office, prepared } = setup({ build: () => gate })
  const jobs = [['A', 'map'], ['B', 'map'], ['C', 'friends'], ['D', 'capture'], ['E', 'other']].map(([title, area]) => ask(office, { title, area }))
  await until(() => prepared.length === 3, 'three desks')
  assert.deepEqual(jobs.map((j) => j.status), ['working', 'queued', 'working', 'working', 'queued'])
  assert.equal(new Set(prepared.map(([, desk]) => desk)).size, 3)
  open()
  await until(() => jobs.every((j) => j.status === 'ready'), 'all ready')
})

test('the next job in the same area goes to whoever knows it, with their memory, until that gets too big', async () => {
  let context = 20_000
  const { office, calls } = setup({ build: async ({ onEvent }) => onEvent({ type: 'tokens', tokens: tokens(1), context }) })
  const first = ask(office)
  await until(() => first.status === 'ready' && office.person(first.staffId).status === 'idle', 'first')
  context = 200_000
  const second = ask(office, { title: 'B' })
  await until(() => second.status === 'ready' && office.person(second.staffId).status === 'idle', 'second')
  assert.equal(second.staffId, first.staffId)
  const builds = calls.filter((c) => c.kind === 'build')
  assert.equal(builds[1].resume, first.sessionId)
  const third = ask(office, { title: 'C' })
  await until(() => third.status === 'ready', 'third')
  const last = calls.filter((c) => c.kind === 'build')[2]
  assert.equal(last.resume, undefined)
  assert.match(last.prompt, /left a note/)
})

test('builders share lessons, reach each other while working, and hear when they touch the same file', async () => {
  let open
  const gate = new Promise((r) => (open = r))
  const { office, calls } = setup({ build: () => gate })
  ask(office)
  ask(office, { title: 'B', area: 'friends' })
  const builds = () => calls.filter((c) => c.kind === 'build')
  await until(() => builds().length === 2, 'both building')
  const [a, b] = builds()
  const heard = []
  for (const c of [a, b]) c.inbox.push = (text) => (heard.push(text), true)
  assert.match(a.officeTools.message_colleague.run({ who: 'Elle', message: 'Is the pin yours?' }), /Elle has it/)
  assert.match(heard[0], /Ravi.*Is the pin yours/s)
  assert.match(a.officeTools.message_colleague.run({ who: 'Bruno', message: 'Hi' }), /not working now/)
  a.onEvent({ type: 'tool', name: 'Edit', detail: 'x.ts', file: '/desks/ravi/mobile/x.ts' })
  b.onEvent({ type: 'tool', name: 'Edit', detail: 'x.ts', file: '\\desks\\elle\\mobile\\x.ts' })
  assert.equal(heard.filter((h) => h.includes('mobile/x.ts')).length, 2)
  a.officeTools.add_lesson.run({ area: 'map', lesson: 'Mock the compass.' })
  assert.match(a.officeTools.add_lesson.run({ area: 'map', lesson: 'mock the compass.' }), /already/)
  const third = ask(office, { title: 'C', area: 'capture' })
  await until(() => builds().length === 3, 'third building')
  assert.match(builds()[2].prompt, /Mock the compass/)
  assert.match(builds()[2].prompt, /changing mobile\/x\.ts/)
  open()
  await until(() => third.status === 'ready', 'done')
})

test('no new ideas come while enough finished work waits, but approved work goes on', async () => {
  const { office, calls } = setup()
  office.state.settings.autopilot = true
  office.state.settings.maxWaiting = 1
  office.state.planAfter = Infinity
  const first = ask(office)
  await until(() => first.status === 'ready', 'first')
  office.state.planAfter = 0
  const asked = ask(office, { title: 'Asked' })
  await until(() => asked.status === 'ready', 'asked')
  const planned = () => calls.some((c) => own(c).pitch_idea)
  assert.ok(!planned())
  assert.match(office.state.hold, /waiting for you/)
  office.finished({ id: first.id })
  office.finished({ id: asked.id })
  await until(planned, 'planning again')
})

test('a failed opening check and a nearly full plan both stop new work', async () => {
  const broken = setup({ health: [{ name: 'Claude', needed: true, ok: false, note: 'Sign in.' }, { name: 'PRs', needed: false, ok: false, note: 'x' }] })
  await broken.office.open()
  assert.equal(ask(broken.office).status, 'queued')
  assert.match(broken.office.state.hold, /Claude: Sign in/)
  await assert.rejects(broken.office.act({ type: 'plan' }), /Sign in/)

  const full = setup({ percent: 70 })
  await full.office.refreshPlan()
  assert.equal(ask(full.office).status, 'queued')
  assert.match(full.office.state.hold, /5-hour limit is 70% used/)
})

test('no number of tokens stops the office, also when an older version saved a budget', () => {
  const { office } = setup({ saved: { settings: { dailyBudget: 50_000 } }, build: () => new Promise(() => {}) })
  office.today().input = 9e9
  assert.equal(ask(office).status, 'working')
  assert.ok(!('dailyBudget' in office.toSave().settings))
})

test('when the plan cannot be read, new work waits until it can or the owner goes on without it', async () => {
  let time = Date.now()
  let works = true
  const { office } = setup({ build: () => new Promise(() => {}) })
  office.now = () => time
  const read = office.readPlan
  office.readPlan = async () => (works ? read() : Promise.reject(new Error('No answer')))
  await office.refreshPlan()
  works = false
  time += 30 * 60_000
  await office.refreshPlan()
  assert.equal(office.block(), null, 'one failed look changes nothing')
  time += 40 * 60_000
  await office.refreshPlan()
  const job = ask(office)
  assert.equal(job.status, 'queued')
  assert.match(office.state.hold, /can't read how full/)
  await office.act({ type: 'setting', withoutPlan: true })
  assert.equal(job.status, 'working')
  works = true
  await office.refreshPlan()
  works = false
  time += 70 * 60_000
  await office.refreshPlan()
  assert.match(office.block(), /can't read/, 'it asks again next time')
})

test('the stopwatch and the meter add up a job', async () => {
  const { office } = setup({ build: () => new Promise((r) => setTimeout(r, 30)) })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  assert.ok(job.times.building >= 25)
  assert.equal(job.phase, null)
  assert.equal(spent(office.today()), 200) // the builder and the reviewer
  assert.equal(office.today().cacheRead, 2000)
})

test('stopping keeps the work, and carrying on returns to the same memory', async () => {
  let release
  const { office, calls, finished } = setup({ build: ({ signal }) => new Promise((r) => ((release = r), signal.addEventListener('abort', r))) })
  const job = ask(office)
  await until(() => release, 'building')
  office.stop({ id: job.id })
  await until(() => job.status === 'stopped' && office.person('ravi').status === 'idle', 'stopped')
  assert.ok(finished.some(([, unfinished]) => unfinished))
  release = null
  office.resume({ id: job.id })
  await until(() => release, 'building again')
  release()
  await until(() => job.status === 'ready', 'ready')
  assert.equal(calls.filter((c) => c.kind === 'build')[1].resume, 's1')
})

test('work under way when the office closed goes back in the queue', () => {
  const { office } = setup({ saved: { nextId: 9, jobs: [{ id: 'j1', at: 1, title: 'A', dept: 'coding', lane: 'fix', area: 'map', mode: 'build', status: 'working', phase: 'building', phaseAt: 1, times: {}, notes: [], tokens: emptyTokens() }] } })
  assert.equal(office.state.jobs[0].status, 'queued')
  assert.equal(office.state.jobs[0].phase, null)
})

test('what the owner did with a pull request, and why, reaches the next plan', async () => {
  const { office } = setup({ outcome: 'MERGED' })
  const kept = ask(office, { title: 'Kept one' })
  await until(() => kept.status === 'ready', 'ready')
  await office.readOutcomes()
  assert.equal(kept.status, 'merged')
  const other = ask(office, { title: 'Other one' })
  await until(() => other.status === 'ready', 'ready')
  await office.act({ type: 'bin', id: other.id, note: 'Too busy' })
  assert.ok(office.past().includes('[kept] Kept one'))
  assert.ok(office.past().includes('[turned down] Other one. The owner said: Too busy'))
})

test('work is only called merged when GitHub agrees', async () => {
  const { office } = setup({ outcome: 'OPEN' })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  await assert.rejects(office.act({ type: 'finished', id: job.id }), /not merged yet/)
  // The first version took the owner's word for it.
  Object.assign(job, { status: 'merged', pr: { url: 'x', opened: false } })
  await office.readOutcomes()
  assert.equal(job.status, 'ready')
  assert.equal(job.pr.opened, true)
  assert.match(office.state.chat.at(-1).text, /GitHub says it isn't/)
})

test('the owner merges from the office, and only finished work can be merged', async () => {
  const { office, calls } = setup({ merges: [new Error('Not merged: these checks failed'), 'CONFLICT'] })
  const job = ask(office)
  assert.throws(() => office.merge({ id: job.id }), /not ready/)
  await until(() => job.status === 'ready', 'ready')
  assert.ok(!calls.some((c) => Object.keys(c.officeTools ?? {}).some((t) => /merge/.test(t))), 'no agent can merge')
  await office.act({ type: 'merge', id: job.id })
  await until(() => job.status === 'ready', 'back after a failed check')
  assert.match(job.problem, /checks failed/)
  await office.act({ type: 'merge', id: job.id })
  await until(() => calls.filter((c) => c.kind === 'build').length === 2 && job.status === 'ready', 'conflict sorted out')
  assert.match(calls.filter((c) => c.kind === 'build')[1].prompt, /git merge origin\/main/)
  await office.act({ type: 'merge', id: job.id })
  await until(() => job.status === 'merged', 'merged')
})

test('work that needed no change is reported, not shipped', async () => {
  const { office, shipped } = setup({ change: false })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  assert.equal(job.report, 'Done.')
  assert.deepEqual(shipped, [])
})

test('a helper joins while it works and leaves after', async () => {
  let during
  const { office } = setup({ build: async ({ onEvent }) => {
    onEvent({ type: 'helper-start', id: 'h1', role: 'Explore', title: 'Look' })
    onEvent({ type: 'tool', helper: 'h1', name: 'Read', detail: 'a.ts' })
    during = structuredClone(office.state.staff.at(-1))
    onEvent({ type: 'helper-end', helper: 'h1' })
  } })
  const people = office.state.staff.length
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  assert.equal(during.bossId, 'ravi')
  assert.equal(during.activity, 'Read: a.ts')
  assert.equal(office.state.staff.length, people)
})

test('the page can only ask for known actions', async () => {
  const { office } = setup()
  await assert.rejects(office.act({ type: 'constructor' }), /Unknown action/)
  await assert.rejects(office.act({ type: 'runAs' }), /Unknown action/)
})

test('the owner can talk to anyone: free people answer, busy people hear it at work', async () => {
  let open
  const gate = new Promise((r) => (open = r))
  const { office, calls } = setup({ build: () => gate })
  office.talk({ to: 'noor', text: 'What did you find?' })
  await until(() => office.state.chat.some((c) => c.from === 'noor' && c.to === 'owner'), 'Noor answers')
  assert.match(calls[0].prompt, /You are Noor.*What did you find\?/s)
  assert.ok(own(calls[0]).take_on_work)

  const job = ask(office)
  await until(() => calls.some((c) => c.kind === 'build'), 'building')
  const build = calls.find((c) => c.kind === 'build')
  const heard = build.inbox.messages('start')
  await heard.next()
  office.talk({ to: job.staffId, text: 'Make it blue' })
  assert.match((await heard.next()).value.message.content, /owner says to you: Make it blue/)
  build.officeTools.tell_owner.run({ message: 'Blue it is.' })
  assert.deepEqual([office.state.chat.at(-1).from, office.state.chat.at(-1).to], [job.staffId, 'owner'])
  open()
  await until(() => job.status === 'ready', 'ready')
  assert.throws(() => office.talk({ to: 'nobody', text: 'x' }), /not here/)
})

test('work the owner gives to one person waits for that person', async () => {
  const { office } = setup()
  const tool = office.workTool('Please', office.person('bruno'))
  tool.run({ title: 'For Bruno', brief: 'b', area: 'map', size: 'fix' })
  const [job] = office.state.jobs
  await until(() => job.status === 'ready', 'ready')
  assert.equal(job.by, 'Bruno')
})

test('the manager hires and lets go, but core members always stay', async () => {
  const { office, prepared } = setup()
  office.talk({ text: 'Hire an animator' })
  const pip = office.hire({ name: 'Pip', role: 'Animator', focus: 'Smooth motion', dept: 'coding', area: 'friends' })
  assert.throws(() => office.fire({ id: 'ravi' }), /core member/)
  const theirs = ask(office, { area: 'friends' })
  await until(() => theirs.status === 'ready', 'ready')
  assert.equal(theirs.by, pip.name)
  assert.equal(prepared[0][1], 'guest-1')
  const other = ask(office, { area: 'map' })
  await until(() => other.status === 'ready', 'ready')
  assert.equal(other.by, 'Ravi', 'a specialist leaves other work to the core team')
  const again = setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office
  assert.equal(again.person(pip.id).role, 'Animator')
  await until(() => office.person(pip.id).status === 'idle', 'free')
  office.fire({ id: pip.id })
  assert.equal(office.person(pip.id), undefined)
})

test('a second look goes to the same reviewer, who reads only what changed', async () => {
  const { office, calls } = setup({ verdicts: ['send_back'] })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  const [first, second] = calls.filter((c) => own(c).sign_off)
  assert.equal(first.resume, undefined)
  assert.match(second.resume, /^s\d/)
  assert.match(second.prompt, /since abc/)
  assert.doesNotMatch(second.prompt, /The assignment/)
})

test('every builder gets the same tools, word for word, so Claude reuses one stored copy', () => {
  const { office } = setup()
  const words = (id) => JSON.stringify(Object.entries(office.notebookTools(office.person(id), {})).map(([name, t]) => [name, t.about, t.fields]))
  assert.equal(words('ravi'), words('elle'))
  assert.equal(words('ravi'), words('iris'))
})

test('a specialist hired for one task goes home when it is done', async () => {
  const { office } = setup()
  const job = ask(office, { specialist: 'Ximo | Sound designer: short retro sounds' })
  await until(() => office.state.staff.some((s) => s.name === 'Ximo' && s.role === 'Sound designer'), 'hired')
  await until(() => job.status === 'ready' && !office.state.staff.some((s) => s.hired), 'gone home')
  assert.notEqual(job.by, 'Ravi')
})

test('what an older office saved for Design now belongs to Coding, and nothing is lost', () => {
  const job = (id, dept) => ({ id, at: 1, title: id, brief: 'b', dept, lane: 'fix', area: 'map', status: 'ready', notes: [], tokens: {}, times: {} })
  const { office } = setup({ saved: {
    jobs: [job('j1', 'design'), job('j2', 'research')],
    pitches: [{ id: 'p1', title: 'Seasons', dept: 'design', lane: 'big', urgent: false, status: 'open' }],
    hired: [{ id: 'e1', name: 'Pip', role: 'Animator', dept: 'design', trait: 'x', desk: 'guest-1' }],
    chat: [{ id: 'c1', at: 1, from: 'owner', to: 'design', room: 'design', text: 'Blue?' }, { id: 'c2', at: 2, from: 'iris', to: null, room: 'design', text: 'Blue.' }, { id: 'c3', at: 3, from: 'ravi', to: null, room: 'coding', text: 'Done.' }],
    usage: { days: { '2026-12-28': { input: 5, runs: 2, byDept: { design: 30, coding: 12, board: 4 } }, '2026-12-27': { runs: 1, byDept: { board: 4 } } }, log: [{ id: 'u1', who: 'Iris', dept: 'design', tokens: {} }] },
  } })
  const { state } = office
  assert.deepEqual(state.jobs.map((j) => j.dept), ['coding', 'research'])
  assert.equal(state.pitches[0].dept, 'coding')
  assert.equal(office.person('e1').dept, 'coding')
  assert.equal(office.person('iris').role, office.person('ravi').role)
  assert.deepEqual(state.chat.map(chatOf), ['coding', 'coding', 'coding'])
  assert.deepEqual(state.usage.days['2026-12-28'], { input: 5, runs: 2, byDept: { board: 4, coding: 42 } })
  assert.deepEqual(state.usage.days['2026-12-27'].byDept, { board: 4 })
  assert.equal(state.usage.log[0].dept, 'coding')
})

test('the total keeps counting after old days are gone, and starts from the days still kept', async () => {
  const day = (n) => ({ ...tokens(n), runs: 1, byDept: { board: n } })
  const days = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2020-01-${String(i + 1).padStart(2, '0')}`, day(10)]))
  const { office } = setup({ saved: { usage: { days, log: [] } } })
  const { usage } = office.state
  assert.deepEqual([usage.total.since, spent(usage.total), usage.total.runs], ['2020-01-01', 300, 30])
  office.meter(office.person('ravi'), 'A', tokens(7), true)
  assert.equal(Object.keys(usage.days).length, 30)
  assert.ok(!usage.days['2020-01-01'])
  assert.deepEqual([spent(usage.total), usage.total.runs, usage.total.byDept], [307, 31, { board: 300, coding: 7 }])
  const again = setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office
  assert.deepEqual(again.state.usage.total, usage.total)
})

test('nobody shares a name, and new people do not get one that was here lately', () => {
  const { office } = setup()
  const seen = new Set(office.state.staff.map((s) => s.name))
  for (let i = 0; i < 50; i++) {
    const helper = office.bringIn({ dept: 'coding', role: 'Helper' })
    assert.ok(!seen.has(helper.name), helper.name)
    seen.add(helper.name)
    if (i % 2) office.leave(helper)
  }
  const later = setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office
  assert.ok(!seen.has(later.bringIn({ dept: 'coding', role: 'Helper' }).name))
})

test('a helper gets the name their boss made up, unless someone has it', () => {
  const { office } = setup()
  const helpers = new Map()
  const start = (id, title) => {
    office.onAgentEvent(office.person('ravi'), helpers, 'working', null, { type: 'helper-start', id, title })
    return helpers.get(id)
  }
  assert.deepEqual([start('a', 'Itzel | Draw the pins')].map((h) => [h.name, h.task]), [['Itzel', 'Draw the pins']])
  assert.notEqual(start('b', 'itzel | Test the pins').name.toLowerCase(), 'itzel')
  assert.equal(start('c', 'Look for the map code').task, 'Look for the map code')
})

test('someone hired by name gets exactly that name, or nobody is hired', () => {
  const { office } = setup()
  const hire = (name) => office.hire({ name, chosen: true, role: 'Animator', focus: 'x', dept: 'coding' })
  assert.equal(hire('신준우').name, '신준우')
  assert.equal(hire('Mary-Jane O’Neil').name, 'Mary-Jane O’Neil')
  assert.throws(() => hire('ravi'), /already called ravi/)
  assert.throws(() => hire('신준우'.normalize('NFD')), /already called/)
  assert.throws(() => hire('<b>'), /another one/)
  assert.equal(office.state.staff.filter((s) => s.hired).length, 2)
  const again = setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office
  assert.deepEqual(again.state.staff.filter((s) => s.hired).map((s) => [s.name, s.look]), office.state.staff.filter((s) => s.hired).map((s) => [s.name, s.look]))
})

test('the time outside is the office\'s own until the owner wants real time', () => {
  const { office } = setup()
  assert.equal(office.state.settings.realTime, false)
  office.setting({ realTime: true })
  office.setting({ maxJobs: 2 })
  assert.equal(setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office.state.settings.realTime, true)
})

test('people in the office at the same time do not look alike', () => {
  const { office } = setup()
  for (let i = 0; i < 12; i++) office.bringIn({ dept: 'coding', role: 'Helper' })
  const looks = office.state.staff.filter((s) => s.temp).map(lookOf).map((l) => `${l.style} ${l.hair}`)
  assert.equal(new Set(looks).size, 12)
})

const chat = (office, id) => office.state.chat.filter((c) => chatOf(c) === id)

test("a chat with one person holds only the two of you, and news goes to the groups", async () => {
  const { office } = setup({ verdicts: ['send_back', 'pass'] })
  const job = ask(office)
  await until(() => job.status === 'ready', 'ready')
  office.talk({ text: 'Hello Mina' })
  await until(() => chat(office, 'mina').length === 2, 'Mina answers')
  assert.deepEqual(chat(office, 'mina').map((c) => c.from), ['owner', 'mina'])
  assert.equal(chat(office, 'gus').length, 0)
  assert.ok(chat(office, 'all').some((c) => c.from === 'gus' && /is ready/.test(c.text)))
  assert.ok(chat(office, 'all').some((c) => c.to === job.staffId), 'the reviewer speaks to the builder in front of everyone')
  office.say('ravi', 'Pull first.', 'elle')
  assert.equal(chat(office, 'coding').at(-1).text, 'Pull first.')
})

test('one quick run answers a group, and only its members speak', async () => {
  const { office, calls } = setup({ group: (t) => {
    assert.deepEqual(t.reply.fields.who.values, ['Theo', 'Vera', 'Otis', 'June'])
    t.reply.run({ who: 'Vera', says: 'Risky.' })
    t.reply.run({ who: 'June', says: 'People would love it.' })
  } })
  office.talk({ to: 'board', text: 'What do you all think?' })
  await until(() => chat(office, 'board').length === 3, 'two answers')
  await until(() => office.live.size === 0, 'done')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].model, 'haiku')
  assert.match(calls[0].prompt, /What do you all think\?/)
  assert.ok(!calls[0].officeTools.start_work)
  assert.equal(chat(office, 'vera').length, 0)
})

test('a group can start work, or send one person to look, who answers in the group', async () => {
  const { office, calls } = setup({ group: (t) => {
    t.start_work.run({ title: 'Blue pins', brief: 'b', department: 'coding', area: 'map', size: 'fix' })
    t.ask_to_look.run({ who: 'Iris', question: 'Which blue?' })
  } })
  office.talk({ to: 'coding', text: 'Make the pins blue. Which blue is it now?' })
  await until(() => chat(office, 'coding').some((c) => c.from === 'iris'), 'Iris answers in the group')
  assert.equal(chat(office, 'iris').length, 0)
  assert.equal(office.state.jobs[0].title, 'Blue pins')
  assert.ok(calls.some((c) => /Which blue\?/.test(c.prompt) && c.kind === 'study'))
})

test('chats from before there were groups are sorted into the right ones', () => {
  const line = (id, from, to, text) => ({ id, at: 1, from, to, text })
  const { office } = setup({ saved: { chat: [
    line('c1', 'owner', 'mina', 'Hi'), line('c2', 'mina', 'owner', 'Hello!'), line('c3', 'gus', 'owner', '"A" is ready. Merge it from the Work tab when you like it.'),
    line('c4', 'theo', 'owner', 'I have 2 ideas for you, under Ideas.'), line('c5', 'ravi', 'elle', 'Pull first.'), line('c6', 'mina', null, 'Welcome Pip!'), line('c7', 'gus', 'owner', 'I like boxes.'),
  ] } })
  assert.deepEqual(office.state.chat.map(chatOf), ['mina', 'mina', 'all', 'board', 'coding', 'all', 'gus'])
})

test('a lively group does not push out what the owner and one person said', () => {
  const { office } = setup()
  office.say('mina', 'Remember this.', 'owner')
  for (let i = 0; i < 200; i++) office.say('gus', `Box ${i}`)
  assert.equal(chat(office, 'all').length, 60)
  assert.equal(chat(office, 'mina').length, 1)
})

test('everyone who works in the code gets the same instructions, word for word, until a quiet hour', async () => {
  let clock = Date.now()
  let maps = 0
  const { office, calls } = setup({ ideas: [idea()] })
  office.now = () => clock
  office.workspace.describe = async () => `map ${++maps}`
  const job = ask(office, { lane: 'fix' })
  await until(() => job.status === 'ready', 'a fix')
  office.setting({ mode: 'polish' })
  await office.plan()
  office.talk({ to: 'noor', text: 'Hi' })
  await until(() => calls.length === 4 && office.live.size === 0, 'a build, a review, a plan and a talk')
  const opening = (c) => JSON.stringify([c.system, Object.entries(c.officeTools).map(([name, t]) => [name, t.about, t.fields])])
  assert.equal(new Set(calls.map(opening)).size, 1)
  assert.deepEqual(calls.map((c) => Object.keys(own(c)).length), [4, 3, 3, 2])
  assert.match(calls[1].officeTools.pitch_idea.run({}), /not part of this work/)
  clock += 56 * 60_000
  const later = ask(office, { title: 'B' })
  await until(() => later.status === 'ready', 'later')
  assert.match(calls.at(-1).system, /map 2/)
})
