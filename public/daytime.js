// The time of day outside the windows. The office has a day of its own that passes in 24 minutes, one hour
// a minute, or follows the real time. It is only for the eyes: everything the office does runs on real time.

/** The office opens at seven in the morning. */
const OPENS = 7
const MINUTE = 60_000

/** The hour of the day, from 0 up to 24. `since` is when the office opened, in milliseconds, or null while it is closed. */
export function hourOf({ real, since, now = Date.now() }) {
  if (real) {
    const d = new Date(now)
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600
  }
  return (OPENS + (since === null ? 0 : Math.max(0, now - since) / MINUTE)) % 24
}

/** The same hour as a date, for clocks. Only its hours and minutes mean anything. */
export const asDate = (hour) => new Date(2000, 0, 1, Math.floor(hour), Math.floor((hour % 1) * 60))

export const partOf = (hour) => (hour < 5 || hour >= 20 ? 'night' : hour < 9 ? 'morning' : hour < 17 ? 'day' : 'sunset')

// What the sky does through the day. `night` is how far the city has gone dark, with its windows lit. `light` colours the city, and `glow` lies over it like haze.
const SKY = [
  { at: 0, high: [13, 18, 52], low: [36, 48, 104], night: 1, light: [255, 255, 255], glow: [0, 0, 0] },
  { at: 4.5, high: [13, 18, 52], low: [36, 48, 104], night: 1, light: [255, 255, 255], glow: [0, 0, 0] },
  { at: 6, high: [92, 98, 172], low: [246, 164, 158], night: 0.5, light: [255, 202, 208], glow: [34, 12, 14] },
  { at: 7, high: [142, 172, 228], low: [255, 200, 164], night: 0.08, light: [255, 214, 200], glow: [52, 24, 8] },
  { at: 9, high: [158, 206, 244], low: [222, 240, 245], night: 0, light: [255, 255, 255], glow: [0, 0, 0] },
  { at: 16, high: [158, 206, 244], low: [222, 240, 245], night: 0, light: [255, 255, 255], glow: [0, 0, 0] },
  { at: 17.8, high: [150, 146, 212], low: [255, 190, 122], night: 0.05, light: [255, 206, 160], glow: [50, 20, 0] },
  { at: 19, high: [92, 74, 150], low: [255, 134, 96], night: 0.42, light: [255, 160, 132], glow: [34, 8, 0] },
  { at: 20.2, high: [32, 34, 86], low: [126, 74, 128], night: 0.9, light: [255, 220, 232], glow: [0, 0, 0] },
  { at: 21.2, high: [13, 18, 52], low: [36, 48, 104], night: 1, light: [255, 255, 255], glow: [0, 0, 0] },
]
const blend = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => Math.round(v + (b[i] - v) * k)) : a + (b - a) * k)

/** The colours at an hour, in between the two moments around it. */
export function skyAt(hour) {
  const i = SKY.findLastIndex((s) => s.at <= hour)
  const [from, to] = [SKY[i], SKY[i + 1] ?? { ...SKY[0], at: 24 }]
  const k = (hour - from.at) / (to.at - from.at)
  return Object.fromEntries(['high', 'low', 'night', 'light', 'glow'].map((key) => [key, blend(from[key], to[key], k)]))
}

/** How far the sun (6 to 19) or the moon (19 to 6) is on its way from one side to the other, from 0 to 1. */
export const sunAt = (hour) => (hour >= 6 && hour < 19 ? (hour - 6) / 13 : null)
export const moonAt = (hour) => (hour >= 6 && hour < 19 ? null : ((hour - 19 + 24) % 24) / 11)
