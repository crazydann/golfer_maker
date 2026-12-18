'use strict'

// The public roster is the last confirmed snapshot. Only the local golfer
// keeps swing details, frozen odds and any shots still awaiting publication.
const OnlineBook = (() => {
  const rules = typeof module === 'undefined' ? Friendly : require('./friendly.js')
  const link = typeof module === 'undefined' ? FriendlyLink : require('./friendly-link.js')
  const local = typeof module === 'undefined' ? FriendlyBook : require('./friendly-book.js')
  const limit = 12
  const published = 'https://crazydann.github.io/golfer_maker/'
  const validToken = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s)
  const validUid = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s) &&
    s !== 'prototype' && !Object.hasOwn(Object.prototype, s) && !/^__.*__$/.test(s)
  const validCourse = (n) => Number.isInteger(n) && n >= 1 && n <= 0xffffffff
  const validTime = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
  const map = (o) => !!o && typeof o === 'object' && !Array.isArray(o) &&
    (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null)
  const identity = ['id', 'name', 'gender', 'look', 'body', 'level']
  const fields = [...identity, 'scores', 'picks', 'focus']

  // Bind new rooms to the invitation without changing the deployed room
  // schema. Old rooms used an independent course draw and keep their odds.
  function courseFor(key) {
    if (!validToken(key)) return null
    let n = 0x474d0002
    for (let i = 0; i < key.length; i += 8)
      n = Math.imul(n ^ parseInt(key.slice(i, i + 8), 16), 0x85ebca6b)
    return (n >>> 0) || 1
  }
  const fragment = (key, course) => '#match=' + (courseFor(key) === course ? 'v2-' : '') + key
  function token(text) {
    if (typeof text !== 'string' || text.length > 512) return null
    const value = text.trim()
    if (validToken(value)) return value
    const [base, raw, extra] = value.split('#match=')
    const key = raw?.replace(/^v2-/, '')
    if (extra !== undefined || !validToken(key)) return null
    if (!base || base === published || base === published + 'index.html') return key
    const here = globalThis.location
    return here && ['http:', 'https:'].includes(here.protocol) &&
      base === here.origin + here.pathname ? key : null
  }

  function project(me) {
    if (!link.validSeat(me, true) || me.id > rules.size) return null
    const { id, name, gender, look, body, level, scores, picks, focus } = me
    return { id, name, gender, look, body, level, scores: [...scores], picks: [...picks], focus }
  }

  function rosterValid(players) {
    if (!map(players)) return false
    const keys = Object.keys(players)
    if (!keys.length || keys.length > rules.size) return false
    const ids = new Set()
    for (const uid of keys) {
      const seat = players[uid]
      if (!validUid(uid) || !map(seat) || Object.keys(seat).length !== fields.length ||
          !fields.every(key => Object.hasOwn(seat, key)) || !link.validSeat(seat, true) ||
          seat.id > keys.length || ids.has(seat.id)) return false
      ids.add(seat.id)
    }
    return true
  }

  function verify(doc) {
    return map(doc) && doc.version === 1 && validCourse(doc.course) && validUid(doc.host) &&
      Object.keys(doc).every(key => ['version', 'course', 'host', 'createdAt', 'players', 'closed'].includes(key)) &&
      (!Object.hasOwn(doc, 'closed') || typeof doc.closed === 'boolean') &&
      rosterValid(doc.players) && doc.players[doc.host]?.id === 1
  }

  // A preview has no golfer data. Joining first writes only the local
  // golfer to a recoverable draft, then reads the confirmed roster.
  function validPreview(doc) {
    return map(doc) && validCourse(doc.course) && Number.isInteger(doc.count) &&
      doc.count >= 1 && doc.count <= rules.size &&
      Object.keys(doc).every(key => ['course', 'count'].includes(key))
  }
  function validDraft(book, draft) {
    return valid(book) && book.length < limit && map(draft) &&
      validToken(draft.token) && !book.some(e => e.token === draft.token) &&
      validUid(draft.uid) && validCourse(draft.course) && validTime(draft.updated) &&
      local.validLocal(draft.me, draft.course) && draft.me.id <= rules.size &&
      draft.me.scores.length === 0 && (!draft.players || validEntry(draft))
  }
  function draft(book, state, token, uid, course, now, count) {
    if (!Number.isInteger(count) || count < 0 || count >= rules.size || !validCourse(course)) return null
    const me = rules.start(state, course, count + 1, now, courseFor(token) === course ? 2 : 1)
    const entry = { token, uid, course, me, updated: now }
    return validDraft(book, entry) ? entry : null
  }
  function confirm(entry, doc) {
    if (!validDraft([], entry) || !verify(doc) || !doc.players[entry.uid]) return null
    if (entry.players) return sync(entry, doc)
    return sync({ ...entry, players: { ...snapshot(doc.players), [entry.uid]: project(entry.me) } }, doc)
  }
  // Time on this device is only for hints. Firestore enforces the cutoff.
  const inviteOpen = entry => !entry.closed && (!entry.inviteUntil || Date.now() < entry.inviteUntil)

  // A later card may extend an earlier one, but cannot change a choice,
  // move the single focus boost or substitute another golfer.
  function prefix(before, after) {
    return !!after && identity.every(key => before[key] === after[key]) &&
      before.scores.length <= after.scores.length &&
      before.focus === (after.focus < before.scores.length ? after.focus : -1) &&
      before.scores.every((n, i) => n === after.scores[i] && before.picks[i] === after.picks[i])
  }
  const advances = (before, after) => Object.keys(before).every(uid => prefix(before[uid], after[uid]))
  const snapshot = players => Object.fromEntries(Object.entries(players).map(([uid, p]) => [uid, project(p)]))

  function validEntry(entry) {
    if (!map(entry)) return false
    const { token, uid, course, me, players, updated } = entry
    return validToken(token) && validUid(uid) && validCourse(course) && validTime(updated) &&
      rosterValid(players) && Object.hasOwn(players, uid) && local.validLocal(me, course) &&
      prefix(players[uid], me)
  }

  function valid(book) {
    if (!Array.isArray(book) || book.length > limit) return false
    const seen = new Set()
    for (const entry of book) {
      if (!validEntry(entry) || seen.has(entry.token)) return false
      seen.add(entry.token)
    }
    return true
  }

  // Recovery is repeatable only when duplicate tokens refer to the exact
  // same saved seat. Never evict an older room to make a migration fit.
  function mergeSeats(uid, rooms, incoming) {
    if (!validUid(uid) || !valid(rooms) || !valid(incoming) ||
        rooms.some(e => e.uid !== uid) || incoming.some(e => e.uid !== uid)) throw Error('identity')
    const merged = [...rooms]
    for (const seat of incoming) {
      const existing = merged.find(e => e.token === seat.token)
      if (!existing) merged.push(seat)
      else if (JSON.stringify(existing) !== JSON.stringify(seat)) throw Error('conflict')
    }
    if (merged.length > limit) throw Error('conflict')
    return merged
  }

  function begin(book, state, token, uid, course, now, doc = null) {
    if (doc !== null && (!verify(doc) || doc.course !== course || Object.hasOwn(doc.players, uid))) return null
    const players = doc ? snapshot(doc.players) : {}
    const entry = draft(book, state, token, uid, course, now, Object.keys(players).length)
    if (!entry) return null
    players[uid] = project(entry.me)
    return { ...entry, players }
  }

  function play(entry, index, pick, focus = false) {
    if (!validEntry(entry) || entry.me.scores.length !== index) return null
    const me = rules.play(entry.course, entry.me, pick, focus)
    return me ? { ...entry, me } : null
  }

  function sync(entry, doc) {
    if (!validEntry(entry) || !verify(doc) || doc.course !== entry.course ||
        !advances(entry.players, doc.players)) return null
    const cloud = doc.players[entry.uid]
    let me = entry.me
    if (!prefix(cloud, me)) {
      if (!prefix(me, cloud)) return null
      // Recover newer shots from another tab using the original draw and
      // chances. Scores from the server never replace private local stats.
      for (let i = me.scores.length; i < cloud.scores.length; i++) {
        me = rules.play(entry.course, me, cloud.picks[i], cloud.focus === i)
        if (!me || me.scores[i] !== cloud.scores[i]) return null
      }
    }
    const updated = { ...entry, me, players: snapshot(doc.players) }
    if (doc.closed !== false) updated.closed = true
    else if (Number.isSafeInteger(doc.createdAt?.seconds))
      updated.inviteUntil = (doc.createdAt.seconds + 7 * 86400) * 1000
    return updated
  }

  function put(book, entry, now) {
    if (!valid(book) || !validEntry(entry) || !validTime(now)) return null
    const old = book.find(e => e.token === entry.token)
    if (!old && book.length >= limit) return null
    if (old && (old.uid !== entry.uid || old.course !== entry.course ||
        !prefix(old.me, entry.me) || !advances(old.players, entry.players) ||
        ['rules', 'age', 'personality', 'energy', 'stats', 'life', 'chances'].some(key =>
          JSON.stringify(old.me[key]) !== JSON.stringify(entry.me[key])))) return null
    return [{ ...entry, updated: now }, ...book.filter(e => e.token !== entry.token)]
  }

  const dirty = entry => entry.players[entry.uid].scores.length < entry.me.scores.length
  const pending = entry => entry.me.scores.length < 3
  const full = entry => Object.keys(entry.players).length === rules.size
  const seats = entry => Object.entries(entry.players)
    .map(([uid, p]) => project(uid === entry.uid ? entry.me : p)).sort((a, b) => a.id - b.id)

  // My last shot, an invitation and a completed match are independent.
  // A room can gain another player even after everyone currently in it finished.
  function progress(entry, invites = {}, shared = false) {
    const players = Object.values(entry.players)
    const count = players.length
    const done = players.filter(p => p.scores.length === 3).length
    const sent = invites.pending || invites.accepted || invites.checking || invites.error
    const solo = count === 1
    const mine = pending(entry)
    let status
    if (dirty(entry)) status = 'syncing'
    else if (solo && !sent && !shared) status = 'inviting'
    // Extra invitations are private to the host. All players must agree
    // when the current field has finished, even with a spare seat.
    else if (solo || (!mine && done < count)) status = 'waiting'
    else status = mine ? 'playing' : 'finished'
    const group = status === 'finished' ? 'finished' :
      status === 'waiting' || !mine ? 'waiting' : 'playing'
    return { status, group, count, done, mine }
  }

  // Count only results both players can see, independently of anyone still playing.
  function opponents(book, uid) {
    if (!validUid(uid) || !valid(book)) return []
    const rows = new Map()
    const total = p => p.scores.reduce((sum, n) => sum + n, 0)
    for (const entry of book) {
      if (entry.uid !== uid || entry.players[uid].scores.length !== 3) continue
      const mine = total(entry.players[uid])
      for (const [other, p] of Object.entries(entry.players)) {
        if (other === uid || p.scores.length !== 3) continue
        const row = rows.get(other) ?? { uid: other, name: p.name, wins: 0, ties: 0, losses: 0 }
        const diff = mine - total(p)
        row[diff < 0 ? 'wins' : diff > 0 ? 'losses' : 'ties']++
        rows.set(other, row)
      }
    }
    return [...rows.values()]
  }

  return { validPreview, validDraft, draft, confirm, inviteOpen, limit, token, courseFor, fragment, project, verify, valid, mergeSeats, begin, play, sync, put, dirty, pending, full, seats, progress, opponents }
})()
if (typeof module !== 'undefined') module.exports = OnlineBook
