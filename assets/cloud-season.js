'use strict'

// Transfer only a member's own season and online seats. Sound, installation,
// private browser preferences and independent link scorecards stay local.
const CloudSeason = (() => {
  const engine = typeof module === 'undefined' ? Golf : require('../engine.js')
  const games = typeof module === 'undefined' ? OnlineBook : require('./online-book.js')
  const safe = (key, value) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key) || /[<>]/.test(key) ||
        (typeof value === 'string' && /[<>]/.test(value))) throw Error('invalid')
    return value
  }
  // Accept legacy seasons without a player, but reject incomplete saves
  // before the home screen reads the wallet and training plan.
  function playable(x) {
    return !!x && Number.isInteger(x.week) && x.week >= 1 && x.week <= 12 &&
      ['plan','round','summary','choice','podium','end'].includes(x.phase) &&
      Array.isArray(x.stats) && x.stats.length === 4 && x.stats.every(n => Number.isInteger(n) && n >= 0 && n <= 100) &&
      Number.isFinite(x.energy) && Number.isFinite(x.money) &&
      [x.plan, x.weeks, x.owned, x.results, x.round].every(Array.isArray)
  }
  function parse(data, uid) {
    if (typeof data !== 'string' || data.length > 700000) throw Error('invalid')
    const save = JSON.parse(data, safe)
    const { game: x, graduates, rooms } = save
    if (save.version !== 1 || !playable(x) || !Array.isArray(graduates) ||
        (x.player && engine.normalizePlayer(x.player).name !== x.player.name) ||
        !games.valid(rooms) || rooms.some(r => r.uid !== uid)) throw Error('invalid')
    return { game: x, graduates, rooms }
  }
  function pack(snapshot, rooms, uid) {
    if (!snapshot) return null
    const { game, graduates = [] } = JSON.parse(snapshot)
    const data = JSON.stringify({ version: 1, game, graduates, rooms: rooms.filter(r => r.uid === uid) })
    parse(data, uid)
    return data
  }
  // The server revision, never a phone's clock, decides if a write is safe.
  function decision(local, remote, base, uid) {
    if (!local) return remote ? 'restore' : 'empty'
    if (remote?.data === local) return 'same'
    if (base && base.uid !== uid) return 'choose'
    if (!remote) return base?.rev ? 'choose' : 'upload'
    return base?.rev === remote.rev ? 'upload' : 'choose'
  }

  // localStorage is atomic for one key only. Until the journal is removed,
  // even a cold start must restore the complete, account-scoped old set.
  const journal = uid => 'gm-restore-' + uid
  function checkedWrite(storage, key, value) {
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, value)
    if (storage.getItem(key) !== value) throw Error('storage')
  }
  function recover(storage, uid, keys) {
    const pending = storage.getItem(journal(uid))
    if (pending === null) return false
    const old = JSON.parse(pending)
    if (old.uid !== uid || JSON.parse(old.revision)?.uid !== uid ||
        (old.season !== null && !JSON.parse(old.season)?.game)) throw Error('identity')
    const rooms = old.book === null ? [] : JSON.parse(old.book)
    if (!games.valid(rooms) || rooms.some(room => room.uid !== uid)) throw Error('identity')
    // Release space first. A quota error may have occurred after replacing
    // a small key with a larger one and shrinking another.
    const changes = Object.entries(keys).map(([field, key]) => {
      const value = old[field], current = storage.getItem(key)
      return { key, value, current, growth: (value?.length || 0) - (current?.length || 0) }
    })
    for (const { key, value, current } of changes.sort((a, b) => a.growth - b.growth)) {
      if (value !== current) checkedWrite(storage, key, value)
    }
    checkedWrite(storage, journal(uid), null)
    return true
  }
  function replace(storage, uid, keys, next) {
    if (storage.getItem(journal(uid)) !== null) throw Error('conflict')
    const season = storage.getItem(keys.season), book = storage.getItem(keys.book)
    const revision = storage.getItem(keys.revision)
    const rooms = book === null ? [] : JSON.parse(book)
    if (JSON.parse(revision)?.uid !== uid || !games.valid(rooms) ||
        rooms.some(room => room.uid !== uid)) throw Error('identity')
    // First restore on this device can follow a same-UID seat migration
    // without importing the guest's season. Keep those seats in the active
    // book. Explicitly replacing an existing golfer still replaces both.
    if (season === null && rooms.length) {
      const merged = games.mergeSeats(uid, JSON.parse(next.book), rooms)
      next = { ...next, book: JSON.stringify(merged) }
    }
    checkedWrite(storage, journal(uid), JSON.stringify({ uid, season, book, revision }))
    try {
      for (const [field, key] of Object.entries(keys)) checkedWrite(storage, key, next[field])
      // Only replace the last known backup after verifying all three writes.
      if (season || rooms.length)
        checkedWrite(storage, 'gm-previous-' + uid, JSON.stringify({ previous: season, rooms, revision }))
      checkedWrite(storage, journal(uid), null)
    } catch (error) {
      recover(storage, uid, keys)
      throw error
    }
  }
  return { playable, parse, pack, decision, journal, recover, replace }
})()
if (typeof module !== 'undefined') module.exports = CloudSeason
