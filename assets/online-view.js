'use strict'

const OnlineView = (() => {
  const S = OnlineSync
  const B = OnlineBook
  const V = FriendlyView
  const total = seat => seat.scores.reduce((a, b) => a + b, 0)
  const rooms = S.rooms
  const back = '<button class="friend-exit" data-do="online">온라인 경기 목록</button>'
  const lobby = '<button class="friend-exit" data-do="friends" data-task="none">친구 대결로 돌아가기</button>'
  const localKey = 'golfer-maker-invite-1'
  let invitation = null, busy = false
  try { invitation = B.token(localStorage.getItem(localKey)) } catch {}
  const current = () => S.byToken($('friendly')?.dataset.match)
  const notice = e => B.pending(e) || B.dirty(e)
  const pending = () => (!!invitation && S.configured()) || rooms().some(notice)
  function teaser() {
    if (invitation && S.configured()) return '온라인 초대 확인'
    const next = rooms().find(B.pending)
    if (next) return `온라인 · ${next.me.scores.length + 1}번 홀 이어하기`
    return rooms().some(B.dirty) ? '점수 전송 대기' : '3홀 · 자동 순위표'
  }
  function link() {
    return `<div id="online-link" ${S.enabled() ? '' : 'hidden'}>
      <button class="online-gate" data-do="online" data-task="${pending() ? 'friends' : 'none'}">
        ${icon('pair', 23)}<span><b>온라인 대결</b><small>${teaser()}</small></span>${icon('chevron', 18)}
      </button></div>`
  }
  function panel(title, body, id = '') {
    show(title, `<section id="friendly" data-match="${id}">${body}</section>`)
  }
  function settings() {
    history.replaceState(history.state, '', location.pathname + location.search)
    const consoleLink = (path, text) =>
      `<a target="_blank" rel="noopener noreferrer" href="https://console.firebase.google.com/project/golfer-maker-mvp/${path}">${text}</a>`
    panel('온라인 대결 연결', `
      <div class="friend-cover"><small>개발자용 · 이 브라우저만</small><h3>golfer-maker-mvp</h3></div>
      <details id="online-guide"><summary>처음 한 번만 하는 Firebase 설정</summary>
        <ol>
          <li>${consoleLink('authentication/providers', '로그인 방법')}에서 ‘익명’을 켜고 저장하세요.</li>
          <li>${consoleLink('firestore', 'Firestore')}에 기본 데이터베이스가 없으면 Standard · (default) · 프로덕션 모드로 만드세요. 한국에서는 서울을 권장해요. 생성 후 위치 변경은 어려워요.</li>
          <li>아래 규칙을 복사해 ${consoleLink('firestore/rules', '보안 규칙')}에 붙여 넣고 게시하세요. 다른 앱의 규칙이 있으면 덮어쓰지 마세요.
            <button class="secondary full" id="copy-rules" disabled>경기 보안 규칙 복사</button>
            <small id="rules-message" role="status"></small>
            <a href="./firestore.rules" target="_blank" rel="noopener">규칙 원문 보기</a>
          </li>
          <li>${consoleLink('settings/general', '프로젝트 설정')}의 내 앱에서 웹 앱의 apiKey 값만 따옴표 없이 아래에 입력하세요.</li>
        </ol>
      </details>
      <small>이 브라우저에서만 온라인 대결을 켭니다. 다른 참가자에게 자동으로 적용되지 않아요.</small>
      <label for="web-key">Firebase 웹 앱의 공개 API 키</label>
      <input id="web-key" type="password" autocomplete="off" spellcheck="false" maxlength="48" placeholder="웹 앱 설정의 apiKey">
      <small>이 브라우저에만 저장하고 Firebase 연결에 사용해요. 비밀번호나 서비스 계정 키는 입력하지 마세요.</small>
      <p id="web-key-error" role="alert" hidden></p>
      <button class="primary" data-do="onlineConfig">이 기기에 저장</button>
      <button class="friend-exit" data-do="onlineClear">이 기기의 설정 지우기</button>`)
    const guide = $('online-guide')
    guide.addEventListener('toggle', async () => {
      const copy = guide.querySelector('button')
      try {
        const response = await fetch('./firestore.rules', { cache: 'no-cache' })
        const rules = await response.text()
        if (!response.ok || !rules.startsWith("rules_version = '2';")) throw Error('rules')
        copy.disabled = false
        copy.onclick = async () => {
          const note = guide.querySelector('#rules-message')
          try {
            await navigator.clipboard.writeText(rules)
            note.textContent = '복사했어요. Firebase 보안 규칙 화면에 붙여 넣으세요.'
          } catch { note.textContent = '원문을 열어 전체를 복사해 주세요.' }
        }
      } catch { copy.hidden = true }
    }, { once: true })
  }
  function configure(clear) {
    const input = $('web-key')
    try {
      const value = clear ? '' : input.value.trim()
      if (!clear && !value) throw Error('key')
      S.configure(value)
      input.value = ''
      location.reload()
    } catch (err) {
      $('web-key-error').textContent = err.message === 'key' ? '웹 앱 설정의 apiKey 값을 확인하세요.' : '브라우저 저장 공간을 확인하세요.'
      $('web-key-error').hidden = false
    }
  }
  function saveInvite(id) {
    invitation = id
    try {
      if (id) localStorage.setItem(localKey, id)
      else localStorage.removeItem(localKey)
    } catch {}
    if (!creating && state.phase === 'plan') schedule()
  }
  function welcome() {
    return `<aside class="friend-welcome"><b>온라인 3홀 대결 초대</b>
      <small>선수를 만들면 초대가 열려요. 설치한 앱에 선수가 있다면 앱의 ‘친구 대결 → 초대·결과 링크 입력’에 주소를 붙여 넣으세요.</small>
    </aside>`
  }
  const disclosure = `<small>참가하면 익명 ID와 선수 이름·외형·레벨, 홀별 공략·점수를 Firebase에 저장해요. 초대 링크를 가진 사람은 경기 기록을 볼 수 있어요.</small>`
  function list() {
    const book = rooms()
    const history = book.length ? B.opponents(book, book[0].uid) : []
    const entries = [...book.filter(notice), ...book.filter(e => !notice(e))]
    return `${invitation && S.configured() ? '<button class="secondary full" data-do="onlineInvite" data-task="friends">받은 초대 보기</button>' : ''}
      ${entries.map(e => {
        const seats = B.seats(e)
        const status = B.pending(e) ? (e.me.scores.length + 1) + '번 홀 치기'
          : B.dirty(e) ? '점수 전송 대기' : seats.length === 1 ? '친구 초대' : '순위표 보기'
        return `<button class="friend-room online-room-link" data-do="onlineRoom" data-field="${e.token}" data-task="${notice(e) ? 'friends' : 'none'}">
          ${V.face(seats[0])}<span><b>${seats[0].name}의 경기 · ${seats.length}명</b>
          <small>${g.life.dateInfo(g.life.koreaDay(e.updated)).md} · ${status}</small></span>
          <strong>${score(total(e.me))}</strong>${icon('chevron', 16)}</button>`
      }).join('')}
      ${history.length ? `<details class="online-history"><summary>상대별 전적 ${icon('down', 17)}</summary>
        ${history.map(o => ' <p>' + o.name + ' · ' + o.wins + '승 ' + o.ties + '무 ' + o.losses + '패</p>').join('')}
        <small>이 기기에 보관한 경기 중 두 선수가 모두 끝낸 결과예요.</small></details>` : ''}`
  }
  function online() {
    panel('온라인 대결', `<div class="friend-cover">
      <small>친선 경기 · 파 12 · 2~4명</small><h3>각자의 시간에, 같은 코스에서</h3>
      <div class="friend-player">${V.face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div>
      </div>
      <p>링크를 한 번만 보내세요. 친구와 따로 쳐도 같은 순위표에 점수가 모여요.</p>
      <div id="online-list">${list()}</div>
      ${!S.configured() ? '<p>이 기기의 연결 설정이 해제됐어요. 기존 경기는 볼 수 있어요.</p>' :
      rooms().length >= B.limit ? '<p>지난 경기를 정리하면 새 경기를 시작할 수 있어요.</p>' :
      '<button class="primary" data-do="onlineCreate">새 경기 만들기 ' + icon('arrow', 19) + '</button>'}
      ${disclosure}
      <button class="secondary full" data-do="friendPaste">초대 링크 입력</button>
      ${lobby}`)
    S.refresh()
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
        ${lobby}`)
    } finally { busy = false }
  }
  async function invite(id) {
    await S.setup
    if (S.byToken(id)) return room(id)
    if (S.configured()) saveInvite(id)
    return run(async active => {
      const doc = await S.preview(id)
      if (!active()) return
      if (S.byToken(id)) return room(id)
      const host = doc.players[doc.host]
      const count = Object.keys(doc.players).length
      panel('온라인 대결 초대', `<div class="friend-cover" data-course="${Friendly.course(doc.course)[0].id}">
        <small>3홀 · 현재 ${count}명 / 4명</small><h3>${host.name}의 초대</h3></div>
        ${liveSeats(Object.values(doc.players))}
        ${count === 4 ? '<p>네 명이 모두 참가했어요.</p>' :
          `<div class="friend-player">${V.face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div>
            <button class="primary" data-do="onlineJoin" data-task="friends" data-n="${doc.course}">이 선수로 수락하기</button>
            <p>지금 수락하고 나중에 쳐도 돼요. 이 기기에서 이어가세요.</p>${disclosure}`}
        <button class="friend-exit" data-do="onlineReject">초대 닫기</button>`, id)
    }, id)
  }
  function enter(join) {
    const id = join?.token
    // Freeze this golfer at acceptance, not after a slow connection.
    const golfer = structuredClone(state)
    return run(async active => {
      const entry = await S.enter(golfer, join)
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
    const unranked = ranked ? seats.filter(p => p.scores.length < 3) : seats
    const status = S.problem(entry.token) || (!navigator.onLine ? '오프라인 · 재연결 시 자동 전송' :
      B.dirty(entry) ? '점수 전송 중…' : '경기 현황')
    return `<div class="online-status"><small>${status}</small>
      ${S.problem(entry.token) ? '<button data-do="onlineRoom">다시 연결</button>' : '<small>' + seats.length + ' / 4명</small>'}
      </div>
      ${unranked.length ? `<div class="online-seats">${liveSeats(unranked, entry.me)}</div>` : ''}
      ${ranked ? `<h3 class="friend-sub">완주자 순위</h3>${V.standings(ready, entry.me, entry.course)}` : ''}
      ${!B.pending(entry) && seats.length > ready.length ? '<small>친구가 완주하면 순위표에 반영돼요.</small>' : ''}`
  }
  function tee(entry) {
    const others = B.seats(entry).filter(p => p.id !== entry.me.id)
    return { me: entry.me, id: entry.course, others }
  }
  function room(id) {
    const entry = S.byToken(id)
    if (!entry) return online()
    const n = entry.me.scores.length
    const share = B.full(entry) ? '' : `<button class="online-share" data-do="onlineShare">${icon('pair', 20)} 친구 초대하기</button>`
    panel('온라인 대결', `<div id="online-room" data-hole="${n + 1}">
      ${share}
      ${n < 3 ? V.teeBody(tee(entry), B.seats(entry), 'online') :
        `<div class="friend-cover" data-course="${Friendly.course(entry.course)[2].id}">
          <small>내 기록 · 3홀 완주</small><h3>${12 + total(entry.me)}타 · ${score(total(entry.me))}</h3></div>`}
      <div id="online-live" aria-live="polite">${live(entry)}</div>
      <div class="friend-tools">${back}<button data-do="onlineRemove">기록 정리</button></div>
    </div>`, id)
    S.watch(id)
  }
  function play(pick, index) {
    const entry = current()
    if (!entry || entry.me.scores.length !== index) return
    try {
      const focus = !!popup.querySelector('.friend-focus[aria-pressed=true]')
      const after = S.play(entry.token, index, pick, focus)
      schedule()
      V.animate(after.me, entry.course, index, pick, () => room(entry.token))
    } catch (error) { panel('온라인 대결', '<p role="alert">' + S.errorText(error) + '</p>' + back) }
  }
  function share() {
    const entry = current()
    if (!entry || B.full(entry)) return online()
    panel('온라인 대결 초대', `<div class="friend-cover"><small>3홀 · 최대 4명</small><h3>${B.seats(entry)[0].name}의 경기</h3></div>
      <p>초대 링크를 보낸 뒤 먼저 쳐도 돼요. 서로의 점수가 자동으로 모입니다.</p>
      <small>링크를 가진 사람은 누구나 기록을 보고 빈자리에 참가할 수 있어요. 함께 칠 친구에게만 보내세요.</small>
      ${navigator.share ? '<button class="primary" data-do="friendSend">초대 링크 보내기</button>' : ''}
      <div class="friend-copy">
        <input id="friend-url" readonly aria-label="온라인 초대 링크">
        <button data-do="friendCopy">링크 복사</button>
      </div>
      <div id="friend-copy-note" role="status"></div>
      <button class="friend-exit" data-do="onlineRoom">경기장으로 돌아가기</button>`, entry.token)
    const field = $('friend-url')
    field.value = location.origin + location.pathname + '#match=' + entry.token
    field.onclick = () => field.select()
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
    schedule()
    online()
  }
  function update(id) {
    if (invitation && S.byToken(invitation)) saveInvite(null)
    if (creating || state.phase !== 'plan') return
    if (popup.open) {
      const livePanel = $('online-live')
      if (livePanel && $('friendly').dataset.match === id) {
        const entry = current()
        if (!entry) return online()
        const hole = Number($('online-room').dataset.hole)
        if (hole !== entry.me.scores.length + 1) return room(id)
        // A friend can finish while I am deciding. Update the target
        // without replacing the current choice, focus switch or tee.
        const context = popup.querySelector('.friend-context')
        if (context) context.innerHTML = V.teeStatus(tee(entry), B.seats(entry))
        const expanded = livePanel.querySelector('details')?.open
        livePanel.innerHTML = live(entry)
        if (expanded && livePanel.querySelector('details')) livePanel.querySelector('details').open = true
        if (B.full(entry)) popup.querySelector('.online-share')?.remove()
      }
      if ($('online-list')) {
        const expanded = popup.querySelector('.online-history')?.open
        $('online-list').innerHTML = list()
        if (expanded && popup.querySelector('.online-history')) popup.querySelector('.online-history').open = true
        DailyActions.paint($('online-list'))
      }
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
    link, pending, teaser, invite, welcome, settings, listen,
    actions: {
      online, onlineCreate: () => enter(null),
      onlineJoin: course => enter({ token: $('friendly').dataset.match, course }),
      onlineReject: () => { saveInvite(null); online() },
      onlineInvite: () => invite(invitation),
      onlineRoom: (_, __, field) => room(field || $('friendly').dataset.match),
      onlinePlay: play, onlineShare: share, onlineRemove: remove, onlineDelete: forget,
      onlineFocus: () => V.toggleFocus(tee(current()), 'online'),
      onlineConfig: () => configure(false), onlineClear: () => configure(true),
    },
  }
})()
