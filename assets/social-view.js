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
  const pageSize = 10
  let owner, unsubscribe, listener = 0, ready = false, warning = ''
  let limit = pageSize, selected, roomId, busy = false
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const incoming = uid => {
    const rel = relations.get(uid)
    return rel?.status === 'pending' && rel.from === uid
  }
  const isFriend = uid => relations.get(uid)?.status === 'accepted'
  const visible = invite => isFriend(invite.from) && !replying.has(invite.room)
  const inbox = () => [...requests.values()].filter(visible)
  const pending = () => inbox().length > 0 || [...relations.keys()].some(incoming)
  const summary = () => {
    const invites = inbox().length
    const friends = [...relations.keys()].filter(incoming).length
    return [invites && '대결 초대 ' + invites + '건', friends && '친구 신청 ' + friends + '건'].filter(Boolean).join(' · ')
  }
  const teaser = () => summary() || '친구 찾기 · 대결 초대'
  const action = () => pending() ? 'friends' : 'none'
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
      const card = $('social')?.dataset.relation
      if (card && selected && !busy && card !== relationKey(selected.uid)) player(selected.uid)
    }
    schedule()
  }

  function pause() {
    listener++
    unsubscribe?.()
    unsubscribe = null
  }
  function stop() {
    pause()
    owner = selected = roomId = null
    ready = busy = false
    warning = ''
    names.clear()
    relations.clear()
    requests.clear()
    replying.clear()
  }
  function start() {
    if (owner !== me()?.uid) stop()
    owner = me()?.uid
    if (!owner || document.hidden || !navigator.onLine || unsubscribe) return
    const version = ++listener
    unsubscribe = api().watchSocial(data => {
      if (version !== listener) return
      ready = true
      warning = ''
      const previous = [...requests.keys()]
      const outgoing = [...relations.keys()].filter(uid => relations.get(uid).status === 'pending' && !incoming(uid))
      relations.clear()
      requests.clear()
      for (const rel of data.relations) {
        const uid = rel.pair.find(id => id !== owner)
        if (uid && (rel.status !== 'blocked' || rel.from === owner)) relations.set(uid, rel)
      }
      for (const uid of outgoing) {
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
      <span><b>${esc(p.nickname)}</b><small>${detail || '회원번호 ' + esc(p.number)}</small></span>`
  }
  function record(uid) {
    const opponent = OnlineBook.opponents(OnlineSync.rooms(), owner).find(o => o.uid === uid)
    return opponent ? `${opponent.wins}승 ${opponent.ties}무 ${opponent.losses}패` : ''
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
    const detail = friends ? record(uid) || '첫 대결을 신청해 보세요' :
      rel.status === 'pending' ? '수락 대기 중' : '차단한 친구'
    return `<button class="social-row" data-do="socialPlayer" data-field="${field}">
      ${person(p, detail)}${friends ? '<strong>' + (roomId ? '초대' : '대결') + '</strong>' : ''}${icon('chevron', 18)}</button>`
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
    const friends = peers.filter(isFriend)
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
    target.innerHTML = (warning ? notice(warning) + retry : '') + received +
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
    const cover = `<div class="social-cover">
      <small>${roomId ? '3홀 친선 경기' : '내 회원번호 · ' + esc(member.number)}</small>
      <h3>${roomId ? '함께 칠 친구 선택' : esc(member.nickname)}</h3>
      <small>${roomId ? '친구가 수락하면 같은 코스에서 만나요.' : '친구와 편한 시간에 3홀을 겨뤄보세요.'}</small>
    </div>`
    panel(roomId ? '경기 초대' : '내 친구', `${notice(message)}${cover}
      ${roomId ? '<button class="secondary" data-do="socialShareRoom">경기 링크로 초대하기</button>' :
      `<div class="social-pair">
        <button class="secondary" data-do="socialAdd">${icon('plus', 19)}친구 찾기</button>
        <button class="secondary" data-do="socialShare">링크 공유</button>
      </div>`}
      <div id="social-list" class="social-stack"></div>
      ${roomId ? '<button class="social-back" data-do="socialRoom">경기장으로 돌아가기</button>' : lobby}`)
    drawList()
  }
  function open() {
    roomId = null
    home()
  }
  function inviteToRoom(token) {
    roomId = OnlineBook.token(token)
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
    roomId = null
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
  function player(uid) {
    const p = names.get(uid)
    if (!p) return home()
    selected = p
    const status = relations.get(uid)?.status
    const field = esc(uid)
    const scorecard = record(uid)
    const member = `<div class="social-cover"><small>회원번호 ${esc(p.number)}</small>
      <h3>${esc(p.nickname)}</h3>
      ${scorecard ? `<small>보관한 경기 전적 · ${scorecard}</small>` : ''}</div>`
    if (status === 'blocked') return panel('차단한 친구', member +
      '<button class="secondary" data-do="socialDelete">차단 해제</button>' + back)
    let main
    if (incoming(uid)) main = `<p>친구 신청이 도착했어요.</p><div class="social-pair">
      <button class="primary" data-do="socialAccept" data-task="friends" data-field="${field}">수락</button>
      <button class="secondary" data-do="socialDecline" data-field="${field}">거절</button></div>`
    else if (status === 'pending') main = '<small>친구 신청을 보냈어요. 상대의 수락을 기다리고 있어요.</small>'
    else if (!p.accepts) main = '<small>지금은 신청과 초대를 받지 않는 친구예요.</small>'
    else if (status === 'accepted') {
      const inRoom = roomId && OnlineSync.byToken(roomId)?.players[uid]
      main = inRoom ? '<small>이미 이 경기에 참가했어요.</small>' :
        `<p>${roomId ? '현재 경기로' : '새로운 3홀 경기를 만들어'} 친구를 초대합니다. 초대 후 먼저 쳐도 돼요.</p>
          <button class="primary" data-do="socialSend">${icon('flag', 20)}${roomId ? '이 경기에 초대하기' : scorecard ? '재대결 신청하기' : '3홀 대결 초대하기'}</button>
          <small>경기에 내 선수 이름, 외형, 레벨과 홀별 공략, 점수가 표시돼요.</small>`
    } else main = '<p>친구가 되면 서로 3홀 대결에 초대할 수 있어요.</p><button class="primary" data-do="socialRequest">친구 신청하기</button>'
    const remove = status === 'accepted' ? '친구 삭제' : status === 'pending' && !incoming(uid) ? '신청 취소' : ''
    panel(status === 'accepted' ? '친구와 라운드' : '친구 신청', `${member}${main}
      <details><summary>친구 관리 ${icon('down', 17)}</summary><div class="social-pair">
        ${remove ? `<button class="secondary" data-do="socialDelete">${remove}</button>` : ''}
        <button class="social-danger" data-do="socialBlock">차단</button>
      </div></details>${back}`).dataset.relation = relationKey(uid)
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
    panel('친구 관리', `<p><b>${esc(selected.nickname)}</b>${verb}</p>
      ${note && '<small>' + note + '</small>'}
      <div class="social-pair"><button class="secondary" data-do="socialPlayer" data-field="${esc(selected.uid)}">돌아가기</button>
        <button class="social-danger" data-do="socialConfirm" data-n="${Number(block)}">${label}</button></div>`)
  }

  async function send() {
    const p = selected
    const invitedRoom = roomId
    return run(async active => {
      let token = invitedRoom
      if (!token) {
        try { token = (await OnlineSync.enter(structuredClone(state), null)).token }
        catch (e) { return active() && fail(OnlineSync.errorText(e)) }
        // Keep the newly created room for retries. A failed invite must
        // never use up another slot in the golfer's match book.
        if (active()) roomId = token
      }
      if (!active()) return
      const current = sameAudience()
      try { await api().challenge(p.uid, token) }
      catch (error) {
        if (current()) usage.record('match_invitation_failed')
        if (!active()) return
        player(p.uid)
        return fail((invitedRoom ? '' : '경기는 만들었지만 초대를 보내지 못했어요. ') + api().errorText(error))
      }
      if (current()) usage.record('match_invitation_sent')
      if (active()) OnlineView.room(token)
    })
  }

  const byField = fn => (_, __, field) => fn(field)
  return {
    start, stop, open, inviteToRoom, friendInvite, link, pending, teaser, joined, decline,
    actions: {
      social: open, socialBack: () => home(), socialAdd: add, socialFind: find, socialShare: share,
      socialNative: () => sendLink(true), socialCopy: () => sendLink(false),
      socialRefresh: () => { names.clear(); warning = ''; start(); drawList() },
      socialMore: () => { limit += pageSize; drawList() },
      socialPlayer: byField(player), socialSend: send,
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
