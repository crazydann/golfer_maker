'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Inject only the member and Firestore interfaces used by the directory.
const source = fs.readFileSync(path.join(__dirname, 'assets/arena-api.js'), 'utf8')
  .replace(/^import \{[^}]+\} from '[^']+'$/gm, '').replace(/^export /gm, '')
const uid = 'mine'
const listing = 'golfers/mine'
const profile = { nickname: '버디', accepts: false }
const stats = { level: 7, distance: 224, average: 72, rounds: 3, wins: 1, ties: 1, losses: 1, form: 'WDL' }
const ghost = { seed: 23, day: 20000, daily: false, scores: Array(18).fill(4) }
const fresh = { toMillis: () => Date.now() }
const old = { toMillis: () => 123 }

async function runTransaction(db, action) {
  const reads = new Map()
  const writes = new Map()
  const result = await action({
    async get(key) {
      const value = db.get(key)
      reads.set(key, value)
      return { data: () => value, exists: () => value !== undefined }
    },
    set: (key, value) => writes.set(key, value),
    update: (key, patch) => writes.set(key, { ...db.get(key), ...patch }),
    delete: key => writes.set(key, undefined),
  })
  // Firestore reruns the callback if a document read in the transaction changed.
  for (const [key, value] of reads) if (db.get(key) !== value) return runTransaction(db, action)
  for (const [key, value] of writes) value ? db.set(key, value) : db.delete(key)
  return result
}

function fixture(overrides = {}) {
  const db = new Map([['members/mine', { ...profile, number: '12345678' }]])
  const account = { db, uid }
  const api = vm.runInNewContext(source + `
    ;({ directory, directoryPage, directoryHistory, operatorNames, list, offerListing, publishGolfer, touchDirectory,
      ensureDuelHandle, duelRoster, create, join, decline, cancel })
  `, {
    member: () => account, runTransaction, serverTimestamp: () => fresh, setTimeout, clearTimeout,
    crypto: require('node:crypto').webcrypto,
    doc: (db, root, type, id) => type + '/' + id,
    collection: (db, root, type) => type,
    onSnapshot(type, options, next) {
      assert.equal(type, 'golfers')
      const docs = db.has(listing) ? [{ id: uid, data: () => db.get(listing) }] : []
      queueMicrotask(() => next({ docs, metadata: {} }))
      return () => {}
    },
    ...overrides,
  })
  return { api, db, account }
}

test('Only an explicit grant reads nickname keys, with no account numbers, UID mappings or saved games', async () => {
  const calls = []
  let grant, changed = false
  const { api, account } = fixture({
    async getDocFromServer(key) {
      assert.equal(key, 'rosterReaders/mine')
      if (!grant) throw Error('old rules')
      return { data: () => ({ enabled: grant }) }
    },
    onSnapshot(key, options, next) {
      calls.push(key)
      if (changed) account.uid = 'another'
      queueMicrotask(() => next({ docs: [{ id: '비공개' }, { id: '골퍼' }], metadata: {} }))
      return () => {}
    },
  })
  assert.equal(await api.operatorNames(uid), null)
  grant = 'true'
  assert.equal(await api.operatorNames(uid), null)
  assert.deepEqual(calls, [])
  grant = true
  assert.deepEqual(Array.from(await api.operatorNames(uid)), ['골퍼', '비공개'])
  assert.deepEqual(calls, ['takenNames'])
  changed = true
  await assert.rejects(api.operatorNames(uid), /identity/)
})

test('Pages use the server document as a cursor on ties and fetch a missing owner only once', async () => {
  const docs = ['third', 'second', 'first'].map(id => ({
    id, data: () => ({ ...profile, ...stats, updatedAt: old }),
  }))
  const reads = []
  const { api } = fixture({
    orderBy: (field, direction) => [field, direction],
    limit: n => n,
    startAfter: doc => doc,
    query: (collection, sort, count, after) => ({ collection, sort, count, after }),
    onSnapshot({ collection, sort, count, after }, options, next) {
      assert.equal(collection, 'golfers')
      assert.deepEqual(sort, ['updatedAt', 'desc'])
      assert.equal(count, 2)
      if (after) assert.equal(after, docs[1])
      next({ metadata: { fromCache: true } })
      const start = docs.indexOf(after) + 1
      queueMicrotask(() => next({ docs: docs.slice(start, start + count), metadata: {} }))
      return () => {}
    },
    async getDocFromServer(key) {
      reads.push(key)
      return { data: () => ({ ...profile, distance: 0, updatedAt: old, ghost: null }) }
    },
  })
  const first = await api.directoryPage(uid, null, 2)
  assert.deepEqual(Array.from(first.profiles, p => p.uid), ['third', 'second', uid])
  assert.equal(first.profiles.at(-1).basic, true)
  assert.equal(first.cursor, docs[1])
  const next = await api.directoryPage(uid, first.cursor, 2)
  assert.deepEqual(Array.from(next.profiles, p => p.uid), ['first'])
  assert.equal(next.cursor, null)
  assert.deepEqual(reads, [listing])
})

test('Past participants come from my joined rounds, tournament rosters and live offers without reading cards', async () => {
  const day = 86400000, now = Date.UTC(2026, 11, 27, 15) // Monday, midnight KST
  const game = (id, players, age, values = {}) => ({
    id, data: () => ({
      host: players[0], players, done: players, names: Object.fromEntries(players.map(p => [p, p + '님'])),
      status: 'playing', week: 0, to: '', createdAt: { toMillis: () => now - age }, ...values,
    }),
  })
  const seats = [
    game('before', [uid, 'a'], 4 * day),
    game('latest', ['a', uid], 3 * day, { to: uid }),
    game('joined', [uid, 'b'], day, { done: [] }),
    game('pending', [uid], 5000, { to: 'target', status: 'invited', names: { mine: '나', target: '초대' } }),
    game('rejected', [uid], 5000, { to: 'absent', status: 'declined', names: { mine: '나', absent: '거절' } }),
    game('cancelled', ['never', uid], 1000, { status: 'cancelled' }),
    game('unrelated', ['private', 'unknown'], day),
    game('w20808', [uid, 'c'], 7 * day, { week: 20808 }),
  ]
  const offers = [
    game('old', ['expired'], 2 * day, { status: 'open' }),
    game('public', ['b'], 1000, { status: 'open' }),
    game('closed', ['closed'], 500, { status: 'cancelled' }),
    game('self', [uid], 1000, { status: 'open' }),
  ]
  const tournaments = new Map([
    ['arena/w20815', game('w20815', ['a', 'd'], 0, { week: 20815 })],
    ['arena/w20801', game('w20801', ['e'], 14 * day, { week: 20801 })],
  ])
  const calls = []
  const { api } = fixture({
    Date: class extends Date { static now() { return now } },
    where: (field, op, value) => [field, op, value],
    query: (collection, constraint) => [collection, ...constraint],
    onSnapshot([collection, field, op, value], options, next) {
      calls.push([collection, field, op, field === 'listedAt' ? value.getTime() : value])
      const docs = field === 'players' ? seats : offers
      queueMicrotask(() => next({ docs, metadata: {} }))
      return () => {}
    },
    getDocFromServer: async key => {
      calls.push(key)
      return tournaments.get(key) || { data: () => undefined }
    },
    runTransaction: () => assert.fail('Browsing must not perform a database write'),
  })
  assert.deepEqual(structuredClone(await api.directoryHistory(uid, 20808)), [
    { uid: 'd', nickname: 'd님', origin: 'weekly', updatedAt: now, room: 'w20815' },
    { uid: 'b', nickname: 'b님', origin: 'open', updatedAt: now - 1000, room: 'public' },
    { uid: 'a', nickname: 'a님', origin: 'round', updatedAt: now - 3 * day, room: 'latest' },
    { uid: 'c', nickname: 'c님', origin: 'weekly', updatedAt: now - 7 * day, room: 'w20808' },
    { uid: 'e', nickname: 'e님', origin: 'weekly', updatedAt: now - 14 * day, room: 'w20801' },
  ])
  assert.deepEqual(calls, [
    ['arena', 'players', 'array-contains', uid],
    ['arena', 'listedAt', '>=', now - 2 * day],
    'arena/w20815', 'arena/w20801',
  ])
})

test('History uses the existing lobby clock, tolerates empty weeks and discards a late response after sign-out', async () => {
  const now = Date.UTC(2026, 11, 18)
  const reads = []
  let switchAccount = false
  const { api, db, account } = fixture({
    Date: class extends Date { static now() { return now - 15 * 86400000 } },
    serverTimestamp: () => ({ toMillis: () => now }),
    where: (field, op, value) => ({ field, value }),
    query: (collection, condition) => condition,
    onSnapshot({ field, value }, options, next) {
      if (field === 'listedAt') assert.equal(value.getTime(), now - 2 * 86400000)
      queueMicrotask(() => next({ docs: [], metadata: {} }))
      return () => {}
    },
    getDocFromServer: async key => {
      reads.push(key)
      if (switchAccount) account.uid = 'other'
      return { data: () => db.get(key) }
    },
  })
  await api.list(uid, 20787)
  reads.length = 0
  assert.equal((await api.directoryHistory(uid, 20787)).length, 0)
  assert.deepEqual(reads, ['arena/w20801'])
  switchAccount = true
  await assert.rejects(api.directoryHistory(uid, 20787), /identity/)
})

test('Cold launch reads unsettled cards including old weekly holds, and loads other history on demand', async () => {
  const reads = []
  const both = [uid, 'friend']
  const docs = ['past', 'playing', 'held', 'weekly'].map(id => ({
    id, data: () => ({ createdAt: fresh, week: id === 'weekly' ? 1 : 0,
      players: both, done: id === 'playing' ? [] : both }),
  }))
  const { api, db } = fixture({
    doc: (parent, root, type, id) => ({ path: root === 'cards' ? parent.path + '/' + type : type + '/' + id }),
    where: field => field,
    query: (collection, field) => field,
    onSnapshot(field, options, next) {
      queueMicrotask(() => next({ docs: field === 'players' ? docs : [], metadata: {} }))
      return () => {}
    },
    async getDocFromServer(ref) {
      if (ref.path.startsWith('arenaClock/')) return { data: () => db.get(ref) }
      if (ref.path.split('/').length === 2) return { data: () => null }
      reads.push(ref.path)
      return { data: () => ({ card: 'round' }) }
    },
  })
  const pending = await api.list(uid, 1, ['held', 'weekly'])
  assert.deepEqual(Array.from(pending.mine, r => r.id).sort(), ['held', 'playing'])
  assert.equal(pending.weeks[0].cards.mine, 'round')
  assert.deepEqual(reads.sort(), ['arena/held/friend','arena/held/mine','arena/weekly/friend','arena/weekly/mine'])
  const all = await api.list(uid, 1)
  assert.equal(all.mine.find(r => r.id === 'past').cards.friend, 'round')
  assert.equal(reads.length, 6)
})

test('An offer publishes once, strips all placeholders on read, and never refreshes basic activity', async () => {
  const { api, db } = fixture()
  assert.equal(await api.touchDirectory(uid), false)
  assert.equal(await api.offerListing(uid), true)
  assert.deepEqual({ ...db.get(listing) }, { ...profile, updatedAt: fresh, ghost: null,
    level: 1, distance: 0, average: 0, rounds: 0, wins: 0, ties: 0, losses: 0, form: '' })
  db.get(listing).updatedAt = old
  assert.equal(await api.touchDirectory(uid), true)
  assert.equal(await api.offerListing(uid), false)
  assert.deepEqual(structuredClone(await api.directory(uid)), [{ ...profile, uid, updatedAt: 123, basic: true, ghost: null }])
})

test('A concurrent detailed publication wins over the offer and retains its shared round', async () => {
  const { api, db } = fixture()
  const pending = api.offerListing(uid)
  db.set(listing, { ...profile, ...stats, ghost, updatedAt: old })
  assert.equal(await pending, false)
  assert.deepEqual(structuredClone(await api.directory(uid)), [{ ...profile, uid, ...stats, updatedAt: 123, ghost }])
  assert.equal(await api.touchDirectory(uid), true)
  assert.equal(db.get(listing).updatedAt, fresh)
})

test('Downgrading erases detailed fields, sharing a round is independent, and hiding stays hidden', async () => {
  const { api, db } = fixture()
  await api.publishGolfer(uid, { ...stats, ghost })
  assert.equal(db.get(listing).distance, stats.distance)
  await api.publishGolfer(uid, { ...stats, basic: true, ghost: { ...ghost, private: true } }, { ...stats, ghost })
  db.get(listing).updatedAt = old
  assert.deepEqual(structuredClone(await api.directory(uid)), [{ ...profile, uid, updatedAt: 123, basic: true, ghost }])
  assert.equal(db.get(listing).wins, 0)
  await api.publishGolfer(uid, { basic: true }, { basic: true, ghost })
  assert.equal(db.get(listing).ghost, null)
  await api.publishGolfer(uid, null, { basic: true })
  assert.equal(await api.touchDirectory(uid), false)
  assert.equal(db.has(listing), false)
})

test('An older editor cannot reverse changes to visibility, stats or the shared round', async () => {
  for (const updated of [null, { basic: true, ghost }, stats]) {
    const { api, db } = fixture()
    await api.publishGolfer(uid, { ...stats, ghost })
    const [before] = await api.directory(uid)
    await api.publishGolfer(uid, updated, before)
    const saved = db.get(listing)
    await assert.rejects(api.publishGolfer(uid, updated === stats ? { basic: true, ghost } : stats, before),
      /listing-changed/)
    assert.equal(db.get(listing), saved)
  }
})

test('A transaction retry after a concurrent hide cannot recreate the card, but activity is harmless', async () => {
  const { api, db } = fixture()
  await api.publishGolfer(uid, stats)
  db.get(listing).updatedAt = old
  const [before] = await api.directory(uid)
  await api.touchDirectory(uid)
  await api.publishGolfer(uid, { ...stats, ghost }, before)
  const [editing] = await api.directory(uid)
  const pending = api.publishGolfer(uid, stats, editing)
  db.delete(listing)
  await assert.rejects(pending, /listing-changed/)
  assert.equal(db.has(listing), false)
  await api.offerListing(uid)
  await assert.rejects(api.publishGolfer(uid, stats, null), /listing-changed/)
  assert.equal(db.get(listing).distance, 0)
})

test('Account changes during an offer reject the write and cannot look like a missing listing', async () => {
  const { api, db, account } = fixture()
  const offer = api.offerListing(uid)
  const status = api.touchDirectory(uid)
  account.uid = 'other'
  await assert.rejects(offer, /identity/)
  await assert.rejects(status, /identity/)
  assert.equal(db.has(listing), false)
})

// Reuse the same store for both clients, with independent Firebase identities.
// Permissions and access counts are additionally tested by the emulator.
function challengeFixture(legacy = false) {
  const denied = Object.assign(Error('denied'), { code:'permission-denied' })
  const reads = []
  const doc = (db, root, type, id) => type + '/' + id
  const get = async key => {
    reads.push(key)
    if (legacy && key.startsWith('duel')) throw denied
    const value = db.get(key)
    return { data: () => value, exists: () => value !== undefined }
  }
  const store = {
    doc, getDocFromServer:get, serverTimestamp:() => fresh,
    runTransaction: (db, action) => runTransaction(db, tx => action({
      ...tx, async get(key) { await get(key); return tx.get(key) },
    })),
    where: (field, op, value) => ({field, op, value}),
    query: (type, filter) => ({type, ...filter}),
    onSnapshot(query, options, next, fail) {
      const { type, field, op, value } = typeof query === 'string' ? {type:query} : query
      if (legacy && type === 'duelHandles') {
        queueMicrotask(() => fail(denied))
        return () => {}
      }
      const docs = []
      for (const [path, data] of db) {
        if (!path.startsWith(type + '/')) continue
        if (field && !(op === '==' && data[field] === value ||
            op === 'array-contains' && data[field].includes(value))) continue
        docs.push({ id:path.split('/')[1], data:() => data })
      }
      queueMicrotask(() => next({ docs, metadata: {} }))
      return () => {}
    },
  }
  const {api, db, account} = fixture(store)
  const player = nickname => ({ nickname, key:nickname, changes:0, accepts:true, number:'12345678' })
  db.set('members/mine', player('비공개회원'))
  db.set('members/host', player('초대자'))
  const members = fs.readFileSync(path.join(__dirname, 'assets/members-api.js'), 'utf8')
    .replace(/^import \{[^}]+\} from '[^']+'$/gm, '').replace(/^export /gm, '')
  const setInvites = vm.runInNewContext(members + "\naccount = 'mine'; setInvites", {
    ...store, service:() => ({ db, auth:{currentUser:{uid:account.uid, emailVerified:true}} }),
  })
  return {api, db, account, reads, setInvites}
}

test('A private golfer gets one persistent handle across retries, invite switches and public card changes', async () => {
  const {api, db, account, setInvites} = challengeFixture()
  const [p, again] = await Promise.all([api.ensureDuelHandle(uid), api.ensureDuelHandle(uid)])
  const key = p.uid.slice(1)
  assert.match(key, /^[a-f0-9]{32}$/)
  assert.deepEqual(p, again)
  assert.equal([...db.keys()].filter(k => k.startsWith('duel')).length, 3)
  assert.equal(db.get('duelOwners/' + key).uid, uid)
  assert.deepEqual({...db.get('duelHandles/' + key)}, {nickname:'버디' + key.slice(-6), accepts:true})
  const self = await api.duelRoster(uid)
  assert.deepEqual(self.self, p)
  assert.equal(self.profiles.length, 0)
  await setInvites(false)
  assert.deepEqual({...db.get('duelHandles/' + key)}, {nickname:p.nickname, accepts:false})
  await api.offerListing(uid)
  assert.equal(db.has('duelHandles/' + key), false)
  assert.equal(await api.ensureDuelHandle(uid), null)
  assert.equal(db.get(listing).nickname, '비공개회원')
  await setInvites(true)
  assert.equal(db.get(listing).accepts, true)
  assert.deepEqual(await api.publishGolfer(uid, null, {basic:true}), p)
  assert.equal(db.has(listing), false)
  account.uid = 'host'
  const list = await api.duelRoster('host', false)
  assert.equal(list.self, null)
  assert.deepEqual(list.profiles[0], p)
  assert.doesNotMatch(JSON.stringify(list), /mine|12345678|비공개회원/)
})

test('Eligibility hides blocked and accepted players in bounded batches, propagates transport failures and account changes', async () => {
  let action, active = 0, peak = 0, calls = 0
  const docs = Array.from({length:18}, (_, i) => {
    const id = String(i).padStart(32, '0')
    return {id, data:() => ({nickname:'버디' + id.slice(-6), accepts:true})}
  })
  const {api, account} = fixture({
    onSnapshot(type, opts, next) {
      assert.equal(type, 'duelHandles')
      queueMicrotask(() => next({docs, metadata:{}}))
      return () => {}
    },
    async getDocFromServer(path) {
      if (path === 'duelKeys/mine') return {data:() => null}
      assert.match(path, /^duelEligibility\//)
      calls++
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      if (action === 'switch') account.uid = 'host'
      if (action === 'error') throw Error('offline')
      if (path.endsWith('00')) throw Object.assign(Error('denied'), {code:'permission-denied'})
      return { exists: () => false }
    },
  })
  assert.equal((await api.duelRoster(uid, false)).profiles.length, 18)
  assert.equal(calls, 0)
  const list = await api.duelRoster(uid)
  assert.equal(list.profiles.length, 17)
  assert.equal(list.profiles[0].uid, '@' + docs[1].id)
  assert.equal(peak, 8)
  action = 'error'
  await assert.rejects(api.duelRoster(uid), /offline/)
  action = 'switch'
  await assert.rejects(api.duelRoster(uid), /identity/)
})

test('An offline alias invitation needs no private recipient reads and reveals the member only after acceptance', async () => {
  const {api, db, account, reads} = challengeFixture()
  const p = await api.ensureDuelHandle(uid)
  const id = 'a'.repeat(32)
  account.uid = 'host'
  reads.length = 0
  await api.create('host', id, p.uid, p.nickname)
  await api.create('host', id, p.uid, p.nickname)
  assert.equal(db.get('arenaInvites/host~' + p.uid).room, id)
  const [sent] = (await api.list('host', 1)).mine
  assert.equal(sent.to, p.uid)
  assert.doesNotMatch(JSON.stringify(sent), /mine|비공개회원/)
  assert.doesNotMatch(reads.join(' '), /duelOwners|mine|relations|members\/@/)
  account.uid = 'other'
  await assert.rejects(api.decline('other', id), /unavailable/)
  await assert.rejects(api.join('other', id), /unavailable/)
  account.uid = uid
  await api.offerListing(uid)
  const [received] = (await api.list(uid, 1)).mine
  assert.equal(received.aliasInvite, true)
  assert.equal(received.to, uid)
  assert.equal(received.names.mine, p.nickname)
  assert.equal(db.get('arena/' + id).to, p.uid)
  await api.join(uid, id)
  await api.join(uid, id)
  const joined = (await api.list(uid, 1)).mine
  assert.equal(joined.length, 1)
  assert.equal(joined[0].to, uid)
  assert.deepEqual({...joined[0].names}, {host:'초대자',mine:'비공개회원'})
  assert.deepEqual([...joined[0].players], ['host', uid])
  assert.equal(joined[0].aliasInvite, undefined)
})

test('Invitation checks the selected nickname, current visibility, receiver switch and cooldown after decline', async () => {
  const {api, db, account, setInvites} = challengeFixture()
  const p = await api.ensureDuelHandle(uid)
  const id = 'b'.repeat(32)
  await setInvites(false)
  account.uid = 'host'
  await assert.rejects(api.create('host', id, p.uid), /unavailable/)
  account.uid = uid
  await setInvites(true)
  await api.offerListing(uid)
  account.uid = 'host'
  await assert.rejects(api.create('host', id, p.uid), /unavailable/)
  await assert.rejects(api.create('host', id, uid, '변경전'), /unavailable/)
  assert.equal(db.has('arena/' + id), false)
  account.uid = uid
  await api.publishGolfer(uid, null, {basic:true})
  account.uid = 'host'
  await api.create('host', id, p.uid)
  account.uid = uid
  await api.decline(uid, id)
  assert.equal(db.get('arena/' + id).to, p.uid)
  account.uid = 'host'
  await assert.rejects(api.create('host', 'c'.repeat(32), p.uid), /cooldown/)
})

test('Older rules preserve inbox, member updates and existing publications without fabricating an empty roster', async () => {
  const {api, db, setInvites} = challengeFixture(true)
  await assert.rejects(api.duelRoster(uid), {code:'permission-denied'})
  await assert.rejects(api.ensureDuelHandle(uid), {code:'permission-denied'})
  await setInvites(false)
  await api.offerListing(uid)
  assert.equal(db.get(listing).accepts, false)
  await api.publishGolfer(uid, null, {basic:true})
  assert.equal(db.has(listing), false)
  assert.equal(db.has('duelKeys/mine'), false)
  assert.equal((await api.list(uid, 1)).mine.length, 0)
})
