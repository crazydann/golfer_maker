'use strict'

// The normal 18-hole controls save into the season during competition. Links,
// practice rounds and this player's reserved entries have independent storage.
const Arena = (() => {
  const B = ArenaBook
  const V = ArenaView
  const account = () => MemberView.profile()?.uid
  const ready = uid => !!uid && account() === uid && !creating && state.phase === 'plan' && !staleSeason()
  const imports = () => import('./arena-api.js')
  const now = () => Date.now() + offset
  let data, owner, offset = 0, draft, operation, sequence = 0, syncError, shared, comparison
  const rooms = () => data && owner === account() ? [...data.mine, ...data.open, ...data.weeks] : []
  const room = id => rooms().find(r => r.id === id)
  const wallet = () => ({ money: state.money, holds: state.journey?.arena?.uid === account() ?
    state.journey.arena.holds || {} : {} })
  const round = id => wallet().holds[id]?.round
  const unsettled = () => !!Object.keys(state.journey?.arena?.holds || {}).length
  const blocked = uid => !!uid && (!SocialView.relationsReady() || SocialView.blocked(uid))
  function toRow(r) {
    const entry = B.row(r, account(), data.now, round(r.id))
    // A previous release could replace the local golfer without clearing the
    // server seat. Never charge a second fee or offer a shot we cannot save.
    if (entry.joined && !B.final(entry.status) && !wallet().holds[r.id]) entry.status = 'restore'
    if (r.week && entry.status === 'complete') {
      const prior = data.weeks.find(last => last.week === r.week - 7)
      entry.awards = B.awards(r, account(), prior)
    }
    return entry
  }
  const publicStats = s => s && ({ ...s, putts: s.rounds ? s.putts / 100 : null,
    gir: s.rounds ? s.gir : null, average: s.rounds ? s.average : null })
  let rows = [], localStats
  function ownRows() {
    if (!owner || owner !== account()) return []
    const { holds } = wallet()
    return rows.flatMap(r => {
      if (!r.joined && (blocked(r.uid) || holds[r.id]?.pending)) return []
      // The sender can still cancel an unanswered invitation to recover the
      // fee. Once both players joined, neither player's round is interrupted.
      if (r.joined && r.kind === 'friend' && r.players === 1 && holds[r.id] &&
          !B.final(r.status) && blocked(r.uid)) return { ...r, name: null, status: 'withdraw' }
      return r
    })
  }
  const visible = id => ownRows().find(r => r.id === id)
  // A one-round average reveals the exact score. Both shared snapshots
  // require a confirmed result, even when the member has already submitted.
  function cards({ includeUnsettled = false } = {}) {
    let practice = []
    try {
      const key = TourBook.storageKey(account(), localStorage.getItem('gm-session'))
      practice = TourBook.read(localStorage, key).rows.map(entry => entry.round)
    } catch { /* A damaged local practice shelf must not overwrite a scorecard. */ }
    const settled = !includeUnsettled && new Set(ownRows().filter(r => r.status === 'complete').map(r => r.id))
    const league = rooms().filter(r => r.done.includes(account()) &&
      (!settled || settled.has(r.id))).map(r => B.card(r, account()))
    return [...practice, ...league].filter(Boolean).sort((a, b) => b.day - a.day)
  }
  function personal() {
    const rounds = cards().filter(r => !r.daily && TourMatch.done(r))
    const summary = B.stats(state.stats, rounds)
    const recent = ownRows().filter(r => r.result).sort((a, b) => b.ends - a.ends)
    const latest = rounds[0]
    const gear = state.clubJobs
    return {
      level: g.level(state), average: summary.average, rounds: summary.rounds,
      distance: Math.round(ClubGear.value(0, gear?.levels?.[0] || 1, ClubGear.bonus(gear?.gear))),
      ...B.record(recent), form: recent.slice(0, 5).map(r => ({win:'W', tie:'D', loss:'L'})[r.result]).join(''),
      ghost: latest ? Ghost.card({seed: latest.seed, day: latest.day, daily: false,
        scores: latest.holes.map(h => h.strokes)}) : null,
    }
  }
  function recent() {
    const result = new Map()
    for (const r of ownRows()) {
      if (r.kind === 'public' && r.result && !blocked(r.uid) && !result.has(r.uid))
        result.set(r.uid, { uid: r.uid, name: r.name })
      if (result.size === 5) break
    }
    return [...result.values()]
  }
  function rival(uid) {
    const all = ownRows()
    const entry = all.find(r => r.uid === uid && r.kind === 'friend' && !B.final(r.status))
    return { ...B.record(all, uid), canPlay: !!entry && actionable(entry), pending: entry?.status === 'unsent' ? 'play' : entry?.status,
      mine: owner === account() ? localStats : null,
      other: owner === account() && comparison?.uid === uid ? comparison.value : null }
  }
  const actionable = r => ['invited','play','unsent'].includes(r.status) || r.status === 'waiting' && !r.sent
  const pending = () => ownRows().some(actionable)
  const sharing = () => owner === account() ? shared : null
  function commit(uid, next) {
    if (!ready(uid) || !next || next.money < 0) return false
    const previous = state.journey, before = state.money
    state.journey = { ...previous, arena: { uid, holds: next.holds } }
    state.money = next.money
    if (save()) {
      if (before !== state.money) renderHeader()
      return true
    }
    state.journey = previous
    state.money = before
    usage.record('arena_save_failed')
    return false
  }
  function reportRefund() {
    usage.record('arena_refunded')
  }
  function settle(uid, rejected) {
    const current = wallet()
    const next = B.reconcile(current, rows, { checkedAt: data.now, rejected })
    if (!next.changes.length && !Object.keys(current.holds).some(id => next.holds[id] !== current.holds[id])) return
    if (!commit(uid, next)) throw Error('storage')
    for (const item of next.changes) {
      const band = item.result
      if (item.type === 'refund') reportRefund()
      else if (item.type === 'weekly') usage.record('weekly_reward_claimed')
      else usage.record('arena_settled', { result_band: band })
    }
    if (next.changes.length) {
      const total = next.changes.reduce((sum, r) => sum + r.delta, 0)
      toast(next.changes.every(r => r.type === 'refund') ? '참가비 ' + money(total) + '를 돌려받았어요.' :
        '경기 정산 완료 · ' + money(total) + ' 수령')
    }
  }
  function reason(error) {
    if (error?.message === 'pending') return '다른 창에서 참가비를 확인하고 있어요. 잠시 후 새로고침해 주세요.'
    if (error?.message === 'cooldown') return '친구가 아닌 같은 골퍼에게는 24시간에 한 번만 신청할 수 있어요. 수락 대기 중인 초대는 대결함에서 확인하세요.'
    if (error?.message === 'storage') return '골퍼 저장을 확인해 주세요. 동기화 후 다시 확인할 수 있어요.'
    if (error?.code === 'permission-denied') return '현재 18홀 대결 서버가 준비 중이에요. 무료 18홀은 바로 즐길 수 있어요.'
    return '경기 상태를 확인할 수 없어요. 연결을 확인한 뒤 새로고침해 주세요.'
  }
  // Do not queue a second tab behind a suspended phone. The hold in the
  // season save survives tab closure and protects browsers without Web Locks.
  function exclusive(uid, action = () => {}) {
    if (!navigator.locks?.request) return action()
    return navigator.locks.request('golfer-maker:arena:' + uid, { ifAvailable: true }, lock => {
      if (!lock) throw Error('pending')
      return action()
    })
  }
  async function load(uid, other, pendingOnly = false, rejected) {
    if (!ready(uid) || !MemberView.api()?.member || !navigator.onLine) return false
    const run = ++sequence
    if (other) comparison = null
    const api = await imports()
    const holds = Object.keys(wallet().holds)
    const ids = pendingOnly && (owner !== uid || !data) ? holds : undefined
    // Check before taking a snapshot and lock again to apply it. A background
    // read must not occupy the wallet while the member opens the lobby.
    if (holds.length) await exclusive(uid)
    if (!ready(uid) || run !== sequence) return false
    const [latest, self, opponent] = await Promise.all([
      api.list(uid, B.monday(now()), ids), api.stats(uid, uid), other && api.stats(uid, other),
      SocialView.waitForList(),
    ])
    const apply = () => {
      if (run !== sequence || !ready(uid)) return false
      data = latest
      offset = latest.now - Date.now()
      owner = uid
      rows = rooms().map(toRow)
      if (other) comparison = { uid: other, value: publicStats(opponent) }
      else comparison = null
      shared = !!self
      localStats = publicStats(B.stats(state.stats, cards({ includeUnsettled: true })))
      settle(uid, rejected)
      syncError = null
      schedule()
      return true
    }
    return holds.length ? exclusive(uid, apply) : apply()
  }
  async function refresh(other, pendingOnly = false) {
    if (operation) return false
    try { return await load(account(), other, pendingOnly) }
    catch (err) {
      syncError = reason(err)
      return false
    }
  }
  function currentWeek() {
    const week = B.monday(data.now)
    const id = B.weekId(week)
    if (wallet().holds[id]?.pending) return { id, kind: 'weekly', status: 'checking', ends: B.deadline(week) }
    return visible(id) || (data.weekly?.id === id ? toRow(data.weekly) :
      { id, kind: 'weekly', status: 'available', ends: B.deadline(week), players: 0 })
  }
  function lobby(notice) {
    const list = ownRows()
    const current = currentWeek()
    if (Object.values(wallet().holds).some(hold => hold.pending))
      notice = '참가비를 확인 중이에요. 잠시 후 새로고침하면 참가 여부와 반환 내역을 확인할 수 있어요.'
    V.lobby({ balance: state.money, ...B.record(list), week: current, cooldown: B.cooldown(list, data.now),
      rows: list.filter(r => r.id !== current.id), notice })
  }
  function unavailable(text) {
    V.lobby({ balance: state.money, notice: text || syncError || reason() })
  }
  function guest() {
    show('18홀 대결', `<section class="arena" id="arena-hub">
      <div class="ar-cover"><small>18홀 · 파72</small><h3>같은 코스, 다른 시간</h3>
      <p>친구 또는 다른 회원과 48시간 안에 따로 쳐요. 둘 다 완주하면 점수가 열려요.</p></div>
      <p>가입하면 1대1 전적을 저장하고 매주 20명이 겨루는 클럽 오픈에 참가할 수 있어요.</p>
      <button class="primary" data-do="member">가입 · 로그인</button>
      <button class="secondary" data-do="tourHub">가입 없이 무료 18홀 치기</button></section>`)
  }
  // A response can arrive after a member has gone back to training or switched
  // accounts. Settle confirmed entries but never reopen the old dialog.
  async function run(action, then, reservation) {
    if (operation) return
    const uid = account()
    if (!uid) return guest()
    if (!ready(uid)) return
    ++sequence
    V.lobby({ balance: state.money, loading: true })
    const screen = $('arena-hub')
    const onScreen = () => ready(uid) && popup.open && screen.isConnected
    operation = true
    try {
      if (!navigator.onLine || !MemberView.api()?.member) throw Error('unavailable')
      if (action) await action(await imports(), uid)
      reservation = null
      const ok = await load(uid)
      operation = false
      if (onScreen()) {
        if (ok) then ? then() : lobby()
        else unavailable()
      }
    } catch (err) {
      if (!ready(uid)) return
      usage.record('arena_sync_failed')
      const message = reason(err)
      // A timed-out transaction may have committed. Ask the server before
      // releasing its hold. A failed read never credits the wallet.
      let ok = false
      if (action && !['storage', 'pending'].includes(err.message)) {
        const denied = ['permission-denied', 'failed-precondition', 'not-found', 'aborted'].includes(err.code) ||
          (!err.code && ['cooldown', 'unavailable'].includes(err.message))
        try { ok = await load(uid, null, false, denied ? reservation : null) } catch {}
      }
      if (onScreen()) ok ? lobby(err.message === 'cooldown' ? message : '경기 상태가 바뀌었어요. 목록을 다시 확인해 주세요.') : unavailable(message)
    } finally { operation = false }
  }
  function hub() {
    draft = null
    return run()
  }
  function openListing(id) {
    draft = null
    return run(null, () => {
      const listing = visible(id)
      if (listing?.status === 'open' && listing.kind === 'public') prepare('public', null, listing)
      else lobby('모집이 끝났어요. 다른 경기를 골라 주세요.')
    })
  }
  function beforeRestart() {
    if (!unsettled()) return false
    if (ready(state.journey.arena.uid) && !operation) {
      run(null, () => lobby(unsettled()
        ? '참가비를 낸 경기가 있어요. 경기와 정산을 마친 뒤 선수를 바꿀 수 있어요.'
        : '정산이 끝났어요. 설정에서 새 선수로 시작할 수 있어요.'))
    } else {
      const note = document.createElement('p')
      note.role = 'status'
      note.textContent = state.phase === 'end' ? '18홀 정산이 남았어요. 이 선수로 다음 시즌을 이어 주세요.'
        : operation ? '참가비를 확인하고 있어요. 잠시 후 선수를 바꿔 주세요.'
        : '참가한 계정으로 로그인해 온라인 18홀 정산을 확인해 주세요.'
      popup.querySelector('[data-do=restart]')?.replaceWith(note)
    }
    return true
  }
  let viewing
  function detail(id) {
    const row = visible(id)
    if (!row) return hub()
    viewing = id
    V.detail(row)
  }
  function relationsChanged() {
    if (operation || !popup.open || !ready(account())) return
    const lounge = popup.querySelector('.lounge')
    if (lounge) {
      lounge.outerHTML = Lounge.menu()
      return DailyActions.paint(popup)
    }
    const shortcut = $('social')?.querySelector('[data-do=arenaHub]')
    if (shortcut) {
      shortcut.dataset.task = pending() ? 'friends' : 'none'
      DailyActions.paint(shortcut.parentElement)
    }
    if (!data || owner !== account()) return
    if ($('arena-inbox')) V.inbox(ownRows())
    else if ($('arena-hub')) lobby()
    else if ($('arena-detail')) {
      const row = visible(viewing)
      if (!row) lobby()
      else if (row.kind === 'friend' && (row.players === 1 || row.status === 'complete')) V.detail(row)
    } else if ($('arena-setup') && blocked(draft?.opponent)) {
      draft = null
      lobby('지금은 이 대결에 참가할 수 없어요.')
    }
  }
  function prepare(kind, to, row, directoryName) {
    if (operation || !ready(owner)) return
    if (kind === 'public' && B.cooldown(ownRows(), data.now)) return hub()
    const name = directoryName || (to ? SocialView.friendName(to) : row?.name)
    if (to && !name) return SocialView.actions.social()
    const opponent = to || row?.uid
    if (blocked(opponent)) return lobby()
    draft = { uid: owner, kind, to, name, opponent, direct: !!directoryName, aliasInvite: !!row?.aliasInvite, id: row?.id,
      ends: row?.ends || (kind === 'weekly' ? B.deadline(B.monday(data.now)) : now() + 172800000) }
    V.setup({ ...draft, balance: state.money })
  }
  function direct(profile) {
    if (!profile || !profile.uid || SocialView.blocked(profile.uid)) return
    const accepted = SocialView.connection(profile.uid) === 'accepted'
    friend(profile.uid, accepted ? null : profile.nickname)
  }
  function friend(uid, directoryName) {
    const resolve = !directoryName && !SocialView.friendName(uid) ? () => SocialView.resolveFriend(uid) : null
    return run(resolve, () => {
      const entry = ownRows().find(r => r.kind === 'friend' && r.uid === uid && !B.final(r.status))
      if (entry) detail(entry.id)
      else prepare('friend', uid, null, directoryName)
    })
  }
  function weekly() {
    if (!data || !ready(owner)) return hub()
    const row = currentWeek()
    if (row.status !== 'available') {
      viewing = row.id
      return V.detail(row)
    }
    prepare('weekly')
  }
  function confirm() {
    if (!draft || !ready(draft.uid) || !$('arena-setup') || operation) return
    const request = draft
    draft = null
    if (blocked(request.opponent) || now() >= request.ends || (request.kind === 'public' && B.cooldown(ownRows(), data.now))) return hub()
    const cup = request.kind === 'weekly'
    const week = B.monday(data.now)
    const id = request.id || (cup ? B.weekId(week) : crypto.randomUUID().replaceAll('-', ''))
    return run((api, uid) => exclusive(uid, async () => {
      if (!ready(uid) || blocked(request.opponent)) throw Error('unavailable')
      const next = B.reserve(wallet(), id, now())
      if (!next || !commit(uid, next)) throw Error('storage')
      // If the member backup fails, no room request was sent. Reverse just this
      // hold, preserving unrelated purchases made while storage was pending.
      let synced = false
      try { synced = await MemberView.syncArena(uid) } catch {}
      if (!synced || !ready(uid) || blocked(request.opponent)) {
        const current = wallet()
        if (ready(uid) && current.holds[id]?.pending) {
          const holds = { ...current.holds }
          delete holds[id]
          if (commit(uid, { holds, money: current.money + B.fee(id) })) reportRefund()
        }
        throw Error(synced ? 'unavailable' : 'storage')
      }
      if (cup) await api.enterWeek(uid, week)
      else if (request.id) await api.join(uid, id)
      else await api.create(uid, id, request.to, request.direct ? request.name : undefined)
      if (!ready(uid)) return
      usage.record('arena_reserved')
      if (request.to) usage.record('arena_invited')
      if (request.direct) usage.record('golfer_invited')
      if (request.id) usage.record('arena_matched')
    }), () => detail(id), id)
  }
  function play(id) {
    const r = room(id)
    const saved = round(id)
    if (!r || !visible(id) || !wallet().holds[id] || !actionable(visible(id)) || now() >= B.ends(r)) return hub()
    if (saved && (!TourMatch.valid(saved) || TourMatch.done(saved))) return detail(id)
    TourView.competition({ id, ...B.course(r), type: r.week ? 'weekly' : 'duel' }, saved)
  }
  function saveRound(id, value) {
    const r = room(id)
    const { holds, money } = wallet()
    if (!r || !holds[id] || !ready(owner) || now() >= B.ends(r)) {
      hub()
      return false
    }
    const ok = commit(owner, { money, holds: { ...holds, [id]: { pending: false, round: value } } })
    if (!ok) toast('샷을 저장하지 못했어요. 저장 공간을 확인해 주세요.')
    return ok
  }
  function submit(id) {
    if (operation) return
    const saved = round(id)
    const row = visible(id)
    if (!room(id) || !row || row.sent || !TourMatch.done(saved) || !TourMatch.valid(saved)) return detail(id)
    const hash = TourBook.encode(TourMatch.card(saved))
    return run(async (api, uid) => {
      await api.submit(uid, id, hash)
      if (ready(uid)) usage.record('arena_score_sent')
    }, () => detail(id))
  }
  function returnTo(id) {
    // Leave an unsent score on the device. Only a review returns to the result.
    return visible(id)?.sent ? run(null, () => detail(id)) : hub()
  }
  function review(id) {
    const r = room(id)
    const row = visible(id)
    if (!r || row.status !== 'complete') return
    TourView.competitionReview(id, B.card(r, account()), r.week ? null : B.card(r, row.uid))
  }
  function shareStats() {
    if (shared == null || !ready(owner)) return
    const value = shared ? null : B.stats(state.stats, cards())
    return run(async (api, uid) => {
      await api.shareStats(uid, value)
      if (!ready(uid)) return
      if (value) usage.record('arena_stats_shared')
      else usage.record('arena_stats_hidden')
    }, () => SocialView.actions.social())
  }
  const useId = fn => (_, __, id) => fn(id)
  const respond = (id, cancel) => run(async (api, uid) => {
    if (cancel) {
      await api.cancel(uid, id)
      if (ready(uid)) usage.record('arena_cancelled')
    } else {
      await api.decline(uid, id)
      if (ready(uid)) usage.record('arena_declined')
    }
  })
  return { refresh, recent, rival, sharing, pending, saveRound, returnTo, submit, direct, openListing, history: ownRows, personal,
    unsettled, beforeRestart, relationsChanged,
    actions: {
      arenaHub: hub, arenaFriend: useId(friend), arenaPublic: () => prepare('public'),
      arenaInbox: () => run(null, () => V.inbox(ownRows())),
      arenaWeekly: () => $('arena-hub') ? weekly() : run(null, weekly),
      arenaDetail: useId(detail), arenaJoin: useId(id => {
        const r = visible(id)
        if (!r || !['invited', 'open'].includes(r.status)) return hub()
        prepare(r.kind, null, r)
      }),
      arenaConfirm: confirm, arenaPlay: useId(play), arenaSubmit: useId(submit), arenaReview: useId(review),
      arenaCancel: useId(id => respond(id, true)), arenaDecline: useId(id => respond(id, false)),
      arenaShareStats: shareStats,
    },
  }
})()
