'use strict'

// The club list contains only this member's relationships. Resolve public
// nicknames on demand, without loading a searchable directory of golfers.
const SocialView = (() => {
  const me = () => MemberView.profile()
  const api = () => MemberView.api()
  const names = new Map()
  const relations = new Map()
  const requests = new Map()
  const replying = new Set()
  const invited = new Map()
  const pageSize = 10
  let owner, unsubscribe, listener = 0, ready = false, warning = ''
  let limit = pageSize, selected, roomId, retryRematch, busy = false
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
  const visible = invite => isFriend(invite.from) && !replying.has(invite.room)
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
  const lobby = '<button class="social-back" data-do="friends" data-task="none">친구 대결로 돌아가기</button>'

  function link() {
    if (!OnlineSync.configured()) return ''
    return `<button class="social-link" data-do="social" data-task="${action()}">
      ${icon('pair', 23)}<span><b>내 친구</b><small>${teaser()}</small></span>${icon('chevron', 18)}
      </button>`
  }
  function panel(title, body) {
    show(title, `<section id="social"><div role="alert" tabindex="-1"></div>${body}</section>`)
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
        button.querySelector('small').textContent = teaser()
      }
      if ($('social-list')) drawList()
      updateReply()
      const card = $('social')?.dataset.relation
      if (card && selected && !busy && card !== relationKey(selected.uid)) player(selected.uid)
    }
    schedule()
  }

  function pause() {
    listener++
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
    requests.clear()
    replying.clear()
    invited.clear()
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
      const sentRequests = [...relations.keys()].filter(uid => relations.get(uid).status === 'pending' && !incoming(uid))
      relations.clear()
      requests.clear()
      for (const rel of data.relations) {
        const uid = rel.pair.find(id => id !== owner)
        if (uid && (rel.status !== 'blocked' || rel.from === owner)) relations.set(uid, rel)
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
      // The match may have committed just before the network went away.
      for (const { room } of inbox()) {
        if (OnlineSync.byToken(room)?.uid === owner) joined(room)
      }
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
  window.addEventListener('online', () => { if (owner) { start(); repaint() } })

  async function respond(room, status) {
    if (!requests.has(room) || replying.has(room)) return
    const account = owner
    replying.add(room)
    repaint()
    try {
      await api().respond(room, status)
      if (owner === account) {
        requests.delete(room)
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
    return `<span class="social-medallion" aria-hidden="true">${esc(p.nickname[0])}</span>
      <span data-amp-block><b>${esc(p.nickname)}</b><small>${detail || '회원번호 ' + esc(p.number)}</small></span>`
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
    const off = friends && unavailable(uid, p)
    const play = next && playable(next)
    const sentInvite = friends && !roomId && lastInvite(uid)
    const status = !friends ? '' : next ? play ? '이어보기' : '진행 중' :
      sentInvite ? replyLabel(sentInvite) : off || (roomId ? '초대' : record ? '재대결' : '대결')
    const detail = !friends ? rel.status === 'pending' ? '수락 대기 중' : '차단한 친구' :
      sentInvite && next ? '보낸 초대 · ' + replyLabel(sentInvite) :
        record || (next ? '함께하는 첫 경기' : roomId || off || sentInvite ? '' : '첫 대결을 시작해 보세요')
    const reply = sentInvite || (roomId && invited.get(roomId + '~' + uid))
    return `<button class="social-row" data-do="socialPlayer" data-field="${field}" data-task="${play ? 'friends' : 'none'}">
      ${person(p, detail)}${status ? `<strong ${reply && !next ? 'class="social-reply-badge" data-amp-block' :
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
      const next = series(uid).next
      return next ? playable(next) ? 0 : 1 : 2
    }
    const friends = peers.filter(isFriend)
    // Keep paging stable while names arrive. Only move active rounds up.
    const order = new Map(friends.map(uid => [uid, priority(uid)]))
    friends.sort((a, b) => order.get(a) - order.get(b))
    const incomingList = roomId ? [] : peers.filter(incoming)
    const invitations = roomId ? [] : inbox()
    const sent = roomId ? [] : peers.filter(uid => relations.get(uid).status === 'pending' && !incoming(uid))
    const blocked = roomId ? [] : peers.filter(uid => relations.get(uid).status === 'blocked')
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
      (friends.some(uid => seen.has(uid)) ? `<div><div class="social-heading">친구 ${friends.length}명
         <button data-do="socialRefresh">새로고침</button></div>${listed(friends)}</div>` :
        !friends.length && !received ? '<small>친구 신청을 수락하면 여기서 바로 대결에 초대할 수 있어요.</small>' : '') +
      section(sent, '보낸 신청', 'social-outgoing') + section(blocked, '차단 목록', 'social-blocked') +
      (page.length < rows.length ? '<button class="secondary" data-do="socialMore">더 보기</button>' : '')
    if (expanded && target.querySelector('.' + expanded)) target.querySelector('.' + expanded).open = true
    DailyActions.paint(target)
    if (popup.open) observeMilestone(target.querySelector('[data-do=socialAccept]'),
      target, () => usage.record('friend_request_seen'))
    const unknown = [...new Set(page.map(row => row.uid))].filter(uid => !names.has(uid))
    if (!unknown.length) return
    const account = owner
    for (const uid of unknown) names.set(uid, null)
    Promise.allSettled(unknown.map(uid => api().getProfile(uid))).then(results => {
      if (account !== owner) return
      results.forEach(({ status, reason, value }, i) => {
        const uid = unknown[i]
        if (status === 'rejected') warning = api().errorText(reason)
        else names.set(uid, value || { uid, nickname: '알 수 없는 회원', number: '—' })
      })
      if (popup.open && $('social-list')) drawList()
    })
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
      <small>${roomId ? '초대를 수락한 순서대로 자리가 채워져요.' : '친구를 선택해 3홀을 겨루고 전적을 확인하세요.'}</small>
    </div>`
    panel(roomId ? '경기 초대' : '내 친구', `${notice(message)}${cover}
      ${roomId ? '<button class="secondary" data-do="socialShareRoom">경기 링크로 초대하기</button>' :
      `<div class="social-pair">
        <button class="secondary" data-do="socialAdd">${icon('plus', 19)}친구 찾기</button>
        <button class="secondary" data-do="socialShare">링크 공유</button>
      </div>`}
      <div id="social-list" class="social-stack"></div>
      ${roomId ? '<button class="social-back" data-do="socialRoom">경기장으로 돌아가기</button>' :
        `<div class="social-options">${relay()}
          <button class="social-activity" data-do="socialClub">${icon('trophy', 23)}
            <span><b>클럽하우스</b><small>친구들과 3홀을 마치고 주간 협동 미션과 월례회에 도전해요.</small></span>
            ${icon('chevron', 18)}</button>
        </div>${lobby}`}`)
    drawList()
  }
  function open() {
    roomId = retryRematch = null
    if ($('member-card') && InviteGate.pendingFriend()) return friendInvite(InviteGate.pendingFriend())
    home()
  }
  function inviteToRoom(token) {
    roomId = OnlineBook.token(token)
    retryRematch = null
    home()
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
      const matches = await Promise.all([
        /^[#]?\d{8}$/.test(name) ? api().findNumber(name.replace('#', '')) : null,
        name.startsWith('#') ? null : api().findNickname(name),
      ])
      if (!active()) return
      usage.record('friend_search_finished')
      const result = [...new Map(matches.filter(Boolean).map(p => [p.uid, p])).values()]
      if (!result.length) return fail('일치하는 골퍼가 없어요. 닉네임이나 회원번호를 확인하세요.')
      if (result.length === 1 && result[0].uid === owner) return fail('내 회원 정보예요. 친구의 정보를 입력하세요.')
      result.forEach(p => names.set(p.uid, p))
      const others = result.filter(p => p.uid !== owner)
      if (others.length === 1) return player(others[0].uid)
      $('social-result').innerHTML = others.map(p => `<button class="social-row" data-do="socialPlayer"
        data-field="${esc(p.uid)}">${person(p)}${icon('chevron', 18)}</button>`).join('')
    })
  }
  async function friendInvite(number) {
    if (!me()) return MemberView.open()
    start()
    roomId = retryRematch = null
    panel('친구 초대', '<p role="status">친구의 회원 정보를 확인하고 있어요…</p>' + back)
    await run(async active => {
      const p = await api().findNumber(number)
      if (!active()) return
      InviteGate.consumeFriend()
      if (!p || p.uid === owner) return home(p ? '내 친구 초대 링크예요.' : '이 링크에서 회원 정보를 찾을 수 없어요.')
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
  function withFriend(p, history) {
    const { next, rounds, record } = history
    const off = unavailable(p.uid, p)
    const reply = '<small class="social-reply" role="status" data-amp-block></small>'
    if (off && roomId) return reply + '<small>다른 친구를 선택해 주세요.</small>'
    const label = roomId ? '이 경기에 초대하기' : record ? '재대결 신청하기' : '3홀 대결 초대하기'
    const send = off ? '<small>지금은 초대를 받지 않는 친구예요.</small>' :
      `<button class="${next ? 'secondary' : 'primary'}" data-do="socialSend">${icon('flag', 20)}${label}</button>
      <small>${roomId ? '이 경기로' : '새 3홀 경기로'} 초대해요. 내 선수 이름, 외형, 레벨과 홀별 공략, 점수가 표시돼요.</small>`
    if (roomId) return send
    const resume = next ? `<button class="primary" data-do="socialResume" data-task="${playable(next) ? 'friends' : 'none'}">
      ${icon('play', 18)}${OnlineBook.pending(next) ? next.me.scores.length + 1 + '번 홀 이어치기' :
        OnlineBook.dirty(next) ? '점수 전송 확인하기' : '친구 진행 상황 보기'}</button>` : ''
    const regroup = rounds.length >= 2 && rounds.slice(0, 2).every(r => r.margin < 0)
    return resume + reply + send + recap(rounds) + (off ? '' : relay(regroup))
  }
  function player(uid) {
    const p = names.get(uid)
    if (!p) return home()
    selected = p
    const status = relations.get(uid)?.status
    const field = esc(uid)
    const history = status === 'accepted' && !roomId ? series(uid) : {}
    const member = `<div class="social-cover"><small>회원번호 ${esc(p.number)}</small>
      <h3>${esc(p.nickname)}</h3>
      ${history.record ? `<small>보관한 경기 전적 · ${history.record}</small>` : ''}</div>`
    if (status === 'blocked') return panel('차단한 친구', member +
      '<button class="secondary" data-do="socialDelete">차단 해제</button>' + back)
    let main
    if (incoming(uid)) main = `<p>친구 신청이 도착했어요.</p><div class="social-pair">
      <button class="primary" data-do="socialAccept" data-task="friends" data-field="${field}">수락</button>
      <button class="secondary" data-do="socialDecline" data-field="${field}">거절</button></div>`
    else if (status === 'pending') main = '<small>친구 신청을 보냈어요. 상대의 수락을 기다리고 있어요.</small>'
    else if (status === 'accepted') main = withFriend(p, history)
    else if (!p.accepts) main = '<small>지금은 신청과 초대를 받지 않는 친구예요.</small>'
    else main = '<p>친구가 되면 서로 3홀 대결에 초대할 수 있어요.</p><button class="primary" data-do="socialRequest">친구 신청하기</button>'
    const remove = status === 'accepted' ? '친구 삭제' : status === 'pending' && !incoming(uid) ? '신청 취소' : ''
    const page = panel(status === 'accepted' ? '친구와 라운드' : '친구 신청', `${member}${main}
      <details><summary>친구 관리 ${icon('down', 17)}</summary><div class="social-pair">
        ${remove ? `<button class="secondary" data-do="socialDelete">${remove}</button>` : ''}
        <button class="social-danger" data-do="socialBlock">차단</button>
      </div></details>${back}`)
    page.dataset.relation = relationKey(uid)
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
    start, stop, open, inviteToRoom, friendInvite, link, pending, teaser, joined, outgoing, roomsChanged,
    actions: {
      social: open, socialBack: () => home(), socialAdd: add, socialFind: find, socialShare: share,
      socialNative: () => sendLink(true), socialCopy: () => sendLink(false),
      socialRefresh: () => {
        names.clear()
        warning = ''
        start()
        for (const [key, invite] of invited) if (invite.status === 'error') watchReply(key, invite)
        drawList()
      },
      socialMore: () => { limit += pageSize; drawList() },
      socialPlayer: byField(player), socialSend: send,
      socialClub: () => Clubhouse.open(),
      socialRelay: () => Relay.open(),
      socialResume: () => {
        const next = selected && isFriend(selected.uid) && series(selected.uid).next
        if (next) OnlineView.room(next.token)
        else home('경기 목록이 바뀌었어요. 친구를 다시 선택하세요.')
      },
      socialRequest: () => change(selected.uid, 'request', '친구 신청을 보냈어요.'),
      socialAccept: byField(uid => change(uid, 'accept', '친구가 됐어요. 이제 3홀 대결을 신청해 보세요.')),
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
