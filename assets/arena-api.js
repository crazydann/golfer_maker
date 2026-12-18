// Loaded on member sign-in and return to check pending invitations and results.
// Never trust a stale tab's uid, a cached result, or the device clock for settlement.
import { member } from './members-api.js'
import {
  doc, collection, query, where, orderBy, limit, startAfter, getDocFromServer, runTransaction, serverTimestamp, onSnapshot,
} from './firebase-sdk.js'

const root = 'services/golfer-maker'
const day = 86400000
const weekEnds = week => (week + 7) * day - 9 * 3600000
const room = (db, id) => doc(db, root, 'arena', id)
const read = async ref => (await getDocFromServer(ref)).data() ?? null
function database(uid) {
  const account = member()
  if (account.uid !== uid) throw Error('identity')
  return account.db
}
function check(condition) {
  if (!condition) throw Error('unavailable')
}

// Reuse the bundled SDK's query listener. Dispose on the first server snapshot,
// including empty results, or on timeout when a browser is offline.
function serverRows(q) {
  return new Promise((resolve, reject) => {
    const stop = onSnapshot(q, { includeMetadataChanges: true }, snap => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      clearTimeout(timeout)
      stop()
      resolve(snap.docs)
    }, error => {
      clearTimeout(timeout)
      reject(error)
    })
    const timeout = setTimeout(() => {
      stop()
      reject(Error('unavailable'))
    }, 12000)
  })
}

function rows(db, field, op, value) {
  return serverRows(query(collection(db, root, 'arena'), where(field, op, value)))
}

// Only explicit publications include a member's nickname. The separate
// challenge cards below contain no account ID, stats or activity timestamp.
function golfer(uid, p) {
  const updatedAt = Math.floor(p.updatedAt.toMillis())
  if (p.distance === 0) {
    const { nickname, accepts, ghost } = p
    return { uid, nickname, accepts, updatedAt, basic: true, ghost }
  }
  return { ...p, uid, updatedAt }
}

// Only fetch the entire set for operations that require a global comparison.
// Nickname fragments never leave the device.
export async function directory(uid) {
  const db = database(uid)
  const docs = await serverRows(collection(db, root, 'golfers'))
  database(uid)
  return docs.map(d => golfer(d.id, d.data()))
}

const isHandle = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
const isAlias = value => typeof value === 'string' && value.startsWith('@') && isHandle(value.slice(1))
const duelName = handle => '버디' + handle.slice(-6)
function duelProfile(handle, card) {
  check(isHandle(handle) && card?.nickname === duelName(handle) && typeof card.accepts === 'boolean')
  return { uid: '@' + handle, nickname: card.nickname, accepts: card.accepts,
    basic: true, updatedAt: 0, duel: true }
}

// Until the v58 rules are published, ordinary profile edits and the inbox
// must keep working. Never turn a failed roster read into an empty roster.
function olderRules(error) {
  if (error.code === 'permission-denied') return null
  throw error
}

export async function duelRoster(uid, filterRelations = true) {
  const db = database(uid)
  const cards = await serverRows(collection(db, root, 'duelHandles'))
  database(uid)
  // Read the immutable key last. Another tab may have enrolled this golfer
  // while the list was being fetched.
  const key = await read(doc(db, root, 'duelKeys', uid))
  database(uid)
  const profiles = []
  let self = null
  for (const card of cards) {
    const p = duelProfile(card.id, card.data())
    if (key?.handle === card.id) self = p
    else profiles.push(p)
  }
  if (!filterRelations) return { self, profiles }
  // Only rules can pair an opaque handle with a friendship or block. A
  // permitted read of a missing document means the card may appear here.
  // Avoid a query per golfer when the viewer has no relationships at all.
  const visible = []
  for (let i = 0; i < profiles.length; i += 8) {
    const batch = await Promise.all(profiles.slice(i, i + 8).map(async p => {
      const eligibility = doc(db, root, 'duelEligibility', p.uid.slice(1))
      const permitted = await getDocFromServer(eligibility).catch(olderRules)
      return permitted && !permitted.exists() ? p : null
    }))
    database(uid)
    visible.push(...batch.filter(Boolean))
  }
  return { self, profiles: visible }
}

async function restoreHandle(tx, db, uid, key, accepts) {
  const handle = key.exists() ? key.data().handle : crypto.randomUUID().replaceAll('-', '')
  const card = { nickname: duelName(handle), accepts }
  const profile = duelProfile(handle, card)
  const ref = doc(db, root, 'duelHandles', handle)
  if (!key.exists()) {
    tx.set(doc(db, root, 'duelKeys', uid), { handle })
    tx.set(doc(db, root, 'duelOwners', handle), { uid })
  } else {
    const old = (await tx.get(ref)).data()
    database(uid)
    if (old?.nickname === card.nickname && old.accepts === accepts) return profile
  }
  tx.set(ref, card)
  return profile
}

export async function ensureDuelHandle(uid) {
  const db = database(uid)
  const result = await runTransaction(db, async tx => {
    database(uid)
    if ((await tx.get(doc(db, root, 'golfers', uid))).exists()) return null
    database(uid)
    const [key, user] = await Promise.all([
      tx.get(doc(db, root, 'duelKeys', uid)),
      tx.get(doc(db, root, 'members', uid)),
    ])
    database(uid)
    return restoreHandle(tx, db, uid, key, user.data()?.accepts)
  })
  database(uid)
  return result
}

// Only the project owner can provision a reader. On older rulesets the
// marker is unreadable. Never use member, save, or name-to-UID collections.
export async function operatorNames(uid) {
  const db = database(uid)
  const role = await read(doc(db, root, 'rosterReaders', uid)).catch(() => null)
  database(uid)
  if (role?.enabled !== true) return null
  try {
    const names = await serverRows(collection(db, root, 'takenNames'))
    database(uid)
    return names.map(d => d.id).sort((a, b) => a.localeCompare(b, 'ko'))
  } catch (e) {
    database(uid)
    return e.code === 'permission-denied' ? null : []
  }
}

export async function directoryPage(uid, after, size) {
  const db = database(uid)
  const constraints = [orderBy('updatedAt', 'desc'), limit(size)]
  // A snapshot cursor includes the document ID, even for identical timestamps.
  if (after) constraints.push(startAfter(after))
  const docs = await serverRows(query(collection(db, root, 'golfers'), ...constraints))
  database(uid)
  const profiles = docs.map(d => golfer(d.id, d.data()))
  const cursor = docs.length === size ? docs.at(-1) : null
  if (!after && cursor && !profiles.some(p => p.uid === uid)) {
    const own = await read(doc(db, root, 'golfers', uid))
    database(uid)
    if (own) profiles.push(golfer(uid, own))
  }
  return { profiles, cursor }
}

// Guest records never join the public profile or match query. A page
// boundary uses the document snapshot, even for identical timestamps.
export async function visitorPage(uid, after, size) {
  const db = database(uid)
  const now = Date.now() + (lobbyClock?.uid === uid ? lobbyClock.offset : 0)
  const cutoff = new Date(now - 365 * day + 60 * 60 * 1000)
  const constraints = [where('createdAt', '>=', cutoff), orderBy('createdAt', 'desc'), limit(size + 1)]
  if (after) constraints.push(startAfter(after))
  const [docs, legacy] = await Promise.all([
    serverRows(query(collection(db, root, 'guestEntries'), ...constraints)),
    after ? null : read(doc(db, root, 'visitSummary', 'before57')),
  ])
  database(uid)
  const entries = docs.slice(0, size).map(d => ({ createdAt: Math.floor(d.data().createdAt.toMillis()) }))
  return { entries, cursor: docs.length > size ? docs[size - 1] : null, legacy }
}

// The deployed v51 rules require every stat. Reserve the impossible driver
// distance of zero for withheld stats and strip these fields on read.
const withheld = { level: 1, distance: 0, average: 0, rounds: 0, wins: 0, ties: 0, losses: 0, form: '' }

// Compare what the member actually saw. Activity touches and nickname changes
// do not alter the sharing choices. Basic cards use a sentinel in Firestore.
function sameSharing(current, expected) {
  if (!current || !expected) return !current && !expected
  return (current.distance === 0) === !!expected.basic && !!current.ghost === !!expected.ghost
}

async function saveListing(uid, value, createOnly, expected) {
  const db = database(uid)
  const target = doc(db, root, 'golfers', uid)
  const saved = await runTransaction(db, async tx => {
    database(uid)
    const current = (await tx.get(target)).data()
    database(uid)
    if (createOnly && current) return false
    if (!createOnly && !sameSharing(current, expected)) throw Error('listing-changed')
    const [key, user] = await Promise.all([
      tx.get(doc(db, root, 'duelKeys', uid)).catch(olderRules),
      tx.get(doc(db, root, 'members', uid)),
    ])
    database(uid)
    const { nickname, accepts } = user.data()
    if (value === null) {
      const restored = key ? await restoreHandle(tx, db, uid, key, accepts) : null
      tx.delete(target)
      return restored
    }
    // Publishing switches identities atomically. Keep the private mapping
    // so existing alias invitations and their cooldowns still work.
    if (!current && key?.exists()) tx.delete(doc(db, root, 'duelHandles', key.data().handle))
    const { level, distance, average, rounds, wins, ties, losses, form } = value.basic ? withheld : value
    const { ghost } = value
    tx.set(target, { nickname, accepts, level, distance, average, rounds, wins, ties, losses, form,
      ghost: ghost ? { seed: ghost.seed, day: ghost.day, daily: ghost.daily, scores: ghost.scores } : null,
      updatedAt: serverTimestamp() })
    return true
  })
  database(uid)
  return saved
}

export function publishGolfer(uid, value, expected) {
  return saveListing(uid, value, false, expected)
}

// An invitation to list can outlive the screen that offered it. Respect any
// publication made in another tab or on another device while it was open.
export function offerListing(uid) {
  return saveListing(uid, { basic: true }, true)
}

// Only detailed cards refresh activity. A retry after unpublishing never
// recreates a profile or touches its stats or shared round.
export async function touchDirectory(uid) {
  const db = database(uid)
  const target = doc(db, root, 'golfers', uid)
  const listed = await runTransaction(db, async tx => {
    const p = (await tx.get(target)).data()
    database(uid)
    if (!p) return false
    if (p.distance !== 0 && Date.now() >= p.updatedAt.toMillis() + day / 4) {
      tx.update(target, { updatedAt: serverTimestamp() })
    }
    return true
  })
  database(uid)
  return listed
}

// The lobby already checks the server clock on sign-in. Browsing a directory
// must not write a clock document or trigger any wallet settlement.
let lobbyClock
async function clock(db, uid) {
  const ref = doc(db, root, 'arenaClock', uid)
  await runTransaction(db, async tx => {
    database(uid)
    tx.set(ref, { now: serverTimestamp() })
  })
  const now = Math.floor((await read(ref)).now.toMillis())
  database(uid)
  lobbyClock = { uid, offset: now - Date.now() }
  return now
}

// The first regular 18-hole tournament was available the week of 2026-12-14
// in Korea. Weekly headers are readable by exact ID, not as a collection.
const firstTournament = Date.UTC(2026, 11, 14) / day
export async function directoryHistory(uid, week) {
  const db = database(uid)
  const synced = lobbyClock?.uid === uid
  const now = Date.now() + (synced ? lobbyClock.offset : 0)
  const today = Math.floor((now + 9 * 3600000) / day)
  if (!Number.isInteger(week) || week % 7 !== 4 || today < week || today >= week + 7)
    week = today - (today + 3) % 7
  const [seats, offers] = await Promise.all([
    rows(db, 'players', 'array-contains', uid),
    rows(db, 'listedAt', '>=', new Date(now - 2 * day)),
  ])
  database(uid)
  const played = new Set(seats.map(d => d.id))
  const people = new Map()
  const priority = { open: 3, round: 2, weekly: 1 }
  function include(id, header, origin) {
    const updatedAt = Math.floor(header.createdAt.toMillis())
    for (const player of header.players) {
      if (player === uid || !Object.hasOwn(header.names, player)) continue
      const old = people.get(player)
      if (old && (priority[old.origin] > priority[origin] ||
          (old.origin === origin && old.updatedAt >= updatedAt))) continue
      people.set(player, { uid: player, nickname: header.names[player], origin, updatedAt, room: id })
    }
  }
  for (const d of seats) {
    const r = d.data()
    // An invitation may contain the recipient's name before they ever join.
    if (r.status !== 'playing' || !r.players.includes(uid)) continue
    if (r.week) include(d.id, r, 'weekly')
    else if (r.players.length === 2) include(d.id, r, 'round')
  }
  for (const d of offers) {
    const r = d.data()
    if (!played.has(d.id) && r.status === 'open' && !r.week && !r.to &&
        r.players.length === 1 && r.players[0] === r.host && now < r.createdAt.toMillis() + 2 * day)
      include(d.id, r, 'open')
  }
  // Do not read a header twice or fan out unbounded parallel requests. Guard
  // against a wildly incorrect device year before the first lobby sync.
  const earliest = synced ? firstTournament : Math.max(firstTournament, week - 52 * 7)
  const missing = []
  for (let w = week; w >= earliest; w -= 7) if (!played.has('w' + w)) missing.push(w)
  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8)
    const headers = await Promise.all(batch.map(w => read(room(db, 'w' + w))))
    database(uid)
    headers.forEach((r, j) => {
      if (r?.week === batch[j] && r.status === 'playing') include('w' + r.week, r, 'weekly')
    })
  }
  return [...people.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

function snapshot(id, r) {
  const { week, host, to, status, players, names, done } = r
  return { id, week, host, to, status, players, names, done, createdAt: Math.floor(r.createdAt.toMillis()), cards: {} }
}

// Cards are immutable and only shared among actual participants. Cache the
// already verified server reads for this account to keep refreshes inexpensive.
const known = new Map()
let owner
async function reveal(db, uid, r, now) {
  const ready = r.week ? r.done.length === 20 || now >= weekEnds(r.week) : r.done.length === 2
  if (!r.players.includes(uid)) return
  const players = r.done.filter(player => ready || player === uid)
  await Promise.all(players.map(async player => {
    const ref = doc(room(db, r.id), 'cards', player)
    const card = known.get(ref.path) ?? (await read(ref))?.card
    check(card)
    database(uid)
    if (owner === uid) known.set(ref.path, card)
    r.cards[player] = card
  }))
}

async function aliasInbox(db, uid) {
  const key = await read(doc(db, root, 'duelKeys', uid)).catch(olderRules)
  database(uid)
  if (!key) return []
  check(isHandle(key.handle))
  const address = '@' + key.handle
  const docs = await rows(db, 'to', '==', address)
  return docs.map(d => {
    const r = snapshot(d.id, d.data())
    check(r.to === address)
    // Keep ArenaBook's familiar recipient address locally. The server room
    // retains only the alias until this golfer explicitly joins the game.
    r.to = uid
    r.aliasInvite = true
    r.names = { ...r.names, [uid]: r.names[address] }
    delete r.names[address]
    return r
  })
}

export async function list(uid, week, pendingIds) {
  const db = database(uid)
  if (owner !== uid) {
    owner = uid
    known.clear()
  }
  const now = await clock(db, uid)
  // Correct stale device dates, including a refresh just after KST midnight.
  const today = Math.floor((now + 9 * 3600000) / day)
  if (today < week || today >= week + 7) week = today - (today + 3) % 7
  const [seats, invitations, offers, current, aliases] = await Promise.all([
    rows(db, 'players', 'array-contains', uid),
    rows(db, 'to', '==', uid),
    rows(db, 'listedAt', '>=', new Date(now - 2 * day)),
    read(room(db, 'w' + week)),
    aliasInbox(db, uid),
  ])
  database(uid)
  const byId = new Map(aliases.map(r => [r.id, r]))
  for (const d of [...invitations, ...seats]) {
    const r = snapshot(d.id, d.data())
    const old = byId.get(r.id)
    // A private invite appears in both queries once it has been accepted.
    if (!old || old.players.length < r.players.length || old.done.length <= r.done.length) byId.set(r.id, r)
  }
  // On cold launch only active rooms and unresolved local holds need
  // scorecards. Never skip a held room, including expired weekly prizes.
  // The inbox, comparisons and publications request full history explicitly.
  if (pendingIds) {
    const holds = new Set(pendingIds)
    for (const [id, r] of byId) {
      const over = r.week ? r.done.length === 20 || now >= weekEnds(r.week) :
        r.done.length === 2 || now >= r.createdAt + 2 * day || ['declined','cancelled'].includes(r.status)
      if (over && !holds.has(id)) byId.delete(id)
    }
  }
  const recent = (a, b) => b.createdAt - a.createdAt
  const all = [...byId.values()].sort(recent)
  const mine = all.filter(r => !r.week)
  const weeks = all.filter(r => r.week)
  const weekly = byId.get('w' + week) ?? (current ? snapshot('w' + week, current) : null)
  const open = offers.map(d => snapshot(d.id, d.data())).filter(r =>
    r.host !== uid && !byId.has(r.id) && r.status === 'open' && now < r.createdAt + 2 * day).sort(recent)
  await Promise.all(all.map(r => reveal(db, uid, r, now)))
  database(uid)
  return { mine, open, weekly, weeks, now }
}

async function addressedTo(tx, db, uid, target) {
  if (!isAlias(target)) return target === uid
  const key = await tx.get(doc(db, root, 'duelKeys', uid))
  database(uid)
  return key.data()?.handle === target.slice(1)
}

async function change(uid, id, action, to = '', week = 0, card = '', expectedName) {
  const db = database(uid)
  const ref = room(db, id)
  await runTransaction(db, async tx => {
    const old = (await tx.get(ref)).data()
    database(uid)
    if (action === 'submit') {
      check(old?.players.includes(uid))
      const entry = doc(ref, 'cards', uid)
      if (old.done.includes(uid)) {
        // Safe retry after the submit committed but the response was lost.
        check((await tx.get(entry)).data()?.card === card)
        return
      }
      tx.set(entry, { card, submittedAt: serverTimestamp() })
      tx.update(ref, { done: [...old.done, uid] })
      return
    }
    if (action === 'cancelled' || action === 'declined') {
      check(action === 'cancelled' ? old?.host === uid : await addressedTo(tx, db, uid, old?.to))
      if (old.status === action) return
      check(['open', 'invited'].includes(old.status))
      tx.update(ref, { status: action, listedAt: null })
      return
    }
    if (old) {
      if (action === 'create') {
        check(old.host === uid && old.to === to && !old.week)
        return
      }
      if (old.players.includes(uid)) {
        check(week || (old.host !== uid && old.status === 'playing'))
        return
      }
      check(week ? old.week === week && old.players.length < 20 :
        old.status === 'open' || (old.status === 'invited' && await addressedTo(tx, db, uid, old.to)))
    } else check(action === 'create' || week)
    const alias = isAlias(to)
    check(!to || alias || /^[a-zA-Z0-9_-]{1,128}$/.test(to))
    const profile = (await tx.get(doc(db, root, 'members', uid))).data()
    const invited = to && (await tx.get(alias ? doc(db, root, 'duelHandles', to.slice(1)) :
      doc(db, root, 'members', to))).data()
    database(uid)
    check(profile && (!to || invited?.accepts))
    if (to) {
      if (expectedName !== undefined) check(invited.nickname === expectedName)
      // The owner mapping is private. Only rules can check blocks and the
      // recipient's actual profile for an alias invitation.
      const pair = [uid, to].sort().join('~')
      const relation = alias ? null : (await tx.get(doc(db, root, 'relations', pair))).data()
      check(uid !== to && relation?.status !== 'blocked')
      if (relation?.status !== 'accepted') {
        if (!alias) check((await tx.get(doc(db, root, 'golfers', to))).exists())
        const gate = doc(db, root, 'arenaInvites', uid + '~' + to)
        const prior = (await tx.get(gate)).data()
        if (prior) {
          const age = Date.now() - prior.createdAt.toMillis()
          if (age < day || (age < 2 * day && (await tx.get(room(db, prior.room))).data()?.status === 'invited')) {
            throw Error('cooldown')
          }
        }
        database(uid)
        tx.set(gate, { room: id, createdAt: serverTimestamp() })
      }
    }
    database(uid)
    const names = { ...old?.names, [uid]: profile.nickname }
    if (to) names[to] = alias ? duelProfile(to.slice(1), invited).nickname : invited.nickname
    if (old) {
      const patch = { status: 'playing', players: [...old.players, uid], names, listedAt: null }
      if (isAlias(old.to)) {
        delete names[old.to]
        patch.to = uid
      }
      tx.update(ref, patch)
    } else {
      const status = week ? 'playing' : to ? 'invited' : 'open'
      tx.set(ref, { week, host: uid, to, status, names, players: [uid], done: [],
        listedAt: status === 'open' ? serverTimestamp() : null, createdAt: serverTimestamp() })
    }
  })
  database(uid)
}

export const create = (uid, id, to = '', expectedName) => change(uid, id, 'create', to, 0, '', expectedName)
export const enterWeek = (uid, week) => change(uid, 'w' + week, 'week', '', week)
export const join = (uid, id) => change(uid, id, 'join')
export const decline = (uid, id) => change(uid, id, 'declined')
export const cancel = (uid, id) => change(uid, id, 'cancelled')
export const submit = (uid, id, card) => change(uid, id, 'submit', '', 0, card)

export async function stats(uid, other) {
  const data = await read(doc(database(uid), root, 'arenaStats', other))
  database(uid)
  return data
}

export async function shareStats(uid, value) {
  const db = database(uid)
  const ref = doc(db, root, 'arenaStats', uid)
  await runTransaction(db, async tx => {
    database(uid)
    if (value === null) tx.delete(ref)
    else tx.set(ref, value)
  })
  database(uid)
}
