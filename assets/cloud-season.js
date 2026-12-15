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
  function parse(data, uid) {
    if (typeof data !== 'string' || data.length > 700000) throw Error('invalid')
    const save = JSON.parse(data, safe)
    const { game: x, graduates, rooms } = save
    if (save.version !== 1 || !x || !Array.isArray(graduates) ||
        !Number.isInteger(x.week) || x.week < 1 || x.week > 12 ||
        !['plan','round','summary','choice','podium','end'].includes(x.phase) ||
        !Array.isArray(x.stats) || x.stats.length !== 4 || !x.stats.every(n => Number.isInteger(n) && n >= 0 && n <= 100) ||
        !Number.isFinite(x.energy) || !Number.isFinite(x.money) ||
        ![x.plan, x.weeks, x.owned, x.results, x.round].every(Array.isArray) ||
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
  return { parse, pack, decision }
})()
if (typeof module !== 'undefined') module.exports = CloudSeason
