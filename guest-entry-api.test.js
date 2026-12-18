'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

// Only in-memory fakes are available in this context. No Firebase account,
// guest device ID or real network can be used by these tests.
const source = fs.readFileSync(require.resolve('./assets/guest-entry-api.js'), 'utf8')
  .replace(/^import .* from .*$/m, '').replace('export async', 'async')
  .replace("import('./firebase-sdk.js')", 'loadSDK()')
const first = 'a'.repeat(32), second = 'b'.repeat(32)
const root = 'services/golfer-maker/'
const keyOf = key => root + 'guestEntries/' + key
const timestamp = 'server time'
const valid = () => true

function fixture({ emulator = true, hostname = 'localhost', pathname = '/golfer_maker/',
                   projectId = 'demo-golfer-maker', db = new Map(), hook = () => {} } = {}) {
  const firebaseConfig = { projectId, apiKey: 'fake' }
  const auth = { currentUser: null, async authStateReady() { hook('ready', auth) } }
  const events = [], gets = []
  let signins = 0
  const sdk = {
    initializeApp(config, name) {
      assert.equal(config, firebaseConfig)
      assert.equal(name, 'golfer-guest-entry')
      events.push('app')
      return name
    },
    initializeAuth(name, options) {
      assert.equal(name, 'golfer-guest-entry')
      assert.deepEqual(Object.keys(options), [])
      return auth
    },
    getFirestore(name) { assert.equal(name, 'golfer-guest-entry'); return db },
    connectAuthEmulator(a, url) {
      assert.equal(a, auth)
      assert.equal(url, 'http://127.0.0.1:9099')
      events.push('auth-emulator')
    },
    connectFirestoreEmulator(d, host, port) {
      assert.equal(d, db)
      assert.deepEqual([host, port], ['127.0.0.1', 8080])
      events.push('db-emulator')
    },
    async signInAnonymously(a) {
      assert.equal(a, auth)
      assert.equal(a.currentUser, null)
      events.push('login')
      const user = a.currentUser = { uid: 'anon' + ++signins, isAnonymous: true }
      hook('login', auth)
      return { user }
    },
    async signOut(a) { assert.equal(a, auth); a.currentUser = null; events.push('logout') },
    doc(d, ...path) { assert.equal(d, db); return path.join('/') },
    serverTimestamp: () => timestamp,
    async runTransaction(d, operation) {
      assert.equal(d, db)
      const writes = new Map()
      const tx = {
        async get(path) {
          gets.push(path)
          hook('get', auth)
          return { exists: () => db.has(path) }
        },
        set(path, fields) {
          assert.ok(!db.has(path))
          writes.set(path, structuredClone(fields))
        },
      }
      await operation(tx)
      if (hook('beforeCommit', auth) === 'retry') {
        writes.clear()
        await operation(tx)
      }
      assert.ok(writes.size === 0 || writes.size === 2)
      for (const [key, fields] of writes) db.set(key, fields)
      hook('committed', auth)
    },
  }
  const record = vm.runInNewContext(source + '\nrecordVisit', {
    firebaseConfig, emulator, location: { hostname, origin: 'https://' + hostname, pathname },
    loadSDK: async () => { events.push('sdk'); hook('sdk', auth); return sdk },
  })
  return { record, events, gets, auth, db }
}

test('Guest visits require a valid key, current participation and the correct origin and project before loading Firebase', async () => {
  const f = fixture()
  for (const key of [null, [first], first.toUpperCase(), first.slice(1), first + '0', first.replace('a', '/')])
    await assert.rejects(f.record(key, valid), /key/)
  await assert.rejects(f.record(first, () => false), /cancelled/)
  await assert.rejects(f.record(first, async () => true), /cancelled/)
  assert.deepEqual(f.events, [])
  for (const config of [
    { hostname: 'crazydann.github.io' }, { projectId: 'golfer-maker-mvp' },
    { emulator: false, projectId: 'golfer-maker-mvp' },
    { emulator: false, hostname: 'crazydann.github.io' },
    { emulator: false, hostname: 'crazydann.github.io', projectId: 'golfer-maker-mvp', pathname: '/baro-align/' },
  ]) {
    const invalid = fixture(config)
    await assert.rejects(invalid.record(first, valid), /site|local-only/)
    assert.deepEqual(invalid.events, [])
  }
})

test('Anonymous entry and private receipt are atomic, duplicate attempts share an in-memory identity and new participation is separate', async () => {
  const f = fixture()
  assert.deepEqual(await Promise.all([f.record(first, valid), f.record(first, valid)]), [true, true])
  assert.deepEqual(f.events, ['sdk', 'app', 'auth-emulator', 'db-emulator', 'login', 'sdk'])
  assert.deepEqual(f.db, new Map([
    [root + 'guestReceipts/anon1', { key: first, createdAt: timestamp }],
    [keyOf(first), { createdAt: timestamp }],
  ]))
  assert.deepEqual(f.gets, [keyOf(first), keyOf(first)])
  assert.ok(await f.record(second, valid))
  assert.deepEqual(f.events.slice(-2), ['logout', 'login'])
  assert.deepEqual(f.db.get(root + 'guestReceipts/anon2'), { key: second, createdAt: timestamp })
  assert.equal(f.db.size, 4)
})

test('A lost acknowledgement can be retried on a fresh page without creating a second pair', async () => {
  const f = fixture({ hook(stage) { if (stage === 'committed') throw Error('lost') } })
  await assert.rejects(f.record(first, valid), /lost/)
  const fresh = fixture({ db: f.db })
  assert.ok(await fresh.record(first, valid))
  assert.equal(fresh.db.size, 2)
  assert.deepEqual(fresh.gets, [keyOf(first)])
})

test('Transient failures retain the guest session without publishing a partial visit', async () => {
  let fail = true
  const f = fixture({ hook(stage) { if (stage === 'beforeCommit' && fail) throw Error('network') } })
  await assert.rejects(f.record(first, valid), /network/)
  assert.equal(f.db.size, 0)
  fail = false
  assert.ok(await f.record(first, valid))
  assert.equal(f.events.filter(event => event === 'login').length, 1)
})

test('Revocation, changes in account, and automatic transaction retries cannot submit stale visits', async () => {
  for (const target of ['sdk', 'ready', 'login', 'get', 'beforeCommit', 'committed']) {
    let active = true
    const f = fixture({ hook(stage) {
      if (stage === target) { active = false; return 'retry' }
    } })
    await assert.rejects(f.record(first, () => active), /cancelled/)
    assert.equal(f.db.size, target === 'committed' ? 2 : 0)
    if (target === 'sdk' || target === 'ready') assert.ok(!f.events.includes('login'))
  }
  for (const target of ['ready', 'login', 'get']) {
    const f = fixture({ hook(stage, auth) {
      if (stage === target) auth.currentUser = { uid: 'other', isAnonymous: true }
    } })
    await assert.rejects(f.record(first, valid), /identity/)
    assert.equal(f.db.size, 0)
  }
  const f = fixture()
  await f.record(first, valid)
  f.auth.currentUser.isAnonymous = false
  await assert.rejects(f.record(second, valid), /identity/)
  assert.ok(!f.events.includes('logout'))
  assert.equal(f.db.size, 2)
})
