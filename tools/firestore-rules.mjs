// firebase emulators:exec --project demo-golfer-maker --only auth,firestore "node tools/firestore-rules.mjs"
// Use the same Firestore rules with local guest and simulated Google identities.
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

// Auth Emulator accepts a local JSON fixture for an identity provider token.
// No OAuth, project credentials or external requests are needed.
async function google() {
  const sub = randomBytes(10).toString('hex')
  const idToken = JSON.stringify({ sub, email: sub + '@example.test', email_verified: true })
  const response = await fetch('http://' + FIREBASE_AUTH_EMULATOR_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requestUri: 'http://localhost', returnSecureToken: true,
      postBody: new URLSearchParams({ providerId: 'google.com', id_token: idToken }).toString(),
    }),
  })
  assert.equal(response.status, 200)
  const user = await response.json()
  return { uid: user.localId, token: user.idToken }
}

async function request(user, suffix, status, body, method = body ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' }
  if (user) headers.Authorization = 'Bearer ' + user.token
  const response = await fetch(endpoint + suffix, { method, headers, body: JSON.stringify(body) })
  const result = await response.json()
  // Firestore's streaming REST bridge can send a query error as the sole
  // response element with HTTP 200. Never accept an error alongside results.
  const streamingError = suffix === ':runQuery' && response.ok && Array.isArray(result) && result.length === 1
    ? result[0].error : null
  assert.equal(streamingError?.code ?? response.status, status, `${method} ${suffix} expected ${status}, got ${response.status}: ${result.error?.message || ''}`)
  return result
}

function wire(value) {
  if (typeof value === 'boolean') return { booleanValue: value }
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

function put(target, data, timestampField) {
  const result = { update: { name: base + target, fields: wire(data).mapValue.fields } }
  if (timestampField) result.updateTransforms = [{ fieldPath: timestampField, setToServerValue: 'REQUEST_TIME' }]
  return result
}
const patch = (target, data) => ({ ...put(target, data), updateMask: { fieldPaths: Object.keys(data) } })
const remove = target => ({ delete: base + target })
const commit = (user, status, ...writes) => request(user, ':commit', status, { writes })
const fieldQuery = (collectionId, fieldPath, op, value) => ({
  structuredQuery: {
    from: [{ collectionId }], where: { fieldFilter: { field: { fieldPath }, op, value: wire(value) } },
  },
})
const [a, b, c, d] = await Promise.all(Array.from({ length: 4 }, google))
const member = user => '/members/' + user.uid
const save = user => '/saves/' + user.uid
const nick = profile => '/nicknames/' + profile.key
const number = profile => '/numbers/' + profile.number
const profile = (nickname, number) => ({ nickname, key: nickname.toLowerCase(), number, changes: 0, accepts: true })
const register = (user, p) => [
  put(member(user), p), put(nick(p), { uid: user.uid }), put(number(p), { uid: user.uid }),
]
const run = String(randomBytes(4).readUInt32BE() % 100000).padStart(5, '0')
const p = profile('버디A' + run, '11' + run + '1')
const q = profile('로리' + run, '11' + run + '2')
const r = profile('파왕' + run, '11' + run + '3')
const s = profile('감각' + run, '11' + run + '4')

await request(a, member(a), 404)
await request(a, nick(p), 404)
await request(a, number(p), 404)
await commit(host, 403, ...register(host, p))
await commit(b, 403, ...register(a, p))
await commit(a, 403, put(member(a), p))
await commit(a, 403, put(nick(p), { uid: a.uid }))
await commit(a, 403, put(number(p), { uid: a.uid }))
for (const bad of [
  profile('A', p.number), profile('TooLong88', p.number), profile('<script>', p.number),
  profile('AdMiN', p.number), profile('운영자', p.number), profile('FucKbad', p.number),
  profile('bird', '12345'), { ...p, key: 'wrong' }, { ...p, changes: 1 }, { ...p, email: 'test' },
]) await commit(a, 403, ...register(a, bad))
await commit(a, 200, ...register(a, p))
await commit(b, 403, ...register(b, profile(p.nickname.toLowerCase(), q.number)))
await commit(b, 403, ...register(b, profile(q.nickname, p.number)))
await commit(b, 200, ...register(b, q))
await commit(c, 200, ...register(c, r))
await request(host, member(a), 403)
for (const target of [member(a), nick(p), number(p)]) {
  await request(b, target, 200)
  await request(b, target.slice(0, target.lastIndexOf('/')), 403)
  await commit(a, 403, remove(target))
  await commit(b, 403, remove(target))
}
await commit(b, 403, patch(member(a), { accepts: false }))
await commit(a, 403, patch(member(a), { number: '99999999' }))
const renamed = { ...profile('Fly' + run, p.number), changes: 1 }
await commit(a, 403, put(member(a), renamed), put(nick(renamed), { uid: a.uid }))
await commit(a, 200, put(member(a), renamed), put(nick(renamed), { uid: a.uid }), remove(nick(p)))
await request(a, nick(p), 404)
await commit(a, 403, patch(member(a), { changes: 0 }))
await commit(a, 403, put(member(a), { ...p, changes: 1 }), put(nick(p), { uid: a.uid }), remove(nick(renamed)))
await commit(d, 200, ...register(d, profile(p.nickname, s.number)))
console.log('PASS Google accounts, atomic registration, case-insensitive uniqueness, one rename and private directory lookups')

const snapshot = rev => put(save(a), { data: '{"game":{}}', rev }, 'updatedAt')
await commit(a, 403, snapshot(2))
await commit(b, 403, snapshot(1))
await commit(host, 403, put(save(host), { data: '{}', rev: 1 }, 'updatedAt'))
await commit(a, 403, put(save(a), { data: 'x'.repeat(700001), rev: 1 }, 'updatedAt'))
await commit(a, 403, put(save(a), { data: 'x', rev: 1 }))
await commit(a, 200, snapshot(1))
await request(a, save(a), 200)
await request(b, save(a), 403)
await request(a, '/saves', 403)
await commit(a, 403, snapshot(1))
await commit(a, 403, snapshot(3))
await commit(a, 403, remove(save(a)))
await commit(b, 403, snapshot(2))
await commit(a, 200, snapshot(2))
console.log('PASS private saves, size caps, server timestamps and expected revision')

const pair = [a.uid, b.uid].sort()
const rel = '/relations/' + pair.join('~')
const relation = (user, status) => put(rel, { pair, from: user.uid, status })
await request(a, rel, 404)
await request(c, rel, 403)
await commit(c, 403, relation(c, 'pending'))
await commit(a, 403, relation(b, 'pending'))
await commit(a, 403, relation(a, 'accepted'))
const reversed = [...pair].reverse()
await commit(a, 403, put('/relations/' + reversed.join('~'), { pair: reversed, from: a.uid, status: 'pending' }))
await commit(b, 200, patch(member(b), { accepts: false }))
await commit(a, 403, relation(a, 'pending'))
await commit(b, 200, patch(member(b), { accepts: true }))
await commit(a, 200, relation(a, 'pending'))
await request(c, rel, 403)
await request(a, '/relations', 403)
const byPair = fieldQuery('relations', 'pair', 'ARRAY_CONTAINS', a.uid)
const result = await request(a, ':runQuery', 200, byPair)
assert.ok(result.some(row => row.document?.name === base + rel))
await request(c, ':runQuery', 403, byPair)
await commit(a, 403, relation(a, 'accepted'))
await commit(b, 403, relation(b, 'accepted'))

const roomId = randomBytes(16).toString('hex')
const otherRoom = randomBytes(16).toString('hex')
const game = { version: 1, course: 12, host: a.uid, players: { [a.uid]: seat(1) } }
const createGame = key => put('/golfRooms/' + key, game, 'createdAt')
await commit(a, 200, createGame(roomId), createGame(otherRoom))
const challengePath = (room, to) => '/challenges/' + room + '~' + to
const invite = (from, to, room = roomId) =>
  put(challengePath(room, to.uid), { room, from: from.uid, to: to.uid, status: 'pending' }, 'createdAt')
const challenge = challengePath(roomId, b.uid)
await request(a, challenge, 404)
await request(b, challenge, 404)
await request(c, challenge, 403)
await commit(a, 403, invite(a, b))
await commit(b, 200, relation(a, 'accepted'))
await commit(a, 403, invite(a, c))
await commit(b, 403, invite(b, a))
await commit(a, 403, invite(a, b, randomBytes(16).toString('hex')))
await commit(b, 200, patch(member(b), { accepts: false }))
await commit(a, 403, invite(a, b))
await commit(b, 200, patch(member(b), { accepts: true }))
await commit(a, 200, invite(a, b))
await commit(a, 403, invite(a, b))
await request(a, challenge, 200)
await request(b, challenge, 200)
await request(c, challenge, 403)
await request(b, '/challenges', 403)
const inbox = fieldQuery('challenges', 'to', 'EQUAL', b.uid)
const incoming = await request(b, ':runQuery', 200, inbox)
assert.ok(incoming.some(row => row.document?.name === base + challenge))
await request(a, ':runQuery', 403, inbox)
await commit(a, 403, remove(challenge))
await commit(a, 403, patch(challenge, { status: 'declined' }))
await commit(b, 403, patch(challenge, { status: 'accepted' }))
await commit(b, 403, patch(challenge, { status: 'declined', from: c.uid }))
await commit(b, 200, patch('/golfRooms/' + roomId, { players: { ...game.players, [b.uid]: seat(2) } }))
await commit(b, 200, patch(challenge, { status: 'accepted' }))
await commit(b, 403, patch(challenge, { status: 'declined' }))
await commit(a, 200, invite(a, b, otherRoom))
await commit(b, 200, patch(challengePath(otherRoom, b.uid), { status: 'declined' }))
console.log('PASS scoped friend queries, contact preferences, confirmed friend invitations and one response per recipient')

await commit(a, 200, relation(a, 'blocked'))
await commit(b, 403, remove(rel))
await commit(b, 403, relation(b, 'pending'))
await commit(b, 403, relation(b, 'blocked'))
await commit(a, 200, remove(rel))
await commit(b, 200, relation(b, 'pending'))
await commit(a, 200, remove(rel))
await commit(a, 200, relation(a, 'blocked'))
await commit(a, 200, remove(rel))
console.log('PASS block ownership, unblock and refusal')
