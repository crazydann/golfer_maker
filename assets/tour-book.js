'use strict'

// Each link carries one anonymous scorecard, never a player, account or shelf.
// A shared course seed identifies a fixture, not either participant.
const TourBook = (() => {
  const T = typeof module === 'undefined' ? TourMatch : require('./tour-match.js')
  const maxFinished = 20
  const maxOpen = 6
  const published = 'https://crazydann.github.io/golfer_maker/'
  const base = page => page.protocol === 'file:' ? published : page.origin + page.pathname
  function fragment(input, page) {
    const value = input.trim()
    for (const prefix of ['', published, published + 'index.html', base(page)]) {
      if (value.startsWith(prefix + '#tour=')) return value.slice(prefix.length)
    }
    return null
  }

  // Detect incomplete or corrupted copies. This isn't a signed competition.
  function checksum(text) {
    let n = 2166136261
    for (let i = 0; i < text.length; ++i) n = Math.imul(n ^ text.charCodeAt(i), 16777619)
    return (n >>> 0).toString(36)
  }
  function encode(card) {
    const { seed, day, daily, specialty } = card
    const packed = T.pack(card)
    if (!packed) throw Error('Cannot share unfinished round')
    // Signed centimetres keep the entire 18-hole link below 1 KB on
    // messengers. Reserve the smallest word for a delegated putt.
    const bytes = new Uint8Array(9 + 2 * packed.length * packed[0].length)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, seed)
    view.setUint32(4, day)
    bytes[8] = 4 * Number(daily) + specialty
    packed.flat().forEach((n, i) => {
      if (n !== null && (!Number.isInteger(n) || Math.abs(n) > 32767)) throw Error('Unshareable field')
      view.setInt16(9 + 2 * i, n ?? -32768)
    })
    const text = String.fromCharCode(...bytes)
    const token = btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    return `#tour=1.${token}.${checksum(text)}`
  }
  function decode(hash) {
    const found = /^#tour=1\.([a-zA-Z0-9_-]{1,1200})\.([a-z0-9]{1,7})$/.exec(hash)
    if (!found) return null
    try {
      const text = atob(found[1].replaceAll('-', '+').replaceAll('_', '/'))
      if (checksum(text) !== found[2]) return null
      const width = (text.length - 9) / (2 * 18)
      if (!Number.isInteger(width) || width < 1) return null
      const view = new DataView(Uint8Array.from(text, c => c.charCodeAt(0)).buffer)
      const seed = view.getUint32(0), day = view.getUint32(4), flag = view.getUint8(8)
      const daily = flag >= 4, specialty = flag % 4
      const packed = Array.from({ length: 18 }, (_, i) => Array.from({ length: width }, (_, j) => {
        const word = view.getInt16(9 + 2 * (width * i + j))
        return word === -32768 ? null : word
      }))
      const card = T.unpack({ seed, day, daily, specialty }, packed)
      return card && encode(card) === hash ? card : null
    } catch { return null }
  }
  const same = (a, b) => a.day === b.day && a.seed === b.seed && a.daily === b.daily
  const find = (rows, card) => rows.find(row => same(row.round, card))
  const open = row => !T.done(row.round)
  function allowed(rows, card, day) {
    if (card.day > day) return false
    if (find(rows, card)) return true
    return card.daily ? card.day === day : rows.filter(row => !row.round.daily && open(row)).length < maxOpen
  }

  // A new comparison updates only the opponent. Reopening a completed card
  // must not promote a past result in the player's recent form or unlock today.
  function update(rows, round, other, day) {
    if (!T.valid(round) || !allowed(rows, round, day) || (other && !same(other, round))) throw Error('Invalid round')
    const existing = find(rows, round)
    const entry = { round, other }
    if (existing && T.done(existing.round)) {
      if (existing.round !== round) throw Error('Already finished')
      return rows.map(r => r === existing ? entry : r)
    }
    const next = [entry, ...rows.filter(r => r !== existing)]
    const finished = next.filter(r => !open(r))
    if (finished.length > maxFinished) {
      const oldest = finished.reverse().find(r => !(r.round.daily && r.round.day === day))
      next.splice(next.indexOf(oldest), 1)
    }
    return next
  }

  function storageKey(uid, session) {
    if ((uid || null) !== (session || null)) throw Error('Account switching')
    return 'gm-tour-1-' + (uid ? 'member-' + uid : 'guest')
  }
  function read(storage, key) {
    const raw = storage.getItem(key)
    const data = raw === null ? [] : JSON.parse(raw)
    if (!Array.isArray(data) || data.length > maxFinished + 2 * maxOpen) throw Error('Invalid shelf')
    const rows = []
    for (const [round, hash] of data) {
      const other = hash === null ? null : decode(hash)
      if (!T.valid(round) || find(rows, round) || (hash !== null && (!other || !same(round, other))))
        throw Error('Invalid saved card')
      rows.push({ round, other })
    }
    return { key, raw, rows }
  }
  function save(storage, key, snapshot, round, other, day) {
    if (key !== snapshot.key || storage.getItem(key) !== snapshot.raw) throw Error('Shelf changed')
    const rows = update(snapshot.rows, round, other, day)
    // The daily tee sheet has its own slots, so personal practice can't lock
    // a golfer out of the daily course, even if every practice slot is full.
    let pendingDaily = 0
    const keep = rows.filter(r => !r.round.daily || !open(r) || ++pendingDaily <= maxOpen)
    const raw = JSON.stringify(keep.map(r => [r.round, r.other ? encode(r.other) : null]))
    storage.setItem(key, raw)
    return { key, raw, rows: keep }
  }

  return { maxFinished, maxOpen, base, fragment, encode, decode, find, open, allowed, storageKey, read, save }
})()
if (typeof module !== 'undefined') module.exports = TourBook
