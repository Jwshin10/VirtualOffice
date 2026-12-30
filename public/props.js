// The rewards and small things in the office, as pixel sprites. Moving parts are painted on top by the scene.

import { Grid, INK, tone } from './pixels.js'

const DOT = 0.78
const made = new Map()

/** Paints a prop so that it stands on (x, y). The recipe only runs the first time. */
function stand(ctx, name, w, h, recipe, x, y) {
  if (!made.has(name)) {
    const g = new Grid(w + 2, h + 2)
    recipe(g)
    g.outline()
    made.set(name, g.picture())
  }
  ctx.fillStyle = 'rgba(38,26,60,.2)'
  if (w > 24) ctx.fillRect(x - (w * DOT) / 2 + 1, y - 1, w * DOT, 2.6)
  else {
    ctx.beginPath()
    ctx.ellipse(x + 0.6, y - 0.2, w * DOT * 0.42, 1.9, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.drawImage(made.get(name), x - ((w + 2) * DOT) / 2, y - (h + 2) * DOT + 0.8, (w + 2) * DOT, (h + 2) * DOT)
}

/** For what moves on a prop: its own pixels, counted from the top left of the prop. */
const spot = (ctx, x, y, w, h) => (color, dx, dy, dw, dh) => {
  ctx.fillStyle = color
  ctx.fillRect(x + (dx - w / 2) * DOT, y + (dy - h) * DOT, dw * DOT, dh * DOT)
}

export function flowers(ctx, x, y) {
  stand(ctx, 'flowers', 20, 32, (g) => {
    g.soft('#c9744a', 6, 23, 10, 9, 1)
    g.box('#e39a68', 5, 22, 12, 3)
    g.box('#a35836', 14, 25, 2, 6)
    for (const [cx, cy, w] of [[4, 13, 8], [10, 12, 9], [6, 7, 9], [2, 9, 6], [13, 8, 7], [8, 17, 8]]) {
      g.soft('#4e8f4a', cx, cy, w, 7, 2)
      g.box('#73b35f', cx + 2, cy + 1, w - 4, 1)
      g.dot('#356b3b', cx + 2, cy + 5)
    }
    for (const [cx, cy, c] of [[5, 9, '#f2a7b8'], [12, 6, '#fbe3a1'], [15, 11, '#f2a7b8'], [9, 13, '#ffffff'], [4, 15, '#fbe3a1'], [13, 17, '#f2a7b8']]) {
      g.box(c, cx, cy + 1, 3, 1)
      g.box(c, cx + 1, cy, 1, 3)
      g.dot('#e0923f', cx + 1, cy + 1)
    }
  }, x, y)
}

export function arcade(ctx, x, y, t) {
  const [w, h] = [26, 46]
  stand(ctx, 'arcade', w, h, (g) => {
    g.soft('#6a4fae', 1, 1, w, h, 1)
    g.box('#8a70cc', 1, 2, 3, h - 2)
    g.box('#4a3580', w - 2, 2, 3, h - 2)
    g.box('#f5c851', 4, 3, 20, 7)
    g.box('#fff0b8', 4, 3, 20, 1)
    for (const [i, c] of ['#d25a50', '#4d86b5', '#6ba06a', '#d25a50', '#9270b8'].entries()) g.box(c, 6 + i * 3.5 | 0, 5, 2, 3)
    g.box(INK, 5, 12, 18, 14)
    g.box('#3a2a68', 3, 27, 22, 6)
    g.box('#d25a50', 8, 25, 3, 3)
    g.box(INK, 9, 28, 1, 2)
    for (const [i, c] of ['#f5c851', '#6ba06a', '#e08fa8'].entries()) g.box(c, 14 + i * 3, 29, 2, 2)
    g.box('#543c94', 5, 35, 18, 9)
    g.box(INK, 11, 37, 6, 5)
    g.box('#f5c851', 13, 38, 2, 2)
  }, x, y)
  const p = spot(ctx, x, y, w, h)
  // Someone is always one step ahead of the invaders
  const beat = Math.floor(t / 420)
  p('#152238', 5, 12, 16, 12)
  for (let i = 0; i < 6; i++) if ((i * 7 + Math.floor(t / 2600)) % 5) p(i < 3 ? '#9cdc8c' : '#f2a7b8', 6 + (i % 3) * 4 + (beat % 4 < 2 ? beat % 4 : 4 - (beat % 4)), 13 + Math.floor(i / 3) * 3, 2, 2)
  const ship = 7 + Math.abs((Math.floor(t / 160) % 22) - 11)
  p('#8fd0f0', ship, 22, 3, 1)
  p('#ffffff', ship + 1, 21 - (Math.floor(t / 60) % 8), 1, 2)
}

export function fishTank(ctx, x, y, t) {
  const [w, h] = [56, 42]
  stand(ctx, 'tank', w, h, (g) => {
    g.box('#8a5a3c', 1, 28, w, 14)
    g.box('#b07a50', 1, 28, w, 2)
    g.box('#6d452e', 28, 31, 1, 10)
    g.box('#f5c851', 25, 35, 1, 2)
    g.box('#f5c851', 31, 35, 1, 2)
    g.box('#4a4760', 2, 2, w - 2, 3)
    for (let j = 5; j < 24; j++) g.box(tone('#7ec4ea', -0.022 * (j - 5)), 2, j, w - 2, 1)
    g.box('#eadcae', 2, 23, w - 2, 5)
    for (let i = 0; i < 12; i++) g.dot(['#c9a86c', '#fff4d0', '#d98a78'][i % 3], 4 + ((i * 17) % 50), 24 + (i % 3))
    for (const [cx, n, c] of [[9, 12, '#4f9a5a'], [12, 8, '#6fbc6c'], [44, 14, '#4f9a5a'], [48, 9, '#6fbc6c'], [40, 6, '#e08fa8']]) for (let k = 0; k < n; k++) g.box(c, cx + (k % 4 < 2 ? 0 : 1), 23 - k, 2, 1)
    g.soft('#8d8797', 23, 18, 10, 7, 2)
    g.box(INK, 26, 21, 4, 4)
  }, x, y)
  const p = spot(ctx, x, y, w, h)
  for (const [i, [c, d, speed, level]] of [['#f39a4a', '#ffffff', 5200, 9], ['#f5d35a', '#d99b2e', 7400, 14], ['#ef8fa6', '#b84f6c', 6300, 18]].entries()) {
    const phase = (t / speed + i * 0.37) % 2
    const right = phase < 1
    const fx = 4 + (right ? phase : 2 - phase) * 42
    const fy = level + Math.sin(t / 700 + i * 2)
    p(c, fx, fy, 5, 3)
    p(d, fx + 2, fy, 1, 3)
    p(c, right ? fx - 2 : fx + 5, fy - 0.5, 2, 4)
    p(INK, right ? fx + 4 : fx, fy + 0.6, 1, 1)
  }
  for (let i = 0; i < 4; i++) {
    const rise = (t / 1700 + i * 0.27) % 1
    p('rgba(255,255,255,.75)', 34 + Math.sin(rise * 9 + i) * 1.4, 21 - rise * 16, 1.2, 1.2)
  }
  p('rgba(255,255,255,.35)', 5, 6, 2, 13)
}

export function trophy(ctx, x, y, t) {
  stand(ctx, 'trophy', 15, 17, (g) => {
    g.soft('#f5c851', 4, 1, 9, 9, 2)
    g.box('#fff0b8', 5, 2, 2, 5)
    g.box('#d39a2f', 11, 2, 1, 6)
    g.box('#f5c851', 1, 2, 3, 1)
    g.box('#f5c851', 1, 3, 1, 3)
    g.box('#f5c851', 2, 6, 2, 1)
    g.box('#d39a2f', 13, 2, 3, 1)
    g.box('#d39a2f', 15, 3, 1, 3)
    g.box('#d39a2f', 13, 6, 2, 1)
    g.box('#d39a2f', 7, 10, 3, 3)
    g.box('#5b4668', 4, 13, 9, 4)
    g.box('#f5c851', 6, 14, 5, 1)
  }, x, y)
  const shine = (t / 2600) % 1
  if (shine < 0.2) spot(ctx, x, y, 15, 17)('#ffffff', 5 + shine * 25, 2, 1.4, 1.4)
}

/** What someone is doing, small enough to float above a head. */
const ICONS = {
  read: ['.........', 'bbbb.bbbb', 'bwwwbwwwb', 'bwggbggwb', 'bwwwbwwwb', 'bwggbggwb', 'bwwwbwwwb', '.bbb.bbb.', '....b....'],
  write: ['......rr.', '.....yrr.', '....yyy..', '...yyy...', '..yyy....', '.yyy.....', '.wy......', 'bb.......', '..ggggggg'],
  run: ['bbbbbbbbb', 'bddddddDb', 'bdldddddb', 'bddldddDb', 'bdldwwddb', 'bdddddddb', 'bbbbbbbbb', '...bbb...', '..bbbbb..'],
  search: ['..bbbb...', '.bccccb..', 'bcwcccc b', 'bcwccccb.', 'bccccccb.', '.bccccb..', '..bbbbb..', '......bb.', '.......bb'],
  chat: ['.bbbbbbb.', 'bwwwwwwwb', 'bwpwpwpwb', 'bwwwwwwwb', '.bbbbbbb.', '..bb.....', '..b......', '.........', '.........'],
  box: ['.........', 'bbbbbbbbb', 'boootooob', 'bbbbbbbbb', 'boootooob', 'boootooob', 'booooooob', 'booooooob', 'bbbbbbbbb'],
  team: ['..bbb....', '.bsssbbb.', '.bsssbssb', '..bbbbssb', '.bcccbbb.', 'bcccccbpb', 'bcccccbpb', 'bcccccbpb', 'bbbbbbbbb'],
  chart: ['.........', '......bbb', '......byb', '...bbbbyb', '...bcbbyb', 'bbbbcbbyb', 'blbbcbbyb', 'blbbcbbyb', 'bbbbbbbbb'],
  idea: ['...bbb...', '..byyyb..', '.bywyyyb.', '.byyyyyb.', '.byyyyyb.', '..byyyb..', '...bbb...', '...ggg...', '....b....'],
}
const INKS = { b: '#3a3550', w: '#ffffff', g: '#9aa0b4', y: '#f5c851', r: '#e08fa8', c: '#a9dcf5', d: '#22344f', D: '#22344f', l: '#9cdc8c', p: '#7d6bc0', o: '#d9a066', t: '#fff0c8', s: '#f0bd94' }
function drawn(name) {
  if (!made.has(name)) {
    const g = new Grid(9, 9)
    g.art(ICONS[name], INKS, 0, 0)
    made.set(name, g.picture())
  }
  return made.get(name)
}
export function icon(ctx, name, x, y) {
  ctx.drawImage(drawn(name), x - 4, y - 4, 8, 8)
}

/** The same small picture for use on the page, next to words that say what it means. */
export function badge(name) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 36
  canvas.className = 'badge'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.getContext('2d').drawImage(drawn(name), 0, 0)
  return canvas
}
