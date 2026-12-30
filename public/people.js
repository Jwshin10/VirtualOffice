// Draws the people and the cat as pixel sprites. Each picture is built once, pixel by pixel, then kept.
// Looks are picked by name, so everyone always looks the same.

import { Grid, tone } from './pixels.js'

const SKIN = ['#f6d3b4', '#eab98f', '#cf9569', '#a06a48', '#75492f', '#f3c8a6']
const HAIR = ['#35283a', '#54362a', '#8a5532', '#c95f33', '#e3b45a', '#aaa7b0', '#4a3560']
const SHIRT = ['#cc5c50', '#4d86b5', '#6ba06a', '#dfa443', '#9270b8', '#e08fa8', '#4f7c86', '#efe5d0', '#5f669a']
const TROUSERS = ['#3d4668', '#5a4a52', '#7a6a55', '#39505c']

// Everyone on staff has a set look. Temporary hires get one from their name.
const LOOKS = {
  mina: { skin: 0, hair: 3, style: 'long', shirt: 5, wear: 'blazer', legs: 0 },
  theo: { skin: 1, hair: 0, style: 'short', shirt: 8, wear: 'tie', tie: '#f2c94c', legs: 1 },
  vera: { skin: 4, hair: 0, style: 'bun', shirt: 0, wear: 'blazer', legs: 0, glasses: true },
  otis: { skin: 5, hair: 5, style: 'bald', shirt: 6, wear: 'tie', tie: '#c4574f', legs: 1 },
  june: { skin: 2, hair: 6, style: 'bob', shirt: 2, wear: 'cardigan', legs: 2 },
  ravi: { skin: 2, hair: 0, style: 'curly', shirt: 1, wear: 'hoodie', legs: 0 },
  elle: { skin: 0, hair: 4, style: 'tail', shirt: 4, wear: 'hoodie', legs: 3 },
  bruno: { skin: 3, hair: 1, style: 'beard', shirt: 3, wear: 'plaid', legs: 0 },
  iris: { skin: 5, hair: 3, style: 'bob', shirt: 4, wear: 'apron', legs: 1, glasses: true },
  noor: { skin: 2, hair: 6, style: 'scarf', shirt: 7, wear: 'cardigan', legs: 3 },
  felix: { skin: 1, hair: 2, style: 'short', shirt: 6, wear: 'cardigan', legs: 2, glasses: true },
  coco: { skin: 4, hair: 1, style: 'curly', shirt: 5, wear: 'stripes', legs: 0 },
  dev: { skin: 3, hair: 0, style: 'short', shirt: 3, wear: 'stripes', legs: 3 },
  gus: { skin: 0, hair: 2, style: 'cap', shirt: 1, wear: 'overalls', legs: 0 },
}
const STYLES = ['short', 'long', 'bob', 'curly', 'bun', 'cap', 'beard', 'tail', 'beanie', 'mohawk', 'buns', 'scarf', 'bald']
const WEAR = ['hoodie', 'stripes', 'cardigan', 'plaid', 'blazer', 'tee']

function hash(text) {
  let h = 7
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}

/** `look` picks another look for the same name, for when someone here already looks like that. */
export function lookOf({ id, name, look = 0 }) {
  if (LOOKS[id]) return LOOKS[id]
  let h = hash(`${name}${look || ''}`)
  // Each part gets its own throw of the dice, so names that are alike still look different.
  const pick = (n) => (h = (Math.imul(h ^ (h >>> 15), 2246822519) + 1) >>> 0) % n
  return { skin: pick(6), hair: pick(7), style: STYLES[pick(STYLES.length)], shirt: pick(9), wear: WEAR[pick(6)], legs: pick(4), hat: pick(9), glasses: pick(4) === 0 }
}

// ---- People ------------------------------------------------------------------

const PW = 26
const PH = 42
/** How large one sprite pixel is on the floor. */
const DOT = 0.78

function clothes(g, look, view, top, sway) {
  const shirt = SHIRT[look.shirt]
  const [dark, light] = [tone(shirt, -0.28), tone(shirt, 0.28)]
  const wide = view === 'side' ? [9, 9] : [7, 12]
  const [x, w] = wide
  g.soft(shirt, x, top, w, 11)
  g.box(dark, x + w - 2, top + 2, 2, 8)
  g.box(dark, x + 1, top + 10, w - 2, 1)
  g.box(light, x + 1, top + 1, view === 'side' ? 3 : 4, 1)
  const front = view === 'front'
  if (look.wear === 'stripes') for (let j = 3; j < 10; j += 3) g.box('#fbf3e2', x, top + j, w, 1)
  if (look.wear === 'plaid') {
    for (let j = 3; j < 10; j += 3) g.box(dark, x, top + j, w, 1)
    for (let i = 2; i < w; i += 4) g.box(tone(shirt, -0.42), x + i, top + 1, 1, 9)
  }
  if (look.wear === 'hoodie') {
    if (view === 'back') g.soft(dark, x + 2, top - 1, w - 4, 5, 2)
    if (front) {
      g.box(dark, x + 3, top, 6, 1)
      g.box('#fbf3e2', x + 4, top + 1, 1, 3)
      g.box('#fbf3e2', x + 7, top + 1, 1, 3)
      g.box(dark, x + 3, top + 7, 6, 1)
    }
  }
  if (front && look.wear === 'blazer') {
    g.art(['wwwwww', '.wwww.', '.wwww.', '..ww..', '..ww..'], { w: '#fbf3e2' }, x + 3, top)
    g.box(dark, x + 5, top + 5, 1, 5)
    g.dot('#f2c94c', x + 6, top + 7)
  }
  if (front && look.wear === 'tie') {
    g.art(['wwwwww', '.wttw.', '..tt..', '..tt..', '..tt..', '..tt..', '...t..'], { w: '#fbf3e2', t: look.tie }, x + 3, top)
  }
  if (front && look.wear === 'cardigan') {
    g.box('#fbf3e2', x + 4, top, 4, 10)
    g.box('#ddd0ba', x + 7, top + 1, 1, 9)
    g.box(dark, x + 3, top + 1, 1, 9)
    g.box(dark, x + 8, top + 1, 1, 9)
  }
  if (look.wear === 'apron') {
    if (front) {
      g.soft('#4a5a6e', x + 2, top + 3, 8, 8)
      g.box('#4a5a6e', x + 2, top, 1, 3)
      g.box('#4a5a6e', x + 9, top, 1, 3)
      g.box('#e58f86', x + 4, top + 6, 1, 2)
      g.box('#f2c94c', x + 6, top + 6, 1, 2)
    } else g.box('#4a5a6e', x, top + 6, w, 1)
  }
  if (look.wear === 'overalls') {
    const denim = '#3f5784'
    g.box(denim, x + (front ? 2 : 1), top + 4, w - (front ? 4 : 2), 7)
    g.box(denim, x + 2, top, 2, 4)
    g.box(denim, x + w - 4, top, 2, 4)
    if (front) {
      g.dot('#f2c94c', x + 2, top + 4)
      g.dot('#f2c94c', x + w - 3, top + 4)
      g.box(tone(denim, -0.3), x + 4, top + 6, 4, 2)
    }
  }
  // Arms hang from the shoulders, and swing against the legs
  const skin = SKIN[look.skin]
  const arm = (ax, lift, color) => {
    g.box(color, ax, top + 1 + Math.min(0, lift), 3, 8 + Math.min(0, lift))
    g.box(skin, ax, top + 9 + lift, 3, 2)
  }
  if (view === 'side') {
    const ax = 12 + sway
    g.box(tone(shirt, -0.16), Math.min(ax, 12), top + 2, 3 + Math.abs(sway) * 0.5, 4)
    g.box(tone(shirt, -0.16), ax, top + 5, 3, 4)
    g.box(skin, ax, top + 9, 3, 2)
  } else {
    arm(4, sway < 0 ? -1 : 0, tone(shirt, 0.06))
    arm(19, sway > 0 ? -1 : 0, tone(shirt, -0.2))
  }
}

function legs(g, look, view, step) {
  const color = TROUSERS[look.legs]
  const dark = tone(color, -0.3)
  const shoe = '#2c2636'
  const y = 32
  if (step === 'sit') {
    g.box(color, 10, y - 1, 9, 4)
    g.box(dark, 10, y + 2, 6, 1)
    g.box(color, 15, y + 3, 4, 3)
    g.box(shoe, 15, y + 5, 6, 2)
    return
  }
  if (view === 'side') {
    const [a, b] = [[0, 0], [3, -3], [1, -1], [-3, 3]][step]
    for (const [move, paint] of [[b, dark], [a, color]]) {
      g.box(paint, 11 + Math.round(move / 2), y, 5, 3)
      g.box(paint, 11 + move, y + 3, 4, 2)
      g.box(shoe, 11 + move, y + 5, 6, 2)
    }
    return
  }
  const [l, r] = [[0, 0], [2, 0], [0, 0], [0, 2]][step]
  g.box(color, 8, y, 10, 2)
  g.box(color, 8, y + 1, 4, 4 - l)
  g.box(dark, 14, y + 1, 4, 4 - r)
  g.box(color, 14, y + 1, 2, 4 - r)
  g.box(shoe, 7, y + 5 - l, 5, 2)
  g.box(shoe, 14, y + 5 - r, 5, 2)
}

function hairBehind(g, look, view, y) {
  const hair = HAIR[look.hair]
  const [dark, light] = [tone(hair, -0.3), tone(hair, 0.3)]
  const { style } = look
  if (style === 'long') {
    g.soft(dark, 4, y + 3, 18, 20, 2)
    g.box(hair, 5, y + 5, 3, 16)
  }
  if (style === 'bob') g.soft(dark, 4, y + 3, 18, 13, 2)
  if (style === 'scarf') g.soft(dark, 5, y + 4, 16, 15, 3)
  if (style === 'bun') {
    g.soft(hair, 9, y - 4, 8, 6, 2)
    g.box(light, 11, y - 3, 3, 1)
  }
  if (style === 'tail') view === 'side' ? g.soft(hair, 1, y + 4, 6, 13, 2) : view === 'back' ? null : g.soft(dark, 19, y + 6, 4, 11, 1)
}

function head(g, look, view, top, eyes) {
  const skin = SKIN[look.skin]
  const shade = tone(skin, -0.2)
  const hair = HAIR[look.hair]
  const [dark, light] = [tone(hair, -0.3), tone(hair, 0.3)]
  const { style } = look
  const y = top
  // The head itself, with ears
  g.soft(skin, 6, y + 1, 14, 14, 2)
  g.box(shade, 8, y + 14, 10, 1)
  if (view !== 'side' && !['long', 'bob', 'scarf'].includes(style)) {
    g.box(skin, 5, y + 8, 1, 3)
    g.box(shade, 20, y + 8, 1, 3)
  }
  if (view === 'front') {
    const pupil = '#2b2033'
    for (const x of [9, 15]) {
      if (eyes === 'shut') g.box(pupil, x, y + 10, 2, 1)
      else {
        g.box(pupil, x, y + 8, 2, 3)
        g.dot('#ffffff', x, y + 8)
      }
    }
    g.box('#e89a86', 7, y + 11, 2, 1)
    g.box('#e89a86', 17, y + 11, 2, 1)
    g.box(eyes === 'talk' ? '#8c3b41' : tone(skin, -0.42), 12, y + 12, 2, eyes === 'talk' ? 2 : 1)
    if (look.glasses) {
      const rim = '#3a3550'
      for (const x of [8, 14]) {
        g.box(rim, x, y + 7, 4, 1)
        g.box(rim, x, y + 11, 4, 1)
        g.box(rim, x - 1, y + 8, 1, 3)
        g.box(rim, x + 4, y + 8, 1, 3)
      }
    }
  }
  if (view === 'side') {
    g.dot(skin, 20, y + 10)
    if (eyes === 'shut') g.box('#2b2033', 16, y + 10, 2, 1)
    else g.box('#2b2033', 16, y + 8, 2, 3)
    g.box('#e89a86', 15, y + 12, 2, 1)
    g.box(shade, 10, y + 9, 2, 3)
    if (look.glasses) {
      g.box('#3a3550', 12, y + 7, 7, 1)
      g.box('#3a3550', 15, y + 11, 4, 1)
    }
  }
  // Hair on top
  const back = view === 'back'
  const cap = (h, color = hair) => {
    g.soft(color, 5, y - 1, 16, h, 2)
    g.box(light, 8, y, 6, 1)
    g.box(light, 7, y + 1, 2, 1)
  }
  if (style === 'bald') {
    g.box(tone(skin, 0.4), 9, y + 2, 4, 1)
    if (back) g.box(hair, 6, y + 7, 14, 5)
    else {
      g.box(hair, 5, y + 5, 2, 5)
      if (view === 'front') g.box(hair, 19, y + 5, 2, 5)
      else g.box(hair, 6, y + 5, 4, 6)
    }
  } else if (style === 'scarf') {
    g.soft(hair, 5, y - 1, 16, 6, 3)
    g.box(light, 9, y, 6, 1)
    if (back) g.soft(hair, 5, y + 1, 16, 16, 2)
    else {
      g.box(hair, 5, y + 4, 2, 11)
      if (view === 'front') g.box(hair, 19, y + 4, 2, 11)
      else g.box(hair, 5, y + 3, 6, 13)
      g.soft(hair, 6, y + 14, 14, 4, 1)
      g.box(dark, 8, y + 16, 10, 1)
    }
  } else if (style === 'cap') {
    const red = look.hat === undefined ? '#d25a50' : SHIRT[look.hat]
    g.soft(red, 5, y - 1, 16, 7, 2)
    g.box(tone(red, 0.35), 8, y, 5, 1)
    g.box(tone(red, -0.3), 6, y + 5, 14, 1)
    if (view === 'front') {
      g.box(tone(red, -0.2), 7, y + 6, 12, 2)
      g.box('#fbf3e2', 11, y + 1, 4, 3)
    }
    if (view === 'side') g.box(tone(red, -0.2), 17, y + 5, 7, 2)
    if (back) g.box(hair, 6, y + 6, 14, 5)
    else g.box(hair, 5, y + 6, view === 'side' ? 5 : 2, 4)
  } else if (style === 'beanie') {
    const wool = SHIRT[look.hat]
    g.soft(wool, 5, y - 2, 16, 9, 3)
    g.box(tone(wool, 0.3), 8, y, 5, 1)
    for (let x = 6; x < 20; x += 3) g.box(tone(wool, -0.18), x, y + 1, 1, 3)
    g.box(tone(wool, -0.28), 5, y + 4, 16, 3)
    g.soft('#fbf3e2', 11, y - 5, 4, 4, 1)
    if (back) g.box(hair, 6, y + 7, 14, 5)
    else g.box(hair, 5, y + 7, view === 'side' ? 5 : 2, 4)
    if (view === 'front') g.box(hair, 19, y + 7, 2, 4)
  } else if (back) {
    cap(style === 'long' ? 22 : style === 'bob' ? 17 : 14)
    g.box(dark, 7, y + (style === 'long' ? 18 : style === 'bob' ? 14 : 11), 12, 1)
    g.box(dark, 13, y + 3, 1, 6)
    if (style === 'tail') {
      g.box('#e58f86', 11, y + 5, 4, 2)
      g.soft(hair, 10, y + 7, 6, 13, 2)
      g.box(light, 11, y + 9, 1, 7)
    }
  } else {
    cap(6)
    if (view === 'front') {
      g.box(hair, 5, y + 4, 2, style === 'long' || style === 'bob' ? 11 : 4)
      g.box(hair, 19, y + 4, 2, style === 'long' || style === 'bob' ? 11 : 4)
      if (style === 'long') for (const x of [4, 19]) g.soft(hair, x, y + 12, 3, 9, 1)
      // A fringe with a parting
      g.box(hair, 7, y + 5, 5, 1)
      g.box(hair, 15, y + 5, 4, 1)
      g.box(hair, 7, y + 6, 2, 1)
      g.box(dark, 12, y + 4, 2, 1)
    } else {
      g.box(hair, 5, y + 4, style === 'long' || style === 'bob' ? 6 : 5, style === 'long' ? 17 : style === 'bob' ? 12 : 7)
      g.box(hair, 11, y + 5, 7, 1)
      g.box(dark, 6, y + 9, 3, 1)
    }
  }
  if (style === 'mohawk') {
    const [x, w] = view === 'side' ? [6, 13] : [11, 4]
    g.soft(hair, x, y - 5, w, 6, 1)
    g.box(light, x + 1, y - 4, view === 'side' ? 8 : 1, 1)
  }
  if (style === 'buns') for (const x of view === 'side' ? [7] : [3, 17]) {
    g.soft(hair, x, y - 4, 6, 6, 2)
    g.box(light, x + 1, y - 3, 2, 1)
  }
  if (style === 'curly') {
    for (const [x, dy] of [[4, 0], [8, -3], [12, -4], [16, -3], [20, 0], [4, 4], ...(view === 'side' ? [] : [[20, 4]])]) {
      g.soft(hair, x - 1, y + dy, 5, 5, 1)
      g.dot(light, x, y + dy + 1)
    }
    if (back) for (const x of [6, 11, 16]) g.dot(dark, x, y + 8)
  }
  if (style === 'beard' && !back) {
    const [x, w] = view === 'side' ? [12, 8] : [6, 14]
    g.soft(hair, x, y + 11, w, 5, 1)
    if (view === 'front') {
      g.box(hair, 6, y + 8, 1, 4)
      g.box(hair, 19, y + 8, 1, 4)
      g.box(tone(skin, -0.42), 12, y + 12, 2, 1)
    }
  }
}

const sprites = new Map()
/** One picture of someone. `step` is 0 for standing still, a part of the walk from 0 to 3, or 'sit' for on a chair, seen from the side. */
function sprite(look, view, step, eyes, reach) {
  const key = `${look.skin}${look.hair}${look.style}${look.shirt}${look.wear}${look.legs}${look.hat}${look.glasses ? 'g' : ''}|${view}${step}${eyes}${reach}`
  if (sprites.has(key)) return sprites.get(key)
  const g = new Grid(PW, PH)
  const lift = step % 2 ? 1 : 0
  hairBehind(g, look, view, 6 - lift)
  legs(g, look, view, step)
  clothes(g, look, view, 22 - lift, step === 'sit' ? 1 : view === 'side' ? [0, -3, 0, 3][step] : reach || [0, 1, 0, -1][step])
  g.box(tone(SKIN[look.skin], -0.2), 11, 20 - lift, 4, 3)
  head(g, look, view, 6 - lift, eyes)
  g.outline()
  const picture = g.picture()
  sprites.set(key, picture)
  return picture
}

/** What people carry out of the Break Room. */
const TREATS = {
  coffee: [['.....', 'wwww.', 'wwwww', 'wwwww', 'wwww.'], { w: '#fffaf0' }],
  chips: [['yyyy', 'yrry', 'yrry', 'yyyy', 'yyyy'], { y: '#f2b632', r: '#cc4b3c' }],
  juice: [['..p.', 'gggg', 'gwwg', 'gwwg', 'gggg'], { g: '#5aa45e', w: '#fffaf0', p: '#e58f86' }],
}
const treats = new Map()
function treat(name) {
  if (!treats.has(name)) {
    const g = new Grid(7, 7)
    g.art(...TREATS[name], 1, 1)
    g.outline()
    treats.set(name, g.picture())
  }
  return treats.get(name)
}

/** x is the middle, y is where the feet touch the floor. */
export function drawPerson(ctx, x, y, look, { step = 0, view = 'front', facing = 1, eyes = 'open', bob = 0, reach = 0, lit = false, holds = null, sips = false } = {}) {
  if (step !== 'sit') {
    ctx.fillStyle = 'rgba(38,26,60,.22)'
    ctx.beginPath()
    ctx.ellipse(x, y - 0.4, 7.4, 2.4, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.save()
  ctx.translate(x, y + 1.4 - bob)
  if (facing < 0) ctx.scale(-1, 1)
  if (lit) {
    ctx.shadowColor = '#fff3c0'
    ctx.shadowBlur = 9
  }
  ctx.drawImage(sprite(look, view, step, eyes, reach), (-PW * DOT) / 2, -PH * DOT, PW * DOT, PH * DOT)
  if (holds && view !== 'back') {
    // In front of the chest, or at the mouth for a sip, with the hand around it
    const [i, j] = view === 'side' ? (sips ? [18, 16] : [17, 25]) : sips ? [11, 17] : [15, 26]
    const at = (a, b) => [(a - PW / 2) * DOT, (b - PH) * DOT]
    ctx.drawImage(treat(holds), ...at(i, j), 7 * DOT, 7 * DOT)
    ctx.fillStyle = SKIN[look.skin]
    ctx.fillRect(...at(i - 1, j + 3), 2.6 * DOT, 2 * DOT)
  }
  ctx.restore()
}
/** How tall someone is on the floor, for signs above their head. */
export const TALL = 34 * DOT

/** A face for the side panel. */
export function portrait(person, size = 34) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 80
  canvas.style.width = canvas.style.height = `${size}px`
  canvas.className = 'face'
  canvas.getContext('2d').drawImage(sprite(lookOf(person), 'front', 0, 'open', 0), -12, -6)
  canvas.setAttribute('aria-hidden', 'true')
  return canvas
}

// ---- The cat -----------------------------------------------------------------

const CAT = { o: '#e8a24f', d: '#c4762f', l: '#f7c883', w: '#fff3dc', p: '#e88f8f', e: '#2b2033', c: '#4d86b5' }
const CATS = {
  walk: [
    ['..............o..o..', 'oo............oooo..', '.oo..........oooooo.', '..o..........oeooeo.', '..oodoodoodooowwpww.', '...odoodoodooowwwww.', '...ooooooooocccccc..', '...ooooooooooooww...', '...owwwwwwwwooo.....', '...oo.oo....oo.oo...', '...ww..ww..ww...ww..'],
    ['..............o..o..', '.oo...........oooo..', '.oo..........oooooo.', '..o..........oeooeo.', '..oodoodoodooowwpww.', '...odoodoodooowwwww.', '...ooooooooocccccc..', '...ooooooooooooww...', '...owwwwwwwwooo.....', '....oooo.....oooo...', '....wwww.....wwww...'],
  ],
  sit: [
    ['.......o..o.....', '.......oooo.....', '......oooooo....', '......oeooeo....', '......wwpwww....', '......wwwwww....', '......cccccc....', '.....oooooo.....', '....oodowwo.....', '....odoowwo..oo.', '....oodowwo...oo', '....ooowwwoo..oo', '....owwowwooooo.'],
    ['.......o..o.....', '.......oooo.....', '......oooooo....', '......oeooeo....', '......wwpwww....', '......wwwwww....', '......cccccc....', '.....oooooo..oo.', '....oodowwo...oo', '....odoowwo...oo', '....oodowwo..oo.', '....ooowwwoooo..', '....owwowwoo....'],
  ],
  nap: [
    ['..................', '....oodoodoo......', '..oodoodoodoo.o..o', '.oooodoodoodoooooo', '.ooooooooooooeoooe', 'ooooooooooooowwpww', 'odooooooooooowwwww', '.oddddooooowwwwww.'],
    ['....oodoodoo......', '..oodoodoodoo.....', '.oooodoodoodo.o..o', '.ooooooooooooooooo', 'ooooooooooooeeooee', 'ooooooooooooowwpww', 'odooooooooooowwwww', '.oddddooooowwwwww.'],
  ],
}
const cats = new Map()
export function drawCat(ctx, x, y, { pose, frame = 0, facing = 1, happy = false }) {
  const key = pose + frame + happy
  if (!cats.has(key)) {
    const rows = CATS[pose][frame]
    const g = new Grid(rows[0].length + 2, rows.length + 2)
    g.art(rows, happy && pose !== 'nap' ? { ...CAT, e: CAT.d } : CAT, 1, 1)
    g.outline()
    cats.set(key, { picture: g.picture(), w: g.w, h: g.h })
  }
  const { picture, w, h } = cats.get(key)
  ctx.fillStyle = 'rgba(38,26,60,.2)'
  ctx.beginPath()
  ctx.ellipse(x, y - 0.3, w * 0.38, 1.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.translate(x, y + 0.6)
  if (facing < 0) ctx.scale(-1, 1)
  ctx.drawImage(picture, (-w * DOT) / 2, -h * DOT, w * DOT, h * DOT)
  ctx.restore()
}
