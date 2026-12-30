import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BREAK, LOBBY, roomAt, SEATS, TABLE } from '../public/scene.js'

test('a light comes on for everyone who sits in a room', () => {
  for (const [room, seats] of Object.entries({ ...SEATS, conference: TABLE, breakRoom: BREAK })) {
    for (const seat of seats) assert.equal(roomAt(seat), room, `${room} at ${seat.x}, ${seat.y}`)
  }
})

test('there is room for everyone to rest in the lobby, apart from each other and without a switch', () => {
  assert.ok(LOBBY.length > 14)
  for (const [i, spot] of LOBBY.entries()) {
    assert.equal(roomAt(spot), null, `${spot.x}, ${spot.y}`)
    for (const other of LOBBY.slice(i + 1)) assert.ok(Math.hypot(spot.x - other.x, spot.y - other.y) > 10, `${spot.x}, ${spot.y}`)
  }
})

test('the lobby and the ways to the rooms have no switch', () => {
  const picture = 1672 / 640
  for (const [x, y] of [[868, 432], [298, 494], [836, 474], [466, 442], [413, 594], [1366, 597], [836, 862]]) {
    assert.equal(roomAt({ x: x / picture, y: y / picture }), null, `${x}, ${y}`)
  }
})

test('Coding has eighteen chairs, each for one person', () => {
  assert.equal(new Set(SEATS.coding.map((s) => `${Math.round(s.x)}, ${Math.round(s.y)}`)).size, 18)
})
