// The Conference Room: a meeting the owner calls. Whoever is called in stays until the owner lets them leave.
// They are planning there: they talk, read the code and look on the web, but change nothing and start no work.
// When the owner asks for it, what was said becomes a proposal under Ideas, and that waits for a yes like any idea.

import { ROOMS } from './staff.mjs'
import * as prompts from './prompts.mjs'
import { builds } from './tools.mjs'

/** The chat of the meeting, and how many chairs there are around the table. */
export const CONFERENCE = 'conference'
export const CHAIRS = 12
const WITH_YOU = 'Planning with you'
/** How often people speak after one message, and how many proposals one request can bring. */
const TURNS = { words: 5, proposals: 3 }
/** A meeting that has read more than this starts again from what was said, which is quicker and cheaper. */
const FULL = 130_000

const clip = (text, max) => {
  const t = String(text ?? '').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
const listed = (names) => new Intl.ListFormat('en').format(names)
const points = (text, max) => clip(text, max).split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean)

export class Conference {
  constructor(office) {
    this.office = office
  }

  /** The meeting under way: { at, people: [{ id, here }], sessionId, context, voice }, or null. */
  get meeting() {
    return this.office.state.conference
  }

  seat(person) {
    return this.meeting?.people.find((p) => p.id === person.id)
  }

  /** Everyone who sits at the table now. Someone called in the middle of their work comes when it is done. */
  present() {
    return (this.meeting?.people ?? []).filter((p) => p.here).map((p) => this.office.person(p.id)).filter(Boolean)
  }

  names(people) {
    return listed(people.map((p) => p.name))
  }

  note(text) {
    this.office.say('office', text, 'owner', CONFERENCE)
  }

  /** What was said since this meeting began. */
  lines() {
    return this.office.state.chat.filter((c) => c.room === CONFERENCE && c.at >= this.meeting.at)
  }

  proposals() {
    return this.office.state.pitches.filter((p) => p.meeting === this.meeting?.at && ['open', 'later'].includes(p.status))
  }

  // ---- Coming and going ---------------------------------------------------------

  /** Calls in people by id, or a whole group. */
  call({ ids = [], room = null }) {
    const { office } = this
    const asked = room ? office.state.staff.filter((s) => !s.temp && ROOMS[room]?.has(s)) : [...new Set(ids)].map((id) => office.person(id)).filter((s) => s && !s.temp)
    if (!asked.length) throw new Error('Choose who should come.')
    const already = asked.filter((p) => this.seat(p))
    // When not everyone fits, the two with a desk in the lobby are the ones who stay there.
    const inLobby = (p) => ['front', 'dock'].includes(p.dept)
    const wanted = asked.filter((p) => !this.seat(p)).sort((a, b) => inLobby(a) - inLobby(b))
    if (!wanted.length) return { coming: [], busy: [], outside: [], already }
    const chairs = CHAIRS - (this.meeting?.people.length ?? 0)
    if (!chairs) throw new Error(`All ${CHAIRS} chairs are taken. Let someone leave first.`)
    office.state.conference ??= { at: office.now(), people: [], sessionId: null, context: 0 }
    const [coming, outside] = [wanted.slice(0, chairs), wanted.slice(chairs)]
    const busy = coming.filter((p) => p.status !== 'idle')
    const free = coming.filter((p) => p.status === 'idle')
    this.meeting.people.push(...coming.map(({ id }) => ({ id, here: free.some((p) => p.id === id) })))
    if (free.length) this.note(`${this.names(free)} ${free.length > 1 ? 'sit' : 'sits'} down at the table.`)
    if (busy.length) this.note(`${this.names(busy)} will come after what they are doing now.`)
    if (outside.length) this.note(`All ${CHAIRS} chairs are taken, so ${this.names(outside)} ${outside.length > 1 ? 'stay' : 'stays'} outside.`)
    for (const person of free) office.rest(person)
    return { coming, busy, outside, already }
  }

  /** For whoever has just finished something: true when their place is at the table. */
  holds(person) {
    const seat = this.seat(person)
    if (!seat) return false
    if (!seat.here) {
      seat.here = true
      this.note(`${person.name} is here now.`)
    }
    this.office.set(person, { status: 'meeting', task: WITH_YOU, activity: '', jobId: null, step: null })
    return true
  }

  /** Puts aside what someone is building, so that they can come at once. They go on with it after the meeting. */
  bringNow({ id }) {
    const { office } = this
    const person = office.person(id)
    if (!person || !this.seat(person)) throw new Error('They are not called in.')
    if (this.seat(person).here) return
    const job = office.state.jobs.find((j) => j.staffId === id && ['working', 'checking'].includes(j.status) && builds(j.dept))
    if (!job) throw new Error(`${person.name} can't put this down halfway. They come as soon as it is done.`)
    job.pausedFor = id
    office.stop({ id: job.id })
  }

  /** The owner lets one person leave, or everyone. Nobody leaves without it. */
  letLeave({ id = null }) {
    const { office, meeting } = this
    if (!meeting) throw new Error('Nobody is in the Conference Room.')
    const going = meeting.people.filter((p) => !id || p.id === id)
    if (!going.length) throw new Error('They are not in the Conference Room.')
    meeting.people = meeting.people.filter((p) => !going.includes(p))
    const over = !meeting.people.length
    this.note(over ? 'Everyone may leave. The meeting is over.' : `${this.names(going.map((p) => office.person(p.id)).filter(Boolean))} may leave.`)
    if (over) {
      office.state.conference = null
      if (meeting.voice) office.stops.get(meeting.voice.id)?.abort()
    }
    for (const { id: who, here } of going) {
      const person = office.person(who)
      // Someone in the middle of an answer finishes it first.
      if (!person || !here || office.stops.has(who)) continue
      office.rest(person)
      office.goHome(person)
    }
    office.pump()
  }

  /** Someone who doesn't work here any more. */
  forget(id) {
    const { meeting } = this
    if (!meeting) return
    meeting.people = meeting.people.filter((p) => p.id !== id)
    if (!meeting.people.length) this.office.state.conference = null
  }

  /** For when the owner says it in words instead of with a button. `later` gets who may leave, if that has to wait. */
  tool(shape, later = null) {
    return {
      ...shape,
      run: ({ what, who }) => {
        const found = this.find(who)
        if (typeof found === 'string') return found
        try {
          if (what === 'leave') {
            const going = found.filter((p) => this.seat(p))
            if (!going.length) return 'They are not in the Conference Room.'
            if (later) later(going)
            else for (const p of going) this.letLeave({ id: p.id })
            return `${this.names(going)} may leave.`
          }
          const { coming, busy, outside, already } = this.call({ ids: found.map((p) => p.id) })
          const now = coming.filter((p) => !busy.includes(p))
          return [
            now.length && `On the way: ${this.names(now)}.`,
            busy.length && `After what they are doing now: ${this.names(busy)}.`,
            outside.length && `No chair left for ${this.names(outside)}.`,
            already.length && `Already called in: ${this.names(already)}.`,
          ].filter(Boolean).join(' ')
        } catch (error) {
          return error.message
        }
      },
    }
  }

  /** People and groups by name, or a line about who is unknown. */
  find(text) {
    const { staff } = this.office.state
    const people = new Set()
    for (const name of String(text ?? '').split(/\s*(?:,|&|\band\b)\s*/).map((n) => n.trim()).filter(Boolean)) {
      const room = Object.entries(ROOMS).find(([id, r]) => same(id, name) || same(r.name, name))?.[1]
      const person = staff.find((s) => !s.temp && same(s.name, name))
      if (person) people.add(person)
      else if (room) staff.filter((s) => !s.temp && room.has(s)).forEach((s) => people.add(s))
      // "Board and Theo" falls apart into two names, and one of them is no group by itself.
      else if (same(name, 'board') || same(name, 'the board')) staff.filter((s) => s.dept === 'board' && !s.temp).forEach((s) => people.add(s))
      else return `Nobody here is called ${name}. Give names, or a group: ${Object.values(ROOMS).map((r) => r.name).join(', ')}.`
    }
    return people.size ? [...people] : 'Say who.'
  }

  // ---- Talking ------------------------------------------------------------------

  /** Why nobody can answer here right now, or null. */
  silence() {
    if (!this.meeting) return 'Nobody is in the Conference Room. Call someone in first.'
    if (!this.present().length) return `${this.names(this.meeting.people.map((p) => this.office.person(p.id)))} will be here as soon as they are done.`
    return null
  }

  /**
   * One run speaks for everyone at the table. It remembers the whole meeting and what it has read, and only one
   * program is at work, however many people are in the room.
   */
  async answer(message, { proposal = false } = {}) {
    const { office, meeting } = this
    // They may have been let go while this waited its turn.
    if (!meeting || !this.present().length) return
    const { settings } = office.state
    const voice = { id: office.id('t'), name: 'Conference Room', dept: CONFERENCE, status: 'idle' }
    const leaving = new Set()
    let [said, written] = [0, 0]
    meeting.voice = voice
    for (const person of this.present()) if (!office.stops.has(person.id)) office.set(person, { status: 'thinking', task: WITH_YOU })
    try {
      const cwd = await office.workspace.readingRoom()
      await office.refreshMap(cwd)
      const shapes = office.shapes()
      const speak = (resume) => office.runAs(voice, {
        title: proposal ? 'Writing the proposal' : 'Meeting with you',
        kind: 'study',
        model: settings.models.scout,
        effort: proposal ? 'high' : 'medium',
        cwd,
        maxTurns: 45,
        resume,
        prompt: prompts.meetingPrompt({
          people: this.present(), message, proposal, again: Boolean(resume), most: TURNS.words,
          coming: meeting.people.filter((p) => !p.here).map((p) => office.person(p.id)?.name).filter(Boolean),
          said: resume ? [] : this.transcript(), waiting: this.proposals(), past: resume ? [] : office.past().slice(0, 25), mode: settings.mode,
        }),
        officeTools: {
          say_in_meeting: {
            ...shapes.say_in_meeting,
            run: ({ who, says }) => {
              const person = this.present().find((p) => same(p.name, who.trim()))
              if (!person) return `${who} is not at the table. Here are ${this.names(this.present())}.`
              if (said >= TURNS.words) return 'That is enough for one message. The owner answers now.'
              said += 1
              office.say(person.id, says, 'owner', CONFERENCE)
              return 'Said.'
            },
          },
          write_proposal: {
            ...shapes.write_proposal,
            run: (fields) => {
              if (!proposal && !fields.asked_by_owner?.trim()) return 'Only when the owner asks for it. If they did, put their words in asked_by_owner.'
              if (this.meeting !== meeting) return 'The meeting is over.'
              if (written >= TURNS.proposals) return 'That is enough proposals for one request.'
              written += 1
              return this.write(fields)
            },
          },
          conference_room: this.tool(shapes.conference_room, (people) => people.forEach((p) => leaving.add(p.id))),
        },
      })
      const resume = meeting.sessionId && meeting.context < FULL ? meeting.sessionId : undefined
      let result = await speak(resume)
      // The memory of the meeting can be gone, for example after a long break. What was said is still here.
      if (resume && !result.ok && !result.stopped && !said && !written) result = await speak()
      if (this.meeting !== meeting) return
      meeting.sessionId = result.ok ? result.sessionId : null
      meeting.context = voice.context ?? 0
      if (result.stopped) return
      if (!said && !written) {
        if (!result.ok) throw new Error(result.error)
        office.say(this.present()[0].id, result.text || 'We have nothing to add.', 'owner', CONFERENCE)
      } else if (!result.ok) this.note(`They were cut short: ${result.error}`)
    } finally {
      delete meeting.voice
      if (this.meeting === meeting) for (const person of this.present()) if (!office.stops.has(person.id)) office.rest(person)
      for (const id of leaving) if (this.meeting?.people.some((p) => p.id === id)) this.letLeave({ id })
      office.changed()
    }
  }

  transcript() {
    const name = (c) => (c.from === 'owner' ? 'Owner' : this.office.person(c.from)?.name ?? 'Someone')
    // The newest line is the message itself.
    return this.lines().slice(0, -1).map((c) => (c.from === 'office' ? `(${c.text})` : `${name(c)}: ${clip(c.text, 1500)}`))
  }

  /** Puts a proposal under Ideas, or a new version in the place of one that still waits there. */
  write({ title, summary, decided, steps, left_out, open_questions, area, size, specialist, replaces }) {
    const { office, meeting } = this
    const { state } = office
    const old = replaces?.trim() && this.proposals().find((p) => p.id === replaces.trim())
    if (replaces?.trim() && !old) return 'That proposal has been answered already. Leave replaces out to write a new one.'
    const parts = { decided: points(decided, 2000), leftOut: points(left_out, 800), open: points(open_questions, 800) }
    const bullets = (name, lines) => lines.length && `${name}:\n${lines.map((l) => `- ${l}`).join('\n')}`
    const [why, plan] = [clip(summary, 600), clip(steps, 3000)]
    const proposal = {
      at: office.now(), by: this.names(this.present()), title: clip(title, 90), why, plan, ...parts, meeting: meeting.at,
      brief: ['This comes from a meeting with the owner.', `Why: ${why}`, bullets('Decided in the meeting', parts.decided), `Plan: ${plan}`, bullets('Not part of this', parts.leftOut), bullets('Left open. Follow the suggestion unless the owner says otherwise', parts.open)].filter(Boolean).join('\n\n'),
      mode: state.settings.mode, area, dept: 'coding', specialist, lane: size, urgent: false, status: 'open',
    }
    if (old) {
      delete old.views // the board looks at the new version
      Object.assign(old, proposal)
    } else state.pitches.unshift({ id: office.id('p'), ...proposal })
    office.trim('pitches', (p) => !['open', 'later'].includes(p.status))
    office.fillTray()
    this.note(old ? `The proposal "${proposal.title}" is changed. It waits for you under Ideas.` : `The proposal "${proposal.title}" waits for you under Ideas.`)
    office.boardSoon()
    return `It is under Ideas as ${(old ?? state.pitches[0]).id}.`
  }
}
