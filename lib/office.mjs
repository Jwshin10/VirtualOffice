// The office itself: who is doing what, and what happens next.
// Nothing here touches the disk, the network or Claude. Those arrive as `run`, `workspace`
// and the rest, so the tests use this same file with stand-ins.

import { Conference, CONFERENCE } from './conference.mjs'
import { Inbox } from './inbox.mjs'
import { lookOf } from '../public/people.js'
import { DEPARTMENTS, ROOMS, STAFF, TEMP_NAMES } from './staff.mjs'
import * as prompts from './prompts.mjs'
import { builds, LANES, NAMING, SIZES, toolShapes } from './tools.mjs'

const MINUTE = 60_000
const KEEP = { chat: 60, meeting: 250, log: 200, pitches: 80, jobs: 60, days: 30, lessons: 30, hired: 6, names: 60 }
/** How much thought, how many steps and how much help each lane gets. */
const PACE = {
  fix: { effort: 'low', maxTurns: 60, helpers: false },
  feature: { effort: 'medium', maxTurns: 150, helpers: true },
  big: { effort: 'high', maxTurns: 250, helpers: true },
}
/** How long a look at the plan's limits counts when the next ones fail. */
const PLAN_LASTS = 60 * MINUTE
/** A builder keeps their memory for the next job only while it is recent and still small enough to be quick. */
const MEMORY = { minutes: 60, tokens: 80_000 }
/** The map stays the same for as long as Claude still has the instructions stored, so they are not paid for again. */
const MAP = { quiet: 55, old: 180 }
/** First try, then up to two rounds of corrections. After that the job is parked. */
const ROUNDS = 3
const DONE = ['merged', 'filed', 'binned']
const ACTIVE = ['working', 'checking', 'shipping']

export const DEFAULT_SETTINGS = {
  autopilot: false, // turned on by the welcome screen, so nothing is spent before the owner says so
  mode: 'build',
  maxJobs: 3,
  maxWaiting: 5,
  maxIdeas: 3,
  stopAtPlanPercent: 60,
  realTime: false, // the city outside has its own day of 24 minutes, unless the owner wants the real time of day
  models: { builder: 'sonnet', reviewer: 'opus', scout: 'sonnet', talk: 'haiku' },
}

const LIMITS = { maxJobs: [1, 6], maxWaiting: [1, 30], maxIdeas: [1, 10], stopAtPlanPercent: [10, 100] }

export const emptyTokens = () => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 })
/** The tokens worth counting. Re-read cache is far cheaper, so it is shown apart. */
export const spent = (t) => t.input + t.output + t.cacheWrite

export function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const clip = (text, max) => {
  const t = String(text ?? '').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** Which chat a line belongs to: a group, or the owner's chat with one person. */
export const chatOf = (line) => line.room ?? (line.from === 'owner' ? line.to : line.from)

/** Where people of the office speak to each other: their own group when they share one, or else in front of everyone. */
const sharedRoom = (...people) => Object.keys(ROOMS).find((id) => id !== 'all' && people.every((p) => p && ROOMS[id].has(p))) ?? 'all'

const sameName = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
const oneOf = (list) => list[Math.floor(Math.random() * list.length)]

/** A name in any language, or nothing when it can't be one. */
function tidyName(name) {
  const tidy = (name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’-]{0,23}$/u.test(tidy) ? tidy : null
}

/** Agents write "Name | what they do" for whoever they bring in. */
function named(text) {
  const [, name, task] = /^([^|]{1,24})\|(.+)$/s.exec(text ?? '') ?? []
  return name ? { name, task: task.trim() } : { task: text ?? '' }
}

/** Design was a department of its own once. Its work, ideas, people, chat and token counts belong to Coding now. */
function designJoinsCoding(saved) {
  const moved = (list, key) => list?.map((item) => (item[key] === 'design' ? { ...item, [key]: 'coding' } : item))
  const days = Object.entries(saved.usage?.days ?? {}).map(([day, { byDept, ...rest }]) => {
    const { design = 0, ...others } = byDept ?? {}
    return [day, { ...rest, byDept: design ? { ...others, coding: (others.coding ?? 0) + design } : others }]
  })
  return {
    ...saved,
    ...Object.fromEntries(['pitches', 'jobs', 'hired'].filter((name) => saved[name]).map((name) => [name, moved(saved[name], 'dept')])),
    ...(saved.chat && { chat: moved(moved(saved.chat, 'room'), 'to') }),
    ...(saved.usage && { usage: { ...saved.usage, days: Object.fromEntries(days), log: moved(saved.usage.log, 'dept') } }),
  }
}

/** Everything the kept days hold together, as a start for the count that never forgets. */
function sumOf(days) {
  const total = { ...emptyTokens(), runs: 0, byDept: {}, since: Object.keys(days).sort()[0] ?? null }
  for (const day of Object.values(days)) {
    for (const key of [...Object.keys(emptyTokens()), 'runs']) total[key] += day[key] ?? 0
    for (const [dept, n] of Object.entries(day.byDept ?? {})) total.byDept[dept] = (total.byDept[dept] ?? 0) + n
  }
  return total
}

export class Office {
  /** `guarded(files)` returns the files only the owner may approve changes to. `publishes(files)` says if merging them also publishes something. */
  constructor({ config, brief = '', run, workspace, readPlan, checkHealth = async () => [], guarded = () => [], publishes = () => false, saved, onChange = () => {}, now = Date.now }) {
    Object.assign(this, { config, brief, run, workspace, readPlan, checkHealth, guarded, publishes, onChange, now })
    this.stops = new Map() // staff id -> AbortController
    this.live = new Map() // staff id -> tokens so far in the current run
    this.inboxes = new Map() // staff id -> Inbox of the job they are building
    this.map = '' // the map of the code, made from the files
    this.mapAt = 0
    this.usedAt = 0 // when the shared instructions were last used
    this.conference = new Conference(this)
    this.state = this.restore(saved)
  }

  restore(saved) {
    if (saved) saved = designJoinsCoding(saved)
    const settings = { ...DEFAULT_SETTINGS, ...saved?.settings, models: { ...DEFAULT_SETTINGS.models, ...saved?.settings?.models } }
    delete settings.dailyBudget // there was one once
    const state = {
      name: this.config.name,
      project: this.config.project,
      afterMerge: this.config.afterMerge ?? '',
      settings,
      nextId: saved?.nextId ?? 1,
      stars: saved?.stars ?? 0,
      lens: saved?.lens ?? { build: 0, polish: 0 },
      planAfter: 0,
      pitches: saved?.pitches ?? [],
      jobs: saved?.jobs ?? [],
      chat: saved?.chat ?? [],
      notebook: saved?.notebook ?? { lessons: [], handoffs: {} },
      memories: saved?.memories ?? {},
      pastNames: saved?.pastNames ?? [], // who was here lately, so new people get other names
      health: null,
      usage: { days: saved?.usage?.days ?? {}, total: saved?.usage?.total ?? sumOf(saved?.usage?.days ?? {}), log: saved?.usage?.log ?? [], plan: null, live: 0 },
      hold: null,
      conference: null,
      staff: [...STAFF, ...(saved?.hired ?? [])].map((s) => ({ ...s, status: 'idle', task: '', activity: '', since: this.now() })),
    }
    // A meeting goes on after a break. Whoever was still on the way had their work saved, so they are here too.
    const called = state.staff.filter((s) => saved?.conference?.people.some((p) => p.id === s.id))
    if (called.length) {
      state.conference = { ...saved.conference, people: called.map(({ id }) => ({ id, here: true })) }
      for (const person of called) Object.assign(person, { status: 'meeting', task: 'Planning with you' })
    }
    // Work under way when the office closed is safe on its branch, so it goes back in the queue.
    for (const job of state.jobs) {
      if (job.status === 'merging') job.status = 'ready'
      if (!ACTIVE.includes(job.status)) continue
      this.phase(job, null)
      job.status = 'queued'
      job.notes.push('The office closed while this was under way. Look at what is already done, then carry on.')
    }
    // Ideas the first version started without asking. They need the owner's yes now too.
    for (const job of state.jobs.filter((j) => j.own && j.status === 'queued')) {
      if (job.place) {
        this.stopped(job, 'This started before you could approve it. Carry on if you want it.')
      } else {
        state.jobs.splice(state.jobs.indexOf(job), 1)
        const [why, plan] = job.brief.replace(/^Why: /, '').split('\n\nPlan: ')
        state.pitches.unshift({ id: job.id.replace('j', 'p'), at: job.at, by: 'Theo', title: job.title, why, plan: plan ?? '', brief: job.brief, mode: job.mode, area: job.area, dept: job.dept, specialist: job.specialist, lane: job.lane, urgent: job.urgent, status: 'open' })
      }
    }
    for (const job of state.jobs) delete job.own
    // Before there were groups, news stood between the answers of whoever brought it.
    for (const line of state.chat.filter((c) => c.room === undefined)) {
      const [from, to] = [line.from, line.to].map((id) => state.staff.find((s) => s.id === id))
      if (line.from === 'owner') line.room = null
      else if (line.to !== 'owner') line.room = to ? sharedRoom(from, to) : 'all'
      else if (line.from === 'theo' && line.text.endsWith('under Ideas.')) line.room = 'board'
      else line.room = /^(I put )?".+" (is|aside|turned|and|was|needed)|^I could not merge/.test(line.text) ? 'all' : null
    }
    for (const pitch of state.pitches) Object.assign(pitch, { lane: pitch.lane ?? 'big', urgent: pitch.urgent ?? false })
    this.fillTray(state)
    return state
  }

  /** What is written to disk. People are rebuilt on start. */
  toSave() {
    const { settings, nextId, stars, lens, pitches, jobs, chat, notebook, memories, pastNames, usage, conference } = this.state
    const hired = this.state.staff.filter((s) => s.hired).map(({ id, name, look, role, dept, trait, area, desk, forTask }) => ({ id, name, look, role, dept, trait, area, desk, forTask, hired: true }))
    const meeting = conference && { at: conference.at, people: conference.people.map(({ id }) => ({ id })), sessionId: conference.sessionId, context: conference.context }
    return { conference: meeting, settings, nextId, stars, lens, pitches, jobs, chat, notebook, memories, pastNames, hired, usage: { days: usage.days, total: usage.total, log: usage.log } }
  }

  changed() {
    this.state.usage.live = [...this.live.values()].reduce((sum, t) => sum + spent(t), 0)
    this.onChange(this.state)
  }

  id(prefix) {
    return `${prefix}${this.state.nextId++}`
  }

  person(id) {
    return this.state.staff.find((s) => s.id === id)
  }

  set(person, patch) {
    if (patch.status && patch.status !== person.status) person.since = this.now()
    Object.assign(person, patch)
    this.changed()
  }

  /** Someone is done with something: free again, or back at the table when the owner has called them in. */
  rest(person) {
    if (!this.conference.holds(person)) this.set(person, { status: 'idle', task: '', activity: '', jobId: null, step: null })
  }

  /**
   * Adds a line to a chat. Between the owner and one person it stays in their own chat, unless `room` names a
   * group. What people say to each other goes to a group they share.
   */
  say(from, text, to = null, room = null) {
    const { chat } = this.state
    if (!room && from !== 'owner' && to !== 'owner') room = to ? sharedRoom(this.person(from), this.person(to)) : 'all'
    const line = { id: this.id('c'), at: this.now(), from, to, room, text: clip(text, 4000) }
    chat.push(line)
    // A lively group must not push out what the owner and one person said.
    const same = chat.filter((c) => chatOf(c) === chatOf(line))
    if (same.length > (room === CONFERENCE ? KEEP.meeting : KEEP.chat)) chat.splice(chat.indexOf(same[0]), 1)
    const person = this.person(from)
    if (person) person.say = { text: clip(text, 90), at: line.at }
    this.changed()
  }

  // ---- Opening up -------------------------------------------------------------

  /** Tries everything a job needs, gets the desks ready, and then lets work start. */
  async open() {
    this.state.health = { checking: true, lines: this.state.health?.lines ?? [] }
    this.changed()
    const lines = await this.checkHealth().catch((error) => [{ name: 'Opening check', needed: true, ok: false, note: clip(error?.message ?? error, 400) }])
    this.state.health = { checking: false, lines }
    this.changed()
    await this.refreshPlan()
    if (!lines.some((l) => l.needed && !l.ok)) this.warmDesks()
  }

  /** Installs packages on the desks one after another, so the first jobs don't wait for it. */
  async warmDesks() {
    if (!this.state.settings.autopilot) return
    for (const person of this.builders().filter((s) => !s.hired)) {
      if (person.status !== 'idle' || this.warmed?.has(person.id)) continue
      ;(this.warmed ??= new Set()).add(person.id)
      this.set(person, { status: 'thinking', task: 'Getting the desk ready' })
      await this.workspace.warm(person.desk ?? person.id).catch(() => {}) // the job itself tries again and says what went wrong
      this.rest(person)
      this.pump()
    }
  }

  // ---- Usage ------------------------------------------------------------------

  today() {
    const { days } = this.state.usage
    const key = dayKey(this.now())
    if (!days[key]) {
      days[key] = { ...emptyTokens(), runs: 0, byDept: {} }
      for (const old of Object.keys(days).sort().slice(0, -KEEP.days)) delete days[old]
    }
    return days[key]
  }

  /** Adds one finished piece of work to the meter. */
  meter(person, title, tokens, ok) {
    const { log, total } = this.state.usage
    total.since ??= dayKey(this.now())
    for (const sum of [this.today(), total]) {
      for (const key of Object.keys(emptyTokens())) sum[key] += tokens[key] ?? 0
      sum.runs += 1
      sum.byDept[person.dept] = (sum.byDept[person.dept] ?? 0) + spent(tokens)
    }
    log.unshift({ id: this.id('u'), at: this.now(), who: person.name, dept: person.dept, title: clip(title, 90), tokens, ok })
    log.splice(KEEP.log)
  }

  async refreshPlan() {
    const { usage, settings } = this.state
    const plan = await this.readPlan().catch((error) => ({ available: false, windows: [], note: clip(error?.message ?? error, 200) }))
    // One failed look is no reason to stop: what was read lately still says enough.
    if (plan.available || !(usage.plan?.available && this.now() - usage.plan.at < PLAN_LASTS)) usage.plan = { ...plan, at: this.now() }
    if (plan.available) settings.withoutPlan = false
    this.changed()
    this.pump()
  }

  /** Why no new work may start right now, or null when it may. */
  block() {
    const { health, usage, settings } = this.state
    if (health?.checking) return 'The opening check is running.'
    const broken = health?.lines.find((l) => l.needed && !l.ok)
    if (broken) return `${broken.name}: ${broken.note}`
    if (usage.plan && !usage.plan.available && !settings.withoutPlan) return "I can't read how full your Claude plan is, so new work waits. I try again every few minutes."
    const full = (usage.plan?.windows ?? []).find((w) => w.percent >= settings.stopAtPlanPercent && !(w.resetsAt && w.resetsAt <= this.now()))
    if (full) return `Your ${full.name.toLowerCase()} is ${Math.round(full.percent)}% used, past the ${settings.stopAtPlanPercent}% stop line.`
    return null
  }

  /** Why the office may not look for new ideas by itself. Work the owner approved goes on. */
  ideasBlock() {
    const { jobs, settings } = this.state
    if (!settings.autopilot) return 'Autopilot is off.'
    const waiting = jobs.filter((j) => ['ready', 'held'].includes(j.status)).length
    if (waiting >= settings.maxWaiting) return `${waiting} finished pieces are waiting for you, so no new ideas come until you have looked at some.`
    return null
  }

  // ---- The stopwatch ----------------------------------------------------------

  /** Ends the part of the job that was running and starts the next one. Null stops the clock. */
  phase(job, name) {
    const now = this.now()
    job.times ??= {}
    if (job.phase) job.times[job.phase] = (job.times[job.phase] ?? 0) + now - job.phaseAt
    job.phase = name
    job.phaseAt = now
  }

  // ---- The notebook -----------------------------------------------------------

  lessons(area) {
    const { lessons } = this.state.notebook
    // Those about this part of the project first; all of them stay few enough to read.
    return [...lessons.filter((l) => l.area === area), ...lessons.filter((l) => l.area !== area)].slice(0, 15).map((l) => `${l.area}: ${l.text}`)
  }

  colleagues(except) {
    return this.state.jobs
      .filter((j) => ACTIVE.includes(j.status) && j !== except)
      .map((j) => `${j.by}: "${j.title}" (${j.area})${j.files?.length ? `, changing ${j.files.slice(-8).join(', ')}` : ''}`)
  }

  notebookTools(person, job) {
    const team = this.builders()
    const shapes = this.shapes()
    let left = 5
    return {
      ...this.ownerTool(person),
      add_lesson: {
        ...shapes.add_lesson,
        run: ({ area, lesson }) => {
          const { notebook } = this.state
          const text = clip(lesson, 200)
          if (notebook.lessons.some((l) => l.text.toLowerCase() === text.toLowerCase())) return 'That is already in the notebook.'
          notebook.lessons.unshift({ id: this.id('l'), at: this.now(), by: person.name, area, text })
          notebook.lessons.splice(KEEP.lessons)
          this.changed()
          return 'Written down.'
        },
      },
      message_colleague: {
        ...shapes.message_colleague,
        run: ({ who, message }) => {
          const other = team.find((s) => s.name === who)
          if (!other) return 'Nobody by that name is around.'
          if (other === person) return 'That is you.'
          if (left-- <= 0) return 'That is enough messages for one job. Use your own judgment now.'
          this.say(person.id, message, other.id)
          if (this.inboxes.get(other.id)?.push(`${person.name}, who is working on "${job.title}", says: ${message}\n\nIf it needs an answer, use message_colleague. Then carry on.`)) return `${who} has it. Carry on.`
          const note = Object.values(this.state.notebook.handoffs).filter((h) => h.staffId === other.id).sort((a, b) => b.at - a.at)[0]
          return note ? `${who} is not working now. Their last note, on "${note.title}": ${note.text}` : `${who} is not working now and left no notes.`
        },
      },
    }
  }

  /** For answering when the owner speaks to someone who is in the middle of their work. */
  ownerTool(person) {
    return {
      tell_owner: {
        ...this.shapes().tell_owner,
        run: ({ message }) => {
          this.say(person.id, message, 'owner', this.askedIn?.get(person.id))
          return 'They have it. Carry on.'
        },
      },
      conference_room: this.conference.tool(this.shapes().conference_room),
    }
  }

  /** Two builders in one file find out at once, instead of when their work is merged. */
  noteFile(person, job, file) {
    const root = job.place?.cwd.replaceAll('\\', '/')
    const full = String(file).replaceAll('\\', '/')
    const name = root && full.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? full.slice(root.length + 1) : null
    job.files ??= []
    if (!name || job.files.includes(name)) return
    job.files.push(name)
    for (const other of this.state.jobs) {
      if (other === job || !ACTIVE.includes(other.status) || !other.files?.includes(name)) continue
      this.inboxes.get(person.id)?.push(`From the office: ${other.by} is also changing ${name}, for "${other.title}". Keep your change there small.`)
      this.inboxes.get(other.staffId)?.push(`From the office: ${person.name} is now also changing ${name}, for "${job.title}". Keep your change there small.`)
    }
  }

  // ---- Running one agent ------------------------------------------------------

  shapes() {
    return toolShapes({ areas: this.config.areas, team: this.builders() })
  }

  /** The same tools in the same order for everyone who works in the code. Those that aren't theirs do nothing. */
  allTools(own) {
    return Object.fromEntries(Object.entries(this.shapes()).map(([name, shape]) => [name, own[name] ?? { ...shape, off: true, run: () => 'That is not part of this work.' }]))
  }

  /** Makes a new map after a quiet hour, when the stored instructions are gone anyway, or once it is hours old. */
  async refreshMap(cwd) {
    const now = this.now()
    if (this.map && now - this.usedAt < MAP.quiet * MINUTE && now - this.mapAt < MAP.old * MINUTE) return
    this.map = await this.workspace.describe(cwd)
    this.mapAt = now
  }

  system() {
    return prompts.commonSystem({ config: this.config, brief: this.brief, map: this.map })
  }

  async runAs(person, { title, activity = '', status = 'thinking', job = null, ...request }) {
    const stop = new AbortController()
    this.stops.set(person.id, stop)
    this.live.set(person.id, emptyTokens())
    this.set(person, { status, task: title, activity, jobId: job?.id ?? null, model: request.model, tools: 0 })
    const helpers = new Map()
    const inbox = new Inbox()
    if (request.kind !== 'talk') {
      this.inboxes.set(person.id, inbox)
      this.usedAt = this.now()
      request.officeTools = this.allTools(request.officeTools ?? {})
    }
    let result
    try {
      result = await this.run({ system: this.system(), title, ...request, inbox, signal: stop.signal, onEvent: (event) => this.onAgentEvent(person, helpers, status, job, event) })
    } catch (error) {
      result = { ok: false, text: '', error: clip(error?.message ?? error, 400), tokens: this.live.get(person.id) }
    }
    if (stop.signal.aborted) result = { ...result, ok: false, stopped: true, error: 'Stopped by you.' }
    for (const helper of helpers.values()) this.leave(helper)
    inbox.close()
    this.inboxes.delete(person.id)
    this.stops.delete(person.id)
    this.live.delete(person.id)
    this.meter(person, title, result.tokens ?? emptyTokens(), result.ok)
    // Between two parts of a job, the builder is still at it.
    if (job?.staffId === person.id && ACTIVE.includes(job.status)) this.set(person, { status: 'thinking', activity: '', step: null })
    else this.rest(person)
    this.refreshPlan()
    return result
  }

  onAgentEvent(person, helpers, busy, job, event) {
    const actor = event.helper ? helpers.get(event.helper) : person
    if (event.type === 'tokens') {
      this.live.set(person.id, event.tokens)
      if (event.context) person.context = event.context
      this.changed()
    } else if (event.type === 'helper-start') {
      const boss = helpers.get(event.parent) ?? person
      helpers.set(event.id, this.bringIn({ dept: person.dept, role: event.role || 'Helper', ...named(event.title), bossId: boss.id, jobId: person.jobId }))
    } else if (event.type === 'helper-end') {
      if (actor) {
        helpers.delete(event.helper)
        this.leave(actor)
      }
    } else if (actor) {
      if (event.type === 'tool') {
        this.set(actor, { status: ['scouting', 'meeting'].includes(busy) ? busy : 'working', activity: `${event.name}: ${clip(event.detail, 80)}`, tools: (actor.tools ?? 0) + 1 })
        if (event.file && job) this.noteFile(person, job, event.file)
      }
      if (event.type === 'thinking' && !['scouting', 'meeting'].includes(busy)) this.set(actor, { status: 'thinking' })
      if (event.type === 'step') this.set(actor, { step: event.step })
    }
  }

  /** No two people here share a name. */
  isTaken(name) {
    return [...this.state.staff.map((s) => s.name), 'Owner'].some((n) => sameName(n, name))
  }

  /** The wish of whoever brings someone in, or else a name from the list. Neither repeats a name that was here lately. */
  freeName(wish) {
    const { pastNames } = this.state
    const isNew = (n) => !this.isTaken(n) && !pastNames.some((p) => sameName(p, n))
    const name = [tidyName(wish)].find((n) => n && isNew(n)) ?? oneOf(TEMP_NAMES.filter(isNew)) ?? oneOf(TEMP_NAMES.filter((n) => !this.isTaken(n)))
    return this.remember(name)
  }

  remember(name) {
    this.state.pastNames = [name, ...this.state.pastNames].slice(0, KEEP.names)
    return name
  }

  /** Of a few looks for this name, the one least like anybody who is here now. */
  newLook(name) {
    const here = this.state.staff.map(lookOf)
    const alike = (look) => Math.max(...here.map((o) => 3 * (o.style === look.style) + 2 * (o.hair === look.hair) + 2 * (o.shirt === look.shirt) + (o.wear === look.wear) + (o.skin === look.skin)))
    const looks = Array.from({ length: 40 }, (_, look) => ({ look, alike: alike(lookOf({ name, look })) }))
    return looks.reduce((best, l) => (l.alike < best.alike ? l : best)).look
  }

  /** Extra hands for one moment: an agent's helper, or a stand-in when everyone is busy. */
  bringIn({ name: wish, dept, role, task = '', bossId = null, jobId = null }) {
    const id = this.id('t')
    const name = this.freeName(wish)
    const person = { id, name, look: this.newLook(name), role: clip(role, 30), dept, trait: 'focused', temp: true, bossId, jobId, status: 'thinking', task: clip(task, 120), activity: '', tools: 0, since: this.now() }
    this.state.staff.push(person)
    this.changed()
    return person
  }

  leave(person) {
    this.state.staff = this.state.staff.filter((s) => s.id !== person.id)
    this.conference.forget(person.id)
    this.changed()
  }

  // ---- Hiring -------------------------------------------------------------------

  /**
   * A new employee with a specialty. They take work given to them by name, and work in their own area.
   * Someone hired for one task leaves when it is done. An employee with nothing to do uses no tokens.
   * A name the owner chose is used as it is, or refused. A name an agent made up is only a wish.
   */
  hire({ name: wish, chosen = false, role, focus, dept, area = null, forTask = false }) {
    const hired = this.state.staff.filter((s) => s.hired)
    if (hired.length >= KEEP.hired) throw new Error(`There is room for ${KEEP.hired} extra employees. Let someone go first.`)
    if (!DEPARTMENTS[dept]) throw new Error('There is no such department.')
    if (chosen && !tidyName(wish)) throw new Error('A name can have up to 24 letters. Ask the owner for another one.')
    if (chosen && this.isTaken(tidyName(wish))) throw new Error(`Someone here is already called ${tidyName(wish)}. Nobody was hired. Tell the owner, and ask which other name they would like.`)
    const id = this.id('e')
    const name = chosen ? this.remember(tidyName(wish)) : this.freeName(wish)
    const person = { id, name, look: this.newLook(name), role: clip(role, 40), dept, trait: clip(focus, 400), area, forTask, hired: true, status: 'idle', task: '', activity: '', since: this.now() }
    // Guest desks are reused, so their packages are usually there already.
    if (builds(dept)) person.desk = Array.from({ length: KEEP.hired }, (_, i) => `guest-${i + 1}`).find((d) => !hired.some((h) => h.desk === d))
    this.state.staff.push(person)
    this.say('mina', `Welcome ${person.name}, our new ${person.role.toLowerCase()}!`)
    return person
  }

  /** Lets an employee go. Core members always stay. Someone at work finishes first. */
  fire({ id }) {
    const person = this.person(id)
    if (!person) throw new Error('Nobody by that name works here.')
    if (!person.hired) throw new Error(`${person.name} is a core member and always stays.`)
    for (const job of this.state.jobs) if (job.forId === id && job.status === 'queued') job.forId = null
    if (person.status !== 'idle') {
      person.leaving = true
      return this.changed()
    }
    delete this.state.memories[id]
    this.leave(person)
    this.say('mina', `Thank you, ${person.name}. We'll miss you!`)
    this.pump()
  }

  /** After work: people hired for one task go home, unless more is waiting for them. */
  goHome(person) {
    if (!person.hired || person.status !== 'idle' || !this.person(person.id)) return
    const { jobs } = this.state
    // Work the owner may still send back keeps nobody here: someone else can pick it up from the branch.
    if (person.leaving || (person.forTask && !jobs.some((j) => j.forId === person.id && ['queued', ...ACTIVE].includes(j.status)))) this.fire({ id: person.id })
  }

  // ---- Ideas ------------------------------------------------------------------

  openPitches() {
    return this.state.pitches.filter((p) => p.status === 'open')
  }

  /** Those Theo found by himself. Proposals from a meeting don't keep him from looking for more. */
  foundIdeas() {
    return this.openPitches().filter((p) => !p.meeting)
  }

  /** Puts only a few ideas in front of the owner at a time, the oldest first. The rest come later. */
  fillTray(state = this.state) {
    const waiting = state.pitches.filter((p) => ['open', 'later'].includes(p.status)).reverse().sort((a, b) => b.urgent - a.urgent || a.at - b.at)
    // A proposal the owner asked for in a meeting is always shown, on top of the usual number.
    waiting.filter((p) => p.meeting).forEach((p) => (p.status = 'open'))
    waiting.filter((p) => !p.meeting).forEach((p, i) => (p.status = i < state.settings.maxIdeas ? 'open' : 'later'))
  }

  /** What became of earlier ideas, so the next ones fit the owner better. */
  past() {
    const { pitches, jobs } = this.state
    const why = (note) => (note ? `. The owner said: ${note}` : '')
    return [
      ...jobs.slice(0, 40).map((j) => `[${{ merged: 'kept', binned: 'turned down', ready: 'finished, waiting for the owner' }[j.status] ?? j.status}] ${j.title}${why(j.verdict)}`),
      ...pitches.filter((p) => p.status !== 'approved').slice(0, 20).map((p) => `[${p.status === 'dismissed' ? 'turned down' : 'waiting for the owner'}] ${p.title}${why(p.note)}`),
    ]
  }

  planBlock() {
    if (this.planning) return 'Theo is already working on new ideas.'
    if (this.conference.seat(this.person('theo'))) return 'Theo is in the Conference Room with you. He looks for ideas again after you let him leave.'
    const open = this.foundIdeas().length
    if (open >= this.state.settings.maxIdeas) return `${open} ideas are waiting for your answer. Theo looks for more after that.`
    return this.block()
  }

  /** Theo looks for new ideas. Every one of them, big or small, waits for the owner's yes. */
  async plan() {
    const block = this.planBlock()
    if (block) throw new Error(block)
    this.planning = true
    const { state } = this
    const theo = this.person('theo')
    const { mode } = state.settings
    const lenses = prompts.lensesFor(this.config, mode)
    const lens = lenses[state.lens[mode]++ % lenses.length]
    let found = 0
    try {
      this.set(theo, { status: 'scouting', task: `Planning: ${prompts.MODES[mode].does}` })
      const cwd = await this.workspace.readingRoom()
      await this.refreshMap(cwd)
      const count = state.settings.maxIdeas - this.foundIdeas().length
      const result = await this.runAs(theo, {
        title: `Planning ${prompts.MODES[mode].does}: ${lens.split('.')[0]}`,
        status: 'scouting',
        kind: 'study',
        model: state.settings.models.scout,
        effort: 'medium',
        prompt: prompts.planPrompt({
          who: theo, mode, lens, count, past: this.past(), active: this.colleagues(), lessons: this.lessons(),
        }),
        cwd,
        maxTurns: 50,
        officeTools: {
          ...this.ownerTool(theo),
          pitch_idea: {
            ...this.shapes().pitch_idea,
            run: (idea) => {
              if (found >= count) return 'That is enough ideas for one round.'
              const answer = this.takeIdea(theo, mode, idea)
              if (answer.taken) found += 1
              return answer.text
            },
          },
        },
      })
      if (found) this.say('theo', `I have ${found === 1 ? 'an idea' : `${found} ideas`} for you, under Ideas.`, 'owner', 'board')
      if (!result.ok && !result.stopped) this.say('theo', `I had to stop planning: ${result.error}`, 'owner', 'board')
    } finally {
      this.planning = false
      if (theo.status !== 'idle') this.rest(theo)
      // After an empty round, look again later instead of asking the same question over and over.
      state.planAfter = this.now() + (found ? 2 : 45) * MINUTE
      this.pump()
    }
  }

  takeIdea(person, mode, { title, why, plan, improves, area, size, urgent, specialist }) {
    const isUrgent = urgent === 'yes'
    if (mode === 'build' && size === 'fix' && !isUrgent) return { text: 'The office is on Build, so fixes wait. Pitch something new instead.' }
    if (mode === 'polish' && !improves?.trim() && !isUrgent) return { text: 'The office is improving what already exists. Name the existing feature this improves.' }
    const brief = `Why: ${clip(why, 400)}${improves ? `\n\nImproves: ${clip(improves, 60)}` : ''}\n\nPlan: ${clip(plan, 1800)}`
    this.state.pitches.unshift({ id: this.id('p'), at: this.now(), by: person.name, title: clip(title, 90), why: clip(why, 400), plan: clip(plan, 1800), brief, mode, area, dept: 'coding', specialist, lane: size, urgent: isUrgent, status: 'open' })
    this.trim('pitches', (p) => !['open', 'later'].includes(p.status))
    this.fillTray()
    this.changed()
    return { taken: true, text: 'The owner will look at it.' }
  }

  trim(list, done) {
    const items = this.state[list]
    for (let i = items.length - 1; i >= 0 && items.length > KEEP[list]; i--) if (done(items[i])) items.splice(i, 1)
  }

  /**
   * The board says what it thinks of the ideas in front of the owner. One quick run speaks for all three
   * directors, and nothing waits for it: the owner can answer an idea before the board has.
   */
  boardSoon() {
    const ideas = this.openPitches().filter((p) => !p.views)
    const table = this.state.staff.filter((s) => s.dept === 'board' && !s.temp && s.status === 'idle')
    if (!ideas.length || !table.length || this.planning || this.meeting || this.block()) return
    this.meeting = true
    this.holdMeeting(ideas, table).catch((error) => console.error('The board meeting ended early:', error)).finally(() => {
      this.meeting = false
      for (const person of table) if (person.status === 'meeting') this.rest(person)
      this.pump()
    })
  }

  async holdMeeting(ideas, table) {
    const board = this.state.staff.filter((s) => s.dept === 'board' && !s.temp)
    for (const pitch of ideas) pitch.views = [] // asked once, also when it goes wrong
    for (const person of table) this.set(person, { status: 'meeting', task: 'Board meeting' })
    await this.runAs(table[0], {
      title: 'Board meeting',
      status: 'meeting',
      kind: 'talk',
      model: this.state.settings.models.talk,
      effort: 'low',
      system: `You work at ${this.config.name}. Write in plain, friendly sentences.`,
      prompt: prompts.boardPrompt({ board, ideas, config: this.config }),
      maxTurns: 6,
      officeTools: {
        share_views: {
          about: 'Write down what each director thinks of one idea.',
          fields: {
            idea: { type: 'choice', values: ideas.map((p) => p.id) },
            ...Object.fromEntries(board.flatMap((s) => [[`${s.id}_vote`, { type: 'choice', values: ['yes', 'no'] }], [`${s.id}_says`, { type: 'text', max: 110 }]])),
          },
          run: ({ idea, ...said }) => {
            const pitch = ideas.find((p) => p.id === idea)
            if (!pitch) return 'That idea is not on the table.'
            pitch.views = board.map((s) => ({ id: s.id, who: s.name, vote: said[`${s.id}_vote`], says: clip(said[`${s.id}_says`], 140) }))
            for (const view of pitch.views) if (table.some((s) => s.id === view.id)) this.set(this.person(view.id), { say: { text: view.says, at: this.now() } })
            return 'Written down.'
          },
        },
      },
    })
  }

  approve({ id, note }) {
    const pitch = this.openPitches().find((p) => p.id === id)
    if (!pitch) throw new Error('That idea is no longer open.')
    pitch.status = 'approved'
    this.fillTray()
    const { title, brief, area, mode, specialist, urgent, dept, lane } = pitch
    // A yes to a big idea covers the protected files it needs. A small one that turns out to need them asks again.
    this.addJob({ title, brief, dept, lane, area, mode, specialist, urgent, approved: lane === 'big', notes: note?.trim() ? [`From the owner: ${clip(note, 1000)}`] : [] })
  }

  dismiss({ id, note }) {
    const pitch = this.openPitches().find((p) => p.id === id)
    if (!pitch) throw new Error('That idea is no longer open.')
    pitch.status = 'dismissed'
    pitch.note = clip(note, 400)
    this.fillTray()
    this.pump()
  }

  // ---- Jobs -------------------------------------------------------------------

  job(id) {
    const job = this.state.jobs.find((j) => j.id === id)
    if (!job) throw new Error('That piece of work is gone.')
    return job
  }

  builders() {
    return this.state.staff.filter((s) => builds(s.dept) && !s.temp)
  }

  addJob({ title, brief, dept, lane = 'feature', area = 'other', mode = null, urgent = false, approved = false, forId = null, specialist = null, notes = [] }) {
    const job = { id: this.id('j'), at: this.now(), title: clip(title, 120), brief: clip(brief, 8000), dept, lane, area, mode, urgent, approved, forId, specialist: clip(specialist, 200) || null, notes, status: 'queued', tokens: emptyTokens(), times: {} }
    this.phase(job, 'waiting')
    this.state.jobs.unshift(job)
    this.trim('jobs', (j) => DONE.includes(j.status))
    this.changed()
    this.pump()
    return job
  }

  /** Queued work in the order it should start. */
  queue() {
    return this.state.jobs.filter((j) => j.status === 'queued').sort((a, b) => b.urgent - a.urgent || a.at - b.at)
  }

  /** Starts queued work while there is room for it. */
  pump() {
    const { jobs, settings } = this.state
    const block = this.block()
    this.state.hold = block ?? (settings.autopilot ? this.ideasBlock() : null)
    if (!block) {
      for (const job of this.queue()) {
        const active = jobs.filter((j) => ACTIVE.includes(j.status))
        if (active.length >= settings.maxJobs) break
        // Two jobs in the same part of the project would trip over each other.
        if (builds(job.dept) && job.area !== 'other' && active.some((j) => builds(j.dept) && j.area === job.area)) continue
        const person = this.pick(job)
        if (person) this.work(job, person).catch((error) => this.park(job, error))
      }
    }
    this.changed()
    this.planSoon()
    this.boardSoon()
  }

  /** Looks for more once the owner has answered most ideas, and approved work isn't piling up. */
  planSoon() {
    if (this.planBlock() || this.ideasBlock() || this.now() < this.state.planAfter) return
    if (this.foundIdeas().length * 2 >= this.state.settings.maxIdeas || this.queue().length > 1) return
    this.plan().catch((error) => this.say('theo', `I could not plan: ${clip(error?.message ?? error, 300)}`, 'owner', 'board'))
  }

  memoryOf(person, area) {
    const memory = this.state.memories[person.id]
    const fits = memory && memory.area === area && memory.context < MEMORY.tokens && this.now() - memory.at < MEMORY.minutes * MINUTE
    return fits ? memory : null
  }

  /** The person asked for, a specialist, whoever knows this part of the project, or else anyone who is free. */
  pick(job) {
    const asked = job.forId && this.person(job.forId)
    if (asked) return asked.status === 'idle' ? asked : null
    if (job.specialist && !job.staffId) {
      const { name, task } = named(job.specialist)
      const [role, ...focus] = task.split(':')
      try {
        const person = this.hire({ name, role: role.trim(), focus: focus.join(':').trim() || role, dept: job.dept, forTask: true })
        job.forId = person.id
        return person
      } catch {
        // No room for another employee: the builders do it themselves.
      }
    }
    const free = this.state.staff.filter((s) => s.dept === job.dept && !s.temp && s.status === 'idle' && (!s.hired || s.area === job.area || s.id === job.staffId))
    const before = free.find((s) => s.id === job.staffId) ?? free.find((s) => s.hired)
    if (!builds(job.dept)) return before ?? free[0] ?? this.bringIn({ dept: job.dept, role: 'Extra hands' })
    return before ?? free.find((s) => this.memoryOf(s, job.area)) ?? free.find((s) => !this.state.memories[s.id]) ?? free[0]
  }

  /** Puts aside work that can't go on, and says why. The next job starts. */
  park(job, error) {
    this.phase(job, null)
    job.status = 'failed'
    job.problem = clip(error?.message ?? error, 600)
    this.say('mina', `I put "${job.title}" aside: ${job.problem}`, 'owner', 'all')
    this.pump()
  }

  stopped(job, why) {
    this.phase(job, null)
    // Called into the Conference Room in the middle of it: the same person goes on after the meeting.
    if (job.pausedFor) {
      Object.assign(job, { status: 'queued', problem: null, forId: job.pausedFor, pausedFor: null })
      job.notes.push('The owner called you to a meeting while this was under way. Look at what is already done, then carry on.')
      return this.phase(job, 'waiting')
    }
    job.status = 'stopped'
    job.problem = why
  }

  async work(job, person) {
    // Take the desk now, so work that starts in the same moment goes to someone else.
    this.set(person, { status: 'thinking', task: job.title, jobId: job.id })
    const desk = person.desk ?? person.id
    // A memory only makes sense at the desk where it was made.
    const known = job.sessionId && job.staffId === person.id && job.desk === desk
    job.desk = desk
    Object.assign(job, { status: 'working', problem: null, stopWanted: false, pausedFor: null, staffId: person.id, by: person.name, files: [] })
    this.phase(job, 'setup')
    try {
      if (builds(job.dept)) await this.build(job, person, known)
      else await this.study(job, person)
    } finally {
      if (builds(job.dept) && job.place) {
        // Nothing half-done is lost: it stays on the job's branch.
        if (job.status !== 'ready') await this.workspace.finish(job, true).catch(() => {})
        await this.workspace.release(job).catch(() => {})
      }
      if (person.temp) this.leave(person)
      else this.rest(person)
      this.goHome(person)
      this.pump()
    }
  }

  async study(job, person) {
    const cwd = await this.workspace.readingRoom()
    this.phase(job, 'building')
    const result = await this.runAs(person, {
      title: job.title, job, kind: 'study', model: this.state.settings.models.builder, effort: 'medium', cwd, maxTurns: 100,
      prompt: prompts.jobPrompt({ who: person, job, fresh: true, config: this.config, colleagues: this.colleagues(job), lessons: this.lessons(job.area) }),
      officeTools: this.notebookTools(person, job),
    })
    this.addTokens(job, result.tokens)
    if (result.stopped) return this.stopped(job, 'You stopped this.')
    if (!result.ok) throw new Error(result.error || 'The work ended without an answer.')
    this.phase(job, null)
    job.report = clip(result.text, 12_000)
    job.status = 'ready'
    this.say(person.id, `"${job.title}" is ready to read.`, 'owner', job.dept)
  }

  async build(job, person, known) {
    const begun = Boolean(job.place)
    job.place = await this.workspace.prepare(job, job.desk)
    if (job.stopWanted) return this.stopped(job, 'You stopped this before it began.')
    // From the main version only. A map that differs from desk to desk would be paid for again at each one.
    if (!begun || !this.map) await this.refreshMap(job.place.cwd)

    const memory = known ? { sessionId: job.sessionId } : begun ? null : this.memoryOf(person, job.area)
    const handoff = this.state.notebook.handoffs[job.area]
    let prompt = known
      ? prompts.resumePrompt({ job })
      : prompts.jobPrompt({
          who: person, job, fresh: !memory, config: this.config, colleagues: this.colleagues(job), lessons: this.lessons(job.area),
          handoff: memory || !handoff ? null : `${handoff.by}, on "${handoff.title}": ${handoff.text}`,
        })
    if (begun && !known) prompt += '\n\nPart of this is already done on your branch. Look at git log and the changes since the main branch first.'
    let resume = memory?.sessionId

    for (let round = 1; ; round++) {
      this.phase(job, 'building')
      job.status = 'working'
      const { effort, maxTurns, helpers } = PACE[job.lane]
      const result = await this.runAs(person, {
        title: job.title, job, kind: 'build', helpers, effort, maxTurns, model: this.state.settings.models.builder,
        prompt, resume, cwd: job.place.cwd, officeTools: this.notebookTools(person, job),
      })
      this.addTokens(job, result.tokens)
      job.sessionId = result.sessionId ?? job.sessionId
      if (result.stopped) return this.stopped(job, 'You stopped this.')
      if (!result.ok) throw new Error(result.error || 'The work ended without an answer.')
      job.summary = clip(result.text, 6000)
      job.change = await this.workspace.finish(job)
      this.state.memories[person.id] = { sessionId: job.sessionId, area: job.area, context: person.context ?? Infinity, at: this.now() }
      if (!job.change) {
        this.phase(job, null)
        job.report = job.summary
        job.status = 'ready'
        this.say(person.id, `"${job.title}" needed no change. My note says why.`, 'owner', job.dept)
        return
      }

      this.phase(job, 'checking')
      job.status = 'checking'
      this.set(person, { status: 'thinking', task: `Waiting for checks: ${job.title}`, jobId: job.id })
      const stopChecks = new AbortController()
      this.stopChecks ??= new Map()
      this.stopChecks.set(job.id, stopChecks)
      const [checks, review] = await Promise.all([this.workspace.check(job, stopChecks.signal), this.review(job)])
      this.stopChecks.delete(job.id)
      if (job.stopWanted) return this.stopped(job, 'You stopped this during the checks.')
      job.checks = checks
      job.review = review
      const failed = checks.filter((c) => !c.ok)
      if (!failed.length && review.decision !== 'send_back') break
      if (round >= ROUNDS) {
        // A difference of opinion goes to the owner. Broken checks never do.
        if (!failed.length) break
        throw new Error(`These checks still fail after ${ROUNDS} tries: ${failed.map((c) => c.name.toLowerCase()).join(', ')}.`)
      }
      if (review.decision === 'send_back') this.say(review.staffId, `${person.name}, one more pass please: ${review.remark}`, person.id)
      prompt = prompts.againPrompt({ job, failed, review })
      resume = job.sessionId
    }

    this.state.notebook.handoffs[job.area] = { staffId: person.id, by: person.name, title: job.title, at: this.now(), text: clip(job.summary, 700) }
    // An agent can misjudge the size of an idea. The files it changed can't.
    const sensitive = job.approved ? [] : this.guarded(job.change.files)
    if (sensitive.length) {
      this.phase(job, null)
      job.status = 'held'
      job.sensitive = sensitive
      this.say('gus', `"${job.title}" turned out bigger than planned, so I need your yes before it goes to GitHub.`, 'owner', 'all')
      return
    }
    await this.send(job)
  }

  /** Puts finished work on GitHub as a pull request. It is never merged from here. */
  async send(job) {
    this.phase(job, 'shipping')
    job.status = 'shipping'
    this.changed()
    job.pr = await this.workspace.ship(job)
    this.phase(job, null)
    job.status = 'ready'
    job.publishes = this.publishes(job.change.files)
    this.state.stars += 1
    this.say('gus', `"${job.title}" is ready. Merge it from the Work tab when you like it.`, 'owner', 'all')
  }

  addTokens(job, tokens) {
    for (const key of Object.keys(job.tokens)) job.tokens[key] += tokens?.[key] ?? 0
  }

  async review(job) {
    // The second look goes to the same reviewer, who still knows the work and only reads what changed since.
    const before = job.review?.sessionId && job.review.head && this.person(job.review.staffId)
    const again = before?.status === 'idle'
    const reviewer = again ? before : this.state.staff.find((s) => s.dept === 'board' && s.status === 'idle') ?? this.bringIn({ dept: 'board', role: 'Reviewer' })
    let verdict = null
    const { models } = this.state.settings
    const prompt = again ? prompts.reviewAgainPrompt({ job, since: await this.workspace.since(job, job.review.head) }) : prompts.reviewPrompt({ who: reviewer, job })
    const look = (model) => this.runAs(reviewer, {
      title: `Reviewing: ${job.title}`, job, kind: 'read', model, effort: job.lane === 'fix' ? 'low' : 'medium',
      prompt,
      resume: again ? job.review.sessionId : undefined, cwd: job.place.cwd, maxTurns: 25,
      officeTools: {
        ...this.ownerTool(reviewer),
        sign_off: {
          ...this.shapes().sign_off,
          run: (v) => {
            verdict = v
            return 'Thank you.'
          },
        },
      },
    })
    let result = await look(models.reviewer)
    // When that model can't be used, for example past its own limit, the builders' model takes a look instead.
    if (!verdict && !result.ok && !result.stopped && models.reviewer !== models.builder) {
      this.addTokens(job, result.tokens)
      result = await look(models.builder)
    }
    this.addTokens(job, result.tokens)
    if (reviewer.temp) this.leave(reviewer)
    const by = { by: reviewer.name, staffId: reviewer.id, sessionId: result.sessionId, head: job.change.head }
    return verdict ? { ...by, ...verdict } : { ...by, decision: 'none', remark: 'The review ended without a decision, so please look at this one more closely.' }
  }

  stop({ id }) {
    const job = this.job(id)
    if (job.status === 'queued') {
      this.stopped(job, 'You stopped this before it began.')
      return this.changed()
    }
    if (!['working', 'checking'].includes(job.status)) throw new Error('That work is not under way.')
    job.stopWanted = true
    this.stopChecks?.get(id)?.abort()
    for (const person of this.state.staff) if (person.jobId === id) this.stops.get(person.id)?.abort()
  }

  requeue(job, note) {
    if (note) job.notes.push(note)
    job.status = 'queued'
    job.problem = null
    this.phase(job, 'waiting')
    this.pump()
  }

  resume({ id }) {
    const job = this.job(id)
    if (!['stopped', 'failed'].includes(job.status)) throw new Error('That work is not stopped.')
    this.requeue(job, job.status === 'failed' ? `It was put aside before: ${job.problem} Try another way.` : null)
  }

  sendBack({ id, note }) {
    const job = this.job(id)
    if (!['ready', 'held'].includes(job.status)) throw new Error('That work is not finished.')
    if (!note?.trim()) throw new Error('Say what should change.')
    this.requeue(job, `From the owner: ${clip(note, 2000)}`)
  }

  /** The owner allows work that turned out bigger than planned to go to GitHub. */
  async allow({ id }) {
    const job = this.job(id)
    if (job.status !== 'held') throw new Error('That work is not waiting for your yes.')
    job.approved = true
    try {
      await this.send(job)
    } catch (error) {
      job.status = 'held'
      job.approved = false
      this.phase(job, null)
      throw error
    } finally {
      this.pump()
    }
  }

  /**
   * The owner says yes to merging. It happens once GitHub's own checks have passed, so the page doesn't wait for it.
   * This is the only way anything is ever merged: no agent can ask for it.
   */
  merge({ id }) {
    const job = this.job(id)
    if (job.status !== 'ready' || !job.change) throw new Error('That work is not ready to merge.')
    job.status = 'merging'
    job.problem = null
    this.changed()
    this.finishMerge(job).catch((error) => {
      job.status = 'ready'
      job.problem = clip(error?.message ?? error, 600)
      this.say('gus', `I could not merge "${job.title}": ${job.problem}`, 'owner', 'all')
    }).finally(() => this.pump())
  }

  async finishMerge(job) {
    if (!job.pr?.opened || !job.pr.sha) job.pr = await this.workspace.ship(job)
    if (!job.pr.opened) throw new Error('The office could not reach GitHub with your sign-in. The opening check under Ideas says what to do.')
    if ((await this.workspace.merge(job)) === 'MERGED') {
      job.status = 'merged'
      return this.say('gus', `"${job.title}" is merged.`, 'owner', 'all')
    }
    this.say('gus', `"${job.title}" and something merged earlier changed the same lines. Someone sorts that out now, then I ask you again.`, 'owner', 'all')
    this.requeue(job, `The main version changed in the same places. Run "git merge origin/${this.config.base ?? 'main'}", settle every conflict so that both changes keep working, and test what you touched. The office commits the result.`)
  }

  /** The owner merged it on GitHub, or has read the report. */
  async finished({ id }) {
    const job = this.job(id)
    if (job.status !== 'ready') throw new Error('That work is not finished.')
    if (job.change && (await this.look(job)) === 'OPEN') throw new Error('GitHub says this is not merged yet. Press Merge to do it from here.')
    job.status = job.change ? 'merged' : 'filed'
    this.pump()
  }

  async bin({ id, note }) {
    const job = this.job(id)
    if (!['ready', 'held', 'stopped', 'failed'].includes(job.status)) throw new Error('Stop the work first.')
    job.verdict = clip(note, 400)
    job.status = 'binned'
    this.pump()
    await this.workspace.discard(job)
    this.changed()
  }

  /** What GitHub says about a job's pull request. It opens the one that could not be opened before. */
  async look(job) {
    if (!job.pr?.opened) job.pr = await this.workspace.ship(job)
    return this.workspace.outcome(job)
  }

  /** Looks at GitHub for what the owner did with the pull requests. */
  async readOutcomes() {
    if (this.reading) return
    this.reading = true
    try {
      // Work marked as merged without a pull request that the office knows of was only somebody's word, so check that too.
      const unsure = (j) => (j.status === 'ready' && j.change && j.pr) || (j.status === 'merged' && j.pr && !j.pr.opened)
      for (const job of this.state.jobs.filter(unsure)) {
        const before = job.status
        const outcome = await this.look(job).catch(() => null)
        if (job.status !== before) continue
        if (outcome === 'OPEN' && before === 'merged') {
          job.status = 'ready'
          job.publishes = this.publishes(job.change.files)
          this.say('gus', `"${job.title}" was marked as merged, but GitHub says it isn't. It is back under Work with a Merge button.`, 'owner', 'all')
        }
        if (outcome === 'MERGED') job.status = 'merged'
        if (outcome === 'CLOSED') job.status = 'binned'
      }
    } finally {
      this.reading = false
      this.pump()
    }
  }

  // ---- The front desk ---------------------------------------------------------

  /** The owner can speak to anyone, or to a group. Mina hands out work; everyone else answers for themselves. */
  talk({ text, to = 'mina' }) {
    const message = clip(text, 4000)
    if (!message) throw new Error('Say something first.')
    if (to === CONFERENCE) return this.inMeeting(message)
    if (Object.hasOwn(ROOMS, to)) {
      this.say('owner', message, null, to)
      return this.inLine(to, () => this.speakInRoom(to, message), (words) => this.say('mina', words, 'owner', to))
    }
    let person = this.person(to)
    if (!person) throw new Error('They are not here any more.')
    // A helper only hears whoever brought them in.
    while (person.bossId && this.person(person.bossId)) person = this.person(person.bossId)
    this.say('owner', message, person.id)
    this.inLine(person.id, () => (person.id === 'mina' ? this.receive(message) : this.speakWith(person, message)), (words) => this.say(person.id, words, 'owner'))
  }

  /** The owner speaks to everyone at the table, or asks them for the proposal. */
  inMeeting(message, how) {
    const silence = this.conference.silence()
    if (silence) throw new Error(silence)
    this.say('owner', message, null, CONFERENCE)
    this.inLine(CONFERENCE, () => this.conference.answer(message, how), (words) => this.conference.note(words))
  }

  propose() {
    this.inMeeting('Please write the proposal from this meeting.', { proposal: true })
  }

  /** One message at a time for each person or group, in the order they were sent. */
  inLine(who, answer, sorry) {
    this.talks ??= new Map()
    const before = this.talks.get(who) ?? Promise.resolve()
    this.talks.set(who, before.then(answer).catch((error) => sorry(`Sorry, that did not work: ${clip(error?.message ?? error, 300)}`)))
  }

  /** Someone at work hears it at their next step. Someone who is free answers right away. `room` is the group it was asked in. */
  async speakWith(person, message, room = null) {
    this.askedIn ??= new Map()
    // Whoever sits in the Conference Room can still have a word in private.
    const free = () => person.status === 'idle' || (this.conference.seat(person)?.here && !this.stops.has(person.id))
    while (!free()) {
      const words = `The owner says to you: ${message}\n\nAnswer with tell_owner. If they ask you to come to the Conference Room, call conference_room: you finish this first and then go there by yourself. If they want this work done differently, do that. If they ask for something separate, say that you will finish this first and that Mina can start it. Then carry on.`
      if (this.inboxes.get(person.id)?.push(words)) return void this.askedIn.set(person.id, room)
      await new Promise((r) => setTimeout(r, 300))
    }
    if (!this.person(person.id)) throw new Error(`${person.name} has gone home.`)
    this.set(person, { status: 'thinking', task: 'Talking with you' })
    try {
      const { state } = this
      const mine = state.jobs.filter((j) => j.staffId === person.id || j.review?.staffId === person.id).slice(0, 6)
      const result = await this.runAs(person, {
        title: 'Talking with you',
        kind: 'study',
        model: state.settings.models.builder,
        effort: 'low',
        cwd: await this.workspace.readingRoom(),
        maxTurns: 25,
        prompt: prompts.talkPrompt({
          who: person, message, planning: Boolean(this.conference.seat(person)), history: this.conversation(room ?? person.id), colleagues: this.colleagues(),
          work: mine.map((j) => `[${j.status}] ${j.title}${j.summary ? `: ${clip(j.summary, 500)}` : ''}`),
        }),
        officeTools: {
          conference_room: this.conference.tool(this.shapes().conference_room),
          // In a meeting people plan. Nothing is started from there.
          ...(DEPARTMENTS[person.dept] && !this.conference.seat(person) && { take_on_work: this.workTool(message, person) }),
        },
      })
      if (result.stopped) return
      this.say(person.id, result.ok ? result.text || 'Done!' : `Sorry, I could not answer: ${result.error}`, 'owner', room)
    } finally {
      if (person.status !== 'idle') this.rest(person)
      this.goHome(person)
      this.pump()
    }
  }

  /** What was said in one chat before the newest message. */
  conversation(id) {
    const name = (c) => (c.from === 'owner' ? 'Owner' : c.room ? this.person(c.from)?.name ?? 'Someone' : 'You')
    return this.state.chat.filter((c) => chatOf(c) === id).slice(-9, -1).map((c) => `${name(c)}: ${clip(c.text, 400)}`)
  }

  /**
   * The owner wrote in a group. One quick run speaks for whoever has something to say, so a group costs no more
   * than a word with Mina. Only when the answer is in the code or on the web does one person go and look.
   */
  async speakInRoom(room, message) {
    const { state } = this
    const members = state.staff.filter((s) => !s.temp && ROOMS[room].has(s))
    if (!members.length) throw new Error('Nobody is in this group right now.')
    const byName = (name) => members.find((s) => s.name === name)
    const names = { type: 'choice', values: members.map((s) => s.name) }
    const lately = (s) => state.jobs.filter((j) => j.staffId === s.id && !ACTIVE.includes(j.status)).slice(0, 2).map((j) => `"${j.title}" [${j.status}]`)
    let said = 0
    // Nobody in particular does the talking, so everyone can go on with their work.
    const voice = { id: this.id('t'), name: ROOMS[room].name, dept: room === 'all' ? 'front' : room, status: 'idle' }
    const result = await this.runAs(voice, {
      title: 'Group chat',
      kind: 'talk',
      model: state.settings.models.talk,
      effort: 'low',
      system: `You work at ${this.config.name}. Write in plain, friendly sentences.`,
      prompt: prompts.groupPrompt({
        room: ROOMS[room].name, config: this.config, message, status: this.situation(), history: this.conversation(room),
        members: members.map((s) => ({ ...s, now: [s.status === 'idle' ? 'Free' : `Busy: ${s.task}`, lately(s).length && `lately ${lately(s).join(', ')}`].filter(Boolean).join('; ') })),
        ideas: room === 'board' ? this.openPitches().map((p) => `${p.title} (${p.lane}). ${p.why} Plan: ${clip(p.plan, 500)}`) : [],
      }),
      maxTurns: 6,
      officeTools: {
        reply: {
          about: 'Say something in the group as one of its members.',
          fields: { who: names, says: { type: 'text', max: 500 } },
          run: ({ who, says }) => {
            if (said >= 3) return 'That is enough for one message.'
            said += 1
            this.say(byName(who).id, says, 'owner', room)
            return 'Said.'
          },
        },
        ask_to_look: {
          about: 'Have one person look in the code or on the web and answer in this chat.',
          fields: { who: { type: 'choice', values: members.filter((s) => s.id !== 'mina').map((s) => s.name) }, question: { type: 'text', max: 600 } },
          run: ({ who, question }) => {
            const person = byName(who)
            said += 1
            this.inLine(person.id, () => this.speakWith(person, `${message}\n\n(Asked in the group "${ROOMS[room].name}". Your part: ${question})`, room), (words) => this.say(person.id, words, 'owner', room))
            return `${who} is looking.`
          },
        },
        conference_room: this.conference.tool(this.shapes().conference_room),
        ...(room === 'board' ? { plan_now: this.planTool() } : { start_work: this.workTool(message) }),
      },
    })
    if (said || result.stopped) return
    if (!result.ok) throw new Error(result.error)
    this.say((members.find((s) => s.status === 'idle') ?? members[0]).id, result.text || 'Done!', 'owner', room)
  }

  planTool() {
    return {
      about: 'Ask Theo for new ideas now.',
      fields: {},
      run: () => {
        const block = this.planBlock()
        if (block) return block
        this.plan().catch(() => {})
        return 'Theo is on it.'
      },
    }
  }

  /** What goes on in the office, for whoever answers the owner. */
  situation() {
    const { state } = this
    return [
      prompts.modeLine(state.settings.mode),
      ...state.staff.filter((s) => s.status !== 'idle').map((s) => `${s.name} (${s.dept}) is ${s.status}: ${s.task}`),
      ...state.jobs.filter((j) => !DONE.includes(j.status)).map((j) => `Work ${j.id} [${j.status}] ${j.title}`),
      ...this.openPitches().map((p) => `Idea waiting for the owner's yes, under Ideas: ${p.title}`),
      state.hold ? `On hold: ${state.hold}` : '',
    ].filter(Boolean).join('\n')
  }

  /** Starts work the owner asked for: from Mina for anyone, or from one person for themselves. */
  workTool(message, person = null) {
    return {
      ...(person ? this.shapes().take_on_work : {
        about: 'Give a piece of work to a department, or to one person.',
        fields: {
          title: { type: 'text', max: 120 },
          brief: { type: 'text', max: 6000 },
          department: { type: 'choice', values: Object.keys(DEPARTMENTS) },
          who: { type: 'text', max: 40, optional: true, about: 'The name of one person, when the owner named them or their specialty fits' },
          area: { type: 'choice', values: this.config.areas },
          size: { type: 'choice', values: LANES, about: SIZES },
        },
      }),
      run: ({ title, brief, department, who, area, size }) => {
        const worker = person ?? (who && this.state.staff.find((s) => s.name.toLowerCase() === who.trim().toLowerCase() && DEPARTMENTS[s.dept] && !s.temp))
        if (who && !worker) return `${who} can't take work. Choose someone from the departments, or leave the name out.`
        this.addJob({ title, brief: `${brief}\n\nThe owner's own words: ${message}`, dept: worker ? worker.dept : department, area, lane: size, approved: true, forId: worker?.id ?? null })
        const block = this.block()
        return block ? `Queued, but on hold. ${block}` : 'It is in the queue.'
      },
    }
  }

  async receive(message) {
    const mina = this.person('mina')
    const { state } = this
    const status = [
      `The core team: ${state.staff.filter((s) => !s.hired && !s.temp).map((s) => `${s.name}, ${s.role.toLowerCase()}`).join('; ')}.`,
      `People who can take work: ${state.staff.filter((s) => DEPARTMENTS[s.dept] && !s.temp).map((s) => `${s.name}, ${s.role.toLowerCase()} in ${s.dept}${s.hired ? ` (hired: ${clip(s.trait, 100)})` : ''}`).join('; ')}.`,
      this.situation(),
    ].join('\n')
    const result = await this.runAs(mina, {
      title: 'Talking with you',
      kind: 'talk',
      model: state.settings.models.talk,
      effort: 'low',
      system: `You work at ${this.config.name}. Write in plain, friendly sentences.`,
      prompt: prompts.frontDeskPrompt({ who: mina, config: this.config, status, history: this.conversation('mina'), message }),
      maxTurns: 12,
      officeTools: {
        start_work: this.workTool(message),
        conference_room: this.conference.tool(this.shapes().conference_room),
        hire_employee: {
          about: 'Hire a new employee with a specialty the team lacks. You can give them work by name right after.',
          fields: {
            name: { type: 'text', max: 40, about: `The name the owner gave, letter for letter. If they gave none, ${NAMING}` },
            name_from: { type: 'choice', values: ['the owner', 'you'], about: 'Who came up with the name' },
            role: { type: 'text', max: 40 },
            focus: { type: 'text', max: 400, about: 'What they are good at and what to watch for' },
            department: { type: 'choice', values: Object.keys(DEPARTMENTS) },
            area: { type: 'choice', values: this.config.areas, optional: true, about: 'The part of the project they look after, if there is one' },
            stay: { type: 'choice', values: ['for one task', 'until let go'] },
          },
          run: ({ name, name_from, role, focus, department, area, stay }) => {
            try {
              return `${this.hire({ name, chosen: name_from === 'the owner', role, focus, dept: department, area, forTask: stay === 'for one task' }).name} works here now.`
            } catch (error) {
              return error.message
            }
          },
        },
        let_go: {
          about: 'Let a hired employee go when they are not needed any more. Core members always stay.',
          fields: { who: { type: 'text', max: 40 } },
          run: ({ who }) => {
            const person = state.staff.find((s) => s.name.toLowerCase() === who.trim().toLowerCase())
            try {
              this.fire({ id: person?.id })
              return person.leaving ? `${person.name} finishes their work first, then leaves.` : `${person.name} has left.`
            } catch (error) {
              return error.message
            }
          },
        },
        plan_now: this.planTool(),
      },
    })
    this.say('mina', result.ok ? result.text || 'Done!' : `Sorry, I could not do that: ${result.error}`, 'owner')
  }

  // ---- The Conference Room, see conference.mjs ----------------------------------

  call(body) {
    this.conference.call(body)
  }

  bringNow(body) {
    this.conference.bringNow(body)
  }

  letLeave(body) {
    this.conference.letLeave(body)
  }

  // ---- Settings ---------------------------------------------------------------

  setting(patch) {
    const { settings } = this.state
    if (typeof patch.autopilot === 'boolean') settings.autopilot = patch.autopilot
    if (typeof patch.realTime === 'boolean') settings.realTime = patch.realTime
    // Until the plan can be read again.
    if (patch.withoutPlan === true) settings.withoutPlan = true
    if (Object.hasOwn(prompts.MODES, patch.mode ?? '') && patch.mode !== settings.mode) {
      settings.mode = patch.mode
      this.state.planAfter = 0
      this.say('mina', `Everyone, the switch is on "${prompts.MODES[patch.mode].name}" now: ${prompts.MODES[patch.mode].does}.`)
    }
    for (const [key, [low, high]] of Object.entries(LIMITS)) {
      if (patch[key] === undefined) continue
      const value = Number(patch[key])
      if (!Number.isFinite(value)) throw new Error('That needs to be a number.')
      settings[key] = Math.min(high, Math.max(low, Math.round(value)))
    }
    for (const role of Object.keys(settings.models)) {
      const model = patch.models?.[role]
      if (model !== undefined && ['haiku', 'sonnet', 'opus'].includes(model)) settings.models[role] = model
    }
    this.fillTray()
    this.pump()
    if (patch.autopilot && this.state.health && !this.block()) this.warmDesks()
  }

  forget({ id }) {
    this.state.notebook.lessons = this.state.notebook.lessons.filter((l) => l.id !== id)
    this.changed()
  }

  /** Everything the page can ask for. */
  async act({ type, ...body }) {
    const quick = ['talk', 'approve', 'dismiss', 'stop', 'resume', 'sendBack', 'allow', 'merge', 'finished', 'bin', 'setting', 'forget', 'fire', 'call', 'bringNow', 'letLeave', 'propose']
    if (quick.includes(type)) return void (await this[type](body))
    // These take a while. Say at once if they can't start; otherwise don't make the page wait.
    if (type === 'plan') {
      const block = this.planBlock()
      if (block) throw new Error(block)
      this.plan().catch((error) => this.say('theo', `I could not plan: ${clip(error?.message ?? error, 300)}`, 'owner', 'board'))
    } else if (type === 'recheck') {
      this.open()
    } else throw new Error('Unknown action.')
  }
}
