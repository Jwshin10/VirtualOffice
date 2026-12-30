// Small tools for drawing pixel art in code.

export const INK = '#1d1828'

/** Shades turn towards violet and highlights towards cream, as in the picture of the rooms. */
export function tone(hex, by) {
  const goal = by < 0 ? [38, 24, 66] : [255, 246, 222]
  const part = Math.abs(by)
  return `#${[1, 3, 5].map((i, n) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - part) + goal[n] * part).toString(16).padStart(2, '0')).join('')}`
}

/** A small grid to paint on. Later paint covers earlier paint. */
export class Grid {
  constructor(w, h) {
    Object.assign(this, { w, h, cells: new Array(w * h).fill(null) })
  }
  dot(color, x, y) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.cells[y * this.w + x] = color
  }
  box(color, x, y, w, h) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(color, i, j)
  }
  /** A box with its corners taken off. */
  soft(color, x, y, w, h, cut = 1) {
    for (let j = 0; j < h; j++) {
      const inset = Math.max(0, cut - Math.min(j, h - 1 - j))
      this.box(color, x + inset, y + j, w - inset * 2, 1)
    }
  }
  /** Rows of a drawing: each letter is a colour, a dot is nothing. */
  art(rows, colors, x, y) {
    rows.forEach((row, j) => [...row].forEach((c, i) => colors[c] && this.dot(colors[c], x + i, y + j)))
  }
  at(x, y) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.cells[y * this.w + x]
  }
  /** Puts a dark edge around everything painted so far. */
  outline(color = INK) {
    const edge = []
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.at(x, y) && (this.at(x - 1, y) || this.at(x + 1, y) || this.at(x, y - 1) || this.at(x, y + 1))) edge.push([x, y])
    for (const [x, y] of edge) this.dot(color, x, y)
  }
  /** Drawn four times too large, so that it stays sharp when the floor is scaled to the window. */
  picture(size = 4) {
    const canvas = document.createElement('canvas')
    canvas.width = this.w * size
    canvas.height = this.h * size
    const ctx = canvas.getContext('2d')
    this.cells.forEach((color, i) => {
      if (!color) return
      ctx.fillStyle = color
      ctx.fillRect((i % this.w) * size, Math.floor(i / this.w) * size, size, size)
    })
    return canvas
  }
}
