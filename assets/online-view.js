'use strict'

const OnlineView = (() => {
  const S = OnlineSync
  const B = OnlineBook
  const V = FriendlyView
  const total = seat => seat.scores.reduce((a, b) => a + b, 0)
  const rooms = () => S.rooms()
  const back = '<button class="friend-exit" data-do="online">온라인 경기 목록</button>'
  const lobby = '<button class="friend-exit" data-do="friends" data-task="none">친구 대결로 돌아가기</button>'
  const upTo = button => button.replace(/>([^<]+)</, ` aria-label="$1">${icon('left', 22)}<`)
  let localKey, invitation = null, busy = false
  function loadInvite() {
    // The old shared key has no verifiable owner. Its room was created
    // before invitation controls and cannot accept additional players.
    const next = 'golfer-maker-invite-2-' + (S.owner() ? 'member-' + S.owner() : 'guest')
    if (localKey === next) return
    localKey = next
    invitation = null
    try { invitation = B.token(localStorage.getItem(localKey)) } catch {}
  }
  loadInvite()
  const current = () => S.byToken($('friendly')?.dataset.match)
  const notice = e => B.pending(e) || B.dirty(e)
  const pending = () => (!!invitation && S.configured()) || rooms().some(notice)
  function teaser() {
    if (invitation && S.configured()) return '온라인 초대 확인'
    const next = rooms().find(B.pending)
    if (next) return `${statusOf(next).label} · ${next.me.scores.length + 1}번 홀 치기`
    if (rooms().some(B.dirty)) return '점수 전송 대기'
    const recent = rooms()[0]
    if (!recent) return '3홀 · 실시간 순위표'
    const info = statusOf(recent)
    return info.label + (info.status === 'finished' ? ' · 결과 보기' : ' · 내 3홀 완주')
  }
  function link() {
    return `<div id="online-link" ${S.enabled() ? '' : 'hidden'}>
      <button class="online-gate" data-do="online" data-task="${pending() ? 'friends' : 'none'}">
        ${icon('online', 23)}<span><b>온라인 대결</b><small>${teaser()}</small></span>${icon('chevron', 18)}
      </button></div>`
  }
  function panel(title, body, id = '', gameplay = false, up = '') {
    show(title, `<section id="friendly" data-match="${id}" ${gameplay ? 'data-replay-game' : ''}>${body}</section>`, true, up)
  }
  function saveInvite(id) {
    invitation = id
    try {
      if (id) localStorage.setItem(localKey, id)
      else localStorage.removeItem(localKey)
    } catch {}
    if (!creating && state.phase === 'plan') schedule()
  }
  const ended = () => panel('온라인 대결 초대', '<p role="status">지금은 이 초대로 참가할 수 없어요.</p>' + back)
  function clearInvite(id) {
    if (!id || id !== invitation) return
    saveInvite(null)
    if (!popup.open) return
    if ($('friendly')?.dataset.match === id && popup.querySelector('[data-do=onlineJoin]')) ended()
    else drawList()
  }
  const disclosure = `<small>참가하면 계정 식별자와 선수 이름·외형·레벨, 홀별 공략·점수를 Firebase에 저장해요. 참가한 선수끼리 경기 기록을 볼 수 있어요.</small>`
  const filters = { all: '전체', playing: '진행', waiting: '대기', finished: '완료' }
  let filter = 'all'
  function statusOf(e) {
    const closed = !B.inviteOpen(e)
    const invites = closed ? {} : SocialView.outgoing(e)
    const shared = e.linkAction === 'shared'
    const info = B.progress(e, invites, shared || closed)
    const { status, mine, done, count } = info
    const next = e.me.scores.length + 1
    const solo = count === 1
    const fromLink = shared ? '링크 공유' : e.linkAction === 'copied' ? '링크 복사' : ''
    const checking = invites.error ? '초대 확인 필요' : invites.checking ? '초대 확인 중' : ''
    const extra = invites.accepted ? '친구 참가 확인 중' : invites.pending ? '추가 ' + invites.pending + '명 수락 대기' : checking
    const invite = invites.accepted ? '명단 갱신 중' : invites.pending ? `${invites.pending}명 초대`
      : checking || (invites.declined ? '다른 친구 초대' : fromLink || '초대하기')
    const other = solo ? '친구 미참가' : count === 2
      ? ['친구 시작 전', '친구 1/3홀', '친구 2/3홀', '친구 완주'][Object.entries(e.players).find(([uid]) => uid !== e.uid)[1].scores.length]
      : `${count}명 중 ${done}명 완주`
    const myStep = mine ? `${next}번 홀 치기` : '내 3홀 완주'
    let label, detail
    if (status === 'syncing') {
      label = '점수 전송 대기'
      detail = '이 기기에 저장했어요. 전송 후 순위에 반영돼요.'
    } else if (status === 'finished') {
      label = '대결 완료'
      detail = `참가한 ${count}명 모두 3홀을 마쳤어요.`
    } else if (solo && closed) {
      label = '초대 마감'
      detail = mine ? '추가 참가는 마감됐어요. 내 3홀은 계속 칠 수 있어요.' : '내 3홀을 마쳤어요. 새 경기에서 친구를 초대하세요.'
    } else if (solo && (invites.accepted || invites.pending)) {
      label = invites.accepted ? '친구 수락' : '수락 대기'
      detail = invites.accepted ? '참가 명단을 갱신하고 있어요.'
        : `${invites.nickname && invites.pending === 1 ? invites.nickname + '님' : '친구 ' + invites.pending + '명'}에게 초대를 보냈어요. ${mine ? '먼저 쳐도 돼요.' : '수락하면 명단에 표시돼요.'}`
    } else if (solo && checking) {
      label = checking
      detail = invites.error ? '내 친구에서 다시 확인해 주세요.' : '보낸 초대의 응답을 확인하고 있어요.'
    } else if (solo) {
      label = invites.declined ? '초대 거절' : shared ? '참가 대기' : mine ? next === 1 ? '시작 전' : '진행 중' : '친구 미참가'
      detail = invites.declined ? '다른 친구를 초대할 수 있어요.'
        : shared ? '링크를 공유했어요. 친구가 참가하면 여기에 표시돼요.'
        : e.linkAction === 'copied' ? '복사한 링크를 친구에게 보내세요. 아직 참가한 친구가 없어요.'
        : mine ? '친구를 초대하거나 먼저 시작하세요.' : '내 3홀은 끝났어요. 친구가 참가하면 대결이 이어져요.'
    } else {
      label = mine ? '진행 중' : '친구 경기 중'
      detail = mine ? `${myStep} · ${other}` : '내 3홀은 끝났어요. 친구의 완주를 기다리고 있어요.'
    }
    if (!solo && extra) detail += ' · ' + extra
    const soloStep = closed ? '초대 마감' : mine && !fromLink && !extra && !invites.declined ? other : invite
    const sub = status === 'finished' ? `${count}명 완주 · ${extra || '순위 보기'}` :
      status === 'syncing' ? myStep + ' · 기기에 저장' :
      [myStep, solo ? soloStep : other, !solo && extra].filter(Boolean).join(' · ')
    return { ...info, label, detail, sub, nickname: invites.nickname }
  }
  const glyph = { playing: 'flag', inviting: 'pair', waiting: 'clock', syncing: 'reset', finished: 'check' }
  function badge(info) {
    return `<span class="match-badge">${icon(glyph[info.status], 16)}${info.label}</span>`
  }
  const kt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' })
  function row(e, info) {
    const seats = B.seats(e)
    const peers = seats.filter(s => s.id !== e.me.id)
    const title = peers.length ? V.nameFor(peers[0], seats) + (peers.length > 1 ? ` 외 ${peers.length - 1}명` : '')
      : info.nickname || Friendly.course(e.course)[0].name
    const date = g.life.dateInfo(g.life.koreaDay(e.updated)).md
    return `<button class="friend-room online-room-link" data-do="onlineRoom" data-field="${e.token}" data-status="${info.status}" data-task="${notice(e) ? 'friends' : 'none'}">
      <span class="match-line">${badge(info)}<time aria-label="최근 갱신 ${date} ${kt.format(e.updated)}">${date} · ${kt.format(e.updated)}</time></span>
      <span class="match-line match-golfer">
        ${peers.length ? `<span class="friend-group">${peers.slice(0,2).map(V.face).join('')}</span>` :
          `<span class="match-pin" data-course="${Friendly.course(e.course)[0].id}">${icon('flag',20)}</span>`}
        <span class="match-title"><b>${title}</b><small>${info.sub}</small></span>
        <strong aria-label="내 점수 ${e.me.scores.length ? score(total(e.me)) : '기록 전'}">${e.me.scores.length ? score(total(e.me)) : '–'}</strong>${icon('chevron', 16)}
      </span>
      ${S.problem(e.token) ? '<small class="match-warning">갱신 실패 · 열어서 다시 연결</small>' : ''}
    </button>`
  }
  function list() {
    const book = rooms()
    const history = book.length ? B.opponents(book, book[0].uid) : []
    const entries = book.map(e => ({ e, info: statusOf(e) }))
    const subset = key => key === 'all' ? entries : entries.filter(r => r.info.group === key)
    const visible = subset(filter).sort((a,b) => Number(notice(b.e)) - Number(notice(a.e)))
    const inbox = invitation && S.configured()
    return `${inbox ? '<button class="secondary full" data-do="onlineInvite" data-task="friends">받은 초대 보기</button>' : ''}
      ${!book.length ? '<p class="match-empty">새 경기를 만들고 친구를 초대하세요. 서로 다른 시간에 쳐도 순위가 자동으로 바뀌어요.</p>' : `
        <div class="match-filters" role="group" aria-label="경기 상태">${Object.entries(filters).map(([key, title]) =>
          `<button data-do="onlineFilter" data-field="${key}" aria-pressed="${filter === key}">${title}<span data-private>${subset(key).length}</span></button>`).join('')}</div>
        ${!navigator.onLine ? '<small class="match-warning">오프라인 · 마지막으로 저장된 상태예요.</small>' : ''}
        <div class="match-list" aria-live="polite">${visible.map(({e, info}) => row(e, info)).join('') ||
          `<p class="match-empty">${filters[filter]} 상태의 경기가 없어요.</p>`}</div>`}
      ${history.length ? `<details class="online-history"><summary>상대별 전적 ${icon('down', 17)}</summary>
        ${history.map(o => ' <p>' + o.name + ' · ' + o.wins + '승 ' + o.ties + '무 ' + o.losses + '패</p>').join('')}
        <small>이 기기에 보관한 경기 중 두 선수가 모두 끝낸 결과예요.</small></details>` : ''}`
  }
  function drawList() {
    const el = $('online-list')
    if (!el) return
    const expanded = el.querySelector('.online-history')?.open
    const focused = el.contains(document.activeElement) && document.activeElement.dataset.field
    el.innerHTML = list()
    if (expanded && el.querySelector('.online-history')) el.querySelector('.online-history').open = true
    DailyActions.paint(el)
    if (focused) [...el.querySelectorAll('button')].find(b => b.dataset.field === focused)?.focus({ preventScroll: true })
  }
  function onlineFilter(_, __, key) {
    if (!Object.hasOwn(filters, key) || filter === key || !$('online-list')) return
    filter = key
    drawList()
    usage.record('online_filter_selected', { room_filter: filter })
  }
  function online() {
    const from = $('online-room') && current()
    if (!from || statusOf(from).group !== filter) filter = 'all'
    panel('온라인 대결', `<div class="match-hero">
        <div><small>3홀 · 파12 · 2~4명</small><div class="friend-player">${V.face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div></div>
        ${!S.configured() || rooms().length >= B.limit ? '' :
          '<button class="primary" data-do="onlineCreate">' + icon('plus', 17) + ' 새 경기 만들기</button>'}
      </div>
      ${!S.configured() ? '<p>온라인 대결을 준비 중이에요. 기존 경기는 볼 수 있어요.</p>' :
        rooms().length >= B.limit ? '<p>지난 경기를 정리하면 새 경기를 시작할 수 있어요.</p>' : ''}
      <div id="online-list">${list()}</div>
      <button class="secondary full" data-do="friendPaste">초대 링크 입력</button>
      ${disclosure}`, '', false, upTo(lobby))
    if (from) popup.querySelector(`.online-room-link[data-field="${from.token}"]`)?.scrollIntoView({ block: 'nearest' })
    S.watch()
  }
  async function run(task, id) {
    if (busy) return
    busy = true
    panel('온라인 대결', '<p id="online-busy" role="status">경기장에 연결하고 있어요…</p>' + lobby)
    const active = $('online-busy')
    try {
      await task(() => active.isConnected)
    } catch (error) {
      if (active.isConnected) panel('온라인 대결', `<p role="alert">${S.errorText(error)}</p>
        ${id && S.configured() ? '<button class="secondary full" data-do="onlineInvite">초대 다시 확인</button><button class="friend-exit" data-do="onlineReject">초대 닫기</button>' : ''}
        <button class="secondary full" data-do="friendStart">3홀 치고 결과 링크 보내기</button>
        ${lobby}`)
    } finally { busy = false }
  }
  async function invite(id) {
    await S.setup
    if (S.byToken(id)) {
      SocialView.joined(id)
      return room(id)
    }
    if (S.configured()) saveInvite(id)
    return run(async active => {
      const doc = await S.preview(id)
      if (!active()) return
      if (S.byToken(id)) return room(id)
      if (id !== invitation) return ended()
      const count = doc.count
      panel('온라인 대결 초대', `<div class="friend-cover" data-course="${Friendly.course(doc.course)[0].id}">
        <small>3홀 · ${doc.course === B.courseFor(id) ? '대결 규정' : '이전 규정'} · 현재 ${count}명 / 4명</small><h3>친구와 온라인 대결</h3></div>
        ${InviteGate.guide(B.fragment(id, doc.course))}
        <small>선수와 경기 기록은 참가 후에만 볼 수 있어요.</small>
        ${count === 4 ? '<p>네 명이 모두 참가했어요.</p>' :
          `<div class="friend-player">${V.face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div>
            <button class="primary" data-do="onlineJoin" data-task="friends" data-n="${doc.course}">이 선수로 수락하기</button>
            <p>지금 수락하고 나중에 쳐도 돼요. 이 기기에서 이어가세요.</p>${disclosure}`}
        <button class="friend-exit" data-do="onlineReject">초대 닫기</button>`, id)
      matchInviteViewed()
    }, id)
  }
  function enter(join) {
    const id = join?.token
    // Freeze this golfer at acceptance, not after a slow connection.
    const golfer = structuredClone(state)
    return run(async active => {
      const entry = await S.enter(golfer, join)
      if (id) SocialView.joined(id)
      if (id === invitation) saveInvite(null)
      if (active()) room(entry.token)
    }, id)
  }
  function liveSeats(seats, me) {
    return seats.map(p => `<div class="online-seat" data-id="${p.id}" data-holes="${p.scores.length}" data-total="${total(p)}">
      ${V.face(p)}<b>${V.nameFor(p, seats)}${p.id === me?.id ? ' (나)' : ''}</b>
      <small>${['참가', '1홀', '2홀', '완주'][p.scores.length]}</small>
      <strong>${p.scores.length ? score(total(p)) : '–'}</strong></div>`).join('')
  }
  function live(entry) {
    const seats = B.seats(entry)
    const ready = seats.filter(p => p.scores.length === 3)
    const ranked = !B.pending(entry) && ready.length > 1
    const pair = !B.pending(entry) && seats.length === 2
    const recap = pair && !B.dirty(entry) ? V.turnCard(entry.me, seats.find(p => p.id !== entry.me.id)) : ''
    const unranked = ranked ? seats.filter(p => p.scores.length < 3) : seats
    const status = B.dirty(entry) ? '점수 전송 대기' : '경기 현황'
    return `${unranked.length || S.problem(entry.token) ? `<div class="online-status"><small>${status}</small>
      ${S.problem(entry.token) ? '<button data-do="onlineRoom">다시 연결</button>' : '<small>' + ready.length + '명 완주</small>'}
      </div>` : ''}
      ${unranked.length ? `<div class="online-seats">${liveSeats(unranked, entry.me)}</div>` : ''}
      ${seats.length === 4 && ready.length < 4 ? '<small>네 명이 완주하면 1·3번 대 2·4번 팀 베스트볼도 볼 수 있어요.</small>' : ''}
      ${ranked ? `<h3 class="friend-sub">${B.dirty(entry) ? '내 점수 전송 전 · 임시 순위' : '완주자 순위'}</h3>${V.standings(ready, entry.me, entry.course, recap)}` : recap}
      ${ranked && !B.dirty(entry) && seats.length === ready.length ? '<button class="secondary full" data-do="clubhouse">클럽하우스 · 팀전과 스킨스 보기</button>' : ''}
      ${!recap && !B.pending(entry) && seats.length > ready.length ? '<small>친구가 완주하면 순위표에 반영돼요.</small>' : ''}`
  }
  function tee(entry) {
    const others = B.seats(entry).filter(p => p.id !== entry.me.id)
    return { me: entry.me, id: entry.course, others }
  }
  function summary(entry) {
    const info = statusOf(entry)
    const reconnect = S.problem(entry.token)
    const message = !navigator.onLine ? '오프라인 · 저장된 경기 현황이에요.' : reconnect
    return `<div class="online-summary" data-status="${info.status}" data-private>
      <div class="match-line">${badge(info)}<small>${info.count} / 4명 참가</small></div>
      <small>${info.detail}</small>${message ? `<small class="match-warning">${message}</small>` : ''}
    </div>`
  }
  function trackRoom(entry) {
    const banner = popup.querySelector('.online-summary')
    const status = banner.dataset.status
    observeMilestone(banner, banner, () => usage.record('online_status_viewed', { room_status: status }))
    if (!B.dirty(entry)) watchLeaderboard('online', B.seats(entry), entry.me)
  }
  function refreshBanner(entry) {
    const el = $('online-summary')
    const previous = el.firstElementChild
    const html = summary(entry)
    if (previous.dataset.status === statusOf(entry).status) {
      // Keep the impression key through score and connection changes.
      const template = document.createElement('template')
      template.innerHTML = html
      if (previous.innerHTML !== template.content.firstElementChild.innerHTML)
        previous.replaceChildren(...template.content.firstElementChild.childNodes)
    } else {
      observeMilestone(null, previous)
      el.innerHTML = html
    }
    trackRoom(entry)
  }
  function room(id) {
    const entry = S.byToken(id)
    if (!entry) return online()
    const n = entry.me.scores.length
    const share = B.full(entry) || !B.inviteOpen(entry) ? '' : `<button class="online-share" data-do="onlineShare">${icon('pair', 20)} ${B.seats(entry).length > 1 ? '친구 추가 초대' : '친구 초대하기'}</button>`
    panel('온라인 대결', `<div id="online-room" data-hole="${n + 1}">
      <div id="online-summary" role="status">${summary(entry)}</div>
      ${share}
      ${n < 3 ? V.teeBody(tee(entry), B.seats(entry), 'online') :
        `<div class="friend-cover match-score" data-private data-course="${Friendly.course(entry.course)[2].id}">
          <div><small>내 기록 · 3홀 완주</small><h3>${12 + total(entry.me)}타 · ${score(total(entry.me))}</h3></div>
          <div class="match-holes">${entry.me.scores.map((n,i) =>
            `<span><small>${i + 1}H</small><b data-par="${n}">${['버디','파','보기'][n+1]}</b></span>`).join('')}</div></div>`}
      <div id="online-live" aria-live="polite">${live(entry)}</div>
      ${n === 3 ? InviteGate.afterMatch() : ''}
      <div class="friend-tools"><button data-do="onlineRemove">이 기기의 경기 기록 정리</button></div>
    </div>`, id, n < 3, upTo(back))
    trackRoom(entry)
    S.watch(id)
  }
  function play(pick, index) {
    const entry = current()
    if (!entry || entry.me.scores.length !== index) return
    try {
      const focus = !!popup.querySelector('.friend-focus[aria-pressed=true]')
      const after = S.play(entry.token, index, pick, focus)
      matchHolePlayed('online', after.me)
      if (after.me.scores.length === 3) usage.record('online_round_completed')
      schedule()
      V.animate(after.me, entry.course, index, pick, () => room(entry.token))
    } catch (error) { panel('온라인 대결', '<p role="alert">' + S.errorText(error) + '</p>' + back) }
  }
  function share() {
    const entry = current()
    if (!entry || B.full(entry) || !B.inviteOpen(entry)) return online()
    panel('온라인 대결 초대', `<div class="friend-cover"><small>3홀 · 최대 4명</small><h3 data-amp-block>${B.seats(entry)[0].name}의 경기</h3></div>
      <p>초대 링크를 보낸 뒤 먼저 쳐도 돼요. 서로의 점수가 자동으로 모입니다.</p>
      <small>경기를 만든 뒤 7일 동안 링크를 가진 사람이 빈자리에 참가할 수 있어요. 함께 칠 친구에게만 보내세요.</small>
      ${MemberView.profile() && entry.me.id === 1 ? '<button class="secondary full" data-do="inviteRoster">내 친구 중에서 초대하기</button>' : ''}
      ${navigator.share ? '<button class="primary" data-do="friendSend">초대 링크 보내기</button>' : ''}
      <div class="friend-copy">
        <input id="friend-url" readonly aria-label="온라인 초대 링크">
        <button data-do="friendCopy">링크 복사</button>
      </div>
      <div id="friend-copy-note" role="status"></div>
      ${entry.me.id === 1 ? '<button class="friend-remove" data-do="onlineCloseInvites" data-private>이 경기의 초대 마감</button>' : ''}
      <button class="friend-exit" data-do="onlineRoom">경기장으로 돌아가기</button>`, entry.token)
    const field = $('friend-url')
    field.value = location.origin + location.pathname + B.fragment(entry.token, entry.course)
    field.onclick = () => field.select()
  }
  function closeInvites() {
    const entry = current()
    if (!entry || entry.me.id !== 1 || busy || !window.confirm(
      '보낸 링크와 친구 초대를 모두 마감할까요? 이미 참가한 선수는 계속 칠 수 있고 마감 후에는 다시 초대할 수 없어요.'
    )) return
    return run(async active => {
      await S.closeInvites(entry.token)
      if (active()) room(entry.token)
    })
  }
  function remove() {
    const entry = current()
    panel('보관함 정리', `<p>이 기기에서 경기와 상대 전적을 지우면 다시 이어칠 수 없어요. 전송 대기 중인 샷도 사라져요. 친구의 화면과 온라인 기록은 남아요.</p>
      <button class="secondary full" data-do="onlineRoom">취소</button>
      <button class="friend-remove" data-do="onlineDelete">이 기기에서 삭제</button>`, entry.token)
  }
  function forget() {
    try { S.remove(current().token) }
    catch (e) { return panel('온라인 대결', '<p>' + S.errorText(e) + '</p>' + back) }
    SocialView.roomsChanged()
    schedule()
    online()
  }
  function update(id) {
    loadInvite()
    SocialView.roomsChanged()
    if (invitation && S.byToken(invitation)) saveInvite(null)
    if (creating || state.phase !== 'plan') return
    if (popup.open) {
      const livePanel = $('online-live')
      if (livePanel && (id == null || $('friendly').dataset.match === id)) {
        const entry = current()
        if (!entry) return online()
        const hole = Number($('online-room').dataset.hole)
        if (hole !== entry.me.scores.length + 1) return room(entry.token)
        // A friend can finish while I am deciding. Update the target
        // without replacing the current choice, focus switch or tee.
        const context = popup.querySelector('.friend-context')
        if (context) context.innerHTML = V.teeStatus(tee(entry), B.seats(entry))
        const expanded = livePanel.querySelector('details')?.open
        livePanel.innerHTML = live(entry)
        refreshBanner(entry)
        if (expanded && livePanel.querySelector('details')) livePanel.querySelector('details').open = true
        const share = popup.querySelector('.online-share')
        if (B.full(entry) || !B.inviteOpen(entry)) share?.remove()
        else if (share && B.seats(entry).length > 1) share.lastChild.textContent = ' 친구 추가 초대'
      }
      drawList()
      if ($('online-link')) {
        $('online-link').outerHTML = link()
        DailyActions.paint($('online-link'))
      }
    }
    schedule()
  }
  function listen() {
    S.listen(update)
    S.setup.then(() => {
      if (invitation || $('online-link')) update()
    })
    popup.addEventListener('close', () => { if (!popup.open) S.leave() })
  }
  return {
    link, pending, teaser, invite, room, listen, invitesChanged: update,
    clearInvite,
    actions: {
      online, onlineFilter, onlineCreate: () => enter(null),
      onlineJoin: course => enter({ token: $('friendly').dataset.match, course }),
      // Closing a preview dismisses this device's link. Only the explicit
      // decline button in the member inbox sends a reply to the host.
      onlineReject: () => { saveInvite(null); online() },
      onlineInvite: () => invite(invitation),
      onlineRoom: (_, __, field) => room(field || $('friendly').dataset.match),
      onlinePlay: play, onlineShare: share, onlineCloseInvites: closeInvites, onlineRemove: remove, onlineDelete: forget,
      onlineFocus: () => V.toggleFocus(tee(current()), 'online'),
      inviteRoster: () => SocialView.inviteToRoom(current().token),
    },
  }
})()
