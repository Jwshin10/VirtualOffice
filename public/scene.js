// The office floor. It only shows the state it is given: people walk to where their status puts them.
// The rooms are a picture, floor.webp. Every place below is measured in that picture's own pixels.

import { asDate, moonAt, skyAt, sunAt } from './daytime.js'
import { drawCat, drawPerson, lookOf, TALL } from './people.js'
import { INK } from './pixels.js'
import { arcade, fishTank, flowers, icon, trophy } from './props.js'

const W = 640
const H = 360
const PICTURE = 1672 / W

const px = (n) => n / PICTURE
const point = ([x, y]) => ({ x: px(x), y: px(y) })

// Where people can walk: points, and which of them connect. Doors are the only way between rooms.
const WAYS = {
  conference: [466, 298], conferenceDoor: [466, 442], coding: [655, 296], codingDoor: [655, 442], codingEast: [1499, 300], codingEastDoor: [1499, 442],
  west: [413, 442], studioDoor: [413, 594], studio: [413, 748], studioLane: [413, 822],
  left: [664, 474], middle: [836, 474], right: [980, 474], rightLow: [980, 597], aisle: [1199, 597], cross: [1199, 474], east: [1366, 474], breakDoor: [1366, 597], breakRoom: [1366, 768], breakMid: [1230, 782], breakLow: [1230, 824],
  entrance: [836, 640], outside: [836, 862], gusSide: [413, 494],
}
const LINKS = [
  ['conference', 'conferenceDoor'], ['conferenceDoor', 'west'], ['conferenceDoor', 'codingDoor'], ['coding', 'codingDoor'], ['codingDoor', 'left'],
  ['left', 'middle'], ['middle', 'right'], ['right', 'rightLow'], ['rightLow', 'aisle'], ['aisle', 'cross'], ['east', 'codingEastDoor'], ['codingEast', 'codingEastDoor'], ['cross', 'east'], ['east', 'breakDoor'],
  ['aisle', 'breakDoor'], ['breakDoor', 'breakRoom'], ['breakRoom', 'breakMid'], ['breakMid', 'breakLow'], ['west', 'studioDoor'], ['studioDoor', 'studio'], ['studio', 'studioLane'],
  ['middle', 'entrance'], ['rightLow', 'entrance'], ['entrance', 'outside'], ['west', 'gusSide'],
]

/** A place to be. `way` is the walking point it hangs on, and `out` leads from the place to that point. */
const at = (way, x, y, out = [], more = {}) => ({ way, ...point([x, y]), out: out.map(point), ...more })
/** At a desk that faces the wall, we see someone's back while they work. */
const BACK = { back: true }

/** On a chair, seen from the side. The table is to the right of them (1) or to the left (-1). `label` is where the name goes. */
const chair = (way, x, y, faces, out, label, more) => at(way, x, y, out, { sit: true, faces, label, cozy: true, stay: [25, 60], ...more })

/** The middle of each group table in Coding. */
const GROUPS = [815, 1302]

export const SEATS = {
  coding: GROUPS.flatMap((c) => {
    // Each table has its own door, and its own way around to the back
    const [way, end] = c === GROUPS[0] ? ['coding', 1063] : ['codingEast', 1531]
    return [
      ...[0, -94, 94, -188, 188].map((d) => at(way, c + d, 236, [[c + d, 180], [end, 180], [end, 300]], { label: 240 })),
      ...[-47, 47, -141, 141].map((d) => at(way, c + d, 294, [[c + d, 304]], { ...BACK, label: 300 })),
    ]
  }),
  studio: [
    ...[197, 253, 309].map((x) => at('studioLane', x, 796, [[x, 822]], { ...BACK, label: 806 })),
    // Around the table
    at('studio', 570, 742, [[470, 742]], { label: 748 }),
    chair('studioLane', 522, 783, 1, [[480, 806], [480, 822]], 790),
    chair('studioLane', 618, 783, -1, [[656, 806], [656, 822]], 790),
  ],
}
/** Which room each department works in. */
const ROOM = { coding: 'coding', board: 'coding', research: 'studio', marketing: 'studio', ideas: 'studio' }
const HOME = {
  mina: at('middle', 868, 432, [], { label: 436 }),
  gus: at('gusSide', 298, 494, [[392, 494]], { label: 520 }),
}
export const TABLE = [
  // The first to come sit apart, on both sides, so that all their names can be read
  ...[[245], [348], [451], [298, true], [398, true], [297], [399], [248, true], [349, true], [449, true]].map(([x, near]) =>
    near ? at('conference', x, 294, [[x, 304]], { ...BACK, label: 300 }) : at('conference', x, 236, [[x, 196], [512, 196], [512, 298]], { label: 240 })),
  // At the ends of the table
  at('conference', 214, 262, [[196, 262], [196, 304]], { sit: true, faces: 1, label: 268 }),
  at('conference', 486, 262, [[506, 262], [506, 304]], { sit: true, faces: -1, label: 268 }),
]
/** Where people without work spend their time in the lobby. `stay` is for how many seconds, and `stars` is the reward it needs. */
export const LOBBY = [
  chair('right', 1019, 483, 1, [[996, 508], [980, 508]], 498), chair('cross', 1148, 480, -1, [[1182, 504], [1199, 504]], 496),
  chair('rightLow', 1035, 544, 1, [[1000, 568], [980, 568]], 566), chair('aisle', 1132, 548, -1, [[1168, 572], [1199, 572]], 570),
  chair('east', 1411, 519, 1, [[1382, 546], [1366, 546]], 536), chair('breakDoor', 1539, 516, -1, [[1568, 540], [1545, 578], [1366, 597]], 533),
  chair('left', 466, 549, 1, [[491, 549], [491, 474]], 562), chair('left', 592, 549, -1, [[570, 549], [570, 474]], 562),
  // A drink of water, something to read, a game, the fish
  at('cross', 1266, 446, [[1266, 474]], { back: true, stay: [8, 16] }),
  at('codingDoor', 560, 446, [], { back: true, stay: [12, 25] }),
  at('cross', 1184, 446, [[1199, 474]], { back: true, stay: [12, 25] }),
  at('east', 1396, 456, [[1366, 458]], { back: true, stay: [20, 45], stars: 4 }),
  at('aisle', 1208, 590, [], { faces: 1, stay: [10, 25], stars: 7 }),
  // Two who stop for a chat
  at('left', 700, 512, [[700, 474]], { faces: -1, stay: [12, 30] }), at('left', 652, 512, [[652, 474]], { faces: 1, stay: [12, 30] }),
  at('west', 392, 556, [[413, 556]], { faces: 1, stay: [12, 30] }), at('west', 436, 470, [[413, 470]], { stay: [4, 10] }),
  // A short stop on a stroll
  ...[[720, 478, 'left'], [905, 490, 'middle'], [760, 618, 'entrance'], [912, 616, 'entrance'], [1090, 602, 'aisle']].map(([x, y, way]) => at(way, x, y, [], { stay: [2, 6] })),
]
/** What there is to do in the Break Room. `gives` is something to eat or drink, which they take to a place that is `cozy`. */
export const BREAK = [
  at('breakMid', 1160, 752, [[1212, 766]], { back: true, busy: true, gives: 'coffee', stay: [7, 12] }),
  at('breakMid', 1250, 762, [], { back: true, busy: true, gives: 'chips', stay: [6, 10] }),
  at('breakRoom', 1308, 756, [], { back: true, busy: true, gives: 'juice', stay: [5, 9] }),
  // At the high tables, and on the stool
  at('breakLow', 1020, 802, [[1020, 824]], { faces: 1, cozy: true, stay: [25, 55] }), at('breakLow', 1093, 808, [[1093, 824]], { faces: -1, cozy: true, stay: [25, 55] }),
  at('breakLow', 1197, 801, [], { faces: -1, cozy: true, stay: [25, 55] }),
  chair('breakLow', 1138, 803, 1, [[1112, 824]], 819),
  // A nap on the sofas, or a drink if they brought one
  chair('breakRoom', 1429, 797, 1, [[1452, 797], [1452, 822], [1392, 822]], 808, { nap: true, stay: [45, 100] }),
  chair('breakRoom', 1544, 797, -1, [[1524, 797], [1524, 822], [1392, 822]], 808, { nap: true, stay: [45, 100] }),
  // A drawing on the whiteboard, and a dance
  at('breakRoom', 1470, 756, [[1392, 756]], { back: true, busy: true, draws: true, stay: [18, 30] }),
  at('breakMid', 1262, 812, [], { dance: true, stay: [12, 25] }), at('breakRoom', 1326, 814, [], { dance: true, stay: [12, 25] }),
]
const DOOR = at('outside', 836, 862)
/** Beside the parcels that wait for the owner. Gus carries at most two at a time. */
const STACK = at('gusSide', 262, 586, [[413, 586]])
const ARMFUL = 2
const OVERFLOW = [[1250, 484], [1298, 484], [1344, 484]].map(([x, y]) => at('aisle', x, y, [[1199, y]]))

/** The parts of the picture that stand in front of someone: [left, top, right, bottom], and the line that decides who is in front. */
const FRONT = [
  { line: 262, parts: [[226, 206, 474, 272]] },
  ...[248, 298, 349, 398, 449].map((x) => ({ line: 298, parts: [[x - 17, 267, x + 17, 293]] })),
  { line: 196, parts: [[1195, 180, 1231, 206], [1230, 173, 1276, 206], [1275, 176, 1314, 206], [1168, 205, 1316, 240]] },
  { line: 742, parts: [[126, 734, 157, 756], [157, 715, 210, 742], [221, 719, 273, 742], [278, 716, 318, 742], [112, 741, 326, 768]] },
  { line: 742, parts: [[479, 710, 526, 742], [526, 710, 577, 742], [591, 710, 630, 742], [474, 741, 637, 768]] },
  ...GROUPS.flatMap((c) => [
    { line: 262, parts: [[c - 215, 206, c + 215, 272]] },
    ...[-141, -47, 47, 141].map((d) => ({ line: 298, parts: [[c + d - 17, 267, c + d + 17, 293]] })),
  ]),
  ...[197, 253, 309].map((x) => ({ line: 803, parts: [[x - 16, 768, x + 16, 796]] })),
  // The round table in Marketing & Research
  { line: 785, parts: [[545, 736, 595, 776], [534, 742, 606, 770]] },
  { line: 450, parts: [[751, 405, 925, 457], [893, 381, 922, 411], [798, 389, 838, 409]] },
  // The round table that hides the knees of whoever sits at it
  { line: 560, parts: [[1067, 520, 1094, 566], [1055, 527, 1106, 562], [1049, 532, 1112, 556], [1044, 537, 1118, 551]] },
  { line: 552, parts: [[450, 546, 482, 561], [577, 546, 610, 561]] },
  { line: 800, parts: [[1414, 794, 1443, 806], [1530, 794, 1560, 806]] },
  { line: 532, parts: [[263, 451, 313, 484], [324, 463, 352, 486], [249, 482, 361, 541]] },
  // Walls hide whoever walks through behind them, except where the doors are.
  { line: 422, parts: [[112, 309, 1562, 343], [112, 343, 440, 423], [492, 343, 629, 423], [681, 343, 1473, 423], [1525, 343, 1566, 423]] },
  { line: 718, parts: [[94, 600, 692, 642], [92, 642, 387, 722], [439, 642, 692, 722]] },
  { line: 730, parts: [[987, 600, 1582, 650], [987, 650, 1340, 734], [1392, 650, 1588, 734]] },
  // Above the front doors. It reaches past the wall, so a head comes out from under the frame.
  { line: 792, parts: [[783, 677, 890, 717]] },
]

/** The openings in the walls: [middle, top, bottom]. Whoever is in one shows only below its top, not above the wall as well. */
const DOORS = [[466, 343, 423], [655, 343, 423], [1499, 343, 423], [413, 642, 722], [1366, 650, 734], [836, 717, 792]].map((door) => door.map(px))

/** The outline of each room with a light switch, and of its doorway where that shows in the lobby. The lobby is always lit. */
const LIGHTS = {
  conference: [[[125, 48], [558, 48], [556, 309], [113, 309]], [[440, 343], [492, 343], [492, 423], [440, 423]]],
  coding: [[[577, 48], [1550, 48], [1559, 309], [577, 309]], [[629, 343], [681, 343], [681, 423], [629, 423]], [[1473, 343], [1525, 343], [1525, 423], [1473, 423]]],
  studio: [[[94, 615], [672, 615], [672, 628], [692, 628], [692, 827], [80, 827]]],
  breakRoom: [[[987, 636], [1002, 615], [1581, 615], [1596, 827], [987, 827]]],
}
// The office's walls, a little wide at the sides, where the city covers the rest
const BUILDING = [[105, 28], [1583, 28], [1590, 60], [1646, 903], [28, 903], [38, 690], [70, 201], [103, 200], [105, 86]]

/** The room someone stands in, or null for the lobby and outside. */
export function roomAt(place) {
  const [x, y] = [place.x * PICTURE, place.y * PICTURE]
  for (const [name, outlines] of Object.entries(LIGHTS)) {
    let inside = false
    for (const outline of outlines) {
      outline.forEach(([ax, ay], i) => {
        const [bx, by] = outline.at(i - 1)
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
      })
    }
    if (inside) return name
  }
  return null
}

/** The screens people work at, by the place where they sit: [left, top, width, height]. */
const SCREENS = new Map([
  [253, 228, 724, 40, 19], [197, 160, 718, 44, 24], [309, 283, 723, 30, 18],
].map(([seat, ...where]) => [seat, where.map(px)]))

/** The small picture for what an agent does with a tool. */
export function doing(activity) {
  const tool = (activity ?? '').split(':')[0]
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'write'
  if (/^(Read|Notebook)/.test(tool)) return 'read'
  if (/^(Web|Grep|Glob|ToolSearch)/.test(tool)) return 'search'
  if (/message|ask|tell|share/i.test(tool)) return 'chat'
  return tool ? 'run' : null
}

/** Rewards for finished work, in the order they arrive. */
export const REWARDS = [
  { at: 1, name: 'A plant for the lounge' },
  { at: 2, name: 'Office cat' },
  { at: 4, name: 'Arcade machine' },
  { at: 7, name: 'Fish tank' },
  { at: 10, name: 'Neon sign' },
  { at: 15, name: 'Golden trophy' },
]

const same = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5

/** The shortest chain of walking points from one to the other. */
function chain(from, to) {
  const queue = [[from]]
  const seen = new Set([from])
  while (queue.length) {
    const path = queue.shift()
    const last = path.at(-1)
    if (last === to) return path
    for (const link of LINKS) {
      const next = link[0] === last ? link[1] : link[1] === last ? link[0] : null
      if (next && !seen.has(next)) seen.add(next), queue.push([...path, next])
    }
  }
  return []
}

/** The way from one place to another: through the doors, never through a wall. */
function route(from, to) {
  return [...from.out, ...chain(from.way, to.way).map((name) => point(WAYS[name])), ...to.out.toReversed(), { x: to.x, y: to.y }]
}

/** Takes out detours that lead back to a point already on the way, as when someone turns around. */
function straighten(points) {
  const path = []
  for (const point of points) {
    const seen = path.findIndex((p) => same(p, point))
    if (seen >= 0) path.length = seen
    path.push(point)
  }
  return path
}

/** `hour` tells what time of day it is outside. */
export function createScene(canvas, { onPick, onMeeting, hour }) {
  const ctx = canvas.getContext('2d')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const people = new Map()
  const sparks = []
  let state = null
  // Nobody is in before the owner opens the office. Who still has to come in or go out, and when
  let open = false
  let turns = []
  let empty = null
  const floor = new Image()
  floor.src = 'floor.webp'
  // The same picture after dark: rooms with their lamps off. Lobby light falls in through the doors.
  const dark = new Image()
  dark.src = 'floor-dark.webp'
  // The city around the office, by day and by night, wider than the floor for wide windows. Both are open where the sky is.
  const [city, cityDark] = ['city.webp', 'city-dark.webp'].map((src) => Object.assign(new Image(), { src }))
  // The floor as it is lit right now, mixed from the two pictures whenever a light changes
  const ground = document.createElement('canvas')
  const mix = ground.getContext('2d')
  let mixed = ''
  // The city as it is lit at this hour, mixed the same way
  const streets = document.createElement('canvas')
  let tinted = ''
  let scale = 0
  // How much city shows on each side of the floor
  let beside = 0
  // The parcels beside Gus's desk, and what he is doing about the others: { out, ids, step, until }
  let stack = []
  let errand = null
  let picked = null
  let last = performance.now()
  // The cat has its own clock, which stands still while it is being petted
  const cat = { clock: performance.now(), x: 0, y: 0, here: false, petted: -Infinity }
  const hearts = []
  // For each room: how far its lamps are on, from 0 to 1, and when someone was last in it
  const lights = new Map(Object.keys(LIGHTS).map((name) => [name, { on: null, seen: -Infinity, starting: false }]))

  // ---- Who should be where ----------------------------------------------------

  const roomOf = (person) => ROOM[person.dept] ?? 'coding'

  /** Where nobody sits and nobody is on the way to */
  function free(places) {
    const taken = new Set([...people.values()].flatMap((a) => [a.spot, a.seat]))
    return places.filter((s) => !taken.has(s))
  }

  /** A desk for someone who works: the one they had before, one in their own room, or a seat in another room when that is full. */
  function seatFor(person, last) {
    if (HOME[person.id]) return HOME[person.id]
    const own = free(SEATS[roomOf(person)])
    if (own.includes(last)) return last
    return own[0] ?? free([...(state.conference ? [] : TABLE), ...Object.values(SEATS).flat(), ...[...LOBBY, ...BREAK].filter((s) => s.sit)])[0] ?? OVERFLOW[people.size % OVERFLOW.length]
  }

  /** Whether the owner has called this person into the Conference Room, and they are done with their work. */
  const inMeeting = (person) => state.conference?.people.some((p) => p.id === person.id && p.here)

  /** Theo and the board plan, meet and talk in the Conference Room. Anyone else talks where they are. Whoever is free picks a place.
   * While the owner holds a meeting, the room is only for those who were called in. */
  function placeFor(person, actor, now) {
    if (person.id === 'gus' && errand) return errand.step === (errand.out ? 1 : 0) ? DOOR : STACK
    if (inMeeting(person)) {
      actor.holds = null
      actor.spot = TABLE.includes(actor.spot) ? actor.spot : free(TABLE)[0]
      return actor.spot ?? actor.seat ?? actor.place
    }
    if (HOME[person.id]) {
      actor.spot = null
      return actor.seat
    }
    const talking = person.status !== 'idle' && person.task === 'Talking with you'
    const planner = ['ideas', 'board'].includes(person.dept)
    if (talking && !planner && (actor.spot || actor.seat)) return actor.spot ?? actor.seat
    if (person.status !== 'idle') actor.holds = null
    const meeting = ['scouting', 'meeting'].includes(person.status) || (talking && planner)
    if (person.status === 'idle') {
      if (now - actor.quietSince > 5000 && !actor.path.length) wander(actor, now)
      return actor.spot ?? actor.seat ?? actor.place
    }
    if (meeting && !state.conference) actor.spot = TABLE.includes(actor.spot) ? actor.spot : free(TABLE)[0]
    else actor.spot = null
    if (!actor.spot) actor.desk = actor.seat ??= seatFor(person, actor.desk)
    return actor.spot ?? actor.seat
  }

  /** Whoever is free goes where they like: mostly around the lobby, sometimes to the Break Room. After a while they move on. */
  function wander(actor, now) {
    const free = LOBBY.includes(actor.spot) || BREAK.includes(actor.spot)
    if (free && still.matches) return
    if (free && actor.leaveAt === null) {
      const [least, most] = actor.spot.stay ?? [25, 70]
      actor.leaveAt = now + (least + Math.random() * (most - least)) * 1000
    }
    if (free && now < actor.leaveAt) return
    const others = [...people.values()].filter((a) => a !== actor).flatMap((a) => [a.spot ?? a.seat, a.place])
    const open = (spots) => spots.filter((s) => s !== actor.spot && (s.stars ?? 0) <= state.stars && !others.some((o) => o && Math.hypot(o.x - s.x, o.y - s.y) < 12))
    // With a coffee in hand, people look for a place to enjoy it. It is finished when they leave there.
    const treat = free ? actor.spot.gives : null
    const wishes = Math.random() < (treat ? 0.3 : 0.6) ? LOBBY : BREAK
    const choices = open(treat ? wishes.filter((s) => s.cozy) : wishes)
    const next = choices[Math.floor(Math.random() * choices.length)]
    // Whoever gets up leaves their desk to someone who works.
    if (next) Object.assign(actor, { spot: next, holds: treat, seat: null })
    actor.leaveAt = null
  }

  function go(actor, place) {
    if (actor.place === place) return
    actor.path = still.matches ? [] : straighten([...actor.path, ...route(actor.place, place)])
    actor.place = place
    if (still.matches) Object.assign(actor, { x: place.x, y: place.y })
  }

  /** Someone new comes in at the front door, or is simply there if the office was open already. */
  function appear(person, now, { walks = true } = {}) {
    const actor = { x: DOOR.x, y: DOOR.y, place: DOOR, path: [], look: lookOf(person), leaveAt: null, holds: null, phase: Math.random() * 9, quietSince: -Infinity, person, arriving: walks }
    actor.seat = HOME[person.id] ?? null
    people.set(person.id, actor)
    const place = placeFor(person, actor, now)
    if (walks) go(actor, place)
    else Object.assign(actor, { x: place.x, y: place.y, place })
  }

  function dismiss(actor) {
    if (actor.person.id === 'gus') {
      if (errand && !errand.out) stack.push(...errand.ids)
      errand = null
    }
    actor.leaving = true
    actor.seat = actor.spot = null
    go(actor, DOOR)
  }

  /** Lets whoever's turn it is through the door. */
  function takeTurns(now) {
    const due = turns.filter((t) => t.at <= now)
    if (!due.length) return
    turns = turns.filter((t) => t.at > now)
    for (const { id } of due) {
      const person = state.staff.find((p) => p.id === id)
      if (!open) dismiss(people.get(id))
      else if (person) appear(person, now)
    }
  }

  /** Everyone comes in, one after another. Whoever has a desk in the lobby is first. */
  function enter() {
    const now = performance.now()
    open = true
    const order = [...state.staff].sort((a, b) => Boolean(HOME[b.id]) - Boolean(HOME[a.id]))
    turns = order.map(({ id }, i) => ({ id, at: now + (still.matches ? 0 : i * 420) }))
  }

  /** Everyone goes home. Resolves when the last one is out and the lamps are off, or after a while if nobody can see it. */
  function leave() {
    const now = performance.now()
    open = false
    turns = [...people].filter(([, a]) => !a.leaving).map(([id]) => ({ id, at: now + (still.matches ? 0 : Math.random() * 1800) }))
    return new Promise((resolve) => {
      empty = () => setTimeout(resolve, still.matches ? 300 : 2300)
      setTimeout(resolve, document.hidden ? 0 : 20_000)
    })
  }

  /** `opened` is false until the owner opens the office. */
  function update(next, opened) {
    const first = !state
    if (state) {
      if (next.stars > state.stars) celebrate()
    }
    state = next
    if (still.matches || (!open && !people.size)) stack = wanted()
    const now = performance.now()
    if (first && opened) {
      open = true
      for (const person of next.staff) appear(person, now, { walks: false })
    }
    if (!open) return
    for (const person of next.staff) {
      if (turns.some((t) => t.id === person.id)) continue
      const actor = people.get(person.id)
      if (!actor) {
        appear(person, now)
        continue
      }
      if (person.status === 'idle' && actor.person.status !== 'idle') actor.quietSince = now
      actor.person = person
      go(actor, placeFor(person, actor, now))
    }
    const here = new Set(next.staff.map((p) => p.id))
    for (const [id, actor] of people) if (!here.has(id) && !actor.leaving) dismiss(actor)
  }

  function celebrate() {
    if (still.matches) return
    for (let i = 0; i < 90; i++) {
      sparks.push({ x: 320 + (Math.random() - 0.5) * 100, y: 230, vx: (Math.random() - 0.5) * 190, vy: -120 - Math.random() * 190, color: ['#f2c94c', '#e58f86', '#8fb8d8', '#9cc49a', '#f3ead7'][i % 5], life: 2.4 })
    }
  }

  // ---- Things that move or change ---------------------------------------------

  const r = (color, x, y, w, h) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }

  /** A room's light is on while someone is in it, and goes off a moment after the last one leaves. */
  function lamps(now, dt) {
    for (const actor of people.values()) {
      const room = roomAt(actor)
      if (room) lights.get(room).seen = now
    }
    for (const light of lights.values()) {
      const goal = now - light.seen < 1500 ? 1 : 0
      if (still.matches || light.on === null) light.on = goal
      if (goal && !light.on) light.starting = true
      light.on = goal ? Math.min(1, light.on + dt / 0.6) : Math.max(0, light.on - dt / 0.9)
      if (light.on === 1 || !goal) light.starting = false
    }
  }

  /** Ceiling lamps catch, dip once, then come up. They fade out evenly. */
  function brightness({ on, starting }) {
    if (!starting) return on * on * (3 - 2 * on)
    return on < 0.15 ? on * 4 : on < 0.35 ? 0.6 - (on - 0.15) * 1.5 : 0.3 + ((on - 0.35) / 0.65) * 0.7
  }

  function lightFloor(dusk) {
    const levels = [...lights].map(([name, light]) => [name, brightness(light)])
    const next = [dusk.toFixed(2), state.name, ...levels.map(([, level]) => level.toFixed(3))].join()
    if (next === mixed) return
    mixed = next
    if (ground.width !== floor.naturalWidth) Object.assign(ground, { width: floor.naturalWidth, height: floor.naturalHeight })
    mix.globalAlpha = 1
    mix.clearRect(0, 0, ground.width, ground.height)
    mix.drawImage(floor, 0, 0)
    const darken = (amount, outlines, outside) => {
      if (!amount) return
      mix.save()
      mix.beginPath()
      if (outside) mix.rect(0, 0, ground.width, ground.height)
      for (const corners of outlines) {
        corners.forEach(([x, y], i) => (i ? mix.lineTo(x, y) : mix.moveTo(x, y)))
        mix.closePath()
      }
      mix.clip('evenodd')
      mix.globalAlpha = amount
      mix.drawImage(dark, 0, 0)
      mix.restore()
    }
    darken(dusk, [BUILDING], true)
    for (const [name, level] of levels) darken(1 - level, LIGHTS[name])
    // The name of the office, woven into the rug at the entrance
    const words = state.name.toUpperCase()
    mix.textAlign = 'center'
    mix.textBaseline = 'middle'
    mix.font = '56px "Jersey 10"'
    mix.font = `${Math.min(56, (56 * 176) / mix.measureText(words).width)}px "Jersey 10"`
    mix.fillStyle = '#6d6c92'
    mix.fillText(words, 836, 544)
    mix.fillStyle = '#fff8e8'
    mix.fillText(words, 836, 541)
  }

  /** The city in the light of this hour. It is mixed again only when that light has changed. */
  function lightCity({ night, light, glow }) {
    const next = [Math.round(night * 50), ...[...light, ...glow].map((v) => v >> 2)].join()
    if (next === tinted) return
    tinted = next
    const [w, h] = [city.naturalWidth, city.naturalHeight]
    if (streets.width !== w) Object.assign(streets, { width: w, height: h })
    const paint = streets.getContext('2d')
    const over = (how, alpha, what) => {
      paint.globalCompositeOperation = how
      paint.globalAlpha = alpha
      if (Array.isArray(what)) {
        paint.fillStyle = `rgb(${what})`
        paint.fillRect(0, 0, w, h)
      } else paint.drawImage(what, 0, 0)
    }
    over('copy', 1, city)
    if (night) over('source-atop', night, cityDark)
    if (light.some((v) => v < 252)) {
      over('multiply', 1, light)
      over('lighter', 1, glow)
      over('destination-in', 1, city) // the sky stays open
    }
  }

  /** The sky, with whatever crosses it. The office and the city are painted over it. */
  function heavens(hour, now, { high, low, night }) {
    const [left, wide, deep, step] = [-beside, W + beside * 2, px(250), px(9)]
    for (let y = 0; y < deep; y += step) {
      const k = Math.min(1, y / px(110))
      r(`rgb(${high.map((v, i) => Math.round(v + (low[i] - v) * k))})`, left, y, wide, step + 0.5)
    }
    if (night > 0.4) {
      for (let i = 0; i < 90; i++) {
        const [x, y] = [((i * 0.618034) % 1) * wide + left, ((i * 0.754878) % 1) * px(130)]
        ctx.globalAlpha = Math.min(1, (night - 0.4) * 2) * (still.matches || Math.sin(now / 900 + i * 2.4) > -0.75 ? 0.9 : 0.35)
        r(i % 5 ? '#dfe6ff' : '#fff3c9', x, y, i % 4 ? 0.8 : 1.3, i % 4 ? 0.8 : 1.3)
      }
      ctx.globalAlpha = 1
    }
    // Up on one side, over the roof, and down on the other
    const along = (k) => [left + wide * (0.02 + k * 0.96), px(66) - Math.sin(k * Math.PI) ** 0.6 * px(49)]
    const disc = (x, y, size, color, seam = 0.4) => {
      const dot = size / 5
      for (let j = -5; j < 5; j++) {
        const half = Math.round(Math.sqrt(25 - (j + 0.5) ** 2))
        r(color, x - half * dot, y + j * dot, half * dot * 2, dot + seam)
      }
    }
    const sun = sunAt(hour)
    if (sun !== null) {
      const [x, y] = along(sun)
      const red = Math.abs(sun - 0.5) > 0.36
      ctx.globalAlpha = 0.3
      disc(x, y, 9.5, red ? '#ffd9a0' : '#fff8d8', 0)
      ctx.globalAlpha = 1
      disc(x, y, 6, red ? '#ff9d57' : '#ffe27a')
    }
    const moon = moonAt(hour)
    if (moon !== null) {
      const [x, y] = along(moon)
      disc(x, y, 5.4, '#f6f1d8')
      for (const [dx, dy, size] of [[-2, -1, 1.6], [1.2, 1.6, 1.2], [1.6, -2.4, 1]]) r('#d8d2ba', x + dx, y + dy, size, size)
    }
    // Clouds drift by and take the colour of the hour.
    const pale = high.map((v, i) => Math.round((v + low[i]) * (0.5 - night * 0.1) + 255 * (0.62 - night * 0.52) * 0.5))
    ctx.globalAlpha = 0.85 - night * 0.45
    for (let i = 0; i < 9; i++) {
      const span = wide + 90
      const x = ((i * span) / 9 + (i % 3) * 14 + (still.matches ? 0 : now / 1000) * (0.7 + (i % 3) * 0.25)) % span + left - 70
      const [y, w] = [px(10 + ((i * 47) % 88)), 24 + ((i * 13) % 26)]
      for (let row = 0; row < 3; row++) r(`rgb(${pale.map((v) => Math.min(255, v))})`, Math.round(x) + row * 4.6, y - row * 2.3, w - row * 6.1, 2.4)
    }
    ctx.globalAlpha = 1
  }

  /** Everything outside: the sky, then the city, which reaches as far as the office's own walls. */
  function surroundings(hour, now) {
    const sky = skyAt(hour)
    heavens(hour, now, sky)
    lightCity(sky)
    ctx.drawImage(streets, (W - px(streets.width)) / 2, 0, px(streets.width), H)
  }

  /** Cuts pieces out of the picture again, so that people can stand behind them. */
  function front(parts) {
    for (const [x0, y0, x1, y1] of parts) ctx.drawImage(ground, x0, y0, x1 - x0, y1 - y0, px(x0), px(y0), px(x1 - x0), px(y1 - y0))
  }

  /** A name below someone's feet, with a light for how they are doing. */
  function plate(person, x, y, chosen) {
    ctx.font = '8.1px "Jersey 10"'
    ctx.textAlign = 'left'
    const busy = person.status !== 'idle'
    const w = ctx.measureText(person.name).width + (busy ? 10 : 6)
    const left = x - w / 2
    ctx.fillStyle = chosen ? '#f5c851' : 'rgba(29,24,40,.82)'
    ctx.beginPath()
    ctx.roundRect(left, y, w, 8.2, 2)
    ctx.fill()
    if (busy) r(person.status === 'working' ? '#7fd17a' : '#b9a2f2', left + 3, y + 3, 2.6, 2.6)
    ctx.fillStyle = chosen ? INK : '#fff8e8'
    ctx.fillText(person.name, left + (busy ? 7.2 : 3), y + 6.3)
  }

  /** Rewards and the cat, each on its own spot in the picture. */
  function rewards(t) {
    const layers = []
    const add = (stars, x, y, paint, line = y) => state.stars >= stars && layers.push([px(line), () => paint(px(x), px(y))])
    add(1, 684, 588, (x, y) => flowers(ctx, x, y))
    add(4, 1396, 440, (x, y) => arcade(ctx, x, y, t))
    add(7, 1283, 590, (x, y) => fishTank(ctx, x, y, t))
    add(10, 1300, 356, (x, y) => {
      const on = Math.floor(t / 1700) % 9 > 0
      ctx.save()
      ctx.font = '13.4px "Jersey 10"'
      ctx.textAlign = 'center'
      ctx.shadowColor = '#ff6f9c'
      ctx.shadowBlur = on ? 14 : 0
      ctx.fillStyle = on ? '#ff5c8d' : '#b98a98'
      ctx.fillText('SHIP IT', x, y)
      ctx.restore()
    }, 423)
    add(15, 560, 368, (x, y) => trophy(ctx, x, y, t), 423)
    if (state.stars < 2) return layers
    const nap = Math.floor(cat.clock / 9000) % 3 === 0
    const loved = t - cat.petted < 1600
    // It walks up and down the hall, and sits down for a moment at each end.
    const stride = Math.cos(cat.clock / 5000)
    const pose = nap ? 'nap' : loved || Math.abs(stride) < 0.22 ? 'sit' : 'walk'
    const [x, y] = nap ? [533, 578] : [800 + Math.sin(cat.clock / 5000) * 90, 634]
    Object.assign(cat, { here: true, x: px(x), y: px(y) })
    add(2, x, y, (cx, cy) => {
      drawCat(ctx, cx, cy, { pose, frame: still.matches ? 0 : Math.floor(t / { nap: 1100, sit: 520, walk: 190 }[pose]) % 2, facing: !nap && stride < 0 ? -1 : 1, happy: loved })
      if (nap && !loved) snore(cx + 7, cy - 8, t)
    })
    return layers
  }

  /** A z that rises from whoever is asleep. */
  function snore(x, y, t) {
    if (still.matches) return
    ctx.fillStyle = '#5f669a'
    for (const start of [0, 0.5]) {
      const rise = (t / 2600 + start) % 1
      ctx.globalAlpha = 1 - rise
      ctx.font = `${7 + rise * 3}px "Jersey 10"`
      ctx.fillText('z', x + rise * 5, y - rise * 9)
    }
    ctx.globalAlpha = 1
  }

  const NOTE = ['.###', '.#.#', '.#.#', '##.#', '##.#', '..##']

  /** Notes in the air around whoever dances. */
  function music(x, y, t) {
    if (still.matches) return
    for (const [start, side, color] of [[0, -1, '#7d6bc0'], [0.5, 1, '#e4577e']]) {
      const rise = (t / 1900 + start) % 1
      ctx.globalAlpha = Math.min(1, (1 - rise) * 2)
      NOTE.forEach((row, j) => [...row].forEach((c, i) => c === '#' && r(color, x + side * (11 + rise * 4) + i * 0.9 - 2 + Math.sin(rise * 9), y - 16 - rise * 14 + j * 0.9, 1, 1)))
    }
    ctx.globalAlpha = 1
  }

  const DOODLE = ['#.....#', '##...##', '#######', '#.###.#', '#######', '##.#.##', '.#####.']

  /** A cat, drawn on the whiteboard line by line. */
  function doodle(actor, now) {
    const done = still.matches ? 1 : Math.min(1, 1 - (actor.leaveAt - now - 3000) / 15000)
    r('#fbfdf8', px(1420), px(656), px(29), px(30))
    const dots = DOODLE.flatMap((row, j) => [...row].map((c, i) => [c, i, j])).filter(([c]) => c === '#')
    for (const [, i, j] of dots.slice(0, Math.max(0, Math.floor(dots.length * done)))) r('#d2642f', px(1424) + i * 1.25, px(660) + j * 1.25, 1.3, 1.3)
  }

  /** It shows the same time as the clock at the top of the window. */
  function wallClock(date) {
    const [x, y] = [px(1441), px(357)]
    for (const [color, size] of [[INK, 7], ['#c9744a', 6.2], ['#fff8e8', 4.9]]) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(x, y, size, 0, Math.PI * 2)
      ctx.fill()
    }
    const hand = (turn, length, width) => {
      ctx.strokeStyle = INK
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.sin(turn * Math.PI * 2) * length, y - Math.cos(turn * Math.PI * 2) * length)
      ctx.stroke()
    }
    hand((date.getHours() % 12) / 12 + date.getMinutes() / 720, 2.6, 1.1)
    hand(date.getMinutes() / 60, 4, 0.8)
  }

  /** Lines of work scroll over a screen while someone sits at it. */
  function screen([x, y, w, h], t, seed) {
    r('#16263e', x, y, w, h)
    const first = Math.floor((still.matches ? 0 : t / 420) + seed)
    for (let i = 0; i < Math.floor(h / 1.9); i++) {
      const n = first + i
      r(['#8fd0f0', '#9cdc8c', '#f5c851', '#8fd0f0'][n % 4], x + 1 + (n % 3), y + 0.7 + i * 1.9, Math.min(w - 4, w * (((n * 37 + seed * 13) % 60) / 100 + 0.2)), 0.9)
    }
  }

  /** Steam over the coffee machine in the Break Room, while its light is on. */
  function steam(t) {
    if (still.matches || lights.get('breakRoom').on < 1) return
    for (let i = 0; i < 3; i++) {
      const rise = (t / 2400 + i / 3) % 1
      ctx.globalAlpha = 0.7 * (1 - rise)
      r('#ffffff', px(1140) + Math.sin(rise * 7 + i) * 1.6, px(686) - rise * 11, 1.8, 1.8)
    }
    ctx.globalAlpha = 1
  }

  /** A parcel with work has a cream ribbon, and one with an idea a pink one. */
  function box(id, x, y, h = 13) {
    r(INK, x - 0.8, y - 0.8, 15.6, h + 1.6)
    r('#d9a066', x, y, 14, h)
    r('#efc08a', x, y, 14, 3.4)
    r('#b47a46', x, y + h - 2, 14, 2)
    r('#b47a46', x + 12.4, y + 3.4, 1.6, h - 4)
    r(id.startsWith('p') ? '#e4577e' : '#fff0c8', x + 5.6, y, 2.6, h)
    if (h > 10) r('#cc5c50', x + 9.4, y + 6, 2, 2)
  }

  /** Everything that waits for the owner: ideas to answer, and finished work. */
  const wanted = () => [...state.pitches.filter((p) => p.status === 'open'), ...state.jobs.filter((j) => ['ready', 'held'].includes(j.status))].map(({ id }) => id)
  const toBring = () => wanted().filter((id) => !stack.includes(id) && !(errand && !errand.out && errand.ids.includes(id)))
  const toTake = () => stack.filter((id) => !wanted().includes(id))

  /** The parcels beside Gus's desk, and those outside that he still has to fetch. */
  function parcels(t) {
    stack.slice(0, 9).forEach((id, i) => box(id, px(112) + (i % 3) * 17, px(548) - Math.floor(i / 3) * 14 - (still.matches ? 0 : Math.abs(Math.sin(t / 420 + i)) * 1.5)))
    const waiting = stack.length - toTake().length
    if (waiting) tag(`${waiting} for you`, px(170), px(506) - Math.floor((Math.min(stack.length, 9) - 1) / 3) * 14, '#f5c851', INK)
    if (open) toBring().slice(0, 4).forEach((id, i) => box(id, px(746) + (i % 2) * 17, px(828) - Math.floor(i / 2) * 14))
  }

  /** Gus fetches new parcels from the front door, and takes out the ones the owner has dealt with. */
  function fetchAndCarry(now) {
    const gus = people.get('gus')
    if (!open || !gus || gus.leaving || gus.arriving || gus.path.length) return
    if (errand) {
      // A short stop to bend down or let go
      errand.until ??= now + 450
      if (now < errand.until) return
      if (errand.step === 0) {
        const ids = (errand.out ? toTake() : toBring()).slice(0, ARMFUL)
        if (errand.out) stack = stack.filter((id) => !ids.includes(id))
        errand = ids.length ? { out: errand.out, ids, step: 1 } : null
      } else {
        if (!errand.out) stack.push(...errand.ids)
        errand = null
      }
      if (errand) return go(gus, placeFor(gus.person, gus, now))
    }
    if (inMeeting(gus.person)) return
    const [bring, take] = [toBring().length, toTake().length]
    // Whoever goes out anyway can bring something back.
    if (bring || take) errand = { out: Boolean(take) && !(bring && gus.place === DOOR), ids: [], step: 0 }
    go(gus, placeFor(gus.person, gus, now))
  }

  /** What Gus has in his arms. Outside, what he took out is picked up. */
  function load(actor, view, now) {
    if (actor.person.id !== 'gus' || !errand?.ids.length) return
    ctx.save()
    if (errand.out && errand.until) ctx.globalAlpha = Math.max(0, (errand.until - now) / 450)
    const x = actor.x - 7 + (view === 'side' ? actor.facing * 5 : 0)
    errand.ids.forEach((id, i) => box(id, x, actor.y - 12 - i * 8.6, 7.4))
    ctx.restore()
  }

  function tag(text, x, y, back, color) {
    ctx.font = '9px "Jersey 10"'
    ctx.textAlign = 'center'
    const w = Math.ceil(ctx.measureText(text).width) + 9
    r(INK, x - w / 2 - 1, y - 1, w + 2, 12)
    r(back, x - w / 2, y, w, 10)
    r('rgba(255,255,255,.35)', x - w / 2, y, w, 1.2)
    ctx.fillStyle = color
    ctx.fillText(text, x, y + 7.4)
  }

  // Where bubbles already are in this frame, so that none covers another
  let taken = []
  function cloud(x, y, w, h, back, shift = 0) {
    let left = Math.max(2, Math.min(W - w - 2, x - w / 2 + shift))
    let top = Math.max(2, y - h)
    for (let tries = 0; tries < 8; tries++) {
      const hit = taken.find((b) => left < b.x + b.w + 1 && left + w + 1 > b.x && top < b.y + b.h + 1 && top + h + 1 > b.y)
      if (!hit) break
      top = hit.y - h - 1.5
      if (top < 2) [left, top] = [Math.min(W - w - 2, hit.x + hit.w + 1.5), Math.max(2, y - h)]
    }
    taken.push({ x: left, y: top, w, h })
    const tip = Math.max(left + 5, Math.min(left + w - 5, x))
    for (const [color, grow, drop] of [[INK, 0.9, 4], [back, 0, 2.4]]) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.roundRect(left - grow, top - grow, w + grow * 2, h + grow * 2, 2.4)
      ctx.moveTo(tip - 1.7 - grow, top + h - 0.2)
      ctx.lineTo(tip, top + h + drop)
      ctx.lineTo(tip + 1.7 + grow, top + h - 0.2)
      ctx.fill()
    }
    return [left, top]
  }

  function bubble(text, x, y, back = '#fffaf0') {
    ctx.font = '600 6.4px "IBM Plex Sans", sans-serif'
    ctx.textAlign = 'left'
    const lines = ['']
    for (const word of text.split(/\s+/)) {
      const longer = `${lines.at(-1)} ${word}`.trim()
      if (longer.length > 28 && lines.at(-1)) lines.push(word.slice(0, 28))
      else lines[lines.length - 1] = longer.slice(0, 28)
    }
    if (lines.length > 2) lines[1] += '…'
    const shown = lines.slice(0, 2)
    const [left, top] = cloud(x, y, Math.max(...shown.map((l) => ctx.measureText(l).width)) + 8, shown.length * 8 + 3.4, back)
    ctx.fillStyle = INK
    shown.forEach((l, i) => ctx.fillText(l, left + 4, top + 7.6 + i * 8))
  }

  function pet() {
    const now = performance.now()
    cat.petted = now
    hearts.push({ x: cat.x, y: cat.y - 14, born: now })
    if (hearts.length > 5) hearts.shift()
  }

  const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...']

  /** A heart for each time the cat is petted. It pops up, drifts off and fades. */
  function love(now) {
    while (hearts.length && now - hearts[0].born > 1600) hearts.shift()
    for (const { x, y, born } of hearts) {
      const age = (now - born) / 1600
      const dot = still.matches ? 1.5 : 1.5 * Math.min(1, 0.5 + age * 5)
      const left = x - dot * 3.5 + (still.matches ? 0 : Math.sin(age * 7) * 2)
      const top = y - dot * 6 - (still.matches ? 0 : age * 20)
      ctx.globalAlpha = Math.min(1, (1 - age) * 3)
      for (const [grow, color] of [[0.8, INK], [0, '#e4577e']]) {
        HEART.forEach((row, j) => [...row].forEach((c, i) => c === '#' && r(color, left + i * dot - grow, top + j * dot - grow, dot + grow * 2 + 0.1, dot + grow * 2 + 0.1)))
      }
      r('#ffd3dd', left + dot, top + dot, dot, dot)
      ctx.globalAlpha = 1
    }
  }

  const speaking = ({ person }) => person.say && Date.now() - person.say.at < 9000

  /** Words when someone speaks or is pointed at. Otherwise a small picture of what they do. */
  function speech(actor, t, chosen) {
    const { person } = actor
    if (actor.leaving) return
    const y = actor.y - TALL - 5
    if (speaking(actor)) return bubble(person.say.text, actor.x, y, '#fff0bd')
    if (chosen) return bubble(person.status === 'idle' ? person.role : person.activity || person.task || 'Thinking', actor.x, y)
    // At the owner's table people listen until they are asked something.
    if (person.status === 'idle' || (person.status === 'meeting' && inMeeting(person))) return
    const shows = { meeting: 'chat', scouting: 'idea', working: doing(person.activity) }[person.status]
    const [left, top] = cloud(actor.x, y, 13, 12, '#fffaf0', actor.path.length ? 0 : actor.place.shift)
    if (shows) return icon(ctx, shows, left + 6.5, top + 6 + (still.matches ? 0 : Math.round(Math.sin(t / 320 + actor.phase) * 0.6)))
    for (let i = 0; i < 3; i++) r(Math.floor(t / 320) % 4 > i || still.matches ? '#7d6bc0' : '#d9d3e4', left + 2.4 + i * 3.1, top + 5, 2, 2)
  }

  // ---- One frame ----------------------------------------------------------------

  /** Whoever has no work strolls, except on the way in and out. Feet slow down with it. */
  const strolls = ({ person, leaving, arriving }) => person.status === 'idle' && !HOME[person.id] && !leaving && !arriving

  /** Goes `left` further along its path. */
  function walk(actor, left) {
    while (left > 0 && actor.path.length) {
      const goal = actor.path[0]
      const [dx, dy] = [goal.x - actor.x, goal.y - actor.y]
      const far = Math.hypot(dx, dy)
      actor.heading = Math.abs(dx) >= Math.abs(dy) ? 'side' : dy < 0 ? 'back' : 'front'
      if (Math.abs(dx) > 0.1) actor.facing = Math.sign(dx)
      if (far <= left) {
        Object.assign(actor, { x: goal.x, y: goal.y })
        actor.path.shift()
        left -= far
      } else {
        actor.x += (dx / far) * left
        actor.y += (dy / far) * left
        left = 0
      }
    }
  }

  const doorAt = ({ x, y }) => DOORS.find(([middle, top, bottom]) => Math.abs(x - middle) < 8 && y > top + 4 && y < bottom)
  /** Whatever is in a doorway shows only inside the opening. */
  function inDoorway(place, paint) {
    const door = doorAt(place)
    ctx.save()
    if (door) {
      ctx.beginPath()
      ctx.rect(door[0] - 20, door[1], 40, 60)
      ctx.clip()
    }
    paint()
    ctx.restore()
  }

  function move(actor, now, dt) {
    walk(actor, dt * (strolls(actor) ? 34 : 82))
    // After a few quiet moments, whoever is free wanders off.
    if (!actor.path.length) actor.arriving = false
    if (!actor.path.length && !actor.leaving && open) go(actor, placeFor(actor.person, actor, now))
  }

  function resize() {
    const next = Math.max(1.5, Math.min(5, (canvas.clientHeight * devicePixelRatio) / H))
    const sides = Math.max(0, ((canvas.clientWidth / canvas.clientHeight) * H - W) / 2)
    if (next === scale && sides === beside) return
    scale = next
    beside = sides
    canvas.width = Math.round((W + beside * 2) * scale)
    canvas.height = Math.round(H * scale)
    ctx.imageSmoothingQuality = 'high'
  }

  function frame(now) {
    requestAnimationFrame(frame)
    if (!state || !canvas.clientWidth || document.hidden) return
    // Pixel art looks right at 30 frames a second, and it is easier on a laptop.
    if (now - last < 30) return
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    draw(now, dt)
  }

  function draw(now, dt) {
    resize()
    ctx.setTransform(scale, 0, 0, scale, beside * scale, 0)
    lamps(now, dt)
    const time = hour()
    lightFloor(skyAt(time).night)
    surroundings(time, now)
    ctx.drawImage(ground, 0, 0, W, H)
    if (now - cat.petted > 1600) cat.clock += dt * 1000
    takeTurns(now)
    fetchAndCarry(now)
    parcels(now)
    const list = [...people.entries()]
    for (const [id, actor] of list) {
      move(actor, now, dt)
      if (actor.leaving && !actor.path.length) people.delete(id)
    }
    if (empty && !people.size) {
      empty()
      empty = null
    }
    // The front doors open for whoever walks through
    if (list.some(([, a]) => Math.abs(a.x - px(836)) < 3 && a.y > px(690) && a.y < px(850))) {
      r(INK, px(790), px(711), px(92), px(72))
      r('#f3dfca', px(796), px(717), px(80), px(66))
    }
    for (const [, actor] of list) {
      const working = !actor.path.length && actor.place === actor.seat && actor.place.back && actor.person.status !== 'idle'
      const at = working && SCREENS.get(Math.round(actor.x * PICTURE))
      if (at) screen(at, now, Math.floor(actor.phase * 7))
    }
    const artist = list.find(([, a]) => !a.path.length && a.place === a.spot && a.person.status === 'idle' && a.place.draws && a.leaveAt)
    if (artist) doodle(artist[1], now)
    // Paint from the back of a room to the front.
    const layers = [...rewards(now), [px(423), () => wallClock(asDate(time))], [px(731), () => steam(now)], ...FRONT.map(({ line, parts }) => [px(line), () => front(parts)])]
    for (const [id, actor] of list) {
      const sitting = !actor.path.length
      const busy = sitting && actor.place === actor.seat && actor.person.status !== 'idle'
      const resting = sitting && actor.place === actor.spot
      const view = !sitting ? actor.heading ?? 'front' : actor.place.sit || (resting && actor.place.faces) ? 'side' : (busy || (resting && (actor.person.status === 'idle' || inMeeting(actor.person)))) && actor.place.back && !speaking(actor) ? 'back' : 'front'
      // Whoever talks with the owner stops what they were doing for fun.
      const pastime = resting && actor.person.status === 'idle' ? actor.place : {}
      const asleep = pastime.nap && !actor.holds && !speaking(actor)
      layers.push([actor.y, () => {
        inDoorway(actor, () => {
          if (view === 'back') load(actor, view, now)
          drawPerson(ctx, actor.x, actor.y, actor.look, {
            view,
            step: pastime.dance && !still.matches ? Math.floor(now / 230 + actor.phase) % 4 : sitting ? (actor.place.sit ? 'sit' : 0) : Math.floor(now / (strolls(actor) ? 210 : 115) + actor.phase) % 4,
            facing: view !== 'side' ? 1 : sitting ? actor.place.faces : actor.facing,
            eyes: speaking(actor) && Math.floor(now / 170) % 2 ? 'talk' : asleep || (now / 1000 + actor.phase) % 4 < 0.14 ? 'shut' : 'open',
            bob: !still.matches && sitting && (now / 900 + actor.phase) % 2 < 1 ? 0.6 : 0,
            reach: (busy || pastime.busy) && !still.matches ? (Math.floor(now / 150 + actor.phase) % 2 ? 1 : -1) : 0,
            lit: id === picked,
            holds: actor.holds,
            sips: sitting && !still.matches && (now / 1000 + actor.phase * 3) % 5 < 0.9,
          })
          if (view !== 'back') load(actor, view, now)
        })
        if (asleep) snore(actor.x + actor.place.faces * 5, actor.y - TALL - 1, now + actor.phase * 900)
        if (pastime.dance) music(actor.x, actor.y, now + actor.phase * 900)
      }])
    }
    for (const [, paint] of layers.sort((a, b) => a[0] - b[0])) paint()
    // Names, from the front of the floor to the back. One that would lie over someone's body or another name waits.
    const bodies = list.map(([, a]) => ({ a, x: a.x - 7, y: a.y - TALL, w: 14, h: TALL - 3 }))
    const names = []
    const hits = (p, q) => p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y
    for (const [id, actor] of [...list].sort((a, b) => (b[0] === picked) - (a[0] === picked) || b[1].y - a[1].y)) {
      if (actor.leaving || DOORS.some(([x, top, bottom]) => Math.abs(actor.x - x) < 8 && actor.y > top - 18 && actor.y < bottom)) continue
      const seated = !actor.path.length && actor.place.label
      const top = seated ? px(seated) : actor.y + 2.4
      // Longer names need more space
      ctx.font = '8.1px "Jersey 10"'
      const w = Math.max(20, ctx.measureText(actor.person.name).width)
      const spot = { x: actor.x - w / 2, y: top, w, h: 8.2 }
      if (id !== picked && (names.some((n) => hits(n, spot)) || bodies.some((b) => b.a !== actor && b.a.y > actor.y && hits(b, spot)))) continue
      names.push(spot)
      plate(actor.person, actor.x, top, id === picked)
    }
    const ideas = state.pitches.filter((p) => p.status === 'open').length
    if (ideas) tag(`${ideas} ${ideas === 1 ? 'idea' : 'ideas'} for you`, px(347), px(22), '#e4577e', '#ffffff')
    // From the front of the floor to the back, and whoever is pointed at last, so on top
    taken = []
    for (const [id, actor] of list.sort((a, b) => (a[0] === picked) - (b[0] === picked) || b[1].y - a[1].y)) speech(actor, now, id === picked)
    love(now)
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      s.life -= dt
      s.vy += 260 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      if (s.life <= 0) sparks.splice(i, 1)
      else r(s.color, s.x, s.y, 3, 3)
    }
  }

  function pointAt(event) {
    const box = canvas.getBoundingClientRect()
    return { x: ((event.clientX - box.left) / box.width) * (W + beside * 2) - beside, y: ((event.clientY - box.top) / box.height) * H }
  }
  const onCat = ({ x, y }) => cat.here && Math.abs(x - cat.x) < 14 && y > cat.y - 15 && y < cat.y + 5
  function personAt({ x, y }) {
    return [...people.entries()].filter(([, a]) => !a.leaving && Math.abs(a.x - x) < 14 && y < a.y + 8 && y > a.y - TALL).sort((a, b) => b[1].y - a[1].y)[0]?.[0] ?? null
  }
  const inRoom = (place) => open && roomAt(place) === 'conference'
  canvas.addEventListener('pointermove', (e) => {
    const place = pointAt(e)
    const cat = onCat(place)
    picked = cat ? null : personAt(place)
    canvas.style.cursor = cat || picked || inRoom(place) ? 'pointer' : 'default'
  })
  canvas.addEventListener('pointerleave', () => (picked = null))
  canvas.addEventListener('click', (e) => {
    const place = pointAt(e)
    if (onCat(place)) return pet()
    const id = personAt(place)
    if (id) onPick(id)
    else if (inRoom(place)) onMeeting()
  })

  Promise.all([...[floor, dark, city, cityDark].map((p) => p.decode()), ...['7px "Jersey 10"', '600 7px "IBM Plex Sans"'].map((f) => document.fonts.load(f))]).finally(() => requestAnimationFrame(frame))
  return { update, enter, leave }
}
