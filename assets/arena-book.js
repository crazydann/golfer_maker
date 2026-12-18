'use strict'

// A fixture owns a course, not a golfer. Both phones derive the same layout
// from the published start and room id. Never trust a separately reported score.
const ArenaBook = (() => {
  const T = typeof module === 'undefined' ? TourMatch : require('./tour-match.js')
  const B = typeof module === 'undefined' ? TourBook : require('./tour-book.js')
  const day = 86400000, korea = 9 * 3600000
  const date = ms => Math.floor((ms + korea) / day)
  const monday = ms => date(ms) - (date(ms) + 3) % 7
  const deadline = week => (week + 7) * day - korea
  const prize = rank => rank <= 3 ? [50, 30, 20][rank - 1] : rank <= 10 ? 10 : 3
  const fee = id => id.startsWith('w') ? 10 : 3
  const weekId = week => 'w' + week
  const ends = room => room.week ? deadline(room.week) : room.createdAt + 2 * day
  function course(room) {
    const start = room.week || date(room.createdAt)
    const seed = room.week ? T.dailySeed(start) : parseInt(room.id.slice(0, 8), 16) || 1
    return { seed, day: start, daily: false }
  }
  function card(room, uid) {
    const c = room.cards?.[uid] && B.decode(room.cards[uid])
    const meta = course(room)
    return c && !c.daily && c.seed === meta.seed && c.day === meta.day ? c : null
  }
  // Shared ranks split the purses of all occupied places. Never break a tie
  // by joining earlier or by an invisible nearest-pin tie breaker.
  function standings(scores) {
    const rows = scores.slice().sort((a, b) => a.score - b.score)
    for (let i = 0; i < rows.length;) {
      let j = i, total = 0
      while (j < rows.length && rows[j].score === rows[i].score) total += prize(++j)
      const reward = Math.floor(total / (j - i))
      for (let k = i; k < j; k++) rows[k] = { ...rows[k], rank: i + 1, reward }
      i = j
    }
    return rows
  }
  const final = status => ['complete', 'expired', 'cancelled', 'declined', 'invalid'].includes(status)
  function row(room, uid, now, round) {
    const { id, host, to, names, players, done, week } = room
    const kind = week ? 'weekly' : to ? 'friend' : 'public'
    const member = players.includes(uid)
    const rival = week ? null : players.find(p => p !== uid) || to || null
    const sent = done.includes(uid)
    const closed = now >= ends(room)
    const mine = card(room, uid)
    const out = {
      id, kind, joined: member, uid: rival, name: names[rival] || null, ends: ends(room), players: players.length,
      finished: done.length, sent, holes: sent ? 18 : round?.holes.filter(h => h.strokes).length || 0,
      rank: null, result: null, reward: null, leaders: [], mine: mine ? T.gross(mine) :
        T.done(round) ? T.gross(round) : null, other: null,
    }
    if (room.aliasInvite === true) out.aliasInvite = true
    if (['cancelled','declined'].includes(room.status)) out.status = room.status
    else if (week && !member) out.status = players.length >= 20 || closed ? 'full' : 'available'
    else if (!week && done.length === 2 && member) {
      const other = card(room, rival)
      if (mine && other) {
        out.status = 'complete'
        out.other = T.gross(other)
        out.result = out.mine === out.other ? 'tie' : out.mine < out.other ? 'win' : 'loss'
        out.reward = { win: 6, tie: 3, loss: 0 }[out.result]
      } else out.status = 'invalid'
    } else if (week && (closed || done.length === 20)) {
      const valid = done.flatMap(p => {
        const entry = card(room, p)
        return entry ? [{ name: names[p], me: p === uid, score: T.gross(entry) }] : []
      })
      out.leaders = standings(valid)
      const own = out.leaders.find(s => s.me)
      if (own) {
        out.status = 'complete'
        out.rank = own.rank
        out.reward = own.reward
      } else out.status = sent ? 'invalid' : 'expired'
    } else if (closed) out.status = 'expired'
    else if (!member) out.status = to === uid ? 'invited' : 'open'
    else if (out.holes === 18 && !sent) out.status = 'unsent'
    else if (!week && host === uid && players.length === 1) out.status = 'waiting'
    else out.status = sent ? 'submitted' : 'play'
    if (final(out.status) && out.reward === null && member) out.reward = fee(id)
    return out
  }

  // The hold and the displayed balance always go into the same season save.
  // Only a recorded hold can be released, even if a result is fetched twice.
  function reserve(wallet, id, startedAt = Date.now()) {
    if (wallet.money < fee(id) || Object.hasOwn(wallet.holds, id) ||
        !/^(?:[a-f0-9]{32}|w\d{1,6})$/.test(id)) return null
    return { money: wallet.money - fee(id), holds: { ...wallet.holds, [id]: { pending: true, startedAt } } }
  }
  function reconcile(wallet, rows, { checkedAt, rejected } = {}) {
    const holds = { ...wallet.holds }, changes = []
    let money = wallet.money
    for (const [id, entry] of Object.entries(holds)) {
      const r = rows.find(x => x.id === id)
      // Missing seats can be requests still in flight. A known rejection may
      // be released after a fresh read. Interrupted sessions (including old
      // saves without a timestamp) get a grace period on the server clock.
      if (!r?.joined) {
        if (!entry.pending) continue
        if (rejected !== id) {
          if (!Number.isFinite(checkedAt)) continue
          if (!Number.isFinite(entry.startedAt)) {
            holds[id] = { ...entry, startedAt: checkedAt }
            continue
          }
          if (checkedAt - entry.startedAt < 5 * 60000) continue
        }
      } else if (!final(r.status)) {
        if (entry.pending) holds[id] = { pending: false, round: entry.round }
        continue
      }
      const complete = r?.joined && r.status === 'complete'
      const delta = complete ? r.reward : fee(id)
      if (!Number.isInteger(delta) || delta < 0 || delta > (fee(id) === 3 ? 6 : 50)) continue
      delete holds[id]
      money += delta
      changes.push({ id, delta, type: !complete ? 'refund' : r.kind, result: r?.result })
    }
    return { money, holds, changes }
  }
  function record(rows, opponent = null) {
    const played = rows.filter(r => r.result && (!opponent || r.uid === opponent))
    return { wins: played.filter(r => r.result === 'win').length, ties: played.filter(r => r.result === 'tie').length,
      losses: played.filter(r => r.result === 'loss').length }
  }
  function awards(room, uid, previous) {
    const cards = room.done.map(p => card(room, p)).filter(Boolean)
    const mine = card(room, uid)
    if (!mine) return []
    const putts = c => c.holes.reduce((n, h) => n + h.putts, 0)
    const saves = c => c.holes.filter(h => h.strokes === h.par && h.before > h.par - 2).length
    const result = []
    if (putts(mine) === Math.min(...cards.map(putts))) result.push('최소 퍼트')
    const prior = previous && card(previous, uid)
    if (prior && T.gross(prior) > T.gross(mine)) result.push('지난주보다 ' + (T.gross(prior) - T.gross(mine)) + '타 단축')
    if (saves(mine) && saves(mine) === Math.max(...cards.map(saves))) result.push('최다 파 세이브')
    return result
  }
  function cooldown(rows, now) {
    const missed = rows.filter(r => r.kind === 'public' && r.status === 'expired' &&
      r.joined && r.players === 2 && !r.sent && r.ends > now - 7 * day)
    if (missed.length < 2) return 0
    const last = Math.max(...missed.map(r => r.ends))
    return Math.max(0, Math.min(120, 30 * (missed.length - 1)) - Math.floor((now - last) / 60000))
  }
  function stats(values, rounds) {
    const [power, accuracy, putting, stamina] = values
    const cards = rounds.filter(c => T.done(c) && !c.daily).slice(0, 10)
    const holes = cards.flatMap(r => r.holes)
    const average = cards.reduce((sum, r) => sum + T.gross(r), 0) / cards.length
    const gir = holes.filter(h => h.before <= h.par - 2).length
    return { power, accuracy, putting, stamina, rounds: cards.length, average: Math.round(average) || 0,
      gir: Math.round(gir * 100 / holes.length) || 0,
      putts: Math.round(holes.reduce((n, h) => n + h.putts, 0) * 100 / holes.length) || 0 }
  }
  return { date, monday, deadline, fee, prize, weekId, ends, course, card, standings, row, final, reserve, reconcile, record, awards, cooldown, stats }
})()
if (typeof module !== 'undefined') module.exports = ArenaBook
