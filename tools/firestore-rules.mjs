// firebase emulators:exec --project demo-golfer-maker --only auth,firestore "node tools/firestore-rules.mjs"
// Exercise the project rules with local guest, federated and password identities.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { metrics as pilotMetrics } from './pilot-metrics.mjs'

// Give CI the failing check and call site without publishing request headers.
process.on('uncaughtExceptionMonitor', error => {
  if (!process.env.GITHUB_ACTIONS) return
  const lines = [...error.stack.matchAll(/firestore-rules\.mjs:(\d+)/g)]
  const line = lines.at(-1)?.[1] ?? 1
  const message = error.message.replace(/[\w.-]{32,}/g, '[omitted]').replace(/[\r\n%]/g, ' ')
  console.log(`::error file=tools/firestore-rules.mjs,line=${line}::${message.slice(0, 300)}`)
})

const project = 'demo-golfer-maker'
const { GCLOUD_PROJECT, FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST } = process.env
assert.equal(GCLOUD_PROJECT, project)
assert.equal(FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
assert.equal(FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
const base = `projects/${project}/databases/(default)/documents`
const endpoint = `http://${FIRESTORE_EMULATOR_HOST}/v1/${base}`
const path = '/golfRooms/' + randomBytes(16).toString('hex')

async function authenticate(operation, details = {}) {
  const url = `http://${FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:${operation}?key=demo`
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true, ...details }),
  })
  assert.equal(res.status, 200)
  const { localId, idToken, refreshToken } = await res.json()
  return { uid: localId, token: idToken, refreshToken }
}
const anonymous = () => authenticate('signUp')

async function refresh(user) {
  const res = await fetch(`http://${FIREBASE_AUTH_EMULATOR_HOST}/securetoken.googleapis.com/v1/token?key=demo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: user.refreshToken }),
  })
  assert.equal(res.status, 200)
  const { id_token, user_id } = await res.json()
  assert.equal(user_id, user.uid)
  return { uid: user_id, token: id_token }
}

// The Auth emulator accepts JSON fixtures as identity provider tokens.
function federated(providerId, existing) {
  const sub = randomBytes(10).toString('hex')
  const idToken = JSON.stringify({
    sub, email: existing?.email || sub + '@example.test', email_verified: true,
  })
  return authenticate('signInWithIdp', {
    requestUri: 'http://localhost', idToken: existing?.token,
    postBody: new URLSearchParams({ providerId, id_token: idToken }).toString(),
  })
}
const google = existing => federated('google.com', existing)

async function request(user, suffix, status, body, method = body ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' }
  if (user) headers.Authorization = 'Bearer ' + user.token
  const response = await fetch(endpoint + suffix, { method, headers, body: JSON.stringify(body) })
  const result = await response.json()
  // Firestore's streaming REST bridge can send a query error as the sole
  // response element with HTTP 200. Never accept an error alongside results.
  const stream = suffix.endsWith(':runQuery') && Array.isArray(result)
  const error = stream ? result.find(row => row.error)?.error : result.error
  if (stream && error) assert.equal(result.length, 1, 'Query mixed errors and data')
  const actual = response.ok && error ? error.code : response.status
  assert.equal(actual, status, `${method} ${suffix} expected ${status}, got ${actual}. ${error?.message || ''}`)
  return result
}

function wire(value) {
  if (value === null) return { nullValue: 'NULL_VALUE' }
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
const room = { version: 1, course: 4294967295, host: host.uid, players, closed: false }
const invitePath = key => '/services/golfer-maker/roomInvites/' + key
const preview = invitePath(path.split('/').at(-1))
let timestamp
function write(user, data, status, target = path) {
  const fields = wire(data).mapValue.fields
  const update = { name: base + target, fields }
  const write = { update }
  if (timestamp) fields.createdAt = timestamp
  else write.updateTransforms = [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]
  const writes = [write]
  if (!timestamp || !(user.uid in players)) {
    writes.push(put(invitePath(target.split('/').at(-1)), { course: data.course, count: Object.keys(data.players).length }))
  }
  return request(user, ':commit', status, { writes })
}

await write(host, room, 403, '/golfRooms/short')
await write(guest, room, 403)
await write(host, { ...room, course: 0 }, 403)
await write(host, { ...room, private: 'unexpected' }, 403)
await request(host, ':commit', 403, { writes: [put(path, room, 'createdAt')] })
await request(host, ':commit', 403, { writes: [put(path, room, 'createdAt'),
  put(preview, { course: room.course, count: 1, host: host.uid })] })
await write(host, room, 200)
timestamp = (await request(host, path, 200)).fields.createdAt
await request(guest, path, 403)
await request(null, preview, 403)
await request(guest, '/services/golfer-maker/roomInvites', 403)
assert.deepEqual(Object.keys((await request(guest, preview, 200)).fields).sort(), ['count', 'course'])
await request(guest, ':commit', 403, { writes: [put(preview, { course: room.course, count: 2 })] })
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
  await write(user, proposal(user, { id }), 200)
  players[user.uid] = seat(id)
  await request(user, path, 200)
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
const gameRoot = '/services/golfer-maker'
const queryPath = gameRoot + ':runQuery'
const member = user => gameRoot + '/members/' + user.uid
const save = user => gameRoot + '/saves/' + user.uid
const nick = p => gameRoot + '/nicknames/' + p.key
const number = p => gameRoot + '/numbers/' + p.number
const takenName = p => gameRoot + '/takenNames/' + p.key
const takenNumber = p => gameRoot + '/takenNumbers/' + p.number
const marker = target => put(target, { taken: true })
const profile = (nickname, number) => ({ nickname, key: nickname.toLowerCase(), number, changes: 0, accepts: true })
const register = (user, p) => [
  put(member(user), p), put(nick(p), { uid: user.uid }), put(number(p), { uid: user.uid }),
  marker(takenName(p)), marker(takenNumber(p)),
]
const rename = (user, old, next) => [
  put(member(user), next), put(nick(next), { uid: user.uid }), marker(takenName(next)),
  remove(nick(old)), remove(takenName(old)),
]
const run = String(randomBytes(4).readUInt32BE() % 100000).padStart(5, '0')
const p = profile('버디A' + run, '11' + run + '1')
const q = profile('로리' + run, '11' + run + '2')
const r = profile('파왕' + run, '11' + run + '3')
const s = profile('감각' + run, '11' + run + '4')
const [a, b, c] = await Promise.all([google(), google(), google(third)])
assert.equal(c.uid, third.uid, 'Google sign-up should preserve the linked guest seat')

// Exercise the production transform wire shape, including the empty update
// mask that preserves the previous count. Only emulator IAM can read it.
{
  const today = Math.floor((Date.now() + 32400000) / 86400000)
  const folder = (app, day = today) => '/pilotTotals/' + app + '/days/' + day + '/counters'
  const golf = folder('golf') + '/event_page_open'
  const baro = folder('baro') + '/view_other'
  const bump = (path, n = 1) => ({
    update: { name: base + path },
    updateMask: { fieldPaths: [] },
    updateTransforms: [{ fieldPath: 'count', increment: { integerValue: String(n) } }],
  })
  const admin = { token: 'owner' }
  await commit(admin, 200, remove(golf), remove(baro))
  await commit(null, 200, bump(golf), bump(baro, 500))
  await commit(null, 200, bump(golf, 500), bump(baro))
  // One full frontend batch, exercising the final alternatives in the rules.
  const keys = pilotMetrics('golf').content.slice(-90)
  assert.equal(keys.length, 90)
  await commit(null, 200, ...keys.map(id => bump(folder('golf') + '/content_' + id.replace(/[^a-zA-Z0-9_]/g, '_'))))
  for (const client of [null, guest, a]) {
    await request(client, golf, 403)
    await request(client, folder('baro'), 403)
    await commit(client, 403, remove(golf))
    await commit(client, 403, bump(golf, 501))
    await commit(client, 403, bump(golf, 0))
    await commit(client, 403, bump(golf, -1))
    await commit(client, 403, put(golf, { count: 502, uid: 'unexpected' }))
    await commit(client, 403, bump(golf), bump(folder('baro') + '/event_not_registered'))
  }
  const empty = folder('baro') + '/content_today'
  await commit(admin, 200, remove(empty))
  await commit(null, 403, bump(empty, 501))
  await commit(null, 403, put(empty, { count: '1' }))
  await commit(null, 403, put(empty, { count: 1, label: 'forbidden' }))
  await commit(null, 403, bump(folder('baro') + '/screen_golf_directory'))
  await commit(null, 403, bump(folder('other') + '/screen_home'))
  for (const day of [today - 1, today + 1, '0' + today]) {
    await commit(null, 403, bump(folder('golf', day) + '/event_page_open'))
  }
  for (const path of [golf, baro]) {
    const doc = await request(admin, path, 200)
    assert.deepEqual(doc.fields, { count: { integerValue: '501' } })
  }
  // Verify the separate stream, narrowly bound service identity and rotation.
  const reader = await anonymous()
  const binding = '/pilotOperators/wave'
  const group = (app, day = today) => folder(app, day).replace('/counters', '/guestCounters')
  const key = group('golf') + '/event_first_open'
  await commit(admin, 200, remove(key), remove(binding))
  await commit(null, 200, bump(key), bump(group('baro') + '/content_today'))
  await commit(null, 200, bump(key))
  for (const app of ['golf', 'baro']) {
    for (const name of ['new_browser', 'returning_browser', 'retained_d1', 'retained_d7', 'retained_d28']) {
      await commit(null, 200, bump(group(app) + '/guest_' + name))
    }
    await commit(null, 403, bump(folder(app) + '/guest_retained_d1'))
    await commit(null, 403, bump(group(app) + '/guest_retained_d31'))
    await commit(null, 403, bump(group(app) + '/guest_browser_123'))
  }
  await commit(null, 403, bump(key.replace('guestCounters', 'other')))
  await commit(null, 403, bump(group('baro') + '/event_not_registered'))
  await commit(null, 403, bump(group('golf', today - 1) + '/event_page_open'))
  await commit(null, 403, put(key, {count: 3, uid: 'extra'}))
  await request(reader, group('golf'), 403)
  await commit(admin, 200, put(binding, {uid: reader.uid}))
  for (const client of [null, guest, a, reader]) {
    await commit(client, 403, put(binding, {uid: guest.uid}))
    await request(client, binding, 403)
    await request(client, folder('golf'), 403)
    await request(client, key, 403)
    await request(client, group('golf', today - 6), 403)
    await request(client, group('baro', today + 1), 403)
    if (client !== reader) await request(client, group('baro'), 403)
    await commit(client, 403, remove(key))
  }
  const docs = await request(await refresh(reader), group('golf') + '?pageSize=500&mask.fieldPaths=count', 200)
  assert.equal(docs.documents.find(doc => doc.name.endsWith('/event_first_open')).fields.count.integerValue, '2')
  await request(reader, group('baro'), 200)
  await request(reader, group('golf', today - 5), 200)
  await commit(admin, 200, remove(binding))
  await request(reader, group('golf'), 403)
  console.log('PASS fixed daily public counters, atomic increments, no client reads, IDs or arbitrary fields')
}

// A verified email claim from an unrelated provider in the shared project
// doesn't make it an approved sign-in method.
const companionGuest = await anonymous()
const unrelated = await federated('oidc.companion', companionGuest)
await request(unrelated, member(unrelated), 403)
await request(unrelated, takenName(p), 403)
await request(await refresh(companionGuest), takenName(p), 403)
await commit(unrelated, 403, ...register(unrelated, p))

// Verify a linked guest through the Auth emulator's local mail outbox.
const credentials = { email: randomBytes(10).toString('hex') + '@example.test', password: randomBytes(10).toString('hex') }
const pending = await authenticate('update', { idToken: fourth.token, ...credentials })
assert.equal(pending.uid, fourth.uid)
await request(pending, path, 200)
await request(pending, member(pending), 403)
await request(pending, takenName(p), 403)
await request(await refresh(fourth), takenName(p), 403)
await commit(pending, 403, ...register(pending, p))
await authenticate('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: pending.token })
const mailbox = await fetch(`http://${FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${project}/oobCodes`)
assert.equal(mailbox.status, 200)
const { oobCodes } = await mailbox.json()
const verification = oobCodes.find(code => code.email === credentials.email && code.requestType === 'VERIFY_EMAIL')
assert.ok(verification?.oobCode)
await authenticate('update', { oobCode: verification.oobCode })
const verified = await refresh(pending)
await request(await refresh(fourth), takenName(p), 404)
await request(await refresh(third), takenName(p), 404)
await request(verified, member(verified), 404)
await request(verified, save(verified), 403)
await commit(verified, 200, ...register(verified, profile('메일' + run, '11' + run + '5')))
await commit(verified, 200, put(save(verified), { data: '{}', rev: 1 }, 'updatedAt'))
await request(verified, save(verified), 200)
await request(await authenticate('signInWithPassword', credentials), save(verified), 200)
await request(pending, save(verified), 403)
await request(unrelated, save(verified), 403)
await request(verified, save(a), 403)
console.log('PASS verified email enrollment, linked guest IDs, unrelated providers and private saves')

// Linking Google confirms the same address and preserves the UID.
const account = { email: randomBytes(10).toString('hex') + '@example.test', password: randomBytes(10).toString('hex') }
const other = await authenticate('signUp', account)
await request(other, member(other), 403)
await request(other, takenName(p), 403)
await commit(other, 403, ...register(other, p))
await request(await authenticate('signInWithPassword', account), takenName(p), 403)
await google({ ...other, email: account.email })
const d = await authenticate('signInWithPassword', account)
assert.equal(d.uid, other.uid)
await request(d, takenName(p), 404)
await request(a, member(a), 404)
await request(a, takenName(p), 404)
await request(a, takenNumber(p), 404)
await request(a, nick(p), 403)
await request(a, number(p), 403)
await commit(host, 403, ...register(host, p))
await commit(b, 403, ...register(a, p))
const enrollment = register(a, p)
for (const [i, write] of enrollment.entries()) {
  await commit(a, 403, write)
  await commit(a, 403, ...enrollment.filter((_, j) => j !== i))
}
await commit(a, 403, ...enrollment.slice(0, 3), put(takenName(p), { taken: true, uid: a.uid }), marker(takenNumber(p)))
await commit(a, 403, ...enrollment.slice(0, 4), put(takenNumber(p), { taken: false }))
for (const bad of [
  profile('A', p.number), profile('TooLong88', p.number), profile('<script>', p.number),
  profile('AdMiN', p.number), profile('운영자', p.number), profile('FucKbad', p.number),
  profile('bird', '12345'), { ...p, key: 'wrong' }, { ...p, changes: 1 }, { ...p, email: 'test' },
]) await commit(a, 403, ...register(a, bad))
await commit(a, 200, ...enrollment)

// A shared Google account has no golf membership until it explicitly
// registers. Preflight reveals only that a specific value is unavailable.
await request(b, member(b), 404)
for (const target of [member(a), nick(p), number(p), save(b), save(a)]) await request(b, target, 403)
for (const target of [takenName(p), takenNumber(p)]) {
  assert.deepEqual((await request(b, target, 200)).fields, { taken: { booleanValue: true } })
  await request(host, target, 403)
  await request(null, target, 403)
  await commit(b, 403, patch(target, { uid: b.uid }))
}
await commit(b, 403, put(save(b), { data: '{}', rev: 1 }, 'updatedAt'))
await request(b, queryPath, 403, fieldQuery('relations', 'pair', 'ARRAY_CONTAINS', b.uid))
await request(b, queryPath, 403, fieldQuery('challenges', 'to', 'EQUAL', b.uid))
await commit(b, 403, ...register(b, profile(p.nickname.toLowerCase(), q.number)))
await commit(b, 403, ...register(b, profile(q.nickname, p.number)))
await commit(b, 200, ...register(b, q))
await commit(c, 200, ...register(c, r))
await request(host, member(a), 403)
for (const target of [member(a), nick(p), number(p), takenName(p), takenNumber(p)]) {
  await request(b, target, 200)
  await request(b, target.slice(0, target.lastIndexOf('/')), 403)
  await commit(a, 403, remove(target))
  await commit(b, 403, remove(target))
}
for (const root of ['', '/services/companion-demo']) {
  const foreign = target => root + target.slice(gameRoot.length)
  await request(a, foreign(member(a)), 403)
  await request(a, foreign(save(a)), 403)
  await request(a, foreign(takenName(p)), 403)
  await commit(a, 403, put(foreign(member(a)), p))
  await commit(a, 403, put(foreign(save(a)), { data: '{}', rev: 1 }, 'updatedAt'))
}
console.log('PASS shared Google identity, isolated namespaces and UID-free availability checks')

// A temporary guest submits a new pair once. No client, including the
// writer, may enumerate or look up the private UID-to-entry mapping.
{
  const visitor = await anonymous()
  const key = randomBytes(16).toString('hex')
  const spare = randomBytes(16).toString('hex')
  const receipt = user => gameRoot + '/guestReceipts/' + user.uid
  const entry = id => gameRoot + '/guestEntries/' + id
  const ticket = (user, id = key) => put(receipt(user), { key: id }, 'createdAt')
  const arrival = (id = key) => put(entry(id), {}, 'createdAt')
  const since = days => {
    const q = fieldQuery('guestEntries', 'createdAt', 'GREATER_THAN_OR_EQUAL', 0)
    q.structuredQuery.where.fieldFilter.value = { timestampValue: new Date(Date.now() - days * 86400000).toISOString() }
    return q
  }
  await request(visitor, entry(key), 404)
  await request(visitor, entry('not-a-key'), 403)
  await commit(null, 403, ticket(visitor), arrival())
  // Includes an old anonymous token whose UID now has membership.
  for (const user of [a, d, third, await refresh(third), verified, unrelated])
    await commit(user, 403, ticket(user), arrival())
  for (const bad of ['BAD', '0'.repeat(31), 'A'.repeat(32), 'a'.repeat(33)])
    await commit(visitor, 403, ticket(visitor, bad), arrival(bad))
  await commit(visitor, 403, ticket(visitor))
  await commit(visitor, 403, arrival())
  await commit(visitor, 403, ticket(guest), arrival())
  await commit(visitor, 403, ticket(visitor, spare), arrival())
  await commit(visitor, 403, ticket(visitor), arrival(), arrival(spare))
  await commit(visitor, 403, ticket(visitor), put(entry(key), { uid: visitor.uid }, 'createdAt'))
  await commit(visitor, 403, put(receipt(visitor), { key, name: 'test' }, 'createdAt'), arrival())
  await commit(visitor, 403, ticket(visitor), put(entry(key), { createdAt: 0 }))
  await commit(visitor, 403, put(receipt(visitor), { key, createdAt: 0 }), arrival())
  await request(visitor, entry(key), 404)
  await commit(visitor, 200, ticket(visitor), arrival())
  const fields = (await request(guest, entry(key), 200)).fields
  assert.deepEqual(Object.keys(fields), ['createdAt'])
  assert.ok(fields.createdAt.timestampValue)
  await commit(visitor, 403, ticket(visitor), arrival())
  await commit(visitor, 403, ticket(visitor, spare), arrival(spare))
  await commit(guest, 403, ticket(guest))
  await commit(guest, 403, ticket(guest), arrival())
  for (const user of [null, visitor, guest, a]) {
    await request(user, receipt(visitor), 403)
    await request(user, gameRoot + '/guestReceipts', 403)
    await request(user, gameRoot + '/guestEntries', 403)
    await commit(user, 403, remove(receipt(visitor)))
    await commit(user, 403, remove(entry(key)))
  }
  for (const user of [null, visitor, guest, d]) await request(user, queryPath, 403, since(1))
  for (const user of [null, d]) await request(user, entry(key), 403)
  await request(a, entry(key), 200)
  const old = put(entry(spare), {})
  old.update.fields.createdAt = { timestampValue: new Date(Date.now() - 366 * 86400000).toISOString() }
  await commit({ token: 'owner' }, 200, old)
  for (const user of [a, visitor]) await request(user, entry(spare), 403)
  await request(a, queryPath, 403, since(367))
  const visits = await request(a, queryPath, 200, since(364))
  assert.ok(visits.some(row => row.document?.name === base + entry(key)))
  assert.ok(!visits.some(row => row.document?.name === base + entry(spare)))
  console.log('PASS one atomic anonymous visit, no receipt reads, exact retry and bounded member listing')
}

// Console grants are seeded solely in the local emulator. Exercise every
// read, refusal and revocation with ordinary test identities.
{
  const consoleUser = { token: 'owner' }
  const grant = user => gameRoot + '/rosterReaders/' + user.uid
  const names = { structuredQuery: { from: [{ collectionId: 'takenNames' }] } }
  await request(a, grant(a), 404)
  await commit(a, 403, put(grant(a), { enabled: true }))
  await request(a, queryPath, 403, names)
  for (const enabled of [false, 1, 'true']) {
    await commit(consoleUser, 200, put(grant(a), { enabled }))
    await request(a, queryPath, 403, names)
  }
  await commit(consoleUser, 200, put(grant(a), { enabled: true }), put(grant(d), { enabled: true }))
  assert.deepEqual((await request(a, grant(a), 200)).fields, { enabled: { booleanValue: true } })
  // d has authenticated but hasn't registered for this game yet.
  await request(d, grant(d), 403)
  for (const viewer of [null, host, d, b]) {
    await request(viewer, grant(a), 403)
    await request(viewer, queryPath, 403, names)
  }
  await request(a, grant(d), 403)
  await commit(a, 403, put(grant(b), { enabled: true }))
  await commit(a, 403, patch(grant(a), { enabled: false }))
  await commit(a, 403, remove(grant(a)))
  const markers = (await request(a, queryPath, 200, names)).filter(row => row.document)
  for (const player of [p, q, r]) {
    const row = markers.find(entry => entry.document.name === base + takenName(player))
    assert.deepEqual(row?.document.fields, { taken: { booleanValue: true } })
  }
  for (const collection of ['rosterReaders', 'members', 'saves', 'numbers', 'nicknames', 'takenNumbers'])
    await request(a, gameRoot + '/' + collection, 403)
  await request(a, save(verified), 403)
  const summary = gameRoot + '/visitSummary/before57'
  const counts = { guestCount: 2, memberCount: 1000000000, unknownCount: 0 }
  await request(b, summary, 404)
  await commit(a, 403, put(summary, counts))
  for (const invalid of [{ ...counts, name: 'private' }, { ...counts, guestCount: -1 },
    { ...counts, memberCount: 1000000001 }, { ...counts, unknownCount: '0' }, { guestCount: 1 }]) {
    await commit(consoleUser, 200, put(summary, invalid))
    await request(a, summary, 403)
  }
  await commit(consoleUser, 200, put(summary, counts))
  for (const user of [null, guest, d]) await request(user, summary, 403)
  for (const user of [a, b]) {
    await request(user, summary, 200)
    await request(user, gameRoot + '/visitSummary', 403)
    await request(user, gameRoot + '/visitSummary/other', 403)
    await commit(user, 403, put(summary, counts))
    await commit(user, 403, remove(summary))
  }
  await commit(consoleUser, 200, remove(summary))
  console.log('PASS registered get of exact historical totals, no operator client writes or extra data')
  await commit(consoleUser, 200, patch(grant(a), { enabled: false }))
  await request(a, queryPath, 403, names)
  await commit(consoleUser, 200, remove(grant(a)), remove(grant(d)))
  await request(a, queryPath, 403, names)
  await request(a, takenName(q), 200)
  console.log('PASS operator nickname roster, registration, grants, failed self-elevation and revocation')
}

await commit(b, 403, patch(member(a), { accepts: false }))
await commit(a, 403, patch(member(a), { number: '99999999' }))
const renamed = { ...profile('Fly' + run, p.number), changes: 1 }
const renameWrites = rename(a, p, renamed)
for (let i = 0; i < renameWrites.length; i++)
  await commit(a, 403, ...renameWrites.filter((_, j) => j !== i))
await commit(a, 200, ...renameWrites)
await request(a, nick(p), 404)
await request(d, takenName(p), 404)
await request(d, takenName(renamed), 200)
await commit(a, 403, patch(member(a), { changes: 0 }))
await commit(a, 403, ...rename(a, renamed, { ...p, changes: 1 }))
await commit(d, 200, ...register(d, profile(p.nickname, s.number)))
await commit(d, 200, patch(member(d), { nickname: p.key, changes: 1 }))
await commit(d, 403, patch(member(d), { nickname: p.nickname, changes: 1 }))
console.log('PASS atomic registration, case-insensitive uniqueness, one rename and paired marker cleanup')

const snapshot = rev => put(save(a), { data: '{"game":{}}', rev }, 'updatedAt')
await commit(a, 403, snapshot(2))
await commit(b, 403, snapshot(1))
await commit(host, 403, put(save(host), { data: '{}', rev: 1 }, 'updatedAt'))
await commit(a, 403, put(save(a), { data: 'x'.repeat(700001), rev: 1 }, 'updatedAt'))
await commit(a, 403, put(save(a), { data: 'x', rev: 1 }))
await commit(a, 200, snapshot(1))
await request(a, save(a), 200)
await request(b, save(a), 403)
await request(a, gameRoot + '/saves', 403)
await commit(a, 403, snapshot(1))
await commit(a, 403, snapshot(3))
await commit(a, 403, remove(save(a)))
await commit(b, 403, snapshot(2))
await commit(a, 200, snapshot(2))
console.log('PASS private saves, size caps, server timestamps and expected revision')

const pair = [a.uid, b.uid].sort()
const rel = gameRoot + '/relations/' + pair.join('~')
const relation = (user, status) => put(rel, { pair, from: user.uid, status })
await request(a, rel, 404)
await request(c, rel, 403)
await commit(c, 403, relation(c, 'pending'))
await commit(a, 403, relation(b, 'pending'))
await commit(a, 403, relation(a, 'accepted'))
const reversed = [...pair].reverse()
await commit(a, 403, put(gameRoot + '/relations/' + reversed.join('~'), { pair: reversed, from: a.uid, status: 'pending' }))
await commit(b, 200, patch(member(b), { accepts: false }))
await commit(a, 403, relation(a, 'pending'))
await commit(b, 200, patch(member(b), { accepts: true }))
await commit(a, 200, relation(a, 'pending'))
await request(c, rel, 403)
await request(a, gameRoot + '/relations', 403)
const byPair = fieldQuery('relations', 'pair', 'ARRAY_CONTAINS', a.uid)
const result = await request(a, queryPath, 200, byPair)
assert.ok(result.some(row => row.document?.name === base + rel))
await request(c, queryPath, 403, byPair)
await commit(a, 403, relation(a, 'accepted'))
await commit(b, 403, relation(b, 'accepted'))

const roomId = randomBytes(16).toString('hex')
const otherRoom = randomBytes(16).toString('hex')
const game = { version: 1, course: 12, host: a.uid, players: { [a.uid]: seat(1) }, closed: false }
const createGame = key => [put('/golfRooms/' + key, game, 'createdAt'), put(invitePath(key), { course: game.course, count: 1 })]
const addSeat = (key, user) => [
  patch('/golfRooms/' + key, { players: { ...game.players, [user.uid]: seat(2) } }),
  patch(invitePath(key), { count: 2 }),
]
await commit(a, 200, ...createGame(roomId), ...createGame(otherRoom))
const challengePath = (room, to) => gameRoot + '/challenges/' + room + '~' + to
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
await request(b, gameRoot + '/challenges', 403)
const inbox = fieldQuery('challenges', 'to', 'EQUAL', b.uid)
const incoming = await request(b, queryPath, 200, inbox)
assert.ok(incoming.some(row => row.document?.name === base + challenge))
await request(a, queryPath, 403, inbox)
await commit(a, 403, remove(challenge))
await commit(a, 403, patch(challenge, { status: 'declined' }))
await commit(b, 403, patch(challenge, { status: 'accepted' }))
await commit(b, 403, patch(challenge, { status: 'declined', from: c.uid }))
await request(b, '/golfRooms/' + roomId, 403)
await commit(b, 403, addSeat(roomId, b)[0])
await commit(b, 200, ...addSeat(roomId, b))
await request(b, '/golfRooms/' + roomId, 200)
await commit(b, 200, patch(challenge, { status: 'accepted' }))
await commit(b, 403, patch(challenge, { status: 'declined' }))
await commit(a, 200, invite(a, b, otherRoom))
await commit(b, 200, patch(challengePath(otherRoom, b.uid), { status: 'declined' }))
console.log('PASS scoped friend queries, contact preferences, confirmed friend invitations and one response per recipient')

// Closing an invite cannot change the course, score or existing roster.
const close = key => patch('/golfRooms/' + key, { closed: true })
await commit(b, 403, close(roomId))
await commit(a, 403, patch('/golfRooms/' + roomId, { closed: true, course: 42 }))
await commit(a, 200, close(roomId))
await commit(a, 403, patch('/golfRooms/' + roomId, { closed: false }))
await request(c, invitePath(roomId), 403)
await request(b, '/golfRooms/' + roomId, 200)
const unused = randomBytes(16).toString('hex')
await commit(a, 200, ...createGame(unused))
await commit(a, 200, close(unused))
await commit(a, 403, invite(a, b, unused))
await commit(c, 403, ...addSeat(unused, c))

// Seed only the local emulator with fixtures predating this release.
// Neither an old link nor a stale preview grants access to the roster.
for (const legacy of [true, false]) {
  const key = randomBytes(16).toString('hex')
  const [seed, summary] = createGame(key)
  delete seed.updateTransforms
  seed.update.fields.createdAt = { timestampValue: new Date(Date.now() - 8 * 86400000).toISOString() }
  if (legacy) delete seed.update.fields.closed
  await commit({ token: 'owner' }, 200, ...legacy ? [seed] : [seed, summary])
  await request(b, invitePath(key), 403)
  await request(b, '/golfRooms/' + key, 403)
  await commit(b, 403, ...addSeat(key, b))
  await request(a, '/golfRooms/' + key, 200)
  await commit(a, 200, patch('/golfRooms/' + key, {
    players: { [a.uid]: { ...seat(1), scores: [0], picks: [1] } },
  }))
}
console.log('PASS minimal previews, participant-only reads, revoked/expired invites and legacy score uploads')

// The 18-hole lobby has its own document paths. A registered third account
// can join a public listing, but cannot inspect private invitations or cards.
const arena = () => gameRoot + '/arena/' + randomBytes(16).toString('hex')
const clock = gameRoot + '/arenaClock/' + a.uid
const stats = gameRoot + '/arenaStats/' + a.uid
const metrics = { power: 55, accuracy: 54, stamina: 62, putting: 45, rounds: 1, average: 81, gir: 45, putts: 185 }
await commit(b, 403, put(clock, {}, 'now'))
await commit(a, 403, put(clock, { now: 100 }))
await commit(a, 200, put(clock, {}, 'now'))
const serverTime = (await request(a, clock, 200)).fields.now
await request(b, clock, 403)
await commit(a, 403, put(stats, { ...metrics, name: 'extra' }))
await commit(a, 403, put(stats, { ...metrics, rounds: 0 }))
await commit(a, 403, put(stats, { ...metrics, rounds: 11 }))
await commit(a, 200, put(stats, metrics))
await request(b, stats, 200)
await request(c, stats, 403)
await request(a, gameRoot + '/arenaStats', 403)
await commit(b, 403, remove(stats))

const publicRoom = arena(), privateRoom = arena()
const lobbyNames = { [a.uid]: renamed.nickname }
function fixture(target, recipient = '', week = 0) {
  const status = week ? 'playing' : recipient ? 'invited' : 'open'
  const names = recipient ? { ...lobbyNames, [recipient]: recipient === b.uid ? q.nickname : r.nickname } : lobbyNames
  const data = { week, host: a.uid, to: recipient, status, names, players: [a.uid], done: [] }
  if (status !== 'open') data.listedAt = null
  const write = put(target, data, 'createdAt')
  if (status === 'open') write.updateTransforms.push({ fieldPath: 'listedAt', setToServerValue: 'REQUEST_TIME' })
  return write
}
const admit = (target, user, nickname) => patch(target, { players: [a.uid, user.uid], status: 'playing',
  names: { ...lobbyNames, [user.uid]: nickname }, listedAt: null })
await commit(a, 403, fixture(privateRoom, c.uid))
await commit(a, 200, fixture(privateRoom, b.uid))
await request(b, privateRoom, 200)
await request(c, privateRoom, 403)
await request(a, gameRoot + '/arena', 403)
await commit(c, 403, admit(privateRoom, c, r.nickname))
await commit(a, 403, patch(privateRoom, { status: 'declined' }))
await commit(b, 200, patch(privateRoom, { status: 'declined' }))
await commit(b, 403, admit(privateRoom, b, q.nickname))
await commit(a, 200, fixture(publicRoom))
await request(guest, publicRoom, 403)
const advertised = fieldQuery('arena', 'listedAt', 'GREATER_THAN_OR_EQUAL', 0)
advertised.structuredQuery.where.fieldFilter.value = serverTime
const listings = await request(c, queryPath, 200, advertised)
assert.ok(listings.some(row => row.document?.name === base + publicRoom))
assert.ok(!listings.some(row => row.document?.name === base + privateRoom))
await commit(c, 403, admit(publicRoom, c, q.nickname))
await commit(c, 200, admit(publicRoom, c, r.nickname))
await request(b, publicRoom, 403)
await commit(a, 403, patch(publicRoom, { status: 'cancelled' }))
await commit(b, 403, admit(publicRoom, b, q.nickname))
const testCard = '#tour=1.' + 'A'.repeat(780) + '.1'
const sheet = player => publicRoom + '/cards/' + player.uid
const entry = (player, card = testCard) => put(sheet(player), { card }, 'submittedAt')
const doneOne = patch(publicRoom, { done: [a.uid] })
const doneBoth = patch(publicRoom, { done: [a.uid, c.uid] })
await commit(a, 403, doneOne)
await commit(a, 403, entry(a))
await commit(a, 403, doneOne, entry(a, 'partial'))
await commit(c, 403, doneOne, entry(a))
await commit(a, 200, doneOne, entry(a))
await request(a, sheet(a), 200)
await request(c, sheet(a), 403)
await commit(a, 403, entry(a))
await commit(c, 200, doneBoth, entry(c))
await request(c, sheet(a), 200)
await request(b, sheet(a), 403)
await commit(a, 403, remove(sheet(a)))
await commit(c, 403, remove(publicRoom))
const arenaDay = Math.floor((Date.parse(serverTime.timestampValue) + 9 * 3600000) / 86400000)
const week = arenaDay - (arenaDay + 3) % 7
const tournament = monday => gameRoot + '/arena/w' + monday
for (const wrong of [week - 7, week - 1, week + 7]) {
  await commit(a, 403, fixture(tournament(wrong), '', wrong))
}
await commit(a, 200, fixture(tournament(week), '', week))
await commit(b, 200, admit(tournament(week), b, q.nickname))
await commit(b, 403, patch(tournament(week), { players: [a.uid, b.uid, b.uid] }))
await request(c, tournament(week), 200)
console.log('PASS 18-hole private invites, public seat lock, atomic cards, delayed reveal, weekly boundary and stats opt-in')

// The opt-in directory is independent of registration and private friend stats.
const golfers = gameRoot + '/golfers'
const golfer = golfers + '/' + c.uid
const ghost = { seed: 4294967295, day: 21000, daily: false, scores: Array(18).fill(4) }
const published = { nickname: r.nickname, accepts: true, level: 3, distance: 200, average: 72, rounds: 1,
  wins: 4, ties: 1, losses: 2, form: 'WWLDW', ghost }
const basic = { level: 1, distance: 0, average: 0, rounds: 0, wins: 0, ties: 0, losses: 0, form: '', ghost: null }
const publish = (overrides = {}) => put(golfer, { ...published, ...overrides }, 'updatedAt')
const browse = { structuredQuery: { from: [{ collectionId: 'golfers' }] } }
await request(a, golfer, 404)
await request(a, gameRoot + '/members', 403)
await commit(a, 403, publish())
await commit(c, 403, put(golfer, { ...published, updatedAt: 1 }))
for (const bad of [
  { nickname: renamed.nickname }, { accepts: false }, { uid: c.uid }, { number: r.number }, { level: 0 },
  { basic: true },
  { distance: 501 }, { rounds: 0 }, { average: 0 }, { wins: -1 }, { ties: -1 }, { losses: -1 },
  { form: 'WDLLWW' }, { form: 'OWN' }, { ghost: { ...ghost, extra: true } }, { ghost: { ...ghost, day: -5 } },
  { ghost: { ...ghost, seed: 0 } }, { ghost: { ...ghost, daily: 1 } }, { ghost: { ...ghost, scores: [4] } },
  { ghost: { ...ghost, scores: Array(18).fill(0) } }, { ghost: { ...ghost, scores: Array(18).fill(11) } },
]) await commit(c, 403, publish(bad))
// The nickname-only option uses the existing v51 shape after registration.
const mailListing = golfers + '/' + verified.uid
const mailCard = put(mailListing, { nickname: '메일' + run, accepts: true, ...basic }, 'updatedAt')
await commit(pending, 403, mailCard)
await commit(verified, 200, mailCard)
await request(a, mailListing, 200)
await commit(verified, 200, remove(mailListing))
await commit(c, 200, publish(basic))
await commit(c, 200, publish({ ...basic, ghost }))
await commit(c, 200, publish({ ghost: null, rounds: 0, average: 0, form: '' }))
await commit(c, 200, publish())
for (const outsider of [null, guest, pending, await google()]) {
  await request(outsider, golfer, 403)
  await request(outsider, queryPath, 403, browse)
}
for (const viewer of [a, c, verified]) {
  const cards = await request(viewer, queryPath, 200, browse)
  assert.ok(cards.some(row => row.document?.name === base + golfer))
  if (viewer !== c) assert.ok(!cards.some(row => row.document?.name === base + golfers + '/' + viewer.uid))
}
await commit(a, 403, remove(golfer))
await commit(c, 403, patch(member(c), { accepts: false }))
const renameC = { ...profile('Draw' + run.slice(1), r.number), changes: 1 }
await commit(c, 403, ...rename(c, r, renameC))
console.log('PASS registered-only directory, opt-in, ownership, current identity, bounded snapshot and optional round')

// Only the recipient needs a public card. One sender cannot override an opt-out,
// either player's block, or renew a pending invite by inventing another room ID.
const gate = gameRoot + '/arenaInvites/' + a.uid + '~' + c.uid
const directed = target => [fixture(target, c.uid), put(gate, { room: target.split('/').at(-1) }, 'createdAt')]
const setAccepts = accepts => commit(c, 200, patch(member(c), { accepts }), publish({ ...basic, accepts }))
const strangerPair = [a.uid, c.uid].sort()
const strangerRel = gameRoot + '/relations/' + strangerPair.join('~')
const block = user => commit(user, 200, put(strangerRel, { pair: strangerPair, from: user.uid, status: 'blocked' }))
const directRoom = arena()
const [offer, throttle] = directed(directRoom)
await request(a, gate, 404)
await request(c, gate, 403)
await commit(a, 403, offer)
await commit(a, 403, throttle)
await commit(a, 403, offer, directed(arena())[1])
await commit(a, 403, offer, put(gate, { room: directRoom.split('/').at(-1), extra: 'x' }, 'createdAt'))
await commit(c, 200, remove(golfer))
await commit(a, 403, offer, throttle)
await setAccepts(false)
await commit(a, 403, offer, throttle)
await setAccepts(true)
for (const user of [a, c]) {
  await block(user)
  await commit(a, 403, offer, throttle)
  await commit(user, 200, remove(strangerRel))
}
await commit(a, 200, offer, throttle)
await request(a, gate, 200)
await request(b, directRoom, 403)
await request(b, gate, 403)
await request(a, gameRoot + '/arenaInvites', 403)
await commit(a, 403, remove(gate))
await commit(a, 403, ...directed(arena()))
await commit(c, 200, remove(golfer))
await commit(c, 403, admit(directRoom, c, r.nickname))
await setAccepts(false)
await commit(c, 403, admit(directRoom, c, r.nickname))
await setAccepts(true)
await block(c)
await commit(c, 403, admit(directRoom, c, r.nickname))
await commit(c, 200, patch(directRoom, { status: 'declined' }))
await commit(c, 200, remove(strangerRel))
await commit(a, 403, ...directed(arena()))

// Age the private marker in the emulator only. A closed invitation can be
// renewed after a day, a pending invitation must also close or expire.
async function ageGate(target, hours) {
  const aged = put(gate, { room: target.split('/').at(-1) })
  aged.update.fields.createdAt = { timestampValue: new Date(Date.now() - hours * 3600000).toISOString() }
  await commit({ token: 'owner' }, 200, aged)
}
await ageGate(directRoom, 25)
const secondRoom = arena()
await commit(a, 200, ...directed(secondRoom))
await ageGate(secondRoom, 25)
await commit(a, 403, ...directed(arena()))
await commit(c, 200, remove(golfer))
await commit(a, 200, patch(secondRoom, { status: 'cancelled' }))
await commit(c, 200, publish())
const thirdRoom = arena()
await commit(a, 200, ...directed(thirdRoom))
await commit(c, 200, admit(thirdRoom, c, r.nickname))
await commit(c, 200, publish(basic))
await commit(c, 200, ...rename(c, r, renameC), publish({ ...basic, nickname: renameC.nickname }))
await commit(c, 200, remove(golfer))
await request(a, golfer, 404)
console.log('PASS nonfriend invitations, decline/cancel, atomic 24h limit, block, opt-out, acceptance and rename')

// A golfer with no published card can receive a private invitation using
// only a game handle. Neither the index nor an unanswered invitation may
// contain the target's account ID, member number or private nickname.
{
  const player = await google(), notEnrolled = await google()
  const person = profile('산책' + run, '22' + run + '9')
  const handle = randomBytes(16).toString('hex')
  const address = '@' + handle
  const nickname = '버디' + handle.slice(-6)
  const key = gameRoot + '/duelKeys/' + player.uid
  const owner = gameRoot + '/duelOwners/' + handle
  const handles = gameRoot + '/duelHandles'
  const card = handles + '/' + handle
  const eligible = gameRoot + '/duelEligibility/' + handle
  const asName = gameRoot + '/golfers/' + player.uid
  const asCard = (accepts = true) => put(asName, { ...basic, nickname: person.nickname, accepts }, 'updatedAt')
  const asHandle = (accepts = true) => put(card, { nickname, accepts })
  const claim = [put(key, { handle }), put(owner, { uid: player.uid }), asHandle()]
  await commit(player, 403, ...claim)
  await commit(player, 200, ...register(player, person))
  await request(player, key, 404)
  await request(a, eligible, 403)
  for (const [i, part] of claim.entries()) {
    await commit(player, 403, part)
    await commit(player, 403, ...claim.filter((_, j) => j !== i))
  }
  await commit(a, 403, ...claim)
  await commit(player, 403, put(key, { handle, uid: player.uid }), ...claim.slice(1))
  await commit(player, 403, claim[0], put(owner, { uid: a.uid }), asHandle())
  await commit(player, 403, claim[0], put(owner, { uid: player.uid, number: person.number }), asHandle())
  await commit(player, 403, ...claim, asCard())
  for (const extra of [{nickname: person.nickname}, {uid: player.uid}, {accepts: false}, {createdAt: 1}])
    await commit(player, 403, claim[0], claim[1], put(card, { nickname, accepts: true, ...extra }))
  await commit(player, 200, ...claim)
  await request(player, key, 200)
  for (const user of [null, guest, notEnrolled, a, player]) {
    if (user !== player) await request(user, key, 403)
    await request(user, owner, 403)
    for (const id of ['duelKeys', 'duelOwners', 'duelEligibility'])
      await request(user, gameRoot + '/' + id, 403)
    if (user === a || user === player) continue
    await request(user, card, 403)
    await request(user, handles, 403)
    await request(user, eligible, 403)
  }
  for (const target of [key, owner, card]) await commit(player, 403, remove(target))
  await commit(player, 403, put(key, { handle: randomBytes(16).toString('hex') }))
  await commit(player, 403, put(owner, { uid: a.uid }))
  await commit(a, 403, asHandle())
  await commit(a, 403, put(gameRoot + '/duelKeys/' + a.uid, { handle }))
  await commit(a, 403, put(eligible, {}))
  await commit(player, 403, asCard())
  await commit(player, 403, asHandle(false))
  await commit(player, 403, patch(member(player), { accepts: false }))
  const publicEntries = await request(a, handles, 200)
  const item = publicEntries.documents.find(row => row.name === base + card)
  assert.deepEqual(item.fields, wire({nickname, accepts:true}).mapValue.fields)
  await request(a, eligible, 404)
  await request(player, eligible, 403)

  const pair = [a.uid, player.uid].sort()
  const relation = gameRoot + '/relations/' + pair.join('~')
  const relate = (user, status) => put(relation, { pair, from: user.uid, status })
  await commit(a, 200, relate(a, 'pending'))
  await commit(player, 200, relate(a, 'accepted'))
  await request(a, eligible, 403)
  await commit(a, 200, remove(relation))
  await request(a, eligible, 404)

  const marker = (from, target) => gameRoot + '/arenaInvites/' + from.uid + '~' + target
  const invite = (room, from = a, target = address, name = nickname) => {
    const hostName = from === a ? renamed.nickname : from === b ? q.nickname : person.nickname
    return [
      put(room, { host: from.uid, to: target, week: 0, status: 'invited', listedAt: null,
        names: { [from.uid]: hostName, [target]: name }, players: [from.uid], done: [] }, 'createdAt'),
      put(marker(from, target), { room: room.split('/').at(-1) }, 'createdAt'),
    ]
  }
  const respond = (room, extra = {}) => patch(room, { to: player.uid, players: [a.uid, player.uid],
    names: { ...lobbyNames, [player.uid]: person.nickname }, status: 'playing', ...extra })
  const room = arena()
  const [intent, gate] = invite(room)
  const direct = () => invite(arena(), a, player.uid, person.nickname)
  const incoming = fieldQuery('arena', 'to', 'EQUAL', address)
  const switchAccepts = accepts => commit(player, 200, patch(member(player), { accepts }), asHandle(accepts))
  await commit(player, 403, ...invite(room, player))
  await commit(a, 403, ...invite(room, a, address, person.nickname))
  await commit(a, 403, ...invite(room, a, '@' + randomBytes(16).toString('hex')))
  await commit(a, 403, ...direct())
  await commit(a, 403, intent)
  await commit(a, 403, gate)
  await commit(a, 403, intent, direct()[1])
  await switchAccepts(false)
  await commit(a, 403, intent, gate)
  await switchAccepts(true)
  for (const who of [a, player]) {
    await commit(who, 200, relate(who, 'blocked'))
    await request(a, eligible, 403)
    await commit(a, 403, intent, gate)
    await commit(who, 200, remove(relation))
  }
  await commit(a, 200, intent, gate)
  await commit(a, 403, ...invite(arena()))
  await request(b, room, 403)
  await request(b, queryPath, 403, incoming)
  await request(a, queryPath, 403, incoming)
  await request(player, room, 200)
  const pendingRoom = await request(a, room, 200)
  for (const hidden of [player.uid, person.nickname, person.number])
    assert.ok(!JSON.stringify(pendingRoom).includes(hidden))
  const invitations = await request(player, queryPath, 200, incoming)
  assert.ok(invitations.some(row => row.document?.name === base + room))
  await commit(b, 403, respond(room))
  await commit(b, 403, patch(room, {status:'declined'}))
  await commit(player, 403, respond(room, { to:address }))
  await commit(player, 403, respond(room, { names:{...lobbyNames, [address]:nickname, [player.uid]:person.nickname} }))
  await commit(player, 403, respond(room, { names:{[a.uid]: '가짜', [player.uid]:person.nickname} }))
  await commit(player, 403, respond(room, { names:{...lobbyNames, [player.uid]:nickname} }))
  await switchAccepts(false)
  await commit(player, 403, respond(room))
  await switchAccepts(true)
  await commit(player, 200, relate(player, 'blocked'))
  await commit(player, 403, respond(room))
  await commit(player, 200, remove(relation))

  // Withdrawing the alias cannot reset a pending invite's cooldown. Even
  // after switching to a full card the original address reaches the owner.
  await commit(player, 200, remove(card), asCard())
  await request(a, eligible, 403)
  await request(player, room, 200)
  await commit(a, 403, ...direct())
  await commit(player, 200, respond(room))
  const joined = (await request(a, room, 200)).fields
  assert.equal(joined.to.stringValue, player.uid)
  assert.deepEqual(joined.names, wire({ ...lobbyNames, [player.uid]: person.nickname }))
  await request(b, room, 403)
  await commit(player, 403, remove(asName))
  await commit(player, 200, remove(asName), asHandle())
  const second = arena()
  await commit(b, 200, ...invite(second, b))
  await commit(player, 200, patch(second, {status:'declined'}))
  await commit(b, 403, ...invite(arena(), b))
  console.log('PASS immutable opponent handles, eligibility, private inbox, 18-hole invitation gates and accept/decline')
}

await commit(a, 200, relation(a, 'blocked'))
await request(b, stats, 403)
await commit(a, 200, remove(stats))
const blockedRoom = arena()
await commit(a, 200, fixture(blockedRoom))
await commit(b, 403, admit(blockedRoom, b, q.nickname))
await commit(a, 200, patch(blockedRoom, { status: 'cancelled', listedAt: null }))
await request(b, invitePath(otherRoom), 403)
await commit(b, 403, ...addSeat(otherRoom, b))
await commit(b, 403, remove(rel))
await commit(b, 403, relation(b, 'pending'))
await commit(b, 403, relation(b, 'blocked'))
await commit(a, 200, remove(rel))
await commit(b, 200, relation(b, 'pending'))
await commit(a, 200, remove(rel))
await commit(a, 200, relation(a, 'blocked'))
await commit(a, 200, remove(rel))
console.log('PASS block ownership, unblock and refusal')

// The two services share a Firebase UID, never a registration or a directory.
const baro = '/services/baro-align'
const baroMember = user => baro + '/members/' + user.uid
const workouts = user => baro + '/workouts/' + user.uid
const enroll = user => put(baroMember(user), { version: 1 }, 'joinedAt')
const exercise = { date: '2026-12-15', min: 10, dur: 598, holes: [{ id: 'bridge' }] }
const history = { version: 1, revision: 1, count: 1, payload: JSON.stringify([exercise]) }
const upload = (user, edits = {}) => put(workouts(user), { ...history, ...edits }, 'updatedAt')
const baroOnly = await google()
for (const user of [host, unrelated, pending]) {
  await request(user, baroMember(user), 403)
  await request(user, workouts(user), 403)
  await commit(user, 403, enroll(user))
  await commit(user, 403, upload(user))
}
for (const user of [baroOnly, verified]) {
  await request(user, baroMember(user), 404)
  await request(user, workouts(user), 403)
  await commit(user, 403, upload(user))
  await commit(user, 403, enroll(user), upload(user))
  await commit(user, 403, put(baroMember(user), { version: 1 }))
  await commit(user, 403, put(baroMember(user), { version: 2 }, 'joinedAt'))
  await commit(user, 403, put(baroMember(user), { version: 1, nickname: p.nickname }, 'joinedAt'))
  await commit(a, 403, enroll(user))
  await commit(user, 200, enroll(user))
  const joined = (await request(user, baroMember(user), 200)).fields
  assert.equal(joined.version.integerValue, '1')
  assert.ok(joined.joinedAt.timestampValue)
  await commit(user, 403, enroll(user))
  await commit(user, 403, remove(baroMember(user)))
  await request(user, workouts(user), 404)
  await commit(user, 200, upload(user))
  const saved = (await request(user, workouts(user), 200)).fields
  assert.equal(saved.payload.stringValue, history.payload)
  assert.ok(saved.updatedAt.timestampValue)
  for (const collection of ['members', 'workouts']) {
    await request(user, baro + '/' + collection, 403)
    await request(user, baro + ':runQuery', 403, fieldQuery(collection, 'version', 'EQUAL', 1))
  }
}
// The unverified token still has the same UID as the email member.
for (const viewer of [null, pending, baroOnly, a]) {
  await request(viewer, baroMember(verified), 403)
  await request(viewer, workouts(verified), 403)
  await commit(viewer, 403, upload(verified, { revision: 2 }))
  await commit(viewer, 403, remove(workouts(verified)))
}
await request(await authenticate('signInWithPassword', credentials), workouts(verified), 200)
await request(await refresh(fourth), workouts(verified), 200)
await request(verified, workouts(baroOnly), 403)
await request(verified, save(verified), 200)
await request(baroOnly, save(baroOnly), 403)
await request(baroOnly, member(a), 403)
await request(a, workouts(a), 403)
await commit(a, 403, upload(a))
await commit(baroOnly, 403, put(baro + '/saves/' + baroOnly.uid, history, 'updatedAt'))
await commit(a, 403, put(gameRoot + '/workouts/' + a.uid, history, 'updatedAt'))
console.log('PASS Baro enrollment, verified identities, service isolation, private reads and denied lists')

await commit(verified, 403, upload(verified))
await commit(verified, 403, upload(verified, { revision: 3 }))
await commit(verified, 403, put(workouts(verified), { ...history, revision: 2 }))
for (const bad of [
  { version: 2 }, { revision: '2' }, { count: 0 }, { count: 20001 }, { count: '1' },
  { payload: '' }, { payload: [] }, { payload: '[]' }, { payload: '{}' }, { profile: {} },
]) await commit(verified, 403, upload(verified, { revision: 2, ...bad }))
for (const key of ['version', 'revision', 'count', 'payload']) {
  const missing = upload(verified, { revision: 2 })
  delete missing.update.fields[key]
  await commit(verified, 403, missing)
}
const large = JSON.stringify([{ ...exercise, note: '가'.repeat(260000) }])
const atLimit = large.replace('가', '가' + 'a'.repeat(800000 - Buffer.byteLength(large)))
assert.equal(Buffer.byteLength(atLimit), 800000)
await commit(verified, 403, upload(verified, { revision: 2, payload: atLimit.replace('가', '가a') }))
await commit(verified, 200, upload(verified, { revision: 2, payload: atLimit }))
const many = JSON.stringify(Array.from({ length: 20000 }, (_, t) => ({ t: t + 1 })))
await commit(verified, 200, upload(verified, { revision: 3, count: 20000, payload: many }))
assert.equal((await request(verified, workouts(verified), 200)).fields.revision.integerValue, '3')
await commit(verified, 200, remove(workouts(verified)))
await request(verified, workouts(verified), 404)
await request(verified, baroMember(verified), 200)
await commit(verified, 403, upload(verified, { revision: 2 }))
await commit(verified, 200, upload(verified))
await request(verified, save(verified), 200)
console.log('PASS Baro workout schema, UTF-8 limit, revision ordering, deletion and restart')

// A shared account must have joined each service it opts into. Every change
// including withdrawal has a server time and an immutable matching receipt.
const consent = user => '/analyticsConsents/' + user.uid
const receipt = (user, revision) => consent(user) + '/receipts/' + revision
const now = Date.now(), day = 86400000
const choice = { version: '20261219-pilot-v3', revision: 1, golf: 15, baro: 15, link: true,
  since: { golf: now, baro: now } }
function consentWrites(user, edits = {}) {
  const data = { ...choice, ...edits }
  if (edits.since === null) delete data.since
  else if (!edits.since) data.since = { golf: data.golf ? now : 0, baro: data.baro ? now : 0 }
  return [put(consent(user), data, 'updatedAt'), put(receipt(user, data.revision), data, 'updatedAt')]
}
const neither = await google()
for (const user of [host, unrelated, pending, neither]) {
  await request(user, consent(user), 403)
  await commit(user, 403, ...consentWrites(user, { golf: 0, baro: 0, link: false }))
}
for (const user of [a, baroOnly]) {
  await request(user, consent(user), 404)
  await commit(user, 403, ...consentWrites(user))
  await commit(user, 403, ...consentWrites(user, { link: false }))
  await commit(user, 200, ...consentWrites(user, { golf: user === a ? 15 : 0, baro: user === a ? 0 : 15, link: false }))
}
// A pre-pilot record can only come from a fixture seeded in the local emulator.
// Check the user's normal credentials for every actual migration and rejection.
const former = { version: '20261216', golf: 7, baro: 0, link: false, since: null }
await commit(b, 403, ...consentWrites(b, former))
await commit({ token: 'owner' }, 200, ...consentWrites(b, former))
const archived = (await request(b, receipt(b, 1), 200)).fields
assert.equal(archived.version.stringValue, former.version)
await commit(b, 200, ...consentWrites(b, { revision: 2, golf: 0, baro: 0, link: false }))
const declined = (await request(b, consent(b), 200)).fields
assert.equal(declined.version.stringValue, choice.version)
assert.equal(declined.golf.integerValue, '0')
assert.deepEqual((await request(b, receipt(b, 2), 200)).fields, declined)
assert.deepEqual((await request(b, receipt(b, 1), 200)).fields, archived)
await commit(b, 403, ...consentWrites(b, { ...former, revision: 3, golf: 0 }))
await request(b, receipt(b, 3), 404)
console.log('PASS pilot decline migrates the previous revision without replacing its proof or allowing a downgrade')

// A previous pseudonymous grant is not authorization to use an email ID.
// Old consent dates cannot be relabelled or used to block a fresh decision.
const priorPilot = { version: '20261216-pilot-v1', golf: 15, baro: 0, link: false, since: { golf: now - day, baro: 0 } }
await commit(c, 403, ...consentWrites(c, priorPilot))
await commit({ token: 'owner' }, 200, ...consentWrites(c, priorPilot))
const priorReceipt = (await request(c, receipt(c, 1), 200)).fields
const renewed = { revision: 2, baro: 0, link: false }
for (const since of [null, priorPilot.since, { golf: 0, baro: 0 }]) {
  await commit(c, 403, ...consentWrites(c, { ...renewed, since }))
}
await commit(c, 200, ...consentWrites(c, renewed))
assert.deepEqual((await request(c, receipt(c, 1), 200)).fields, priorReceipt)
const latest = (await request(c, consent(c), 200)).fields
assert.equal(latest.version.stringValue, choice.version)
assert.equal(latest.since.mapValue.fields.golf.integerValue, String(now))
assert.deepEqual((await request(c, receipt(c, 2), 200)).fields, latest)
await commit(c, 403, ...consentWrites(c, { ...priorPilot, revision: 3 }))
await commit(c, 200, ...consentWrites(c, { revision: 3, golf: 0, baro: 0, link: false }))
console.log('PASS email notice requires a new dated grant, preserves v1 receipts and allows withdrawal')

// A still-open v1 client can reduce an existing v1 grant until it migrates.
for (const since of [null, { golf: 0, baro: now - day }]) {
  const old = await google()
  await commit(old, 200, enroll(old))
  const grant = { version: priorPilot.version, golf: 0, baro: 15, link: false, since }
  await commit({ token: 'owner' }, 200, ...consentWrites(old, grant))
  const stop = { ...grant, revision: 2, baro: 0, since: since && { golf: 0, baro: 0 } }
  await commit(old, 403, ...consentWrites(old, { ...grant, revision: 2 }))
  await commit(old, 200, ...consentWrites(old, stop))
  await commit(old, 403, ...consentWrites(old, { ...grant, revision: 3 }))
  await commit(old, 200, ...consentWrites(old, { revision: 3, golf: 0, link: false }))
  await commit(old, 403, ...consentWrites(old, { ...stop, revision: 4 }))
}
console.log('PASS v1 can only withdraw an existing v1 grant, never replace a later decision')

// The third notice needs a new dated grant in each app. A still-open v2 tab
// can decide until it updates, but cannot replace or lend its dates to v3.
{
  const both = await google()
  await commit(both, 200, ...register(both, profile('삼판' + run, '11' + run + '6')))
  await commit(both, 200, enroll(both))
  const earlier = { golf: now - day, baro: now - 2 * day }
  const second = { version: '20261217-pilot-v2', golf: 15, baro: 15, link: true, since: earlier }
  await commit(both, 200, ...consentWrites(both, second))
  const secondReceipt = (await request(both, receipt(both, 1), 200)).fields
  for (const since of [earlier, { golf: now, baro: earlier.baro }, { golf: earlier.golf, baro: now }]) {
    await commit(both, 403, ...consentWrites(both, { revision: 2, since }))
  }
  await commit(both, 403, ...consentWrites(both, { revision: 2, baro: 0, link: false, since: { golf: earlier.golf, baro: 0 } }))
  await commit(both, 200, ...consentWrites(both, { revision: 2, baro: 0, link: false }))
  const third = (await request(both, consent(both), 200)).fields
  assert.equal(third.version.stringValue, choice.version)
  assert.equal(third.since.mapValue.fields.golf.integerValue, String(now))
  for (const stale of [
    { ...second, revision: 3, golf: 0, baro: 0, link: false, since: { golf: 0, baro: 0 } },
    { ...second, revision: 3, baro: 0, link: false, since: { golf: now, baro: 0 } },
    { ...second, revision: 3, link: false, since: { golf: now, baro: now } },
    { ...priorPilot, revision: 3, golf: 0, baro: 0, since: { golf: 0, baro: 0 } },
  ]) await commit(both, 403, ...consentWrites(both, stale))
  await commit(both, 200, ...consentWrites(both, { revision: 3, since: { golf: now, baro: now } }))
  const joined = (await request(both, consent(both), 200)).fields
  assert.equal(joined.link.booleanValue, true)
  assert.deepEqual((await request(both, receipt(both, 1), 200)).fields, secondReceipt)
  assert.deepEqual((await request(both, receipt(both, 2), 200)).fields, third)
  await commit(both, 200, ...consentWrites(both, { revision: 4, golf: 0, baro: 0, link: false }))
}
console.log('PASS third notice needs new dates in each app, v2 decides only until replaced by v3')

const [head, proof] = consentWrites(verified)
await commit(verified, 403, head)
await commit(verified, 403, proof)
await commit(verified, 403, head, consentWrites(verified, { link: false })[1])
await commit(verified, 403, head, put(receipt(verified, '01'), choice, 'updatedAt'))
await commit(verified, 403, put(consent(verified), choice), put(receipt(verified, 1), choice))
for (const bad of [
  { revision: 0 }, { revision: 2 }, { revision: '1' }, { version: 'old' }, { notes: '' },
  { email: 'unused@example.test' }, { since: { ...choice.since, email: 'unused@example.test' } },
  { golf: '15' }, { golf: 0 }, { baro: 0 }, { link: 1 }, { golf: 16 }, { baro: 31 },
]) await commit(verified, 403, ...consentWrites(verified, bad))
for (let partial = 1; partial < 15; partial++) {
  for (const app of ['golf', 'baro']) {
    await commit(verified, 403, ...consentWrites(verified, { [app]: partial, link: false }))
  }
}
for (const key of Object.keys(choice)) {
  const missing = consentWrites(verified)
  for (const item of missing) delete item.update.fields[key]
  await commit(verified, 403, ...missing)
}
await commit(verified, 200, head, proof)
const original = (await request(verified, consent(verified), 200)).fields
assert.ok(original.updatedAt.timestampValue)
assert.deepEqual((await request(verified, receipt(verified, 1), 200)).fields, original)
for (const viewer of [null, pending, a, baroOnly]) {
  await request(viewer, consent(verified), 403)
  await request(viewer, receipt(verified, 1), 403)
  await commit(viewer, 403, ...consentWrites(verified, { revision: 2 }))
}
await request(verified, '/analyticsConsents', 403)
await request(verified, consent(verified) + '/receipts', 403)
await commit(verified, 403, remove(consent(verified)))
await commit(verified, 403, remove(receipt(verified, 1)))
await commit(verified, 403, head, proof)
await commit(verified, 403, ...consentWrites(verified, { revision: 3 }))
const withdrawal = { revision: 2, golf: 0, baro: 15, link: false }
await commit(verified, 200, ...consentWrites(verified, withdrawal))
await commit(verified, 403, ...consentWrites(verified, { revision: 2 }))
const withdrawn = (await request(verified, consent(verified), 200)).fields
assert.equal(withdrawn.link.booleanValue, false)
assert.equal(withdrawn.golf.integerValue, '0')
assert.equal(withdrawn.baro.integerValue, '15')
assert.deepEqual((await request(verified, receipt(verified, 2), 200)).fields, withdrawn)
assert.deepEqual((await request(verified, receipt(verified, 1), 200)).fields, original)
await commit(verified, 200, ...consentWrites(verified, { revision: 3, golf: 0, baro: 0, link: false }))
assert.deepEqual((await request(verified, receipt(verified, 2), 200)).fields, withdrawn)
console.log('PASS shared consent membership, owner isolation, schema, atomic receipts, conflicts and withdrawal')

// Delayed uploads preserve the time of each choice. Keep an expired grant
// out of the shared identity, and reject an implicit extension by its peer.
const dates = { golf: now - 30 * day, baro: now - 2 * day }
for (const since of [
  { ...dates, golf: 0 }, { ...dates, extra: now }, { ...dates, golf: now + day },
  { ...dates, baro: now - 366 * day }, { baro: now }, { ...dates, golf: 'invalid' },
]) await commit(verified, 403, ...consentWrites(verified, { revision: 4, since }))
await commit(verified, 200, ...consentWrites(verified, { revision: 4, since: dates }))
await commit(verified, 403, ...consentWrites(verified, { revision: 5, since: { ...dates, golf: now } }))
await commit(verified, 403, ...consentWrites(verified, { revision: 5, since: null }))
await commit(verified, 200, ...consentWrites(verified, {
  revision: 5, link: false, since: { ...dates, baro: 0 }, baro: 0,
}))
await commit(verified, 200, ...consentWrites(verified, { revision: 6, since: { ...dates, baro: now } }))
await commit(verified, 403, ...consentWrites(verified, { ...withdrawal, revision: 7, since: null }))
await commit(verified, 200, ...consentWrites(verified, { ...withdrawal, revision: 7 }))
console.log('PASS independent approval clocks, delayed uploads, renewal and withdrawal without changing peer dates')
