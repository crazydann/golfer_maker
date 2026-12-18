// Browser QA serves this script instead of the Firebase module. No network.
const room = () => window.arenaFixture.room
export const list = async () => ({ now: Date.now(), mine: room() ? [room()] : [], weeks: [], open: [] })
export const stats = async (uid, other) => uid === other ? window.arenaFixture.shared : {
  power: 70, accuracy: 77, putting: 74, stamina: 68, average: 77, gir: 60, putts: 190, rounds: 5,
}
export const shareStats = async (_, value) => { window.arenaFixture.shared = value }
export const directory = async () => {
  if (window.arenaFixture.unavailable) throw Error('offline')
  return window.arenaFixture.directory || []
}
export const duelRoster = async () => {
  if (window.arenaFixture.duelFailure) throw Error('permission-denied')
  return { self: null, profiles: window.arenaFixture.duelProfiles || [] }
}
export const ensureDuelHandle = async () => null
export const visitorPage = async (uid, after, size) => {
  if (window.arenaFixture.visitsFailed) throw Error('unavailable')
  const visits = window.arenaFixture.visits || []
  const start = after || 0
  return { entries: visits.slice(start, start+size), cursor: start+size < visits.length ? start+size : null,
    legacy: null }
}
export const operatorNames = async () => window.arenaFixture.operatorNames || null
export const directoryHistory = async () => {
  if (window.arenaFixture.historyError) throw Error('unavailable')
  return window.arenaFixture.history || []
}
export const directoryPage = async (uid, after, size) => {
  const cards = await directory()
  const start = after || 0
  const profiles = cards.slice(start, start + size)
  const own = cards.find(p => p.uid === uid)
  if (!start && own && !profiles.includes(own)) profiles.push(own)
  return {profiles, cursor: start + size < cards.length ? start + size : null}
}
export const publishGolfer = async (uid, value) => {
  if (window.arenaFixture.unavailable) throw Error('offline')
  const rows = window.arenaFixture.directory.filter(p => p.uid !== uid)
  if (value) rows.unshift({ ...value, uid, nickname: '나', accepts: true, updatedAt: Date.now() })
  window.arenaFixture.directory = rows
  return true
}
export const touchDirectory = async uid => (await directory()).some(p => p.uid === uid)
export const offerListing = async uid => {
  if (await touchDirectory(uid)) return false
  return publishGolfer(uid, { basic: true, ghost: null })
}
export const create = async (uid, id, to) => {
  window.arenaFixture.room = { id, createdAt: Date.now(), host: uid, to, players: [uid], done: [],
    names: { [uid]: '나', [to]: 'SensitiveMarker391' }, cards: {} }
}
export const join = async uid => { room().players.push(uid) }
export const decline = async () => { room().status = 'declined' }
export const cancel = async () => { room().status = 'cancelled' }
export const submit = async (uid, id, card) => {
  if (room().id !== id) throw Error('Wrong fixture')
  room().cards[uid] = card
  room().done.push(uid)
}
