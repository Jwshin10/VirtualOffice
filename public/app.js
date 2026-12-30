// The page: meters, panels and dialogs around the office floor. It shows what the office says and
// sends back what the owner decides. Everything written by an agent is put in as text, never as HTML.

import { asDate, hourOf, partOf } from './daytime.js'
import { portrait } from './people.js'
import { badge } from './props.js'
import { createScene, REWARDS } from './scene.js'

const $ = (id) => document.getElementById(id)
const dialog = $('dialog')
let state = null
let act = async () => {}
let tab = 'ideas'
let sound = false
let audio = null
let trouble = ''

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'class') node.className = value
    else if (key in node) node[key] = value
    else node.setAttribute(key, value)
  }
  node.append(...children.flat().filter((c) => c != null && c !== false))
  return node
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const count = (n) => compact.format(n)
const spent = (t) => t.input + t.output + t.cacheWrite
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const when = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? clock(ms) : `${new Date(ms).toLocaleDateString([], { weekday: 'short' })} ${clock(ms)}`)
const span = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 3_600_000 ? `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s` : `${Math.floor(ms / 3_600_000)}h ${Math.round((ms % 3_600_000) / 60_000)}m`)
/** Where a job's time went, up to this moment. */
function stopwatch(job) {
  const times = { ...job.times }
  if (job.phase) times[job.phase] = (times[job.phase] ?? 0) + Date.now() - job.phaseAt
  return PHASES.filter(([k]) => times[k] >= 500).map(([k, word]) => `${word} ${span(times[k])}`).join(', ')
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const DEPTS = { front: 'Front desk', ideas: 'Planning', board: 'Board and reviews', coding: 'Coding', research: 'Research', marketing: 'Marketing', dock: 'Shipping', conference: 'Conference Room' }
const STATUS = { idle: 'Free', thinking: 'Thinking', working: 'Working', scouting: 'Planning', meeting: 'In a meeting' }
const JOB = { queued: 'Waiting to start', working: 'Being built', checking: 'Being checked', shipping: 'Going to GitHub', ready: 'Ready for you', merging: "Merging once GitHub's checks pass", held: 'Needs your yes', merged: 'Merged', filed: 'Read', stopped: 'Stopped', failed: 'Put aside', binned: 'Turned down' }
const LANE = { fix: 'quick fix', feature: 'feature', big: 'big feature' }
const MODES = { build: ['Build', 'New features'], polish: ['Polish', 'Better versions of what exists'] }
const PHASES = [['waiting', 'waited'], ['setup', 'set up'], ['building', 'built'], ['checking', 'checked'], ['shipping', 'sent']]

async function send(type, body = {}) {
  try {
    await act({ type, ...body })
    trouble = ''
    notice()
    return true
  } catch (error) {
    trouble = error.message
    notice()
    return false
  }
}
/** A button that can't be pressed twice while its order is on the way. */
const order = (label, type, body, cls = '') =>
  el('button', { type: 'button', class: cls, onclick: async (e) => {
    const button = e.currentTarget
    button.disabled = true
    if (!(await send(type, body))) button.disabled = false
  } }, label)

function chime(notes) {
  if (!sound || !audio) return
  notes.forEach((pitch, i) => {
    const [tone, volume, at] = [audio.createOscillator(), audio.createGain(), audio.currentTime + i * 0.11]
    tone.type = 'square'
    tone.frequency.value = pitch
    volume.gain.setValueAtTime(0.045, at)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.16)
    tone.connect(volume).connect(audio.destination)
    tone.start(at)
    tone.stop(at + 0.17)
  })
}

// ---- Top bar -------------------------------------------------------------------

function meter(name, left, note, live = false) {
  const on = left > 0 ? Math.max(1, Math.round(left / 5)) : 0
  const bar = el('div', { class: `bar ${left <= 5 ? 'out' : left <= 25 ? 'low' : ''}` })
  for (let i = 0; i < 20; i++) bar.append(el('i', { class: i < on ? `on${live && i === on - 1 ? ' now' : ''}` : '' }))
  return el('button', { type: 'button', class: 'meter', title: 'See where it went', onclick: () => open('usage') }, el('span', {}, el('b', {}, name), `${Math.round(left)}% left`), bar, el('span', {}, el('small', {}, note)))
}

/** The last days, today at the end, each with what was used then. */
function lastDays(n) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() - n + 1 + i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { date: d, label: dayName(d), input: 0, output: 0, cacheWrite: 0, cacheRead: 0, runs: 0, byDept: {}, ...state.usage.days[key] }
  })
}
const dayName = (d) => d.toLocaleDateString([], { month: 'short', day: 'numeric' })
function meters() {
  const { plan } = state.usage
  const list = []
  for (const w of (plan?.windows ?? []).slice(0, 2)) list.push(meter(w.name, 100 - w.percent, w.resetsAt ? `Resets ${when(w.resetsAt)}` : 'Your Claude plan', !list.length && state.usage.live > 0))
  if (!plan) list.push(el('p', { class: 'meter' }, 'Reading your Claude plan…'))
  else if (!plan.available) list.push(el('p', { class: 'meter', title: plan.note }, 'Plan limits are not available right now.'))
  $('meters').replaceChildren(...list)
}

function notice() {
  const text = trouble || (state?.hold ? state.hold : '')
  $('notice').hidden = !text
  $('notice').className = `notice ${trouble ? 'bad' : ''}`
  const unread = !trouble && state?.usage.plan && !state.usage.plan.available && !state.settings.withoutPlan
  $('notice').replaceChildren(...[text, unread && order('Work without it', 'setting', { withoutPlan: true })].filter(Boolean))
}

// ---- Panels --------------------------------------------------------------------

function health() {
  const bad = state.health?.lines.filter((l) => !l.ok) ?? []
  if (!bad.length) return null
  return el('article', { class: 'card' }, el('div', { class: 'between' }, el('h2', {}, 'Opening check'), order(state.health.checking ? 'Checking' : 'Check again', 'recheck', {})),
    ...bad.map((l) => el('div', {}, el('h3', {}, `${l.name}${l.needed ? '' : ' (optional)'}`), el('p', {}, l.note), l.detail && el('details', {}, el('summary', {}, 'Detail'), el('pre', {}, l.detail)))))
}

/** What kind of work it is, at a glance. */
const chips = (item) => el('p', { class: 'chips' }, item.meeting && el('span', { class: 'chip meet' }, 'from your meeting'), item.urgent && el('span', { class: 'chip urgent' }, 'urgent'), el('span', { class: `chip ${item.lane}` }, LANE[item.lane]), item.area && el('span', { class: 'chip' }, item.area))

const points = (name, lines) => el('div', { class: 'points' }, el('h4', {}, name), el('ul', {}, lines.map((l) => el('li', {}, l))))

function ideas() {
  const { settings, pitches, jobs } = state
  const open = pitches.filter((p) => p.status === 'open').reverse().sort((a, b) => Boolean(b.meeting) - Boolean(a.meeting) || b.urgent - a.urgent || a.at - b.at)
  const found = open.filter((p) => !p.meeting).length
  const later = pitches.filter((p) => p.status === 'later').length
  const next = jobs.filter((j) => j.status === 'queued').reverse()
  const planning = state.staff.find((s) => s.id === 'theo').status === 'scouting'
  return [
    health(),
    el('div', { class: 'between' }, el('h2', {}, 'Ideas for you'), planning ? el('span', { class: 'status scouting' }, 'Theo is planning') : found < settings.maxIdeas && !calledIn('theo') && order('Find ideas', 'plan', {})),
    ...open.map((p) => el('article', { class: 'card' },
      chips(p), el('h3', {}, p.title), el('p', {}, p.why),
      p.decided?.length > 0 && points('What you settled', p.decided),
      p.open?.length > 0 && points('Still open, with a suggestion', p.open),
      p.views?.length > 0 && el('ul', { class: 'views' }, p.views.map((v) => el('li', {}, portrait({ id: v.id, name: v.who }, 24), el('span', {}, el('b', { class: v.vote }, `${v.who}: ${v.vote}. `), v.says)))),
      el('details', {}, el('summary', {}, 'The plan'), el('p', { class: 'plan' }, p.plan), p.leftOut?.length > 0 && points('Not part of this', p.leftOut), p.meeting && el('p', { class: 'meta' }, `Written by ${p.by}.`)),
      el('div', { class: 'row' }, order('Approve', 'approve', { id: p.id }, 'main'), order('No thanks', 'dismiss', { id: p.id }), el('button', { type: 'button', class: 'quiet', onclick: () => answerWithNote(p) }, 'Answer with a note')))),
    later > 0 && el('p', { class: 'meta' }, `${later} more ${later === 1 ? 'comes' : 'come'} after these.`),
    !open.length && el('p', { class: 'empty' }, settings.autopilot ? 'None waiting. Nothing is built until you approve it here.' : 'None waiting. Autopilot is off, so Theo only looks for ideas when you ask.'),
    el('h2', {}, 'Approved, starting soon'),
    ...next.map((j) => el('article', { class: 'card' }, chips(j), el('h3', {}, j.title),
      el('details', {}, el('summary', {}, 'The plan'), el('p', { class: 'plan' }, j.brief)), calledIn(j.forId) && el('p', { class: 'meta' }, `${nameOf(j.forId)} goes on with this after your meeting.`), el('div', { class: 'row' }, order('Stop', 'stop', { id: j.id })))),
    !next.length && el('p', { class: 'empty' }, 'Nothing is waiting for a free desk.'),
  ]
}

function member(s) {
  return el('button', { type: 'button', class: `member ${s.bossId ? 'helper' : ''}`, onclick: () => about(s.id) }, portrait(s),
    el('span', {}, el('span', { class: 'between' }, el('b', {}, s.name), el('span', { class: `status ${s.status}` }, STATUS[s.status])),
      el('span', { class: 'meta' }, s.hired ? `${s.role}, hired${s.forTask ? ' for one task' : ''}` : s.role),
      s.task && el('span', {}, s.step ? `Step ${s.step.at} of ${s.step.of}: ${s.step.text}` : s.task),
      s.activity && el('code', {}, s.activity)))
}

function team() {
  const busy = state.staff.filter((s) => s.status !== 'idle').length
  const list = []
  for (const s of state.staff.filter((p) => !p.bossId).sort((a, b) => (b.status !== 'idle') - (a.status !== 'idle'))) {
    list.push(s)
    const under = (id) => state.staff.filter((h) => h.bossId === id).forEach((h) => (list.push(h), under(h.id)))
    under(s.id)
  }
  return [el('div', { class: 'between' }, el('h2', {}, "Who's on what"), el('span', { class: 'meta' }, `${busy} busy, ${state.staff.length - busy} free`)), ...list.map(member)]
}

function dock() {
  const rank = ['held', 'ready', 'merging', 'working', 'checking', 'shipping', 'failed', 'stopped', 'merged', 'filed', 'binned']
  const jobs = state.jobs.filter((j) => j.status !== 'queued').sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status) || b.at - a.at)
  return [
    el('h2', {}, 'Work'),
    ...jobs.map((j) => el('article', { class: 'card' },
      el('p', { class: 'chips' }, el('span', { class: `chip ${j.status}` }, JOB[j.status])),
      el('h3', {}, j.title),
      el('p', { class: 'meta' }, [j.by, LANE[j.lane], j.area, spent(j.tokens) ? `${count(spent(j.tokens))} tokens` : ''].filter(Boolean).join(', ')),
      stopwatch(j) && el('p', { class: 'meta time' }, el('time', { 'data-job': j.id }, stopwatch(j))),
      j.problem && el('p', {}, j.problem),
      j.status === 'held' && el('p', {}, `It changes ${j.sensitive.slice(0, 4).join(', ')}, which only you may approve.`),
      j.status === 'ready' && j.change && el('details', {}, el('summary', {}, 'What it does'), markdown(j.summary ?? ''), j.publishes && state.afterMerge && el('p', { class: 'meta' }, state.afterMerge)),
      j.verdict && el('p', { class: 'meta' }, `You said: ${j.verdict}`),
      el('div', { class: 'row' },
        j.status === 'ready' && j.change && order('Merge', 'merge', { id: j.id }, 'main'),
        ['ready', 'held'].includes(j.status) && el('button', { type: 'button', class: j.status === 'ready' && j.change ? '' : 'main', onclick: () => inspect(j.id) }, j.change ? 'Look at it' : 'Read it'),
        ['merged', 'filed'].includes(j.status) && el('button', { type: 'button', class: 'quiet', onclick: () => inspect(j.id) }, 'Look again'),
        ['working', 'checking'].includes(j.status) && order('Stop', 'stop', { id: j.id }),
        ['stopped', 'failed'].includes(j.status) && [order('Carry on', 'resume', { id: j.id }, 'main'), el('button', { type: 'button', onclick: () => throwAway(j) }, 'Throw away')]))),
    !jobs.length && el('p', { class: 'empty' }, 'Nothing yet. Work shows up here as soon as someone starts.'),
  ]
}

function notes() {
  const { lessons, handoffs } = state.notebook
  return [
    el('h2', {}, 'Office notebook'),
    el('p', { class: 'meta' }, 'Every agent reads this before starting, so nobody has to learn the same thing twice.'),
    ...lessons.map((l) => el('article', { class: 'card' }, el('p', {}, l.text), el('div', { class: 'between' }, el('span', { class: 'meta' }, `${l.area}, from ${l.by}`), order('Remove', 'forget', { id: l.id }, 'quiet')))),
    !lessons.length && el('p', { class: 'empty' }, 'No lessons yet.'),
    el('h2', {}, 'Last notes by area'),
    ...Object.entries(handoffs).sort((a, b) => b[1].at - a[1].at).map(([area, h]) => el('article', { class: 'card' }, el('h3', {}, area), el('p', { class: 'meta' }, `${h.by}, ${h.title}`), el('p', {}, h.text))),
    !Object.keys(handoffs).length && el('p', { class: 'empty' }, 'Builders leave a note when they finish.'),
  ]
}

const nameOf = (id) => state.staff.find((s) => s.id === id)?.name ?? { owner: 'you', office: 'The office' }[id] ?? 'a helper'

/** The last few things said, under the floor where there is room. The Talk tab has them all. */
let recentKey = ''
function recent() {
  const lines = state.chat.filter((c) => !['owner', 'office'].includes(c.from)).slice(-6).reverse()
  if (recentKey === (recentKey = lines[0]?.id ?? 'none')) return
  if (!lines.length) return $('recent').replaceChildren(el('p', {}, 'Quiet so far.'))
  $('recent').replaceChildren(...lines.map((c) => el('p', {}, portrait({ id: c.from, name: nameOf(c.from) }, 24), el('span', {}, el('b', {}, `${nameOf(c.from)}${c.to ? ` to ${nameOf(c.to)}` : ''}: `), c.text))))
}

/** Everyone at work, under the floor where there is room. */
let nowKey = ''
function now() {
  const busy = state.staff.filter((s) => s.status !== 'idle').sort((a, b) => (b.status === 'working') - (a.status === 'working'))
  if (nowKey === (nowKey = JSON.stringify(busy.map((s) => [s.id, s.status, s.task, s.step])) || 'none')) return
  $('now').replaceChildren(...busy.map((s) => el('button', { type: 'button', class: 'worker', onclick: () => about(s.id) }, portrait(s, 40),
    el('span', {}, el('span', { class: 'between' }, el('b', {}, s.name), el('span', { class: `status ${s.status}` }, STATUS[s.status])),
      el('span', { class: 'what' }, s.step?.text ?? s.task ?? s.role),
      s.step && el('span', { class: 'steps', title: `Step ${s.step.at} of ${s.step.of}` }, Array.from({ length: Math.min(s.step.of, 12) }, (_, i) => el('i', { class: i < s.step.at ? 'on' : '' })))))))
  if (!busy.length) $('now').append(el('p', { class: 'empty' }, state.settings.autopilot ? 'Everyone is free. Approve an idea and they start on it.' : 'Everyone is on a break. Turn on autopilot to start work.'))
}

// ---- Chats: one with each person, just the two of you, and the groups ----

const GROUPS = {
  all: ['Everyone', () => true],
  board: ['Board and Theo', (s) => s.dept === 'board' || s.id === 'theo'],
  ...Object.fromEntries(['coding', 'research', 'marketing'].map((id) => [id, [DEPTS[id], (s) => s.dept === id]])),
}
/** The chat of the meeting in the Conference Room. Who is in it is up to the owner. */
const MEETING = 'conference'
const CHAIRS = 12
const calledIn = (id) => state.conference?.people.find((p) => p.id === id)
const chatOf = (line) => line.room ?? (line.from === 'owner' ? line.to : line.from)
const linesOf = (id) => state.chat.filter((c) => chatOf(c) === id)
const people = () => state.staff.filter((s) => !s.temp)
const chatName = (id) => (id === MEETING ? 'Conference Room' : GROUPS[id]?.[0] ?? nameOf(id))

/** Who the message box speaks to, and whether the Talk tab shows that chat or the list of all of them. */
let talkTo = 'mina'
let inChat = false

/** The last line seen in each chat. Kept in the window's own storage; without it, everything counts as seen. */
let seen = null
const number = (id) => Number(id.slice(1))
const remember = () => {
  try {
    localStorage.setItem('seen', JSON.stringify(seen))
  } catch {
    // The marks then last until the window closes.
  }
}
function unread(id) {
  if (!seen) {
    try {
      seen = JSON.parse(localStorage.getItem('seen'))
    } catch {
      seen = null
    }
    if (!seen) {
      seen = { from: Math.max(0, ...state.chat.map((c) => number(c.id))) }
      remember()
    }
  }
  return linesOf(id).filter((c) => !['owner', 'office'].includes(c.from) && number(c.id) > (seen[id] ?? seen.from)).length
}
function markSeen(id) {
  if (!unread(id)) return
  seen[id] = number(linesOf(id).at(-1).id)
  remember()
}
const privateNews = () => people().reduce((sum, s) => sum + unread(s.id), unread(MEETING))

function chatRow(id, faces, about) {
  const last = linesOf(id).at(-1)
  const news = unread(id)
  const words = last ? `${last.from === 'owner' ? 'You: ' : last.from === 'office' ? '' : GROUPS[id] || id === MEETING ? `${nameOf(last.from)}: ` : ''}${last.text}` : about
  return el('button', { type: 'button', class: `chat ${news ? 'news' : ''}`, onclick: () => talkWith(id) },
    el('span', { class: 'faces' }, faces.slice(0, 3).map((s) => portrait(s, faces.length > 1 ? 26 : 38))),
    el('span', { class: 'words' }, el('span', { class: 'between' }, el('b', {}, chatName(id)), last && el('span', { class: 'meta' }, when(last.at))), el('span', { class: 'what' }, words)),
    news ? el('b', { class: 'count', title: `${news} new` }, String(news)) : null)
}

function chat() {
  if (!inChat) {
    const latest = (s) => linesOf(s.id).at(-1)?.at ?? 0
    const called = (state.conference?.people ?? []).map((p) => state.staff.find((s) => s.id === p.id)).filter(Boolean)
    return [
      el('h2', {}, 'Meeting'),
      el('div', { class: 'chats' }, chatRow(MEETING, called, 'Call people in and work out an idea with them.')),
      el('h2', {}, 'Groups'),
      el('div', { class: 'chats' }, Object.entries(GROUPS).map(([id, [, has]]) => {
        const members = people().filter(has)
        return chatRow(id, members, members.map((s) => s.name).join(', '))
      })),
      el('h2', {}, 'People'),
      el('div', { class: 'chats' }, people().sort((a, b) => latest(b) - latest(a)).map((s) => chatRow(s.id, [s], s.role))),
    ]
  }
  if (talkTo === MEETING) return conference()
  const group = GROUPS[talkTo]
  const members = group ? people().filter(group[1]) : []
  const lines = linesOf(talkTo)
  const asked = group ? members : people().filter((s) => s.id === talkTo)
  const outside = asked.filter((s) => !calledIn(s.id))
  return [
    el('div', { class: 'between' }, el('h2', {}, chatName(talkTo)), el('button', { type: 'button', class: 'quiet', onclick: allChats }, 'All chats')),
    el('p', { class: 'meta who' }, group ? `You, ${members.map((s) => s.name).join(', ')}` : 'Just the two of you.'),
    el('div', { class: 'row' }, outside.length
      ? el('button', { type: 'button', onclick: () => callIn(group ? { room: talkTo } : { ids: [talkTo] }) }, 'Call to the Conference Room')
      : el('button', { type: 'button', onclick: () => talkWith(MEETING) }, 'Go to the meeting')),
    !lines.length && el('p', { class: 'empty' }, group ? 'Quiet so far. Ask the group something below.' : `Say hello to ${chatName(talkTo)} below.`),
    ...lines.map(chatLine),
  ]
}

function chatLine(c) {
  if (c.from === 'office') return el('p', { class: 'aside' }, c.text)
  if (c.from === 'owner') return el('div', { class: 'line mine' }, el('div', {}, el('p', {}, c.text), el('span', { class: 'meta' }, when(c.at))))
  const to = c.to && c.to !== 'owner' ? ` to ${nameOf(c.to)}` : ''
  return el('div', { class: 'line' }, portrait({ id: c.from, name: nameOf(c.from) }, 30), el('div', {}, el('span', { class: 'meta' }, `${nameOf(c.from)}${to}, ${when(c.at)}`), el('p', {}, c.text)))
}

// ---- The Conference Room: people come when the owner calls them, and leave when the owner lets them ----

const proposals = () => state.pitches.filter((p) => p.meeting && p.meeting === state.conference?.at)

function conference() {
  const meeting = state.conference
  const lines = linesOf(MEETING)
  const title = el('div', { class: 'between' }, el('h2', {}, 'Conference Room'), el('button', { type: 'button', class: 'quiet', onclick: allChats }, 'All chats'))
  const choose = (label, cls) => el('button', { type: 'button', class: cls, onclick: choosePeople }, label)
  if (!meeting) {
    return [...lines.map(chatLine), el('div', { class: 'table' }, title,
      el('p', {}, 'Call in one person or a whole group. They stay until you let them leave, and they only plan: nothing gets built or changed. When you know what you want, ask for the proposal.'),
      el('div', { class: 'row' }, choose('Call people in', 'main')))]
  }
  const seats = meeting.people.map((p) => ({ ...p, person: state.staff.find((s) => s.id === p.id) })).filter((p) => p.person)
  const { voice } = meeting
  const waiting = proposals().filter((p) => p.status === 'open').length
  const canPause = (id) => state.jobs.some((j) => j.staffId === id && j.dept === 'coding' && ['working', 'checking'].includes(j.status))
  return [
    el('div', { class: 'table' }, title,
      el('div', { class: 'seats' }, seats.map(({ here, person }) => el('button', { type: 'button', class: here ? '' : 'away', title: `${person.name}, ${here ? 'at the table' : 'still at work'}`, onclick: () => about(person.id) }, portrait(person, 26), person.name)), seats.length < CHAIRS && choose('Call in more', 'more')),
      ...seats.filter((p) => !p.here).map(({ id, person }) => el('div', { class: 'between coming' }, el('span', {}, `${person.name} comes after: ${person.task || 'what they are doing'}`), canPause(id) && order('Bring them now', 'bringNow', { id }))),
      el('div', { class: 'row' },
        seats.some((p) => p.here) && el('button', { type: 'button', class: 'main', disabled: Boolean(voice), onclick: () => send('propose') }, 'Write the proposal'),
        el('button', { type: 'button', onclick: endMeeting }, 'Let everyone leave')),
      waiting > 0 && el('button', { type: 'button', class: 'quiet', onclick: () => open('ideas') }, `${plural(waiting, 'proposal')} under Ideas`)),
    ...lines.map(chatLine),
    voice && el('p', { class: 'aside' }, voice.activity ? `Looking something up: ${voice.activity}` : 'Thinking about it…'),
  ]
}

async function callIn(who) {
  if (!(await send('call', who))) return
  dialog.close()
  talkWith(MEETING)
}

/** Who should come: tick people one by one, or a group at once. */
function choosePeople() {
  const free = people().filter((s) => !calledIn(s.id))
  const boxes = new Map(free.map((s) => [s.id, el('input', { type: 'checkbox', id: `call-${s.id}`, onchange: () => counted() })]))
  const chairs = CHAIRS - (state.conference?.people.length ?? 0)
  const chosen = () => [...boxes].filter(([, box]) => box.checked).map(([id]) => id)
  const go = el('button', { type: 'button', class: 'main', onclick: () => callIn({ ids: chosen() }) })
  const left = el('p', { class: 'meta', role: 'status' })
  const counted = () => {
    const n = chosen().length
    go.textContent = n ? `Call in ${plural(n, 'person').replace('persons', 'people')}` : 'Call in'
    go.disabled = !n || n > chairs
    left.textContent = n > chairs ? `Only ${chairs} ${chairs === 1 ? 'chair is' : 'chairs are'} free. Untick ${n - chairs}.` : 'Someone at work finishes that first, unless you bring them in at once.'
  }
  const toggle = (has) => {
    const group = free.filter(has)
    const on = group.some((s) => !boxes.get(s.id).checked)
    for (const s of group) boxes.get(s.id).checked = on
    counted()
  }
  show(el('h2', {}, 'Who should come?'),
    el('div', { class: 'row' }, Object.values(GROUPS).map(([name, has]) => free.some(has) && el('button', { type: 'button', onclick: () => toggle(has) }, name))),
    el('div', { class: 'pick' }, free.map((s) => el('label', { htmlFor: `call-${s.id}` }, boxes.get(s.id), portrait(s, 34), el('span', {}, s.name, el('small', {}, s.status === 'idle' ? s.role : s.task))))),
    left, el('div', { class: 'row' }, go, closer('Cancel')))
  counted()
}

/** Asks first when the talk would end without a proposal. */
function endMeeting() {
  const talked = linesOf(MEETING).some((c) => c.from === 'owner' && c.at >= state.conference.at)
  if (!talked || proposals().length) return send('letLeave')
  const then = (label, type, cls) => el('button', { type: 'button', class: cls, onclick: async () => (await send(type)) && dialog.close() }, label)
  show(el('h2', {}, 'No proposal yet'), el('p', {}, 'Once everyone has left, they can no longer write one from this meeting. What was said stays in the chat.'),
    el('div', { class: 'row' }, then('Write the proposal first', 'propose', 'main'), then('Let everyone leave', 'letLeave', ''), closer('Cancel')))
}

let peopleKey = ''
function recipients() {
  const list = people()
  if (talkTo !== MEETING && !GROUPS[talkTo] && !list.some((s) => s.id === talkTo)) [talkTo, inChat] = ['mina', false]
  const key = talkTo + list.map((s) => s.id)
  if (key === peopleKey) return
  peopleKey = key
  const option = (id, label) => el('option', { value: id, selected: id === talkTo }, label)
  $('message').placeholder = talkTo === MEETING ? 'What do you want to work out?' : 'What do you need done?'
  $('to').replaceChildren(
    el('optgroup', { label: 'People' }, list.map((s) => option(s.id, s.id === 'mina' ? 'Mina, the manager' : `${s.name}, ${s.role.toLowerCase()}`))),
    el('optgroup', { label: 'Meeting' }, option(MEETING, 'Conference Room')),
    el('optgroup', { label: 'Groups' }, Object.entries(GROUPS).map(([id, [name]]) => option(id, name))))
}
function talkWith(id) {
  talkTo = id
  inChat = true
  recipients()
  open('chat')
  $('message').focus()
}
function allChats() {
  inChat = false
  panel()
  $('tab-chat').focus()
}

const PERIODS = { day: ['Today', 1], week: ['Week', 7], month: ['Month', 30], total: ['Total', 0] }
let period = 'day'

/** What the chosen period used: today, the last 7 or 30 days, or everything since the office began to count. */
function usedIn(id) {
  const { total } = state.usage
  if (id === 'total') {
    const [y, m, d] = (total.since ?? '').split('-').map(Number)
    return { ...total, name: total.since ? `Since ${dayName(new Date(y, m - 1, d))}, ${y}` : 'So far', from: 0 }
  }
  const list = lastDays(PERIODS[id][1])
  const sum = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, runs: 0, byDept: {} }
  for (const day of list) {
    for (const key of ['input', 'output', 'cacheWrite', 'cacheRead', 'runs']) sum[key] += day[key]
    for (const [dept, n] of Object.entries(day.byDept)) sum.byDept[dept] = (sum.byDept[dept] ?? 0) + n
  }
  return { ...sum, name: id === 'day' ? 'Today' : `Last ${list.length} days`, from: list[0].date.getTime() }
}

function usage() {
  const { plan, log, live } = state.usage
  const sum = usedIn(period)
  const days = lastDays(period === 'day' ? 14 : PERIODS[period][1] || 30).map((d) => ({ label: d.label, used: spent(d) }))
  const top = Math.max(1, ...days.map((d) => d.used))
  const most = Math.max(1, ...Object.values(sum.byDept))
  const done = log.filter((l) => l.at >= sum.from)
  const choose = (id) => {
    period = id
    panel()
    $(`use-${id}`).focus()
  }
  const reread = `Another ${count(sum.cacheRead)} were re-reads from cache, which weigh far less and aren't in this number.`
  return [
    el('h2', {}, 'Usage'),
    el('div', { class: 'mode', role: 'radiogroup', 'aria-label': 'Which days to count' }, Object.entries(PERIODS).map(([id, [label]]) =>
      el('button', { type: 'button', role: 'radio', id: `use-${id}`, 'aria-checked': String(id === period), title: usedIn(id).name, onclick: () => choose(id) }, label))),
    el('div', {}, el('p', { class: 'total' }, `${count(spent(sum) + live)} used`), el('p', {}, `${sum.name}, in ${sum.runs} ${sum.runs === 1 ? 'piece' : 'pieces'} of work${live ? `, with ${count(live)} by work under way` : ''}.`), el('p', { class: 'meta' }, reread)),
    el('div', {}, el('h3', {}, 'Your Claude plan'),
      ...(plan?.windows ?? []).map((w) => el('p', {}, `${w.name}: ${Math.round(100 - w.percent)}% left${w.resetsAt ? `, resets ${when(w.resetsAt)}` : ''}`)),
      plan && !plan.available && el('p', {}, plan.note),
      el('p', { class: 'meta' }, 'Claude reports plan limits as a percentage, not as a number of tokens. They include everything you do with Claude, not only this office.')),
    Object.keys(sum.byDept).length > 0 && el('div', { class: 'split' }, el('h3', {}, `${sum.name} by department`), ...Object.entries(sum.byDept).sort((a, c) => c[1] - a[1]).map(([d, n]) => {
      const bar = el('i')
      bar.style.width = `${(n / most) * 100}%`
      return el('div', {}, el('span', { class: 'between' }, DEPTS[d], el('code', {}, count(n))), bar)
    })),
    el('div', {}, el('h3', {}, period === 'total' ? 'Day by day, the last 30' : `Last ${days.length} days, day by day`), el('div', { class: 'days', role: 'img', 'aria-label': days.map((d) => `${d.label}: ${count(d.used)}`).join(', ') }, days.map((d) => {
      const bar = el('i', { title: `${d.label}: ${count(d.used)}` })
      bar.style.height = `${(d.used / top) * 100}%`
      return bar
    }))),
    el('h3', {}, 'Finished work'),
    ...done.slice(0, 60).map((l) => el('div', { class: 'log' }, el('span', {}, `${l.who}: ${l.title}`, el('span', { class: 'meta' }, ` ${when(l.at)}${l.ok ? '' : ', not finished'}`)), el('b', {}, `+${count(spent(l.tokens))}`))),
    !done.length && el('p', { class: 'empty' }, 'Each piece of work is added here when it ends.'),
  ]
}

const PANELS = {
  ideas: ['Ideas', ideas, 'idea', () => state.pitches.filter((p) => p.status === 'open').length + (state.health?.lines.some((l) => l.needed && !l.ok) ? 1 : 0)],
  dock: ['Work', dock, 'box', () => state.jobs.filter((j) => ['ready', 'held'].includes(j.status)).length],
  team: ['Team', team, 'team'],
  notes: ['Notes', notes, 'read'],
  chat: ['Talk', chat, 'chat', privateNews],
  usage: ['Usage', usage, 'chart'],
}

let drawn = ''
let shown = ''
let tabsKey = ''
function panel() {
  if (tab === 'chat' && inChat) markSeen(talkTo)
  const tabs = Object.entries(PANELS).map(([id, [label, , picture, number]]) => [id, label, picture, number?.()])
  if (tabsKey !== (tabsKey = tab + tabs)) {
    const held = document.activeElement?.closest('#tabs button')?.id
    $('tabs').replaceChildren(...tabs.map(([id, label, picture, n]) =>
      el('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(id === tab), onclick: () => (id === 'chat' && tab === 'chat' ? allChats() : open(id)) }, badge(picture), label, n ? el('b', {}, String(n)) : null)))
    if (held) $(held).focus()
  }
  // Leave the panel alone while nothing in it changed, so buttons and open folds don't jump.
  const about = { ideas: [state.pitches, state.jobs.map((j) => [j.id, j.status]), state.settings, state.health, state.conference?.people, state.staff.find((s) => s.id === 'theo').status], team: state.staff, dock: state.jobs.map((j) => [j.id, j.status, j.problem, j.by, j.tokens]), notes: state.notebook, chat: [talkTo, inChat, state.chat, people().map((s) => s.id), state.conference, state.conference && [proposals().map((p) => p.status), state.staff.map((s) => s.task)]], usage: [period, state.usage] }[tab]
  const key = tab + JSON.stringify(about)
  if (key === drawn) return
  const box = $('panel')
  const view = tab + (tab === 'chat' && inChat ? talkTo : '')
  const sameTab = shown === view
  shown = view
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  const keep = box.scrollTop
  const unfolded = [...box.querySelectorAll('article')].filter((a) => a.querySelector('details')?.open).map((a) => a.querySelector('h3')?.textContent)
  drawn = key
  box.setAttribute('aria-labelledby', `tab-${tab}`)
  box.replaceChildren(...PANELS[tab][1]().flat().filter(Boolean))
  for (const a of box.querySelectorAll('article')) if (unfolded.includes(a.querySelector('h3')?.textContent) && a.querySelector('details')) a.querySelector('details').open = true
  box.scrollTop = tab === 'chat' && inChat && (atEnd || !sameTab) ? box.scrollHeight : sameTab ? keep : 0
}

function open(id) {
  tab = id
  panel()
}

function modes() {
  $('mode').replaceChildren(...Object.entries(MODES).map(([id, [label, does]]) =>
    el('button', { type: 'button', role: 'radio', 'aria-checked': String(state.settings.mode === id), title: does, onclick: () => send('setting', { mode: id }) }, label)))
  document.body.dataset.mode = state.settings.mode
}

// ---- Dialogs -------------------------------------------------------------------

function show(...children) {
  dialog.replaceChildren(...children.flat().filter(Boolean))
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
const closer = (label = 'Close') => el('button', { type: 'button', onclick: () => dialog.close() }, label)

function answerWithNote(p) {
  const note = el('textarea', { rows: 4, id: 'note' })
  const answer = (label, type, cls) => el('button', { type: 'button', class: cls, onclick: async () => (await send(type, { id: p.id, note: note.value })) && dialog.close() }, label)
  show(el('h2', {}, p.title), el('label', { htmlFor: 'note' }, 'What should they know before they start, or why not?'), note,
    el('div', { class: 'row' }, answer('Approve and start', 'approve', 'main'), answer('No thanks', 'dismiss', ''), closer('Cancel')))
}

/** Saying why is optional, but Theo reads it before pitching again. */
function throwAway(item) {
  const note = el('textarea', { rows: 3, id: 'note' })
  show(el('h2', {}, item.title), el('label', { htmlFor: 'note' }, 'Why not? You can leave this empty. It helps the next ideas fit you better.'), note,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'main', onclick: async () => (await send('bin', { id: item.id, note: note.value })) && dialog.close() }, 'Throw away'), closer('Cancel')))
}

function about(id) {
  const s = state.staff.find((p) => p.id === id)
  if (!s) return
  const mine = state.usage.log.filter((l) => l.who === s.name)
  show(el('div', { class: 'line' }, portrait(s, 64), el('div', {}, el('h2', {}, s.name), el('p', {}, `${s.role}. ${s.trait[0].toUpperCase()}${s.trait.slice(1).replace(/\.$/, '')}.`))),
    el('p', {}, el('span', { class: `status ${s.status}` }, STATUS[s.status]), s.task ? `: ${s.task}` : ''),
    s.activity && el('pre', {}, s.activity),
    mine.length > 0 && el('div', {}, el('h3', {}, 'Lately'), ...mine.slice(0, 6).map((l) => el('div', { class: 'log' }, el('span', {}, l.title), el('b', {}, `${count(spent(l.tokens))}`)))),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'main', onclick: () => (dialog.close(), talkWith(s.temp ? s.bossId ?? 'mina' : s.id)) }, s.temp && s.bossId ? `Talk to ${nameOf(s.bossId)} about this` : `Talk to ${s.name}`),
      !s.temp && (calledIn(s.id)
        ? el('button', { type: 'button', onclick: async () => (await send('letLeave', { id: s.id })) && dialog.close() }, 'Let them leave the meeting')
        : el('button', { type: 'button', onclick: () => callIn({ ids: [s.id] }) }, 'Call to the Conference Room')),
      s.hired && order(s.leaving ? 'Leaves the company after this' : 'End their job here', 'fire', { id: s.id }),
      s.jobId && ['thinking', 'working'].includes(s.status) && !s.bossId && el('button', { type: 'button', onclick: async () => (await send('stop', { id: s.jobId })) && dialog.close() }, 'Stop this work'), closer()))
}

/** Just enough Markdown for a report. Builds elements, so nothing in the text can run. */
function markdown(text) {
  const inline = (line) => line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).map((part) => {
    if (/^\*\*.+\*\*$/.test(part)) return el('b', {}, part.slice(2, -2))
    if (/^`.+`$/.test(part)) return el('code', {}, part.slice(1, -1))
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    return link ? el('a', { href: link[2], target: '_blank', rel: 'noopener noreferrer' }, link[1]) : part
  })
  const box = el('div', { class: 'report' })
  for (const block of text.split(/```/).entries()) {
    if (block[0] % 2) {
      box.append(el('pre', {}, block[1].replace(/^\w*\n/, '')))
      continue
    }
    let list = null
    for (const line of block[1].split('\n')) {
      const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/)
      if (item) {
        if (!list) box.append((list = el('ul')))
        list.append(el('li', {}, inline(item[1])))
        continue
      }
      list = null
      if (/^#+\s/.test(line)) box.append(el('h3', {}, inline(line.replace(/^#+\s/, ''))))
      else if (line.trim()) box.append(el('p', {}, inline(line)))
    }
  }
  return box
}

function inspect(id) {
  const j = state.jobs.find((job) => job.id === id)
  const note = el('textarea', { rows: 3, id: 'note' })
  const open = ['ready', 'held'].includes(j.status)
  const done = async (type, body) => (await send(type, { id, ...body })) ? dialog.close() : show(el('h2', {}, 'That did not work'), el('p', {}, trouble), el('div', { class: 'row' }, closer()))
  const button = (label, cls, run) => el('button', { type: 'button', class: cls, onclick: (e) => ((e.currentTarget.disabled = true), run()) }, label)
  show(
    el('h2', {}, j.title),
    el('p', { class: 'meta' }, `${j.by}, ${LANE[j.lane]}, ${count(spent(j.tokens))} tokens. ${stopwatch(j)}`),
    markdown(j.report ?? j.summary ?? ''),
    j.pr?.url && el('p', {}, el('a', { href: j.pr.url, target: '_blank', rel: 'noopener' }, j.pr.opened ? 'See it on GitHub' : 'Create the pull request on GitHub yourself')),
    j.checks?.length > 0 && el('p', { class: 'meta' }, `Checks passed: ${j.checks.map((c) => `${c.name.toLowerCase()} ${span(c.ms)}`).join(', ')}.`),
    j.review && el('p', {}, el('b', {}, `${j.review.by} reviewed it: `), j.review.remark),
    j.change && el('details', {}, el('summary', {}, `What changed: ${plural(j.change.files.length, 'file')}`), el('pre', {}, j.change.diff.split('\n').map((line) => el('span', { class: line.startsWith('@@') ? 'hunk' : /^\+(?!\+\+)/.test(line) ? 'add' : /^-(?!--)/.test(line) ? 'del' : '' }, `${line}\n`)))),
    open && [
      j.status === 'held' && el('p', {}, `This changes ${j.sensitive.join(', ')}. Your yes sends it to GitHub as a pull request. It is not merged.`),
      el('div', { class: 'row' },
        j.status === 'held' ? button('Yes, send it to GitHub', 'main', () => done('allow')) : j.change ? [button('Merge', 'main', () => done('merge')), j.pr?.url && !j.pr.opened && button('I merged it on GitHub', '', () => done('finished'))] : button('Done reading', 'main', () => done('finished')),
        el('button', { type: 'button', onclick: () => throwAway(j) }, 'Not for me'), closer('Later')),
      j.status === 'ready' && j.publishes && state.afterMerge && el('p', { class: 'meta' }, state.afterMerge),
      el('label', { htmlFor: 'note' }, 'Or say what should change'), note,
      el('div', { class: 'row' }, el('button', { type: 'button', onclick: () => note.value.trim() ? done('sendBack', { note: note.value }) : note.focus() }, 'Send back')),
    ],
    !open && el('div', { class: 'row' }, closer()),
  )
}

function settings() {
  const s = state.settings
  const number = (key, label, help) => el('label', {}, el('span', {}, label, el('small', {}, help)), el('input', { type: 'number', name: key, value: s[key], min: 0 }))
  const model = (key, label, help) => el('label', {}, el('span', {}, label, el('small', {}, help)), el('select', { name: `model-${key}` }, [['haiku', 'Haiku, lightest'], ['sonnet', 'Sonnet, balanced'], ['opus', 'Opus, strongest and heaviest']].map(([v, l]) => el('option', { value: v, selected: s.models[key] === v }, l))))
  const form = el('form', { onsubmit: async (e) => {
    e.preventDefault()
    const f = new FormData(form)
    const body = { models: {} }
    for (const [k, v] of f) k === 'realTime' ? (body.realTime = v === 'yes') : k.startsWith('model-') ? (body.models[k.slice(6)] = v) : (body[k] = Number(v))
    if (await send('setting', body)) dialog.close()
  } },
  el('div', { class: 'fields' },
    number('stopAtPlanPercent', 'Stop at plan limit, %', 'Leaves the rest of your Claude plan for you.'),
    number('maxJobs', 'Jobs at once, up to 6', 'More is faster and uses your plan faster.'),
    number('maxWaiting', 'Rest when this many wait', 'No new ideas come while this many finished pieces wait for you.'),
    number('maxIdeas', 'Ideas at a time, up to 10', 'Theo finds more once you have answered most of them.'),
    model('builder', 'Who does the work', 'Used by the departments.'),
    model('reviewer', 'Who checks the work', 'Reviews each change before it reaches you.'),
    model('scout', 'Who finds ideas', 'Used by Theo, and in your meetings.'),
    model('talk', 'Who talks', 'Used by Mina, the groups and board meetings.'),
    el('label', {}, el('span', {}, 'Time outside', el('small', {}, 'Only changes how the city looks, and the clocks.')), el('select', { name: 'realTime' }, el('option', { value: 'no', selected: !s.realTime }, 'Office time, a day in 24 minutes'), el('option', { value: 'yes', selected: Boolean(s.realTime) }, 'Your real time')))),
  el('div', { class: 'row' }, el('button', { class: 'main' }, 'Save'), closer('Cancel')))
  show(el('h2', {}, 'Settings'), form)
}

let welcomed = false
function welcome() {
  if (welcomed || state.settings.autopilot || state.chat.length || state.jobs.length || dialog.open) return
  welcomed = true
  show(el('h2', {}, `Welcome to ${state.name}`),
    el('p', {}, `The people here build ${state.project} on their own: they find ideas, and once you approve one they build it, check each other's work and put it on GitHub. Nothing is built or merged without your yes.`),
    el('p', {}, 'The switch at the top sets what kind of ideas you get. Build is for new features. Polish makes what already exists better.'),
    el('p', {}, `They are real Claude agents, so their work counts toward your Claude plan. New work waits when a plan limit reaches ${state.settings.stopAtPlanPercent}%. You can change that in Settings.`),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'main', onclick: async () => {
      dialog.close()
      await send('setting', { autopilot: true })
    } }, 'Start working'), closer('Look around first')))
}

// ---- Keeping up ----------------------------------------------------------------

// When the office's own day began. Until the office opens it waits at seven in the morning.
let dayBegan = null
const hour = () => hourOf({ real: state?.settings.realTime, since: dayBegan })
const scene = createScene($('scene'), { onPick: about, onMeeting: () => talkWith(MEETING), hour })

const FACES = {
  morning: ['......#......', '.#...###...#.', '..#.#####.#..', '...#######...', '..#########..', '#############'],
  day: ['......#......', '.#....#....#.', '..#..###..#..', '....#####....', '...#######...', '##.#######.##', '...#######...', '....#####....', '..#..###..#..', '.#....#....#.', '......#......'],
  sunset: ['......#......', '..#..###..#..', '....#####....', '...#######...', '..#########..', '.............', '#############', '.............', '..#########..'],
  night: ['....####.....', '...###.......', '..###......#.', '.####........', '.####........', '.####....#...', '.#####.......', '..#####...##.', '...#########.', '.....#####...'],
}
/** The clock at the top. Its label says whose time it shows. */
function daytime() {
  const real = state.settings.realTime
  const [now, box] = [hour(), $('daytime')]
  const text = clock(asDate(now))
  if (box.dataset.shows === `${real}${text}`) return
  box.dataset.shows = `${real}${text}`
  box.title = real ? 'Your real time. The city outside follows it. You can change that in Settings.' : 'Only the city outside follows this time: a day in the office takes 24 minutes. Everything else here shows your real time.'
  box.querySelector('span').textContent = real ? 'Real time' : 'Office time'
  box.querySelector('time').textContent = text
  const part = partOf(now)
  const paint = box.querySelector('canvas').getContext('2d')
  paint.clearRect(0, 0, 13, 13)
  paint.fillStyle = { morning: '#ffbf8a', day: '#ffd95e', sunset: '#ff9160', night: '#e9e4ff' }[part]
  FACES[part].forEach((row, y) => [...row].forEach((c, x) => c === '#' && paint.fillRect(x, y + Math.floor((13 - FACES[part].length) / 2), 1, 1)))
}

const waiting = (s) => s.pitches.filter((p) => p.status === 'open').length + s.jobs.filter((j) => ['ready', 'held'].includes(j.status)).length

let opened = null
/** While the office is closed, only its button can be used. */
function lock(closed) {
  opened = !closed
  $('closed').hidden = !closed
  document.body.classList.toggle('shut', closed)
  for (const part of document.querySelectorAll('header, aside, .desk')) part.inert = closed
  if (closed) $('open').focus()
}

function update(next, isOpen) {
  const before = state
  state = next
  document.title = `${waiting(next) ? `(${waiting(next)}) ` : ''}${next.name}`
  $('name').textContent = next.name
  const busy = next.staff.filter((s) => s.status !== 'idle').length
  $('sub').textContent = `${next.staff.length} people, ${busy} busy`
  $('autopilot').setAttribute('aria-checked', String(next.settings.autopilot))
  $('autopilot').textContent = next.settings.autopilot ? 'Autopilot on' : 'Autopilot off'
  if (before) {
    if (next.stars > before.stars) chime([523, 659, 784, 1047])
    else if (waiting(next) > waiting(before)) chime([660, 880, 660])
    else if (next.usage.log[0]?.id !== before.usage.log[0]?.id) chime([784])
  }
  modes()
  recipients()
  meters()
  notice()
  panel()
  recent()
  now()
  if (isOpen) dayBegan ??= Date.now()
  daytime()
  scene.update(next, isOpen)
  if (opened === null) lock(!isOpen)
  if (opened) welcome()
}

$('open').addEventListener('click', () => {
  lock(false)
  dayBegan = Date.now()
  daytime()
  scene.enter()
  window.office.open()
})

const listed = (people) => new Intl.ListFormat('en').format(people.map((s) => s.name))
/** Asks before the window closes. It says what happens to work that isn't finished. */
window.office.onLeave(() => {
  const leave = $('leave')
  if (leave.open) return
  const onJob = (s) => state.jobs.some((j) => j.id === s.jobId && ['working', 'checking', 'shipping'].includes(j.status))
  const busy = state.staff.filter((s) => s.status !== 'idle')
  const [building, others] = [busy.filter(onJob), busy.filter((s) => !onJob(s) && !calledIn(s.id) && s.task !== 'Getting the desk ready')]
  const are = (people) => (people.length > 1 ? 'are' : 'is')
  leave.replaceChildren(...[
    el('h2', { id: 'leave-title' }, 'Close the Office?'),
    building.length && el('p', {}, `${listed(building)} ${are(building)} still on a job. It is saved, and they carry on when you open the office again.`),
    others.length && el('p', {}, `${listed(others)} ${are(others)} in the middle of a talk or a plan. That part would be lost.`),
    state.conference && el('p', {}, 'Your meeting in the Conference Room goes on when you open the office again.'),
    !building.length && !others.length && !state.conference && el('p', {}, 'Everyone is free. They will walk out, and then the app closes.'),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'main', onclick: () => {
        leave.close()
        dialog.close()
        lock(true)
        $('closed').hidden = true
        window.office.close(scene.leave())
      } }, 'Yes, close it'),
      el('button', { type: 'button', onclick: () => leave.close() }, 'Not yet')),
  ].filter(Boolean))
  leave.showModal()
})

$('autopilot').addEventListener('click', () => send('setting', { autopilot: !state.settings.autopilot }))
$('settings').addEventListener('click', settings)
$('sound').addEventListener('click', (e) => {
  sound = !sound
  audio ??= new AudioContext()
  e.currentTarget.textContent = sound ? 'Sound on' : 'Sound off'
  e.currentTarget.setAttribute('aria-pressed', String(sound))
  chime([660])
})
$('talk').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('message').value.trim()
  if (!text) return $('message').focus()
  if (await send('talk', { text, to: talkTo })) {
    $('message').value = ''
    talkWith(talkTo)
  }
})
// The message box is dragged by its top edge, or moved with the arrow keys. A double click makes it small again.
const SMALL = 62
function resizeBox(height) {
  // The panel above always keeps some room.
  const others = $('talk').offsetHeight - $('message').offsetHeight + $('tabs').offsetHeight + 120
  const most = Math.max(SMALL, Math.min($('talk').parentElement.clientHeight - others, innerHeight * 0.65))
  const now = Math.round(Math.min(most, Math.max(SMALL, height)))
  $('message').style.height = `${now}px`
  $('grip').setAttribute('aria-valuenow', String(now))
  $('grip').setAttribute('aria-valuemax', String(Math.round(most)))
}
$('grip').addEventListener('pointerdown', (e) => {
  const [from, height] = [e.clientY, $('message').offsetHeight]
  const move = (to) => resizeBox(height + from - to.clientY)
  e.currentTarget.setPointerCapture(e.pointerId)
  e.currentTarget.addEventListener('pointermove', move)
  e.currentTarget.addEventListener('lostpointercapture', (end) => end.currentTarget.removeEventListener('pointermove', move), { once: true })
})
$('grip').addEventListener('dblclick', () => resizeBox(SMALL))
$('grip').addEventListener('keydown', (e) => {
  const step = { ArrowUp: 24, ArrowDown: -24 }[e.key]
  if (!step) return
  e.preventDefault()
  resizeBox($('message').offsetHeight + step)
})
window.addEventListener('resize', () => resizeBox($('message').offsetHeight))
resizeBox(SMALL)
$('to').addEventListener('change', (e) => talkWith(e.target.value))
$('message').addEventListener('keydown', (e) => {
  // While Korean or Japanese is being composed, Enter finishes the letter instead of sending.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('talk').requestSubmit()
  }
})
$('panel').addEventListener('keydown', (e) => e.key === 'Escape' && $('message').focus())

act = async (body) => {
  const { error } = await window.office.act(body)
  if (error) throw new Error(error)
}
window.office.onState(update)

// The clock and the stopwatch run on their own, so the rest of the page stays still.
setInterval(() => {
  if (state) daytime()
  for (const node of document.querySelectorAll('time[data-job]')) {
    const job = state.jobs.find((j) => j.id === node.dataset.job)
    if (job?.phase) node.textContent = stopwatch(job)
  }
}, 1000)
