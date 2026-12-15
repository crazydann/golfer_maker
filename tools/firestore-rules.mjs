// firebase emulators:exec --project demo-golfer-maker --only auth,firestore "node tools/firestore-rules.mjs"
// Exercise the deployed rule syntax with local, unprivileged anonymous players.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// Give CI the failing check and call site without publishing request headers.
process.on('uncaughtExceptionMonitor', error => {
  if (!process.env.GITHUB_ACTIONS) return
  const lines = [...error.stack.matchAll(/firestore-rules\.mjs:(\d+)/g)]
  const line = lines.at(-1)?.[1] ?? 1
  const message = error.message.replace(/[\w.-]{32,}/g, '[omitted]').replace(/[\r\n%]/g, ' ')
  console.log(`::error file=tools/firestore-rules.mjs,line=${line}::${message.slice(0, 500)}`)
})

const project = 'demo-golfer-maker'
const { GCLOUD_PROJECT, FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST } = process.env
assert.equal(GCLOUD_PROJECT, project)
assert.equal(FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
assert.equal(FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
const base = `projects/${project}/databases/(default)/documents`
const endpoint = `http://${FIRESTORE_EMULATOR_HOST}/v1/${base}`
const path = '/golfRooms/' + randomBytes(16).toString('hex')

async function anonymous() {
  const url = `http://${FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true }),
  })
  assert.equal(res.status, 200)
  const { localId, idToken } = await res.json()
  return { uid: localId, token: idToken }
}

async function request(user, suffix, status, body, method = body ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' }
  if (user) headers.Authorization = 'Bearer ' + user.token
  const response = await fetch(endpoint + suffix, { method, headers, body: JSON.stringify(body) })
  const result = await response.json()
  assert.equal(response.status, status, `${method} ${suffix} expected ${status}, got ${response.status}: ${result.error?.message || ''}`)
  return result
}

function wire(value) {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(wire) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wire(v)])) } }
}

const [host, guest, third, fourth, extra] = await Promise.all(Array.from({ length: 5 }, anonymous))
const seat = id => ({
  id, name: '골퍼 A', gender: 'male', look: 2, body: 1, level: 1, scores: [], picks: [], focus: -1,
})
const players = { [host.uid]: seat(1) }
const room = { version: 1, course: 4294967295, host: host.uid, players }
let timestamp
function write(user, data, status, target = path) {
  const fields = wire(data).mapValue.fields
  const update = { name: base + target, fields }
  const write = { update }
  if (timestamp) fields.createdAt = timestamp
  else write.updateTransforms = [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]
  return request(user, ':commit', status, { writes: [write] })
}

await write(host, room, 403, '/golfRooms/short')
await write(guest, room, 403)
await write(host, { ...room, course: 0 }, 403)
await write(host, { ...room, private: 'unexpected' }, 403)
await write(host, room, 200)
timestamp = (await request(guest, path, 200)).fields.createdAt
assert.ok(timestamp.timestampValue)
await request(null, path, 403)
await request(guest, '/golfRooms', 403)
await request(host, path, 403, undefined, 'DELETE')
await request(host, '/other/private', 403)

const proposal = (user, edits) => ({
  ...room, players: { ...players, [user.uid]: { ...(players[user.uid] ?? seat(2)), ...edits } },
})
for (const bad of [
  { id: 1 }, { id: 3 }, { name: ' ' }, { name: ' <a>' }, { name: '가나다라마바사' },
  { look: 4 }, { level: 13 }, { age: 47 }, { scores: [-1], picks: [0] },
]) await write(guest, proposal(guest, bad), 403)
for (const [user, id] of [[guest, 2], [third, 3], [fourth, 4]]) {
  players[user.uid] = seat(id)
  await write(user, room, 200)
}
await write(extra, proposal(extra, { id: 5 }), 403)
const first = { scores: [-1], picks: [0], focus: 0 }
await write(host, proposal(guest, first), 403)
await write(guest, { ...proposal(guest, first), course: 1 }, 403)
for (const bad of [
  { level: 2 }, { focus: 1 }, { scores: [-2] }, { picks: [2] }, { picks: [] },
  { picks: [1, 1], scores: [0, 0] },
]) await write(guest, proposal(guest, { ...first, ...bad }), 403)
Object.assign(players[guest.uid], first)
await write(guest, room, 200)
const second = { scores: [-1, 1], picks: [0, 1] }
for (const bad of [{ focus: -1 }, { focus: 1 }, { scores: [0, 1] }, { picks: [1, 1] }])
  await write(guest, proposal(guest, { ...second, ...bad }), 403)
Object.assign(players[guest.uid], second)
await write(guest, room, 200)
Object.assign(players[guest.uid], { scores: [-1, 1, 0], picks: [0, 1, 1] })
await write(guest, room, 200)
await write(guest, proposal(guest, { scores: [-1, 1, 0, 0], picks: [0, 1, 1, 1] }), 403)
await write(host, proposal(host, { scores: [1], picks: [1] }), 200)
console.log('PASS anonymous room access, capacity, immutable seats, three holes, focus and independent scorecards')
