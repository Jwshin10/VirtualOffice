import assert from 'node:assert/strict'
import test from 'node:test'
import { asDate, hourOf, moonAt, partOf, skyAt, sunAt } from '../public/daytime.js'

const MINUTE = 60_000

test('a day in the office takes 24 minutes and starts in the morning', () => {
  const at = (minutes) => hourOf({ since: 0, now: minutes * MINUTE })
  assert.equal(hourOf({ since: null }), 7)
  assert.deepEqual([0, 6, 17, 24, 24 * 50 + 1].map(at), [7, 13, 0, 7, 8])
  assert.deepEqual([0, 5, 11, 14].map((m) => partOf(at(m))), ['morning', 'day', 'sunset', 'night'])
  const clock = asDate(at(6.5))
  assert.deepEqual([clock.getHours(), clock.getMinutes()], [13, 30])
})

test('with real time the hour is the one on the computer', () => {
  assert.equal(hourOf({ real: true, since: 0, now: new Date(2026, 11, 30, 21, 45).getTime() }), 21.75)
})

test('the sky changes little by little, also over midnight, and always has a sun or a moon', () => {
  let before = skyAt(23.99)
  for (let hour = 0; hour < 24; hour += 0.01) {
    const sky = skyAt(hour)
    for (const key of ['high', 'low', 'light', 'glow']) sky[key].forEach((v, i) => assert.ok(v >= 0 && v <= 255 && Math.abs(v - before[key][i]) <= 4, `${key} at ${hour}`))
    assert.ok(Math.abs(sky.night - before.night) < 0.02)
    const place = sunAt(hour) ?? moonAt(hour)
    assert.ok(place >= 0 && place <= 1 && (sunAt(hour) === null) !== (moonAt(hour) === null))
    before = sky
  }
  assert.deepEqual([skyAt(12).night, skyAt(23).night], [0, 1])
})
