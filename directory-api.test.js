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

function fixture() {
  const db = new Map([['members/mine', { ...profile, number: '12345678' }]])
  const account = { db, uid }
  const api = vm.runInNewContext(source + '\n;({ directory, offerListing, publishGolfer, touchDirectory })', {
    member: () => account, runTransaction, serverTimestamp: () => fresh, setTimeout, clearTimeout,
    doc: (db, root, type, id) => type + '/' + id,
    collection: (db, root, type) => type,
    onSnapshot(type, options, next) {
      assert.equal(type, 'golfers')
      const docs = db.has(listing) ? [{ id: uid, data: () => db.get(listing) }] : []
      queueMicrotask(() => next({ docs, metadata: {} }))
      return () => {}
    },
  })
  return { api, db, account }
}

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
  await api.publishGolfer(uid, { ...stats, basic: true, ghost: { ...ghost, private: true } })
  db.get(listing).updatedAt = old
  assert.deepEqual(structuredClone(await api.directory(uid)), [{ ...profile, uid, updatedAt: 123, basic: true, ghost }])
  assert.equal(db.get(listing).wins, 0)
  await api.publishGolfer(uid, { basic: true })
  assert.equal(db.get(listing).ghost, null)
  await api.publishGolfer(uid, null)
  assert.equal(await api.touchDirectory(uid), false)
  assert.equal(db.has(listing), false)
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
