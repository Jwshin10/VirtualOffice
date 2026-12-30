import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHAIRS } from '../lib/conference.mjs'
import { emptyTokens, Office } from '../lib/office.mjs'
import { TABLE } from '../public/scene.js'

const until = async (check, what) => {
  for (let i = 0; i < 400; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  assert.fail(`never happened: ${what}`)
}
const own = (request) => Object.fromEntries(Object.entries(request.officeTools ?? {}).filter(([, t]) => !t.off))
const plan = (over = {}) => ({ title: 'Leave a voice note', summary: 'A short recording at a place.', decided: '- Ten seconds at most\n- Plays once on arrival', steps: '1. Start in capture.tsx', open_questions: 'Who can hear it? Suggest: friends', area: 'capture', size: 'big', ...over })

/** `script(request, tools)` is what the agents do. A build waits until `finish()` or until it is stopped. */
function setup({ saved, script = () => {} } = {}) {
  const calls = []
  const building = []
  const office = new Office({
    config: { name: 'Test HQ', project: 'Test', areas: ['map', 'capture', 'other'] }, saved,
    run: async (request) => {
      calls.push(request)
      const answer = { ok: true, text: 'Done.', sessionId: `s${calls.length}`, tokens: emptyTokens() }
      if (request.kind === 'build') await new Promise((done) => (building.push(done), request.signal.addEventListener('abort', done)))
      else if (own(request).sign_off) own(request).sign_off.run({ decision: 'pass', remark: 'Good.' })
      return { ...answer, ...(await script(request, own(request))) }
    },
    readPlan: async () => ({ available: true, windows: [] }),
    workspace: {
      warm: async () => {}, readingRoom: async () => '/reading', describe: async () => 'map', prepare: async (job, desk) => ({ cwd: `/desks/${desk}` }),
      since: async () => '', finish: async () => ({ head: 'a', stat: '', files: ['mobile/a.ts'], diff: '+a' }), check: async () => [{ name: 'Tests', ok: true, ms: 5 }],
      ship: async () => ({ url: 'https://github.com/a/b/pull/1', opened: true, number: 1, sha: 'a' }), merge: async () => 'MERGED', release: async () => {}, discard: async () => {}, outcome: async () => 'OPEN',
    },
  })
  return { office, calls, finish: () => building.splice(0).forEach((done) => done()) }
}
const job = (office, over = {}) => office.addJob({ title: 'A', brief: 'b', dept: 'coding', lane: 'fix', area: 'map', ...over })
const here = (office) => office.conference.present().map((p) => p.id)
const quiet = (office) => until(() => office.stops.size === 0 && !office.state.conference?.voice, 'quiet')
const lines = (office) => office.state.chat.filter((c) => c.room === 'conference').map((c) => c.text)

test('whoever is called in stays and gets no work until the owner lets them leave', async () => {
  const { office, calls } = setup()
  await office.act({ type: 'call', room: 'coding' })
  assert.deepEqual(here(office), ['ravi', 'elle', 'bruno', 'iris'])
  const waiting = job(office)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(waiting.status, 'queued', 'every builder is in the meeting')
  assert.equal(calls.length, 0, 'calling people in uses no tokens')
  await office.act({ type: 'letLeave', id: 'elle' })
  assert.equal(waiting.staffId, 'elle')
  assert.deepEqual(here(office), ['ravi', 'bruno', 'iris'])
  await office.act({ type: 'letLeave' })
  assert.equal(office.state.conference, null)
  assert.equal(office.person('ravi').status, 'idle')
  await assert.rejects(office.act({ type: 'letLeave' }), /Nobody is in/)
})

test('the board, the reviews and Theo go on without those in the meeting', async () => {
  const { office, calls } = setup()
  await office.act({ type: 'call', room: 'board' })
  await assert.rejects(office.act({ type: 'plan' }), /Theo is in the Conference Room/)
  office.setting({ autopilot: true })
  assert.ok(!lines(office).some((l) => /could not plan/.test(l)) && !office.planning)
  office.takeIdea(office.person('theo'), 'build', { title: 'T', why: 'w', plan: 'p', area: 'map', size: 'feature', urgent: 'no' })
  office.pump()
  assert.equal(calls.length, 0)
  assert.deepEqual(here(office), ['theo', 'vera', 'otis', 'june'])
})

test('someone at work finishes first, and then comes', async () => {
  const { office, finish } = setup()
  const work = job(office)
  await until(() => office.inboxes.size, 'at work')
  await office.act({ type: 'call', ids: [work.staffId, 'noor'] })
  assert.deepEqual(here(office), ['noor'])
  finish()
  await until(() => work.status === 'ready', 'finished')
  await until(() => here(office).length === 2, 'arrived')
  assert.equal(office.person(work.staffId).status, 'meeting')
})

test('someone at work can be brought in at once, and goes on after the meeting', async () => {
  const { office, calls, finish } = setup()
  const work = job(office)
  const builder = work.staffId
  await until(() => office.inboxes.size, 'at work')
  await assert.rejects(office.act({ type: 'bringNow', id: builder }), /not called/)
  await office.act({ type: 'call', ids: [builder] })
  await office.act({ type: 'bringNow', id: builder })
  await until(() => here(office).includes(builder), 'in the room')
  office.pump()
  assert.equal(work.status, 'queued', 'nobody else takes it meanwhile')
  await office.act({ type: 'letLeave' })
  await until(() => calls.filter((c) => c.kind === 'build').length === 2, 'going on')
  assert.equal(work.staffId, builder)
  assert.match(work.notes.at(-1), /called you to a meeting/)
  finish()
  await until(() => work.status === 'ready', 'finished')
})

test('one run at a time speaks for the table, remembers the meeting, and can change nothing', async () => {
  const { office, calls } = setup({ script: (r, t) => {
    if (!t.say_in_meeting) return
    assert.match(t.say_in_meeting.run({ who: 'Gus', says: 'x' }), /not at the table/)
    assert.match(t.write_proposal.run(plan()), /Only when the owner asks/)
    t.say_in_meeting.run({ who: 'Elle', says: 'On the map.' })
    t.say_in_meeting.run({ who: 'Theo', says: 'Or in the list.' })
  } })
  await assert.rejects(office.act({ type: 'talk', to: 'conference', text: 'Hi' }), /Call someone in/)
  await office.act({ type: 'call', ids: ['elle', 'theo'] })
  await office.act({ type: 'talk', to: 'conference', text: 'Where should it show?' })
  await office.act({ type: 'talk', to: 'conference', text: 'And at night?' })
  await until(() => calls.length === 1, 'first')
  await until(() => calls.length === 2, 'second')
  await quiet(office)
  assert.deepEqual(calls.map((c) => [c.kind, c.resume]), [['study', undefined], ['study', 's1']])
  assert.deepEqual(Object.keys(own(calls[0])), ['conference_room', 'say_in_meeting', 'write_proposal'])
  assert.match(calls[0].prompt, /Where should it show/)
  assert.equal(lines(office).filter((l) => l === 'On the map.').length, 2)
  assert.deepEqual(here(office).map((id) => office.person(id).status), ['meeting', 'meeting'])
})

test('a meeting that is no longer remembered goes on from what was said', async () => {
  const { office, calls } = setup({ script: (r, t) => (r.resume ? { ok: false, error: 'No conversation found' } : void t.say_in_meeting?.run({ who: 'Elle', says: 'Blue pins.' })) })
  await office.act({ type: 'call', ids: ['elle'] })
  await office.act({ type: 'talk', to: 'conference', text: 'Which colour?' })
  await until(() => lines(office).includes('Blue pins.'), 'an answer')
  await quiet(office)
  await office.act({ type: 'talk', to: 'conference', text: 'Sure?' })
  await until(() => calls.length === 3, 'a second try')
  await quiet(office)
  assert.match(calls[2].prompt, /Owner: Which colour\?\n- Elle: Blue pins\./)
})

test('the proposal waits under Ideas on top of the usual number, and is built only after a yes', async () => {
  let id = null
  const { office, calls, finish } = setup({ script: (r, t) => {
    if (/asks for the proposal now/.test(r.prompt)) id = /as (p\d+)/.exec(t.write_proposal.run(plan(id ? { title: 'Second version', replaces: id } : {})))[1]
  } })
  office.setting({ maxIdeas: 1 })
  office.takeIdea(office.person('theo'), 'build', { title: 'T', why: 'w', plan: 'p', area: 'map', size: 'feature', urgent: 'no' })
  await quiet(office)
  await office.act({ type: 'call', ids: ['elle', 'theo'] })
  await office.act({ type: 'propose' })
  await until(() => id, 'a proposal')
  await quiet(office)
  const [proposal] = office.state.pitches
  assert.equal(office.openPitches().length, 2)
  assert.deepEqual(proposal.decided, ['Ten seconds at most', 'Plays once on arrival'])
  assert.deepEqual(proposal.open, ['Who can hear it? Suggest: friends'])
  assert.equal(proposal.by, 'Elle and Theo')
  assert.equal(office.state.jobs.length, 0)

  await office.act({ type: 'propose' })
  await until(() => proposal.title === 'Second version', 'a new version')
  await quiet(office)
  assert.equal(office.openPitches().length, 2, 'in the same place')

  await office.act({ type: 'approve', id: proposal.id })
  await until(() => calls.some((c) => c.kind === 'build'), 'being built')
  assert.match(calls.find((c) => c.kind === 'build').prompt, /Decided in the meeting:\n- Ten seconds at most/)
  assert.deepEqual(here(office).sort(), ['elle', 'theo'], 'a yes lets nobody leave')
  finish()
})

test('people come and leave when the owner says so in words, to them, a group or Mina', async () => {
  const words = { what: 'come in', who: '' }
  const { office, calls } = setup({ script: (r, t) => void (words.who && t.conference_room?.run({ ...words })) })
  const say = async (to, text, who, what = 'come in') => {
    Object.assign(words, { who, what })
    const n = calls.length
    office.talk({ to, text })
    await until(() => calls.length > n, 'heard')
    await quiet(office)
  }
  await say('noor', 'Come to the conference room', 'Noor')
  assert.deepEqual(here(office), ['noor'])
  await say('coding', 'All of you, conference room please', 'Coding')
  assert.equal(here(office).length, 5)
  await say('mina', 'Send in the board and Theo', 'the board and Theo')
  assert.equal(here(office).length, 9)
  await say('noor', 'A word in private?', '')
  assert.ok(!own(calls.at(-1)).take_on_work, 'planning only')
  assert.match(calls.at(-1).prompt, /for planning/)
  assert.ok(here(office).includes('noor'))
  await say('conference', 'Noor, you can go', 'Noor', 'leave')
  assert.ok(!here(office).includes('noor'))
  assert.equal(office.person('noor').status, 'idle')
})

test('letting everyone leave ends an answer under way', async () => {
  const { office } = setup({ script: (r, t) => t.say_in_meeting && new Promise((done) => r.signal.addEventListener('abort', () => done({ ok: false }))) })
  await office.act({ type: 'call', ids: ['elle'] })
  await office.act({ type: 'talk', to: 'conference', text: 'Hm' })
  await until(() => office.state.conference.voice && office.stops.size, 'thinking')
  await office.act({ type: 'letLeave' })
  await until(() => office.stops.size === 0, 'stopped')
  assert.equal(office.person('elle').status, 'idle')
  assert.equal(lines(office).at(-1), 'Everyone may leave. The meeting is over.')
})

test('there is a chair for everyone called in, and whoever does not fit stays outside', async () => {
  assert.equal(TABLE.length, CHAIRS)
  const { office } = setup()
  await office.act({ type: 'call', room: 'all' })
  assert.equal(here(office).length, CHAIRS)
  assert.match(lines(office).at(-1), /Mina and Gus stay outside/)
  await assert.rejects(office.act({ type: 'call', ids: ['gus'] }), /chairs are taken/)
})

test('a meeting goes on after the office was closed, and survives someone being fired', async () => {
  const { office } = setup()
  const ada = office.hire({ name: 'Ada', role: 'Animator', focus: 'motion', dept: 'coding' })
  await office.act({ type: 'call', ids: ['elle', ada.id] })
  const again = setup({ saved: JSON.parse(JSON.stringify(office.toSave())) }).office
  assert.equal(here(again).length, 2)
  assert.equal(again.person('elle').status, 'meeting')
  again.fire({ id: ada.id })
  assert.equal(here(again).length, 2, 'they may finish the meeting')
  await again.act({ type: 'letLeave' })
  assert.equal(again.person(ada.id), undefined)
})
