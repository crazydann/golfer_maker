'use strict'

// Friend counts and requests come only from this member’s relationships.
// A public golfer card never grants friendship or access to shared stats.
const SocialView = (() => {
  const me = () => MemberView.profile()
  const api = () => MemberView.api()
  const names = new Map()
  const profileReads = new Map()
  let directoryRead
  const relations = new Map()
  const hidden = new Set()
  const requests = new Map()
  const previews = new Map()
  const replying = new Set()
  const invited = new Map()
  const pageSize = 10
  let owner, unsubscribe, listener = 0, ready = false, warning = ''
  let limit = pageSize, selected, roomId, retryRematch, busy = false
  let pins = new Set(), onlyPins = false
  // Match an impression to this in-memory friend object only. Do not persist
  // any lookup table or attach the opponent or day to the event.
  let recapDays = new WeakMap()
  const forgetRecaps = () => { recapDays = new WeakMap() }
  window.addEventListener('consentchange', forgetRecaps)
  window.addEventListener('offline', forgetRecaps)
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const incoming = uid => {
    const rel = relations.get(uid)
    return rel?.status === 'pending' && rel.from === uid
  }
  const isFriend = uid => relations.get(uid)?.status === 'accepted'
  const blocked = uid => owner === me()?.uid && (hidden.has(uid) || relations.get(uid)?.status === 'blocked')
  const connection = uid => {
    if (owner !== me()?.uid || blocked(uid)) return ''
    const status = relations.get(uid)?.status
    return status === 'accepted' || status === 'pending' ? status : ''
  }
  const friendName = uid => owner === me()?.uid && isFriend(uid) ? names.get(uid)?.nickname : undefined
  const visible = invite => previews.get(invite.room)?.open && isFriend(invite.from) && !replying.has(invite.room)
  const inbox = () => [...requests.values()].filter(visible)
  const playable = e => OnlineBook.pending(e) || OnlineBook.dirty(e)
  const inPlay = () => owner && OnlineSync.rooms().some(e => e.uid === owner &&
    playable(e) && Object.keys(e.players).some(isFriend))
  const pending = () => inbox().length > 0 || [...relations.keys()].some(incoming) || !!inPlay()
  const summary = () => {
    const invites = inbox().length
    const friends = [...relations.keys()].filter(incoming).length
    return [invites && '대결 초대 ' + invites + '건', friends && '친구 신청 ' + friends + '건'].filter(Boolean).join(' · ')
  }
  const teaser = () => summary() || (inPlay() ? '친구와 진행 중인 경기' : '친구 찾기 · 대결 초대')
  const action = () => pending() ? 'friends' : 'none'
  const countLabel = () => {
    if (!me()) return '0명'
    if (!ready || owner !== me().uid) return warning || !navigator.onLine ? '—' : '…'
    return [...relations.keys()].filter(isFriend).length + '명'
  }
  const linkHint = () => pending() ? teaser() : !me() ? '가입 후 친구 추가' : '친구 찾기 · 초대'
  // Pins belong to this member on this device. A relationship removed on
  // another device should not reappear as pinned when it is created again.
  const pinsKey = () => 'golfer-maker-pins-1-' + owner
  function restorePins() {
    let stored
    try { stored = JSON.parse(localStorage.getItem(pinsKey())) } catch { return }
    if (!Array.isArray(stored)) return
    pins = new Set(stored.filter(isFriend))
    if (stored.length !== pins.size) {
      try { localStorage.setItem(pinsKey(), JSON.stringify([...pins])) } catch {}
    }
  }
  function togglePin() {
    const uid = selected?.uid
    const control = $('social')?.querySelector('[data-do=socialPin]')
    if (!control || !isFriend(uid) || owner !== me()?.uid) return
    const next = new Set(pins)
    if (next.has(uid)) next.delete(uid)
    else next.add(uid)
    try { localStorage.setItem(pinsKey(), JSON.stringify([...next])) }
    catch {
      usage.record('friend_pin_save_failed')
      return fail('고정 상태를 저장하지 못했어요. 기기의 저장 공간을 확인하세요.')
    }
    pins = next
    if (!pins.size) onlyPins = false
    $('social').querySelector('[role=alert]').textContent = ''
    control.setAttribute('aria-pressed', String(pins.has(uid)))
    control.querySelector('span').textContent = pins.has(uid) ? '고정 해제' : '상단 고정'
    usage.record('friend_pin_changed')
  }
  function filterPins() {
    onlyPins = !onlyPins
    limit = pageSize
    drawList()
    $('social-list')?.querySelector('[data-do=socialFilter]')?.focus({ preventScroll: true })
    usage.record('friend_filter_selected')
  }
  // Only this account's confirmed in-app sends are recoverable. Never infer
  // an invitation from the number of players or an exported link. Keep the
  // document keys here on this device, not in the season or public room.
  const outboxKey = () => 'golfer-maker-sent-1-' + owner
  const outboxLimit = OnlineBook.limit * (Friendly.size - 1)
  function saveOutbox() {
    try {
      if (invited.size) localStorage.setItem(outboxKey(), JSON.stringify([...invited.keys()]))
      else localStorage.removeItem(outboxKey())
    } catch { /* The open page can still follow this invitation in memory. */ }
  }
  function restoreOutbox() {
    try {
      const keys = JSON.parse(localStorage.getItem(outboxKey()))
      if (Array.isArray(keys)) for (const key of keys.slice(-outboxLimit)) {
        if (typeof key !== 'string' || !/^[0-9a-f]{32}~[A-Za-z0-9_-]{1,128}$/.test(key)) continue
        const [token, to] = key.split('~')
        if (!invited.has(key)) invited.set(key, { token, to })
      }
    } catch { /* Missing device history does not affect play. */ }
  }
  function waitingSeat(entry, to) {
    return entry && entry.uid === owner && entry.me.id === 1 && OnlineBook.inviteOpen(entry) && !OnlineBook.full(entry) &&
      !entry.players[to] && isFriend(to)
  }
  function outgoing(entry) {
    const counts = { pending: 0, accepted: 0, declined: 0, checking: 0, error: 0 }
    for (const { token, to, status } of invited.values()) {
      if (token !== entry.token || !waitingSeat(entry, to)) continue
      counts[status || 'checking']++
      // Only a cached public nickname belongs in the private match card.
      // Opening the match list must not initiate profile lookups.
      const friend = names.get(to)
      if (status === 'pending' && !counts.nickname && friend?.nickname && friend.number !== '—')
        counts.nickname = esc(friend.nickname)
    }
    return counts
  }
  function forgetInvite(key) {
    invited.get(key)?.stop?.()
    invited.delete(key)
  }
  function watchReply(key, invite) {
    if (invite.stop || invite.status === 'accepted' || invite.status === 'declined' ||
        document.hidden || !navigator.onLine) return
    const version = listener
    const current = () => version === listener && invited.get(key) === invite && owner === me()?.uid
    const changed = status => {
      if (!current() || invite.status === 'accepted' || invite.status === 'declined') return
      // A failed retry also ends its subscription.
      if (status === invite.status && status !== 'error') return
      if (status === 'absent') {
        forgetInvite(key)
        saveOutbox()
      } else {
        invite.status = status
        if (status !== 'pending') {
          invite.stop?.()
          invite.stop = null
        }
      }
      repaint()
      OnlineView.invitesChanged(invite.token)
      // A reply can precede a roster snapshot when the host left the room.
      if (status === 'accepted') OnlineSync.refresh(true)
    }
    const failed = () => changed('error')
    try { invite.stop = api().watchChallenge(invite.to, invite.token, changed, failed) }
    catch { failed() }
  }
  function pruneInvites() {
    const count = invited.size
    for (const [key, { token, to }] of invited) {
      if (!waitingSeat(OnlineSync.byToken(token), to)) forgetInvite(key)
    }
    if (count === invited.size) return false
    saveOutbox()
    return true
  }
  function roomsChanged() {
    if (!ready || !owner) return
    pruneInvites()
    if (popup.open && $('social-list')) drawList()
    updateReply()
  }
  function trackInvitation(token, to, status) {
    if (!waitingSeat(OnlineSync.byToken(token), to)) return
    const key = token + '~' + to
    if (invited.has(key)) return
    const invite = { token, to, status }
    while (invited.size >= outboxLimit) forgetInvite(invited.keys().next().value)
    invited.set(key, invite)
    saveOutbox()
    watchReply(key, invite)
    OnlineView.invitesChanged(token)
  }
  const back = '<button class="social-back" data-do="socialBack">친구 목록으로</button>'
  const lobby = `<button class="friend-exit" data-do="friends" data-task="none"
    aria-label="대결 라운지로 돌아가기">${icon('left', 22)}</button>`

  function link(home = false) {
    return `<button class="${home ? 'friend-link social-shortcut' : 'social-link'}" data-do="social" data-task="${action()}">
      ${home ? '' : icon('pair', 23)}<span><b>내 친구 <span class="social-count" data-amp-block>${countLabel()}</span></b>
      <small data-amp-block>${linkHint()}</small></span>${icon('chevron', 18)}</button>`
  }
  function panel(title, body, up = '') {
    show(title, `<section id="social"><div role="alert" tabindex="-1"></div>${body}</section>`, true, up)
    return $('social')
  }
  function fail(error) {
    const el = $('social')?.querySelector('[role="alert"]')
    if (!el) return
    el.textContent = typeof error === 'string' ? error : api().errorText(error)
    el.focus()
  }
  function notice(text) {
    return text ? `<div class="social-note" role="status">${esc(text)}</div>` : ''
  }
  function repaint() {
    if (creating || state.phase !== 'plan') return
    if (popup.open) {
      const button = popup.querySelector('.social-link')
      if (button) {
        button.dataset.task = action()
        button.querySelector('.social-count').textContent = countLabel()
        button.querySelector('small').textContent = linkHint()
      }
      if ($('social-list')) drawList()
      const arena = popup.querySelector('#social [data-do=arenaHub]')
      if (arena) arena.dataset.task = Arena.pending() ? 'friends' : 'none'
      updateReply()
      for (const row of popup.querySelectorAll('#social-result [data-field]')) {
        if (blocked(row.dataset.field)) row.remove()
      }
      const card = $('social')?.dataset.relation
      if (selected && hidden.has(selected.uid) && (card || popup.querySelector('[data-do=socialConfirm]')))
        home('지금은 이 골퍼를 찾을 수 없어요.')
      else if (card && selected && !busy && card !== relationKey(selected.uid)) player(selected.uid)
    }
    schedule()
  }

  // A directory card may be opened before the first server snapshot. Do
  // not treat an unknown relationship as an invitation to send a request.
  const waiters = new Set()
  let liveList = false
  function notifyList(ok) {
    liveList = ok
    for (const done of waiters) done(ok)
  }
  async function waitForList() {
    start()
    if (!owner || !navigator.onLine || document.hidden) return false
    if (liveList) return true
    return new Promise(resolve => {
      const done = ok => {
        clearTimeout(timer)
        waiters.delete(done)
        resolve(ok)
      }
      const timer = setTimeout(() => done(false), 10000)
      waiters.add(done)
    })
  }
  // A roster page and the directory can need the same profile at once.
  // Share only the in-flight read, leaving refresh and access checks to each view.
  async function readProfile(uid) {
    if (profileReads.has(uid)) return profileReads.get(uid)
    const request = api().getProfile(uid)
    profileReads.set(uid, request)
    try { return await request }
    finally { if (profileReads.get(uid) === request) profileReads.delete(uid) }
  }
  function directoryFriends() {
    if (!owner || owner !== me()?.uid || !liveList) return []
    const peers = []
    for (const uid of relations.keys()) {
      const relation = connection(uid)
      const p = names.get(uid)
      if (!relation || uid === owner || p?.uid !== uid || !p.nickname || p.number === '—') continue
      peers.push({ uid, nickname: p.nickname, origin: relation === 'accepted' ? 'friend' : 'request', updatedAt: 0 })
    }
    return peers
  }
  function directoryOpen() {
    return popup.open && $('golf-directory')?.dataset?.mode === 'all' && !!$('golf-results')
  }
  async function readConnections(version) {
    const browsing = popup.open && !!$('golf-directory')
    const current = () => version === listener && liveList && owner === me()?.uid &&
      (!browsing || popup.open && ($('golf-directory') || $('golf-profile')))
    const attempted = new Set()
    const failed = new Set()
    // Recheck the live relationships at each page. Newly received requests
    // may arrive while the current batch is in flight.
    while (current()) {
      const batch = []
      for (const uid of relations.keys()) {
        if (uid === owner || !connection(uid) || names.get(uid) || attempted.has(uid)) continue
        batch.push(uid)
        attempted.add(uid)
        if (batch.length === pageSize) break
      }
      if (!batch.length) break
      const profiles = await Promise.allSettled(batch.map(readProfile))
      if (!current()) return []
      let changed = false
      profiles.forEach(({ status, value }, i) => {
        const uid = batch[i]
        if (!connection(uid) || names.get(uid)) return
        if (status === 'rejected') failed.add(uid)
        else if (value?.uid === uid && value.nickname) {
          names.set(uid, value)
          changed = true
        }
      })
      if (changed && directoryOpen()) GolferDirectory.relationsChanged()
    }
    if (!current()) return []
    if ([...failed].some(uid => connection(uid) && !names.get(uid))) throw Error('unavailable')
    return directoryFriends()
  }
  async function loadDirectoryFriends() {
    const account = me()?.uid
    if (!account || !await waitForList() || account !== owner || owner !== me()?.uid || !liveList) return []
    if (directoryRead) return directoryRead
    const request = directoryRead = readConnections(listener)
    try { return await request }
    finally { if (directoryRead === request) directoryRead = null }
  }
  function clearPreviews() {
    for (const entry of previews.values()) entry.stop()
    previews.clear()
  }
  function checkInvites() {
    for (const [room, entry] of previews) {
      if (isFriend(requests.get(room)?.from)) continue
      entry.stop()
      previews.delete(room)
    }
    for (const {room, from, createdAt} of requests.values()) {
      if (!isFriend(from) || previews.has(room) || replying.has(room)) continue
      if (OnlineSync.byToken(room)?.uid === owner) {
        joined(room)
        continue
      }
      // A challenge can be younger than the room. Its age can only rule
      // out an old invitation, never tell us that the room is still open.
      if (createdAt?.toMillis?.() + 7 * 86400000 <= Date.now()) {
        OnlineView.clearInvite(room)
        continue
      }
      const entry = {open: false}
      previews.set(room, entry)
      entry.stop = api().watchPreview(room, preview => {
        if (previews.get(room) !== entry || owner !== me()?.uid) return
        const open = OnlineBook.validPreview(preview) && preview.count < Friendly.size
        if (!open) OnlineView.clearInvite(room)
        if (open === entry.open) return
        entry.open = open
        repaint()
      })
    }
  }
  function pause() {
    notifyList(false)
    clearPreviews()
    listener++
    directoryRead = null
    profileReads.clear()
    unsubscribe?.()
    unsubscribe = null
    for (const invite of invited.values()) {
      invite.stop?.()
      invite.stop = null
    }
  }
  function stop() {
    pause()
    owner = selected = roomId = retryRematch = null
    ready = busy = false
    warning = ''
    names.clear()
    relations.clear()
    hidden.clear()
    requests.clear()
    replying.clear()
    invited.clear()
    pins.clear()
    onlyPins = false
    forgetRecaps()
  }
  function start() {
    if (owner !== me()?.uid) stop()
    owner = me()?.uid
    if (!owner || document.hidden || !navigator.onLine || unsubscribe) return
    const version = ++listener
    unsubscribe = api().watchSocial(data => {
      if (version !== listener) return
      const restoring = !ready
      if (restoring) restoreOutbox()
      ready = true
      warning = ''
      const previous = [...requests.keys()]
      const previousPeers = directoryOpen() && new Set(liveList ? [...relations.keys()].filter(connection) : [])
      const sentRequests = [...relations.keys()].filter(uid => relations.get(uid).status === 'pending' && !incoming(uid))
      relations.clear()
      hidden.clear()
      requests.clear()
      for (const rel of data.relations) {
        const uid = rel.pair.find(id => id !== owner)
        if (!uid) continue
        if (rel.status === 'blocked' && rel.from !== owner) hidden.add(uid)
        else relations.set(uid, rel)
      }
      restorePins()
      notifyList(true)
      if (popup.open) {
        Arena.relationsChanged?.()
        if ($('golf-directory') || $('golf-profile')) GolferDirectory.relationsChanged()
        if (previousPeers && [...relations.keys()].some(uid => connection(uid) && !previousPeers.has(uid))) {
          // A failed background lookup can be retried on the next manual load.
          loadDirectoryFriends().catch(() => {})
        }
        if ($('lounge-rivals')) Lounge.relationsChanged()
      }
      if (pruneInvites() || (restoring && invited.size)) OnlineView.invitesChanged()
      for (const [key, invite] of invited) watchReply(key, invite)
      for (const uid of sentRequests) {
        if (isFriend(uid) && !document.hidden) usage.record('friendship_confirmed')
      }
      for (const invite of data.challenges) {
        if (invite.to === owner && invite.status === 'pending' && OnlineBook.token(invite.room) === invite.room)
          requests.set(invite.room, invite)
      }
      for (const id of previous) {
        if (!isFriend(requests.get(id)?.from)) OnlineView.clearInvite(id)
      }
      checkInvites()
      repaint()
    }, error => {
      if (version !== listener) return
      pause()
      warning = api().errorText(error)
      repaint()
    })
  }
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : owner && start())
  window.addEventListener('offline', () => { if (owner) { pause(); repaint() } })
  window.addEventListener('online', () => { if (owner) { start(); repaint(); refreshDirectory() } })

  async function respond(room, status) {
    if (!requests.has(room) || replying.has(room)) return
    const account = owner
    replying.add(room)
    repaint()
    try {
      await api().respond(room, status)
      if (owner === account) {
        requests.delete(room)
        previews.get(room)?.stop()
        previews.delete(room)
        OnlineView.clearInvite(room)
      }
    } catch (error) {
      if (owner === account) warning = api().errorText(error)
    } finally {
      if (owner === account) { replying.delete(room); repaint() }
    }
  }
  const joined = room => respond(room, 'accepted')
  const decline = room => respond(room, 'declined')

  function person(p, detail) {
    return `<span class="social-medallion" aria-hidden="true">${esc(p.nickname[0])}${pins.has(p.uid) ? icon('star', 18) : ''}</span>
      <span data-amp-block><b>${esc(p.nickname)}</b><small>${detail || '회원번호 ' + esc(p.number)}</small></span>`
  }
  function profileLink(p, recent = false) {
    return `<button class="social-row" data-do="socialPlayer" data-field="${esc(p.uid)}" data-n="${Number(recent)}">
      ${person(p, recent ? '공개 18홀 · 회원 정보 보기' : '')}${icon('chevron', 18)}</button>`
  }
  // A past match supplies only a nickname. Check the current profile and
  // invitation setting on demand, without sending a request on the first tap.
  function recentOpponents() {
    return Arena.recent().filter(p => p.uid && p.name && p.uid !== owner && !hidden.has(p.uid) && !relations.has(p.uid))
  }
  function recentPlayer(uid) {
    const available = () => recentOpponents().some(p => p.uid === uid)
    if (!available()) return home('최근 만난 골퍼 목록이 바뀌었어요.')
    return run(async active => {
      const p = await api().getProfile(uid)
      if (!active()) return
      if (!available() || !p) return home('지금은 이 골퍼를 찾을 수 없어요.')
      names.set(uid, p)
      player(uid)
    })
  }
  async function resolveFriend(uid) {
    const account = me()?.uid
    if (!account || !await waitForList() || owner !== account || !isFriend(uid)) return
    if (friendName(uid)) return friendName(uid)
    const p = await readProfile(uid)
    if (owner !== account || !isFriend(uid) || p?.uid !== uid) return
    names.set(uid, p)
    if (directoryOpen()) GolferDirectory.relationsChanged()
    return friendName(uid)
  }
  function visit(uid) {
    if (!me()) return MemberView.open()
    if (busy) return
    start()
    roomId = retryRematch = selected = null
    onlyPins = false
    if (!uid || uid === owner || blocked(uid)) return home('지금은 이 골퍼를 찾을 수 없어요.')
    panel('골퍼 정보', '<p role="status">친구 관계를 확인하고 있어요…</p>' + back)
    return run(async active => {
      const [ok, p] = await Promise.all([waitForList(), api().getProfile(uid)])
      if (!active()) return
      if (!ok) return fail('친구 관계를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
      if (blocked(uid) || p?.uid !== uid) return home('지금은 이 골퍼를 찾을 수 없어요.')
      names.set(uid, p)
      player(uid)
    })
  }
  // Use confirmed cards from this account's book, never tentative local shots.
  // This is a two-player comparison even when the room has four seats.
  function series(uid) {
    const rooms = OnlineSync.rooms().filter(e => e.uid === owner && e.players[uid])
    const next = rooms.find(OnlineBook.pending) || rooms.find(OnlineBook.dirty) ||
      rooms.find(e => e.players[uid].scores.length < 3)
    const rounds = []
    for (const room of rooms) {
      const mine = room.players[owner], other = room.players[uid]
      if (mine.scores.length !== 3 || other.scores.length !== 3) continue
      const margin = mine.scores.reduce((d, shot, i) => d + other.scores[i] - shot, 0)
      rounds.push({ room, mine, other, margin, result: margin > 0 ? '승' : margin < 0 ? '패' : '무' })
    }
    const record = rounds.length ? ['승', '무', '패'].map(label =>
      rounds.filter(r => r.result === label).length + label).join(' ') : ''
    return { next, rounds, record }
  }
  function recap(rounds) {
    if (!rounds.length) return ''
    const { room, mine, other, margin } = rounds[0]
    const holes = Friendly.course(room.course)
    const strokes = scores => scores.reduce((n, value, i) => n + holes[i].par + value, 0)
    const row = (title, seat) => `<tr><th scope="row">${title}</th>${seat.scores.map((shot, i) =>
      `<td><b>${shot + holes[i].par}</b><small>${seat.picks[i] ? '과감' : '안전'}</small></td>`).join('')}
      <td><b>${strokes(seat.scores)}</b></td></tr>`
    const best = strokes(Friendly.bestBall([mine, other]))
    const outcome = margin ? Math.abs(margin) + '타 차 ' + (margin > 0 ? '승리' : '패배') : '동타'
    return `<div class="social-recap">
      <div class="social-form"><b>최근 전적</b>${rounds.slice(0, 5).map(r =>
        `<span data-result="${r.result}">${r.result}</span>`).join('')}</div>
      <small>둘 다 완주한 보관 경기 · 최근 갱신순</small>
      ${Object.keys(room.players).length === 2 ? FriendlyView.turnCard(mine, other) : ''}
      <table><caption>최근 경기 복기 · ${outcome}</caption>
        <thead><tr><th scope="col">홀</th>${holes.map(h =>
          `<th scope="col">${h.number}번<small>파 ${h.par}</small></th>`).join('')}<th scope="col">합계</th></tr></thead>
        <tbody>${row('나', mine)}${row('친구', other)}</tbody>
      </table>
      <small>둘이 한 팀이라면? 홀마다 좋은 점수로 <b>${best}타</b>예요.</small>
    </div>`
  }
  function relay(suggest = false) {
    return `<button class="social-activity" data-do="socialRelay">
      ${icon('pair', 23)}<span><b>${suggest ? '이번엔 한 팀으로 이어치기' : '친구와 이어치기'}</b>
      <small>링크를 직접 보내 한 홀을 함께 완성해요. 자동으로 초대하지 않아요.</small></span>${icon('chevron', 18)}
    </button>`
  }
  function unavailable(uid, p) {
    if (roomId) {
      const room = OnlineSync.byToken(roomId)
      if (!room || room.uid !== owner) return '경기 없음'
      if (room.players[uid]) return '참가 중'
      if (!OnlineBook.inviteOpen(room)) return '초대 마감'
      if (OnlineBook.full(room)) return '정원 마감'
      const invite = invited.get(roomId + '~' + uid)
      if (invite) return replyLabel(invite)
    }
    return p.accepts ? '' : '초대 끔'
  }
  function replyLabel(invite) {
    return { accepted: '수락 완료', declined: '초대 거절', pending: '수락 대기', error: '확인 필요' }[invite.status] || '확인 중'
  }
  function lastInvite(uid) {
    return [...invited.values()].reverse().find(invite => invite.to === uid)
  }
  function updateReply() {
    // Keep the open rival card and its analytics observers intact.
    const note = popup.querySelector('.social-reply')
    if (!note || !selected || !popup.open) return
    const invite = roomId ? invited.get(roomId + '~' + selected.uid) : lastInvite(selected.uid)
    note.textContent = invite ? '보낸 초대 · ' + replyLabel(invite) : roomId ? unavailable(selected.uid, selected) : ''
  }
  const duelLabels = {
    waiting: '수락 대기', invited: '초대 도착', play: '이어치기', submitted: '완주 대기',
  }
  const duelRecord = ({ wins, ties, losses }) => wins + ties + losses ? `${wins}승 ${ties}무 ${losses}패` : ''
  function card(uid, invite) {
    const p = names.get(uid)
    if (!p) return warning ? '' : '<div class="social-row" role="status">친구를 확인하고 있어요…</div>'
    const rel = relations.get(uid)
    const field = esc(uid)
    if (invite || incoming(uid)) {
      const label = invite ? '3홀 대결 초대' : '친구 신청'
      return `<div class="social-inbox social-stack">
        <button class="social-person" data-do="socialPlayer" data-field="${field}">${person(p, label)}${icon('chevron', 16)}</button>
        <div class="social-pair">${invite ?
          `<button class="primary" data-do="socialJoin" data-task="friends" data-field="${invite.room}">초대 보기</button>
           <button class="secondary" data-do="socialPass" data-field="${invite.room}">거절</button>` :
          `<button class="primary" data-do="socialAccept" data-task="friends" data-field="${field}">수락</button>
           <button class="secondary" data-do="socialDecline" data-field="${field}">거절</button>`}
        </div></div>`
    }
    const friends = rel.status === 'accepted'
    const { next, record } = friends && !roomId ? series(uid) : {}
    const rival = friends && !roomId ? Arena.rival(uid) : {}
    const duel = duelRecord(rival)
    const off = friends && unavailable(uid, p)
    const play = (next && playable(next)) || rival.canPlay
    const sentInvite = friends && !roomId && lastInvite(uid)
    const status = !friends ? '' : duelLabels[rival.pending] || (next ? play ? '이어보기' : '진행 중' :
      sentInvite ? replyLabel(sentInvite) : off || (roomId ? '초대' : record || duel ? '재대결' : '실력 비교'))
    const detail = !friends ? rel.status === 'pending' ? '수락 대기 중' : '차단한 친구' :
      rival.pending ? '정규 18홀 · ' + (duel || '첫 맞대결') :
      sentInvite && next ? '보낸 초대 · ' + replyLabel(sentInvite) :
      duel ? '18홀 · ' + duel : record ? '3홀 · ' + record :
      next ? '함께하는 첫 경기' : roomId || off || sentInvite ? '' : '첫 대결을 시작해 보세요'
    const reply = sentInvite || (roomId && invited.get(roomId + '~' + uid))
    return `<button class="social-row" data-do="socialPlayer" data-field="${field}" data-task="${play ? 'friends' : 'none'}">
      ${person(p, detail)}${status ? `<strong ${rival.pending || (reply && !next) ? 'class="social-reply-badge" data-amp-block' :
        off && !next ? 'class="social-muted"' : ''}>${status}</strong>` : ''}${icon('chevron', 18)}</button>`
  }

  // Load only the current page. A roster update never reopens a closed
  // dialog and never replaces a search or a confirmation in progress.
  function drawList() {
    const target = $('social-list')
    if (!target) return
    const retry = '<button class="social-back" data-do="socialRefresh">다시 확인</button>'
    if (!navigator.onLine) {
      target.innerHTML = notice('인터넷에 연결하면 친구와 초대를 확인할 수 있어요.')
      return
    }
    if (!ready) {
      target.innerHTML = warning ? notice(warning) + retry : '<small role="status">친구 소식을 확인하고 있어요…</small>'
      return
    }
    const peers = [...relations.keys()]
    const priority = uid => {
      if (roomId) return Number(!!unavailable(uid, { accepts: true }))
      if (pins.has(uid)) return -1
      if (Arena.rival(uid).canPlay) return 0
      const next = series(uid).next
      return next ? playable(next) ? 0 : 1 : 2
    }
    const roster = peers.filter(isFriend)
    const friends = roomId || !onlyPins ? roster : roster.filter(uid => pins.has(uid))
    // Keep paging stable while names arrive. Requests stay above any filter.
    const order = new Map(friends.map(uid => [uid, priority(uid)]))
    friends.sort((a, b) => order.get(a) - order.get(b))
    const incomingList = roomId ? [] : peers.filter(incoming)
    const invitations = roomId ? [] : inbox()
    const sent = roomId ? [] : peers.filter(uid => relations.get(uid).status === 'pending' && !incoming(uid))
    const blocked = roomId ? [] : peers.filter(uid => relations.get(uid).status === 'blocked')
    const recent = roomId || onlyPins ? [] : recentOpponents()
    const rows = [...invitations.map(invite => ({ uid: invite.from, invite })), ...incomingList.map(uid => ({ uid })),
      ...[...friends, ...sent, ...blocked].map(uid => ({ uid }))]
    const page = rows.slice(0, limit)
    const seen = new Set(page.filter(row => !row.invite).map(row => row.uid))
    const listed = list => list.filter(uid => seen.has(uid)).map(uid => card(uid)).join('')
    const received = page.filter(row => row.invite).map(row => card(row.uid, row.invite)).join('') + listed(incomingList)
    const section = (items, label, style) => {
      const html = listed(items)
      return html ? `<details class="${style}"><summary>${label} ${items.length}${icon('down', 18)}</summary>${html}</details>` : ''
    }
    const expanded = target.querySelector('details[open]')?.className
    target.innerHTML = (warning ? notice(warning) + retry : '') +
      (received ? '<b class="social-heading">받은 초대와 신청</b>' + received : '') +
      (roster.length ? `<div><div class="social-heading"><span>친구 <span data-amp-block>${roster.length}명</span></span>
         ${roomId ? '' : `<button class="rival-star" data-do="socialFilter" aria-pressed="${onlyPins}">
           ${icon('star', 17)}고정만 <span data-amp-block>${pins.size}</span></button>`}
         <button data-do="socialRefresh">새로고침</button></div>
         ${friends.length ? listed(friends) : '<small>고정한 친구가 없어요. ‘고정만’을 다시 눌러 전체 목록을 열고 친구 카드에서 상단 고정을 선택하세요.</small>'}</div>` :
        roomId ? '<small>친구가 되면 바로 대결에 초대할 수 있어요.</small>' :
        `<div class="social-empty"><b data-amp-block>친구 0명</b>
          <small>신청을 수락하면 이곳에서 실력을 비교하고 함께 라운드할 수 있어요.</small>
          <button class="secondary" data-do="golfBrowse">전체 골퍼 둘러보기 ${icon('arrow', 19)}</button></div>`) +
      section(sent, '보낸 신청', 'social-outgoing') + section(blocked, '차단 목록', 'social-blocked') +
      (page.length < rows.length ? '<button class="secondary" data-do="socialMore">더 보기</button>' : '') +
      (recent.length ? `<details class="social-recent"><summary data-do="socialRecent">최근 만난 골퍼 ${icon('down', 18)}</summary>
        ${recent.map(({ uid, name }) => profileLink({ uid, nickname: name }, true)).join('')}</details>` : '')
    if (expanded && target.querySelector('.' + expanded)) target.querySelector('.' + expanded).open = true
    DailyActions.paint(target)
    if (popup.open) observeMilestone(target.querySelector('[data-do=socialAccept]'),
      target, () => usage.record('friend_request_seen'))
    const unknown = [...new Set(page.map(row => row.uid))].filter(uid => !names.has(uid))
    if (!unknown.length) return
    const account = owner
    for (const uid of unknown) names.set(uid, null)
    Promise.allSettled(unknown.map(readProfile)).then(results => {
      if (account !== owner) return
      results.forEach(({ status, reason, value }, i) => {
        const uid = unknown[i]
        if (status === 'rejected') warning = api().errorText(reason)
        else names.set(uid, value || { uid, nickname: '알 수 없는 회원', number: '—' })
      })
      if (popup.open && $('social-list')) drawList()
      else if (directoryOpen()) GolferDirectory.relationsChanged()
    })
  }

  async function refreshDirectory() {
    const list = $('social-list')
    if (!list || roomId) return
    const account = owner
    const share = $('social').querySelector('[data-do=arenaShareStats]')
    share.disabled = true
    const fresh = navigator.onLine && await Arena.refresh()
    if (!popup.open || !list.isConnected || owner !== account) return
    if (fresh) {
      share.disabled = false
      share.textContent = Arena.sharing() ? '공유 중지하기' : '친구에게 내 기록 공유'
      const arena = $('social').querySelector('[data-do=arenaHub]')
      arena.dataset.task = Arena.pending() ? 'friends' : 'none'
      DailyActions.paint(arena.parentElement)
      drawList()
    } else {
      share.textContent = '지금은 공유 설정을 확인할 수 없어요'
    }
  }
  function home(message = '') {
    if (!me()) return MemberView.open()
    start()
    selected = null
    limit = pageSize
    const member = me()
    const room = roomId && OnlineSync.byToken(roomId)
    const seats = room && Object.keys(room.players).length
    const cover = `<div class="social-cover">
      <small>${roomId ? '3홀 친선 경기' : '내 회원번호 · ' + esc(member.number)}</small>
      <h3>${roomId ? seats ? '참가 ' + seats + '명 · 남은 자리 ' + (Friendly.size - seats) + '석' : '경기 없음' : esc(member.nickname)}</h3>
      ${roomId ? '' : MemberView.honor(member.uid, true)}
      <small>${roomId ? '초대를 수락한 순서대로 자리가 채워져요.' : '친구를 눌러 실력을 비교하고 대결을 신청하세요.'}</small>
    </div>`
    panel(roomId ? '경기 초대' : '내 친구', `${notice(message)}${cover}
      ${roomId ? '<button class="secondary" data-do="socialShareRoom">경기 링크로 초대하기</button>' :
      `<div class="social-pair">
        <button class="secondary" data-do="socialAdd">${icon('plus', 19)}친구 찾기</button>
        <button class="secondary" data-do="socialShare">링크 공유</button>
      </div>`}
      <div id="social-list" class="social-stack"></div>
      ${roomId ? '<button class="social-back" data-do="socialRoom">경기장으로 돌아가기</button>' :
        `<div class="social-options">
          <button class="social-activity" data-do="arenaHub" data-task="${Arena.pending() ? 'friends' : 'none'}">
            ${icon('flag', 23)}<span><b>정규 18홀</b><small>받은 초대 · 보낸 초대 · 진행 중인 경기</small></span>
            ${icon('chevron', 18)}</button>
          ${relay()}
          <button class="social-activity" data-do="socialClub">${icon('trophy', 23)}
            <span><b>클럽하우스</b><small>친구들과 3홀을 마치고 주간 협동 미션과 월례회에 도전해요.</small></span>
            ${icon('chevron', 18)}</button>
        </div>
        <section class="rival-share">
          <b>친구끼리 실력 비교</b>
          <small>기본 능력치 4개와 최근 정규 18홀 최대 10경기의 경기 수, 평균 타수, 그린 적중률, 홀당 퍼트를 친구에게만 공개해요. 온라인 경기는 결과가 확정된 뒤에만 포함해요. 새 기록을 반영하려면 공유를 중지한 뒤 다시 공유하세요.</small>
          <button class="secondary" data-do="arenaShareStats" disabled>공유 설정 확인 중</button>
        </section>`}`, roomId ? '' : lobby)
    drawList()
    refreshDirectory()
  }
  function open() {
    roomId = retryRematch = null
    onlyPins = false
    if ($('member-card') && InviteGate.pendingFriend()) return friendInvite(InviteGate.pendingFriend())
    home()
  }
  function inviteToRoom(token) {
    roomId = OnlineBook.token(token)
    retryRematch = null
    home()
  }
  function findGolfer() {
    if (!me()) return MemberView.open()
    start()
    roomId = retryRematch = selected = null
    onlyPins = false
    add()
  }
  function add() {
    panel('친구 찾기', `<label for="social-term">닉네임 또는 회원번호</label>
      <div class="social-search">
        <input id="social-term" type="search" enterkeyhint="search" maxlength="10"
          autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="예) 버디왕">
        <button class="secondary" data-do="socialFind">검색</button>
      </div>
      <small>정확한 닉네임이나 8자리 회원번호로 찾을 수 있어요. 영어는 대소문자를 구분하지 않아요.</small>
      <div id="social-result" class="social-stack" aria-live="polite"></div>
      <button class="secondary" data-do="socialShare">내 친구 링크 공유하기</button>${back}`)
    const field = $('social-term')
    field.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) find()
    }
    field.focus()
  }
  async function run(task) {
    const page = $('social')
    if (!page || busy) return
    if (!navigator.onLine) return fail('인터넷에 연결한 뒤 다시 시도해 주세요.')
    page.querySelector('[role=alert]').textContent = ''
    const account = owner
    const active = () => account === owner && popup.open && page.isConnected
    busy = true
    page.setAttribute('aria-busy', 'true')
    const buttons = page.querySelectorAll('button:enabled, input:enabled')
    buttons.forEach(b => { b.disabled = true })
    try { await task(active) }
    catch (error) { if (active()) fail(error) }
    finally {
      if (account === owner) busy = false
      page.removeAttribute('aria-busy')
      page.querySelector('p[role=status]')?.remove()
      buttons.forEach(b => { b.disabled = false })
    }
  }
  function find() {
    const name = $('social-term').value.normalize().trim()
    $('social-result').replaceChildren()
    if (!name) return fail('친구의 닉네임이나 회원번호를 입력해 주세요.')
    return run(async active => {
      const [ok, ...matches] = await Promise.all([
        waitForList(),
        /^[#]?\d{8}$/.test(name) ? api().findNumber(name.replace('#', '')) : null,
        name.startsWith('#') ? null : api().findNickname(name),
      ])
      if (!active()) return
      if (!ok || !liveList) return fail('친구 관계를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
      usage.record('friend_search_finished')
      const result = [...new Map(matches.filter(p => p && !blocked(p.uid)).map(p => [p.uid, p])).values()]
      if (!result.length) return fail('일치하는 골퍼가 없어요. 닉네임이나 회원번호를 확인하세요.')
      if (result.length === 1 && result[0].uid === owner) return fail('내 회원 정보예요. 친구의 정보를 입력하세요.')
      result.forEach(p => names.set(p.uid, p))
      const others = result.filter(p => p.uid !== owner)
      if (others.length === 1) return player(others[0].uid)
      $('social-result').innerHTML = others.map(p => profileLink(p)).join('')
    })
  }
  async function friendInvite(number) {
    if (!me()) return MemberView.open()
    start()
    roomId = retryRematch = null
    panel('친구 초대', '<p role="status">친구의 회원 정보를 확인하고 있어요…</p>' + back)
    await run(async active => {
      const [ok, p] = await Promise.all([waitForList(), api().findNumber(number)])
      if (!active()) return
      if (!ok || !liveList) return fail('친구 관계를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
      InviteGate.consumeFriend()
      if (!p || blocked(p.uid)) return home('이 링크에서 회원 정보를 찾을 수 없어요.')
      if (p.uid === owner) return home('내 친구 초대 링크예요.')
      names.set(p.uid, p)
      player(p.uid)
    })
  }

  function share() {
    const link = location.origin + location.pathname + '#club=' + me().number
    panel('친구 링크 공유', `<div class="social-cover"><small>친구 초대</small>
      <h3>${esc(me().nickname)}</h3><small>회원번호 ${esc(me().number)}</small></div>
      <p>링크를 받은 분이 내 닉네임과 회원번호를 보고 친구 신청을 보낼 수 있어요.</p>
      ${navigator.share ? '<button class="primary" data-do="socialNative">친구 링크 보내기</button>' : ''}
      <div class="social-search">
        <input id="social-url" readonly aria-label="친구 초대 주소">
        <button class="secondary" data-do="socialCopy">복사</button>
      </div>
      <small id="social-shared" role="status"></small>${back}`)
    const field = $('social-url')
    field.value = link
    usage.record('friend_link_prepared')
    field.onclick = () => field.select()
  }
  async function sendLink(native) {
    const field = $('social-url')
    const note = $('social-shared')
    const outcome = shareOutcome()
    try {
      if (native) await navigator.share({ title: '골퍼 메이커 · 친구 초대', url: field.value })
      else {
        await navigator.clipboard.writeText(field.value)
        note.textContent = '복사했어요. 친구에게 링크를 보내세요.'
      }
      outcome('success')
    } catch (e) {
      outcome(e.name)
      if (e.name === 'AbortError' || !field.isConnected) return
      field.focus()
      field.select()
      field.setSelectionRange(0, field.value.length)
      note.textContent = '선택한 주소를 길게 눌러 복사하세요.'
    }
  }

  function relationKey(uid) {
    return incoming(uid) ? 'incoming' : relations.get(uid)?.status || 'new'
  }
  function comparison({ mine, other }) {
    const skills = ['power', 'accuracy', 'putting', 'stamina']
    const valid = profile => profile && Number.isInteger(profile.rounds) &&
      skills.every(key => Number.isInteger(profile[key]) && profile[key] >= 0 && profile[key] <= 100)
    if (!valid(mine) || !valid(other))
      return '<small>친구가 기록을 공유하면 실력을 비교할 수 있어요. 내 기록 공유는 ‘내 친구’ 목록 아래에서 설정하세요.</small>'
    const bar = n => `<span class="rival-meter"><b>${n}</b><i aria-hidden="true" style="--skill:${n}%"></i></span>`
    const row = (key, index) => `<tr><td>${bar(mine[key])}</td><th scope="row">${g.activities[index].stat}</th>
      <td>${bar(other[key])}</td></tr>`
    const metric = (key, label, digits, unit = '') => {
      const format = n => Number.isFinite(n) ? n.toFixed(digits) + unit : '—'
      return `<tr><td>${format(mine[key])}</td><th scope="row">${label}</th><td>${format(other[key])}</td></tr>`
    }
    const gap = key => other[key] - mine[key]
    const weakest = skills.reduce((a, b) => gap(a) > gap(b) ? a : b)
    const { stat, name } = g.activities[skills.indexOf(weakest)]
    const tip = gap(weakest) > 0 ? `${stat} 차이가 ${gap(weakest)}점으로 가장 커요. 다음 일정에 ${name}${weakest === 'stamina' ? '을' : ' 연습을'} 넣어 보세요.` :
      '모든 기본 능력치가 대등하거나 앞서요. 같은 코스에서 공략을 달리해 보세요.'
    return `<table data-private aria-label="두 골퍼의 기본 실력과 정규 18홀 기록">
      <thead><tr><th scope="col">나</th><th scope="col">기본 실력</th><th scope="col">친구</th></tr></thead>
      <tbody>${skills.map(row).join('')}</tbody>
      <tbody>${metric('average', '평균 타수', 0)}${metric('gir', '그린 적중', 0, '%')}${metric('putts', '홀당 퍼트', 2)}</tbody>
      </table>
      <small data-private class="rival-tip">${tip}</small>
      <small data-private>정규 18홀 · 나 ${mine.rounds}경기 · 친구 ${other.rounds}경기<br>친구 기록은 공유 시점 기준이에요.${!mine.rounds || !other.rounds ? ' 아직 완주 기록이 없으면 ‘—’로 표시해요.' : ''}</small>`
  }
  async function refreshRival(page, p) {
    const target = page.querySelector('.rival-compare')
    if (!target) return
    const fresh = await Arena.refresh(p.uid)
    if (!target.isConnected || !popup.open || selected !== p || !isFriend(p.uid) || owner !== me()?.uid) return
    const rival = Arena.rival(p.uid)
    const { wins, ties, losses, pending, canPlay } = rival
    const total = wins + ties + losses
    const record = duelRecord(rival)
    const labels = {
      waiting: canPlay ? '수락 대기 · 먼저 치기' : '보낸 초대 확인', invited: '받은 초대 보기',
      play: '18홀 이어치기', submitted: '친구 완주 대기',
    }
    const label = labels[pending] || (record ? '18홀 재대결 조건 보기' : '18홀 1대1 조건 보기')
    target.innerHTML = `${record || fresh ? `<div class="rival-record" data-private>
        ${record ? `<strong>승률 ${Number((100 * wins / total).toFixed(1))}%</strong><b>${record}</b>` : '첫 맞대결 전'}
      </div>` : ''}
      ${fresh ? comparison(rival) : '<small>지금은 친구의 공유 기록을 확인할 수 없어요.</small>'}
      ${p.accepts || pending ? `<button class="primary" data-do="arenaFriend" data-field="${esc(p.uid)}" data-task="${canPlay ? 'friends' : 'none'}">
        ${label}${icon('chevron', 19)}</button>` : ''}`
    DailyActions.paint(target)
    observeMilestone(target.querySelector('table'), target, () => usage.record('friend_comparison_viewed'))
  }
  function withFriend(p, history) {
    const { next, rounds, record } = history
    const off = unavailable(p.uid, p)
    const reply = '<small class="social-reply" role="status" data-amp-block></small>'
    if (off && roomId) return reply + '<small>다른 친구를 선택해 주세요.</small>'
    const label = roomId ? '이 경기에 초대하기' : record ? '3홀 재대결 신청하기' : '3홀 대결 초대하기'
    const send = off ? '<small>지금은 초대를 받지 않는 친구예요.</small>' :
      `<button class="${roomId ? 'primary' : 'secondary'}" data-do="socialSend">${icon('flag', 20)}${label}</button>
      <small>${roomId ? '이 경기로' : '새 3홀 경기로'} 초대해요. 내 선수 이름, 외형, 레벨과 홀별 공략, 점수가 표시돼요.</small>`
    if (roomId) return send
    const resume = next ? `<button class="primary" data-do="socialResume" data-task="${playable(next) ? 'friends' : 'none'}">
      ${icon('play', 18)}${OnlineBook.pending(next) ? next.me.scores.length + 1 + '번 홀 이어치기' :
        OnlineBook.dirty(next) ? '점수 전송 확인하기' : '친구 진행 상황 보기'}</button>` : ''
    const regroup = rounds.length >= 2 && rounds.slice(0, 2).every(r => r.margin < 0)
    const fixed = pins.has(p.uid)
    const rival = `<section class="rival-panel">
      <div class="rival-title"><b>정규 18홀</b>
        <button class="rival-star" data-do="socialPin" aria-pressed="${fixed}">
          ${icon('star', 18)}<span>${fixed ? '고정 해제' : '상단 고정'}</span>
        </button>
      </div>
      <div class="rival-compare" aria-live="polite"><small>실력을 비교하고 있어요…</small></div>
    </section>`
    return rival + resume + reply + send + recap(rounds) + (off ? '' : relay(regroup))
  }
  function player(uid) {
    if (hidden.has(uid)) return home('지금은 이 골퍼를 찾을 수 없어요.')
    const p = names.get(uid)
    if (!p) return home()
    selected = p
    const status = relations.get(uid)?.status
    const field = esc(uid)
    const history = status === 'accepted' && !roomId ? series(uid) : {}
    const member = `<div class="social-cover"><small>회원번호 ${esc(p.number)}</small>
      <h3>${esc(p.nickname)}</h3>
      ${history.record ? `<small>3홀 보관 경기 · ${history.record}</small>` : ''}</div>`
    if (status === 'blocked') return panel('차단한 친구', member +
      '<button class="secondary" data-do="socialDelete">차단 해제</button>' + back)
    let main
    if (incoming(uid)) main = `<p>친구 신청이 도착했어요.</p><div class="social-pair">
      <button class="primary" data-do="socialAccept" data-task="friends" data-field="${field}">수락</button>
      <button class="secondary" data-do="socialDecline" data-field="${field}">거절</button></div>`
    else if (status === 'pending') main = '<small>친구 신청을 보냈어요. 상대의 수락을 기다리고 있어요.</small>'
    else if (status === 'accepted') main = withFriend(p, history)
    else if (!p.accepts) main = '<small>지금은 신청과 초대를 받지 않는 친구예요.</small>'
    else main = '<p>친구가 되면 실력을 비교하고 서로의 경기에 초대할 수 있어요.</p><button class="primary" data-do="socialRequest">친구 신청하기</button>'
    const remove = status === 'accepted' ? '친구 삭제' : status === 'pending' && !incoming(uid) ? '신청 취소' : ''
    const page = panel(status === 'accepted' ? '친구와 라운드' : '친구 신청', `${member}${main}
      <details><summary>친구 관리 ${icon('down', 17)}</summary><div class="social-pair">
        ${remove ? `<button class="secondary" data-do="socialDelete">${remove}</button>` : ''}
        <button class="social-danger" data-do="socialBlock">차단</button>
      </div></details>${back}`)
    page.dataset.relation = relationKey(uid)
    refreshRival(page, p)
    updateReply()
    if (history.record) observeMilestone(page.querySelector('.social-form'), page,
      () => usage.record('rivalry_viewed'))
    const verdict = page.querySelector('.turn-verdict')
    if (verdict && p.accepts) observeMilestone(verdict, verdict, () => {
      if (!usage.consent() || !navigator.onLine || owner !== me()?.uid || !isFriend(uid)) return
      recapDays.set(p, g.life.koreaDay(Date.now()))
      usage.record('rivalry_turn_viewed')
    })
  }
  function change(uid, action, message) {
    return run(async active => {
      if (action === 'request') {
        const ok = await waitForList()
        if (!active()) return
        if (!ok || !liveList) return fail('친구 관계를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
        if (blocked(uid)) return home('지금은 이 골퍼를 찾을 수 없어요.')
      }
      const current = sameAudience()
      try {
        await api().relation(uid, action)
      } catch (error) {
        if (current()) usage.record('friend_relation_failed')
        throw error
      }
      if (current()) {
        if (action === 'accept') usage.record('friend_accepted')
        else if (action === 'request') usage.record('friend_request_sent')
        else usage.record('friend_relation_changed')
      }
      if (active()) home(message)
    })
  }
  function confirm(block) {
    const rel = relations.get(selected.uid)
    const label = block ? '차단' : rel?.status === 'blocked' ? '차단 해제' :
      rel?.status === 'accepted' ? '친구 삭제' : '신청 취소'
    const note = block ? '친구 관계가 종료되고 이 회원의 신청과 초대를 받지 않아요.' :
      label === '친구 삭제' ? '다시 함께하려면 친구 신청이 필요해요.' : ''
    const verb = block ? '님을 차단할까요?' : label === '차단 해제' ? '님의 차단을 해제할까요?' :
      label === '친구 삭제' ? '님을 친구 목록에서 삭제할까요?' : '님에게 보낸 신청을 취소할까요?'
    panel('친구 관리', `<p><b data-amp-block>${esc(selected.nickname)}</b>${verb}</p>
      ${note && '<small>' + note + '</small>'}
      <div class="social-pair"><button class="secondary" data-do="socialPlayer" data-field="${esc(selected.uid)}">돌아가기</button>
        <button class="social-danger" data-do="socialConfirm" data-n="${Number(block)}">${label}</button></div>`)
  }

  async function send() {
    const p = selected
    if (!p || !isFriend(p.uid) || unavailable(p.uid, p)) return home('친구와 경기 상태를 다시 확인해 주세요.')
    const invitedRoom = roomId
    return run(async active => {
      const sawRecap = recapDays.get(p)
      let token = invitedRoom
      if (!token) {
        retryRematch = series(p.uid).record ? p.uid : null
        try { token = (await OnlineSync.enter(structuredClone(state), null)).token }
        catch (e) { return active() && fail(OnlineSync.errorText(e)) }
        // Keep the newly created room for retries. A failed invite must
        // never use up another slot in the golfer's match book.
        if (active()) roomId = token
      }
      if (!active()) return
      const current = sameAudience()
      const rematch = retryRematch === p.uid
      const sender = owner
      try { await api().challenge(p.uid, token) }
      catch (error) {
        if (current()) usage.record('match_invitation_failed')
        // A challenge sent before this device tracked replies can be
        // rediscovered on retry. Its existence says nothing about the reply.
        if (error.message === 'invited' && sender === owner && owner === me()?.uid)
          trackInvitation(token, p.uid)
        if (!active()) return
        player(p.uid)
        return fail((invitedRoom ? '' : '경기는 만들었지만 초대를 보내지 못했어요. ') + api().errorText(error))
      }
      if (current()) {
        usage.record('match_invitation_sent')
        if (rematch) {
          usage.record('rematch_started')
          if (sawRecap === g.life.koreaDay(Date.now()) && recapDays.get(p) === sawRecap) {
            usage.record('match_turn_rematch_sent')
          }
        }
      }
      if (sender === owner && owner === me()?.uid) {
        trackInvitation(token, p.uid, 'pending')
        retryRematch = null
      }
      if (active()) OnlineView.room(token)
    })
  }

  const byField = fn => (_, __, field) => fn(field)
  return {
    start, stop, open, inviteToRoom, friendInvite, link, pending, teaser, joined, outgoing, roomsChanged, friendName,
    blocked, connection, visit, resolveFriend, waitForList, directoryFriends, loadDirectoryFriends, findGolfer,
    // A new block or friendship must also filter the anonymous duel names.
    // This revision is local to the signed-in view, never sent to analytics.
    duelFilter: () => [...hidden, ...[...relations.keys()].filter(id =>
      ['blocked', 'accepted'].includes(relations.get(id).status))].sort().join('~'),
    relationsReady: () => !!owner && owner === me()?.uid && liveList,
    actions: {
      social: open, socialBack: () => home(), socialAdd: add, socialFind: find, socialShare: share,
      socialNative: () => sendLink(true), socialCopy: () => sendLink(false),
      socialRefresh: () => {
        names.clear()
        warning = ''
        start()
        if (liveList) {
          clearPreviews()
          checkInvites()
        }
        for (const [key, invite] of invited) if (invite.status === 'error') watchReply(key, invite)
        drawList()
        refreshDirectory()
      },
      socialMore: () => { limit += pageSize; drawList() },
      socialPin: togglePin, socialFilter: filterPins,
      socialPlayer: (recent, _, uid) => recent === 1 ? recentPlayer(uid) : player(uid), socialSend: send,
      socialClub: () => Clubhouse.open(),
      socialRelay: () => Relay.open(),
      socialResume: () => {
        const next = selected && isFriend(selected.uid) && series(selected.uid).next
        if (next) OnlineView.room(next.token)
        else home('경기 목록이 바뀌었어요. 친구를 다시 선택하세요.')
      },
      socialRequest: () => change(selected.uid, 'request', '친구 신청을 보냈어요.'),
      socialAccept: byField(uid => change(uid, 'accept', '친구가 됐어요. 이제 함께 라운드해 보세요.')),
      socialDecline: byField(uid => change(uid, 'delete', '친구 신청을 거절했어요.')),
      socialBlock: () => confirm(true), socialDelete: () => confirm(false),
      socialConfirm: n => change(selected.uid, n ? 'block' : 'delete', '친구 목록을 업데이트했어요.'),
      socialJoin: byField(token => OnlineView.invite(token)),
      socialPass: byField(decline), socialRoom: () => OnlineView.room(roomId),
      socialShareRoom: () => {
        OnlineView.room(roomId)
        if (OnlineSync.byToken(roomId)) OnlineView.actions.onlineShare()
      },
    },
  }
})()
