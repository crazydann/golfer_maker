'use strict'

// A room belongs to the golfer who teed off on this device. A link can only
// add finished cards from other players, never change the local golfer.
const FriendlyBook = (() => {
  const rules = typeof module === 'undefined' ? Friendly : require('./friendly.js')
  const link = typeof module === 'undefined' ? FriendlyLink : require('./friendly-link.js')
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const limit = 12
  const byId = (a, b) => a.id - b.id
  const validTime = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
  const publicCards = (cards) => link.decode(link.encode(cards))

  function sortCards(host, cards) {
    return cards.sort((a, b) => Number(b.id === host) - Number(a.id === host) || byId(a, b))
  }

  function validLocal(me, roomId) {
    if (
      !link.validSeat(me, true) || me.roomId !== roomId ||
      !Number.isInteger(me.age) || me.age < 18 || me.age > 80 ||
      ![0, 1, 2].includes(me.personality) ||
      !Array.isArray(me.stats) || me.stats.length !== 4 ||
      ![...me.stats, me.energy, me.life?.focus, me.life?.fatigue].every(
        (n) => Number.isInteger(n) && n >= 0 && n <= 100
      ) ||
      game.level(me) !== me.level ||
      !Array.isArray(me.chances) || me.chances.length !== 3 ||
      ![0, 1, 2].every((i) => rules.odds(me, i))
    ) return false

    if (me.allowance !== undefined && me.allowance !== rules.handicap(me.chances)) return false
    // Resume only a real sequence of shots from the original frozen odds.
    let prior = { ...me, scores: [], picks: [], focus: -1 }
    for (let i = 0; i < me.scores.length; i++) {
      prior = rules.play(roomId, prior, me.picks[i], me.focus === i)
      if (!prior || prior.scores[i] !== me.scores[i]) return false
    }
    return true
  }

  function valid(book) {
    if (!Array.isArray(book) || book.length > limit) return false
    const rooms = new Set()
    for (const room of book) {
      if (!Number.isInteger(room?.id) || rooms.has(room.id) || !validTime(room.updated)) return false
      const { id, me, others } = room
      if (!validLocal(me, id) || !Array.isArray(others) || others.length >= rules.size) return false
      if (me.id !== id && others[0]?.id !== id) return false
      if (me.id === id && me.scores.length < 3 && others.length) return false
      const ids = new Set([me.id])
      for (const seat of others) {
        if (!link.validSeat(seat) || link.format(seat) !== link.format(me) || ids.has(seat.id)) return false
        ids.add(seat.id)
      }
      rooms.add(id)
    }
    return true
  }

  // Use the same public projection as the invitation. The host's id is the
  // room key, and all devices sort the other cards identically.
  function roster(room) {
    return sortCards(room.id, [room.me, ...room.others])
  }

  function players(room) {
    const finished = roster(room).filter(p => p.scores.length === 3)
    return finished.length ? publicCards(finished) : []
  }

  function review(book, cards) {
    const incoming = publicCards(cards)
    if (!incoming || !valid(book)) return { status: 'conflict', room: null, additions: [] }
    const room = book.find((r) => r.id === incoming[0].id)
    if (!room)
      return { status: incoming.length === rules.size ? 'full' : 'join', room: null, additions: incoming }

    // An old link may omit recently received results. Merge by id only, and
    // reject the entire batch if any known player has a different scorecard.
    const known = [room.me, ...room.others]
    const additions = []
    for (const seat of incoming) {
      const saved = known.find((p) => p.id === seat.id)
      if (!saved) additions.push(seat)
      else if (link.encode([saved]) !== link.encode([seat]))
        return { status: 'conflict', room, additions: [] }
    }
    if (known.length + additions.length > rules.size) return { status: 'full', room, additions }
    return { status: additions.length ? 'merge' : 'same', room, additions: additions.sort(byId) }
  }

  function create(book, s, id, now, format = 2, playoff) {
    if (!valid(book) || book.length === limit || book.some((room) => room.id === id)) return null
    if (![2, 3, 4, 5].includes(format)) return null
    const me = rules.start(s, id, id, now, 2, format, playoff)
    if (link.format(me) !== format) return null
    if (!validTime(now) || !validLocal(me, id)) return null
    return [{ id, me, others: [], updated: now }, ...book]
  }

  function join(book, s, cards, id, now, playoff) {
    const { status, additions } = review(book, cards)
    if (status !== 'join' || book.length === limit || additions.some((seat) => seat.id === id)) return null
    const host = additions[0]
    const me = rules.start(s, host.id, id, now, host.rules ?? 1, link.format(host), playoff)
    if (link.format(me) !== link.format(host)) return null
    if (!validTime(now) || !validLocal(me, host.id)) return null
    const others = sortCards(host.id, additions)
    return [{ id: host.id, me, others, updated: now }, ...book]
  }

  function update(book, room, now) {
    if (!validTime(now)) return null
    return [{ ...room, updated: now }, ...book.filter((r) => r.id !== room.id)]
  }

  function merge(book, cards, now) {
    const { status, room, additions } = review(book, cards)
    if (status !== 'merge') return null
    const others = sortCards(room.id, [...room.others, ...additions])
    return update(book, { ...room, others }, now)
  }

  function play(book, roomId, holeIndex, pick, focused, now) {
    if (!valid(book)) return null
    const room = book.find((r) => r.id === roomId)
    if (!room || room.me.scores.length !== holeIndex) return null
    const me = rules.play(roomId, room.me, pick, focused)
    return me ? update(book, { ...room, me }, now) : null
  }

  return { limit, create, join, review, merge, play, roster, players, valid, validLocal }
})()
if (typeof module !== 'undefined') module.exports = FriendlyBook
