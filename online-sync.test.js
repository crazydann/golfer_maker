'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const game = require('./engine.js')
const book = require('./assets/online-book.js')
const cloud = require('./assets/cloud-season.js')

// Use in-memory storage and, for online entry only, a local Firebase stand-in.
const source = fs.readFileSync(path.join(__dirname, 'assets/online-sync.js'), 'utf8') +
  '\n;globalThis.OnlineSync = OnlineSync'
const guestKey = 'golfer-maker-online-1'
const now = Date.parse('2026-12-18T10:00:00+09:00')
const state = game.create({ name: '김골프', age: 53, gender: 'female', personality: 2, look: 1 })
const token = n => n.toString(16).padStart(32, '0')
const entry = (uid, n) => book.begin([], state, token(n), uid, 5, now)
const finish = e => [0, 1, 2].reduce((prev, i) => book.play(prev, i, i % 2, i === 1), e)
const sent = e => ({ ...e, players: { ...e.players, [e.uid]: book.project(e.me) } })

function browser(saved, api) {
  const store = new Map(Object.entries(saved).map(([k, v]) => [k, JSON.stringify(v)]))
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  }
  // The browser has one realm. Parse saves into the realm OnlineBook checks.
  const events = []
  const context = vm.createContext({
    OnlineBook: book, CloudSeason: cloud, localStorage, crypto: globalThis.crypto, JSON,
    location: { protocol: api ? 'https:' : 'file:' }, navigator: { onLine: true },
    transport: Promise.resolve({ connect: () => api }),
    usage: { record: (...args) => events.push(args) }, sameAudience: () => () => api.current,
    document: { hidden: false, addEventListener() {} }, window: { addEventListener() {} },
    MemberView: { changed() {} },
  })
  vm.runInContext(source.replace("import('./firebase-config.js')", 'Promise.resolve({emulator:true})')
    .replace("import('./firebase-transport.js')", 'transport'), context)
  const read = k => store.has(k) ? JSON.parse(store.get(k)) : null
  return { sync: context.OnlineSync, read, localStorage, events }
}
const tokens = data => (Array.isArray(data) ? data : data.rooms).map(e => e.token)

test('server seat confirmation and final local save have distinct outcomes for create and join', async () => {
  for (const invite of [null, { token: token(1), course: 5 }]) {
    const success = invite ? 'match_joined' : 'match_created'
    for (const stage of ['draft', 'rejected', 'save', 'switched', 'ok']) {
      const doc = { version: 1, course: 5, host: 'host', players: entry('host', 1).players }
      function respond() {
        if (stage === 'rejected') throw Error('refused')
        if (stage === 'switched') api.current = false
      }
      const api = {
        uid: 'guest', current: true,
        transact(id, create) { create(null); respond() },
        join(id, append) { doc.players.guest = append({ count: 1, course: 5 }); respond() },
        read: async () => doc,
      }
      const { sync, events, localStorage, read } = browser({}, api)
      const write = localStorage.setItem
      localStorage.setItem = (key, value) => {
        const final = Array.isArray(JSON.parse(value))
        if (stage === 'draft' || (final && ['save', 'switched'].includes(stage))) throw Error('storage')
        write(key, value)
      }
      const pending = sync.enter(state, invite)
      if (stage === 'ok') {
        assert.equal((await pending).me.id, invite ? 2 : 1)
        assert.deepEqual(events, [[success]])
      } else {
        await assert.rejects(pending, stage === 'rejected' ? /refused/ : /storage/)
        if (stage === 'save' || stage === 'switched') {
          assert.equal(read(guestKey).joining.uid, 'guest')
          assert.deepEqual(events, stage === 'switched' ? [] : [[success], ['match_save_failed']])
        } else assert.deepEqual(events, [['match_entry_failed']])
      }
    }
  }
})

test('unfinished or unsent matches count as seats only for the user who holds them', () => {
  const finished = sent(finish(entry('guest', 3)))
  const { sync } = browser({ [guestKey]: [entry('guest', 1), finish(entry('guest', 2)), finished, entry('old', 4)] })
  assert.equal(book.pending(finished) || book.dirty(finished), false)
  assert.equal(sync.seats('guest'), 2)
  assert.equal(sync.seats('old'), 1)
  assert.equal(sync.seats('member'), 0)
  assert.equal(sync.seats(null), 0)

  const draft = entry('guest', 5)
  const joining = browser({ [guestKey]: { rooms: [finished], joining: draft } }).sync
  assert.equal(joining.seats('guest'), 1)
})

test('linking an account moves its own seats and leaves an earlier guest behind', () => {
  const mine = [entry('guest', 1), sent(finish(entry('guest', 2)))]
  const { sync, read } = browser({ [guestKey]: [mine[0], entry('old', 3), mine[1]] })
  sync.useAccount('guest')
  assert.deepEqual(tokens(read(guestKey + '-guest')), [token(1), token(2)])
  assert.deepEqual(tokens(read(guestKey)), [token(3)])
  assert.deepEqual(sync.rooms().map(e => e.token), [token(1), token(2)])
  assert.equal(sync.seats('guest'), 1)
})

test('a seat being reserved moves only with the user who reserves it', () => {
  const own = browser({ [guestKey]: { rooms: [entry('old', 3)], joining: entry('guest', 1) } })
  own.sync.useAccount('guest')
  assert.deepEqual(own.read(guestKey + '-guest'), { rooms: [], joining: entry('guest', 1) })
  assert.deepEqual(tokens(own.read(guestKey)), [token(3)])
  assert.equal(own.read(guestKey).joining, undefined)

  const other = browser({ [guestKey]: { rooms: [entry('guest', 1)], joining: entry('old', 3) } })
  other.sync.useAccount('guest')
  assert.deepEqual(tokens(other.read(guestKey + '-guest')), [token(1)])
  assert.deepEqual(other.read(guestKey), { rooms: [], joining: entry('old', 3) })
})

test('a guest book with only the linked seats is cleared, and an account book is never replaced', () => {
  const only = browser({ [guestKey]: [entry('guest', 1)] })
  only.sync.useAccount('guest')
  assert.equal(only.read(guestKey), null)
  assert.deepEqual(tokens(only.read(guestKey + '-guest')), [token(1)])

  const kept = browser({ [guestKey]: [entry('guest', 1)], [guestKey + '-guest']: [entry('guest', 2)] })
  kept.sync.useAccount('guest')
  assert.deepEqual(tokens(kept.read(guestKey)), [token(1)])
  assert.deepEqual(tokens(kept.read(guestKey + '-guest')), [token(2)])

  const none = browser({ [guestKey]: [entry('old', 3)] })
  none.sync.useAccount('guest')
  assert.deepEqual(tokens(none.read(guestKey)), [token(3)])
  assert.equal(none.read(guestKey + '-guest'), null)
})

test('a damaged guest book stays where it is', () => {
  const broken = browser({ [guestKey]: [{ token: token(1), uid: 'guest' }] })
  assert.equal(broken.sync.seats('guest'), 0)
  broken.sync.useAccount('guest')
  assert.deepEqual(broken.read(guestKey), [{ token: token(1), uid: 'guest' }])
  assert.equal(broken.read(guestKey + '-guest'), null)
})

test('a malformed guest slot stays blocked through logout without blocking unrelated member restores', () => {
  const pending = entry('pending', 1), own = entry('member', 2)
  const member = guestKey + '-member'
  for (const raw of ['{', JSON.stringify([pending, {}]),
    JSON.stringify({ rooms: [pending], joining: {} }), JSON.stringify({ rooms: [pending], joining: false })]) {
    const { sync, localStorage } = browser({ [guestKey]: [pending], [member]: [own] })
    assert.equal(sync.seats('pending'), 1)
    localStorage.setItem(guestKey, raw)
    sync.migrateSeats('pending')
    sync.useAccount(null)
    assert.equal(sync.rooms().length, 0)
    assert.equal(sync.seats('pending'), 0)
    assert.throws(() => sync.remove(pending.token), /storage/)
    assert.equal(localStorage.getItem(sync.memberKey('pending')), null)
    sync.migrateSeats('member')
    sync.useAccount('member')
    sync.migrateSeats('member')
    assert.deepEqual(sync.checkedRooms('member'), [own])
    sync.useAccount(null)
    assert.equal(sync.rooms().length, 0)
    assert.equal(localStorage.getItem(guestKey), raw)
  }
})

test('migration does not suppress storage access errors or a damaged destination', () => {
  const mine = entry('ash', 1)
  const { sync, localStorage, read } = browser({ [guestKey]: [mine], [guestKey + '-ash']: [{}] })
  assert.throws(() => sync.migrateSeats('ash'), /storage/)
  assert.deepEqual(read(guestKey), [mine])
  localStorage.getItem = () => { throw Error('denied') }
  assert.throws(() => sync.migrateSeats('ash'), /denied/)
})

test('a failed guest move can resume after either write without losing a seat or draft', () => {
  const mine = entry('ash', 1), old = entry('oak', 2), draft = entry('ash', 3)
  const member = guestKey + '-ash'
  for (const failedKey of [member, guestKey]) {
    const { sync, read, localStorage } = browser({ [guestKey]: { rooms: [mine, old], joining: draft } })
    const write = localStorage.setItem
    localStorage.setItem = (key, value) => {
      if (key === failedKey) throw Error('storage')
      write(key, value)
    }
    assert.throws(() => sync.migrateSeats('ash'), /storage/)
    assert.deepEqual(read(guestKey), { rooms: [mine, old], joining: draft })
    assert.equal(sync.owner(), null)
    localStorage.setItem = write
    sync.migrateSeats('ash')
    sync.migrateSeats('ash')
    assert.deepEqual(read(member), { rooms: [mine], joining: draft })
    assert.deepEqual(read(guestKey), [old])
    assert.deepEqual(sync.rooms(), [old])
    assert.equal(sync.hasReservation(), false)
  }
})

test('a prior signout with interrupted migration hides member seats, keeps unrelated guests and preserves the account book', () => {
  const mine = entry('ash', 1), other = entry('oak', 2), available = entry('ash', 3)
  const member = guestKey + '-ash'
  for (const saved of [[], [mine], [available]]) {
    const { sync, read } = browser({
      [guestKey]: [mine, other], [member]: saved, 'gm-season-sync-ash': { uid: 'ash', rev: 1 },
    })
    sync.recoverGuest()
    assert.deepEqual(sync.rooms(), [other])
    assert.deepEqual(read(guestKey), [other])
    assert.deepEqual(read(member), saved.includes(available) ? [available, mine] : [mine])
  }
})

test('a divergent or foreign destination cannot replace either side of a seat move', () => {
  const mine = entry('ash', 1), member = guestKey + '-ash'
  for (const other of [finish(mine), entry('oak', 2)]) {
    const { sync, read } = browser({ [guestKey]: [mine], [member]: [other] })
    assert.throws(() => sync.migrateSeats('ash'), /conflict|identity/)
    assert.deepEqual(read(guestKey), [mine])
    assert.deepEqual(read(member), [other])
  }
})

test('backups require the current intact member book and stop during a restore', () => {
  const mine = entry('ash', 1)
  const { sync, localStorage, read } = browser({ [guestKey]: [mine] })
  sync.useAccount('ash')
  const key = sync.memberKey('ash')
  assert.deepEqual(sync.checkedRooms('ash'), [mine])
  assert.throws(() => sync.checkedRooms('oak'), /identity/)
  localStorage.setItem(cloud.journal('ash'), 'pending')
  assert.throws(() => sync.checkedRooms('ash'), /storage/)
  assert.throws(() => sync.remove(mine.token), /storage/)
  assert.deepEqual(read(key), [mine])
  localStorage.removeItem(cloud.journal('ash'))
  localStorage.setItem(key, '[]')
  assert.throws(() => sync.checkedRooms('ash'), /conflict/)
  sync.reloadMember('oak')
  assert.deepEqual(sync.rooms(), [mine])
  sync.reloadMember('ash')
  assert.deepEqual(sync.checkedRooms('ash'), [])
  localStorage.setItem(key, 'unreadable')
  sync.reloadMember('ash')
  assert.throws(() => sync.checkedRooms('ash'), /storage/)
})
