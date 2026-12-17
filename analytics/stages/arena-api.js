// Browser QA serves this script instead of the Firebase module. No network.
const room = () => window.arenaFixture.room
export const list = async () => ({ now: Date.now(), mine: room() ? [room()] : [], weeks: [], open: [] })
export const stats = async (uid, other) => uid === other ? window.arenaFixture.shared : {
  power: 70, accuracy: 77, putting: 74, stamina: 68, average: 77, gir: 60, putts: 190, rounds: 5,
}
export const shareStats = async (_, value) => { window.arenaFixture.shared = value }
export const join = async uid => { room().players.push(uid) }
export const decline = async () => { room().status = 'declined' }
export const cancel = async () => { room().status = 'cancelled' }
export const submit = async (uid, id, card) => {
  if (room().id !== id) throw Error('Wrong fixture')
  room().cards[uid] = card
  room().done.push(uid)
}
