'use strict'

// Match cards are independent from the season. A link is an offer to join
// or add results, never an instruction to change either golfer's save.
const FriendlyView = (() => {
  const key = 'golfer-maker-friends-1'
  const B = FriendlyBook
  const F = Friendly
  const total = (seat) => seat.scores.reduce((n, value) => n + value, 0)
  const result = (value) => ['버디', '파', '보기'][value + 1]
  const face = (s) => `<span class="friend-face"><img src="${portrait(s)}" alt=""></span>`
  function nameFor(seat, players) {
    const same = players.filter(p => p.name === seat.name)
    const index = same.findIndex(p => p.id === seat.id)
    return same.length > 1 ? seat.name + '①②③④'[index] : seat.name
  }
  const remaining = (room) => room.me.scores.length < 3
  const here = () => book.find((r) => r.id === Number($('friendly')?.dataset.id))
  const randomId = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1
  const url = (players) => {
    const base = location.protocol === 'file:' ? 'https://crazydann.github.io/golfer_maker/' : location.origin + location.pathname
    return base + '#friends=' + FriendlyLink.encode(players)
  }

  let snapshot, book = [], readError = false
  let incoming = null
  function load() {
    try {
      snapshot = localStorage.getItem(key)
      const parsed = snapshot === null ? [] : JSON.parse(snapshot)
      if (!B.valid(parsed)) throw new Error('Invalid match book')
      book = parsed
      readError = false
    } catch {
      book = []
      readError = true
    }
  }
  load()

  function panel(title, body, room) {
    show(title, `<section id="friendly" data-id="${room?.id || ''}">${body}</section>`)
  }
  const lobbyButton = '<button class="friend-exit" data-do="friends" data-task="none">대결 목록</button>'
  function problem(text) {
    panel('친구 대결', `<p role="alert">${text}</p>${lobbyButton}`)
  }
  function commit(next) {
    if (!next) {
      problem('이 경기를 변경할 수 없어요. 목록에서 다시 열어 주세요.')
      return false
    }
    try {
      if (readError || !B.valid(next)) throw new Error('Cannot save match')
      if (localStorage.getItem(key) !== snapshot) {
        load()
        schedule()
        problem('다른 창에서 기록이 바뀌었어요. 최신 경기로 다시 열어 주세요.')
        return false
      }
      const json = JSON.stringify(next)
      localStorage.setItem(key, json)
      snapshot = json
      book = next
    } catch {
      problem('대결을 저장하지 못했어요. 이 브라우저의 저장 공간을 확인해 주세요.')
      return false
    }
    schedule()
    return true
  }

  function pending() {
    return SocialView.pending() || OnlineView.pending() || book.some(remaining)
  }
  function teaser() {
    if (SocialView.pending()) return SocialView.teaser()
    if (OnlineView.pending()) return OnlineView.teaser()
    const open = book.find(remaining)
    if (open) return `${open.me.scores.length + 1}번 홀 이어하기`
    if (!book.length) return '3홀 · 2~4명'
    return book[0].others.length ? '순위표 보기' : '친구 초대하기'
  }
  function link() {
    return `<button class="friend-link" data-do="friends">
      <span><b>친구 대결</b><small>${teaser()}</small></span>${icon('chevron', 18)}
    </button>`
  }
  function cardList(room) {
    const { me, id, others, updated } = room
    const playing = remaining(room)
    const host = me.id === id ? me : others[0]
    const people = [me, ...others]
    const label = playing ? `${me.scores.length + 1}번 홀 이어하기`
      : others.length ? `${people.length}인 순위표` : '초대 링크 보내기'
    const date = g.life.dateInfo(g.life.koreaDay(updated)).md
    return `<button class="friend-room" data-do="friendRoom" data-n="${id}" ${playing ? 'data-task="friends"' : ''}>
      <span class="friend-group">${people.slice(0, 2).map(face).join('')}</span>
      <span><b>${host.name}의 라운드</b><small>${date} · ${label}</small></span>
      <strong>${playing ? me.scores.length + '/3' : score(total(me))}</strong>${icon('chevron', 16)}
    </button>`
  }
  function lobby() {
    load()
    if (readError) return panel('친구 대결', '<p role="alert">이 기기의 대결 기록을 읽을 수 없어요. 브라우저 저장 설정을 확인해 주세요. 육성 기록은 그대로예요.</p>' + back())
    const full = book.length >= B.limit
    const rooms = [...book.filter(remaining), ...book.filter((r) => !remaining(r))]
    panel('친구 대결', `
      <div class="friend-cover">
        <small>3홀 스트로크 플레이 · 2~4명</small>
        <h3>친구와 한 라운드</h3>
        <div class="friend-player">${face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div>
      </div>
      ${SocialView.link()}
      ${OnlineView.link()}
      ${rooms.length ? cardList(rooms[0]) :
        '<p>먼저 3홀을 치고 친구에게 링크를 보내세요. 같은 코스에서 합계 타수가 적은 선수가 이겨요.</p>'}
      ${full ? '<p>경기 보관함이 가득 찼어요. 지난 경기를 열어 삭제하면 새로 시작할 수 있어요.</p>'
        : `<button class="primary" data-do="friendStart">${icon('pinFlag', 21)} ${rooms.length ? '새 대결 시작' : '3홀 먼저 치기'}</button>`}
      <button class="secondary full" data-do="friendPaste">초대·결과 링크 입력</button>
      ${rooms.length > 1 ? `<h3 class="friend-sub">다른 경기 <small>${rooms.length} / ${B.limit}</small></h3>
        <div>${rooms.slice(1).map(cardList).join('')}</div>` : ''}
      <details><summary>친구와 경기하는 방법 ${icon('down', 17)}</summary>
        <ol>
          <li>참가할 때의 능력치와 컨디션, 훈련 효과로 3홀을 쳐요. 체력과 일정은 소모하지 않아요.</li>
          <li>한 번만 쓸 수 있는 ‘집중’을 켜면 그 홀에서 버디 확률이 최대 10%p 오르고 보기 확률이 최대 5%p 내려가요.</li>
          <li>일반 대결은 친구가 경기를 마친 뒤 결과 링크를 돌려보내요. 받은 링크를 열어 순위표에 추가하세요.</li>
          <li>일반 대결에서는 단체 채팅방에 최신 순위표를 다시 공유해 주세요. 동점이면 공동 순위예요.</li>
        </ol>
        <p>이 기기에 최대 ${B.limit}경기를 보관해요. 친구끼리 즐기는 친선 경기로 공식 순위나 상금은 없어요.</p>
      </details>`)
  }

  function create() {
    const next = B.create(book, state, randomId(), Date.now())
    if (commit(next)) {
      usage.record('link_round_created')
      openRoom(book[0].id)
    }
  }
  function openRoom(id) {
    const room = book.find((r) => r.id === id)
    if (!room) return lobby()
    if (remaining(room)) tee(room)
    else board(room)
  }
  const controls = () => `<div class="friend-tools">${lobbyButton}
    <button data-do="friendRemove">기록 삭제</button></div>`
  function remove() {
    const room = here()
    if (!room) return lobby()
    panel('대결 기록 삭제', `
      <h3>${room.me.name} · ${g.life.dateInfo(g.life.koreaDay(room.updated)).md}</h3>
      <p>이 기기에서 이 경기만 삭제할까요? 삭제한 기록은 복구할 수 없어요. 이미 공유한 링크와 친구의 기록은 그대로 남아요.</p>
      <button class="secondary full" data-do="friendRoom" data-n="${room.id}">취소</button>
      <button class="friend-remove" data-do="friendDelete">이 경기 삭제</button>`, room)
  }
  function deleteRoom() {
    const room = here()
    if (room && commit(book.filter((r) => r.id !== room.id))) lobby()
  }

  function lines(room, focused, mode = 'friend') {
    const index = room.me.scores.length
    const hole = F.course(room.id)[index]
    const chances = F.odds(room.me, index, focused)
    return hole.choices.map((title, i) => {
      const [birdie, par, bogey] = chances[i]
      return `<button data-do="${mode}Play" data-task="friends" data-n="${i}" data-day="${index}">
        <b><span>${i ? '과감' : '안전'}</span>${title}</b>
        <small>버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</small></button>`
    }).join('')
  }
  function tee(room) {
    panel('친구 대결', teeBody(room, B.roster(room)) + controls(), room)
  }
  function teeStatus({ me, others }, players) {
    const i = me.scores.length
    const rival = F.rank(others)[0]?.seat
    // At the last tee the other scores are final. Give a concrete target
    // for this field without assuming that all four golfers have joined.
    let target = ''
    if (rival && i === 2) {
      const gap = total(rival) - total(me)
      if (gap >= 2) target = '보기로도 단독 1위'
      else if (gap === 1) target = '파면 단독 1위'
      else if (gap === 0) target = '파면 공동 1위 · 버디면 단독 1위'
      else if (gap === -1) target = '버디면 공동 1위'
      else target = '선두의 최종 기록 ' + score(total(rival))
    }
    const previous = i ? `${i}번 홀 ${result(me.scores[i - 1])}` : '티오프'
    return `<div class="friend-state" role="status">
          ${face(me)}<span><b>${nameFor(me, players)} <strong>${score(total(me))}</strong></b><small>${previous}</small></span>
          ${rival ? `<span>${face(rival)}<span><b>${nameFor(rival, players)}</b><small>이 홀 ${result(rival.scores[i])}</small></span></span>` : ''}
        </div>
        ${target ? `<div class="friend-target">${icon('flag', 17)} ${target}</div>` : ''}`
  }
  function teeBody(room, players, mode = 'friend') {
    const { me } = room
    const i = me.scores.length
    const hole = F.course(room.id)[i]
    return `<div id="friend-tee" data-hole="${i + 1}">
        <div class="friend-cover" data-course="${hole.id}">
          <small>${i + 1} / 3 홀 · 파${hole.par}</small><h3>${hole.name}</h3>
          <div>${g.activities[hole.id].stat} ${me.stats[hole.id]}</div>
        </div>
        <div class="friend-context">${teeStatus(room, players)}</div>
        <p>${hole.text}</p>
        ${me.focus < 0 ? `<button class="friend-focus" data-do="${mode}Focus" aria-pressed="false">
          ${icon('target', 21)} <b>집중</b><small>경기당 한 번</small><i></i></button>`
          : `<small class="friend-used">${icon('check', 17)} ${me.focus + 1}번 홀에서 집중 사용</small>`}
        <div class="friend-lines" aria-live="polite">${lines(room, false, mode)}</div>
        <small class="friend-note">공략을 누르면 바로 쳐요. 홀마다 저장됩니다.</small>
      </div>`
  }
  function focus() {
    toggleFocus(here(), 'friend')
  }
  function toggleFocus(room, mode) {
    const button = popup.querySelector('.friend-focus')
    if (!button || !room || room.me.focus >= 0) return
    const active = button.getAttribute('aria-pressed') === 'false'
    button.setAttribute('aria-pressed', active)
    button.querySelector('small').textContent = active ? '이 홀에 사용' : '경기당 한 번'
    const choices = popup.querySelector('.friend-lines')
    choices.innerHTML = lines(room, active, mode)
    DailyActions.paint(choices)
  }
  function play(pick, index) {
    const room = here()
    if (!room || room.me.scores.length !== index) return
    const focused = !!popup.querySelector('.friend-focus[aria-pressed="true"]')
    if (!commit(B.play(book, room.id, index, pick, focused, Date.now()))) return
    matchHolePlayed()
    if (book[0].me.scores.length === 3) usage.record('link_round_completed')
    animate(book[0].me, room.id, index, pick, () => openRoom(room.id))
  }
  function animate(me, course, index, pick, restore) {
    const hole = F.course(course)[index]
    const value = me.scores[index]
    if (autoSwing && !reducedMotion.matches)
      playSwing(hole.id, value, Boolean(pick), undefined, { friend: me, number: index + 1, restore })
    else {
      playCue(value === -1 ? 'birdie' : 'confirm')
      restore()
      // Without the swing animation the next tee appears under the same
      // finger. Don't let a second tap fire a shot on the following hole.
      const tee = $('friend-tee')
      if (tee) {
        const buttons = tee.querySelectorAll('button')
        for (const button of buttons) button.disabled = true
        setTimeout(() => {
          if (!tee.isConnected) return
          for (const button of buttons) button.disabled = false
          DailyActions.paint(tee)
        }, 350)
      }
    }
  }

  function standings(players, me, course = players[0].id) {
    const ranking = F.rank(players)
    const best = F.bestBall(players)
    const line = ranking.map(({seat, place, total}) =>
      `<div class="friend-standing" data-holes="3" data-id="${seat.id}" data-total="${total}" data-place="${place}">
        <span>${players.length === 1 ? '–' : place}</span>${face(seat)}
        <span><b>${nameFor(seat, players)}${seat.id === me?.id ? ' <em>나</em>' : ''}</b>
        <small>Lv.${seat.level} · ${12 + total}타</small></span>
        <strong>${score(total)}</strong>
      </div>`
    ).join('')
    const detail = (seat) => `<div class="friend-scores"><span>${nameFor(seat, players)}${seat.id === me?.id ? ' (나)' : ''}</span>
      ${seat.scores.map((value, i) => `<span>${result(value)}<small>${seat.picks[i] ? '과감' : '안전'}${seat.focus === i ? '✦' : ''}</small></span>`).join('')}</div>`
    return `<div class="friend-table">${line}</div>
      ${players.length > 1 ? `<div class="friend-team">
        <div><b>우리 팀 베스트볼</b><strong>${score(best.reduce((sum, n) => sum + n, 0))}</strong></div>
        <small>홀마다 가장 좋은 기록을 합쳤어요.</small>
        <div>${best.map((n,i) => `<span>${i + 1}H · ${result(n)}</span>`).join('')}</div>
      </div>` : ''}
      <details class="friend-details">
        <summary>홀별 스코어카드 ${icon('down', 17)}</summary>
        <div class="friend-scores"><span>✦ 집중</span>${F.course(course).map(h => `<span>${h.number}H<small>파${h.par}</small></span>`).join('')}</div>
        ${players.map(detail).join('')}
      </details>`
  }
  function board(room) {
    const players = B.players(room)
    const { me, id } = room
    const solo = players.length === 1
    const host = me.id === id
    const better = players.filter((s) => total(s) < total(me)).length
    const tie = players.some((s) => s.id !== me.id && total(s) === total(me))
    const headline = solo ? `${12 + total(me)}타 · ${score(total(me))}` : `${players.length}명 중 ${tie ? '공동 ' : ''}${better + 1}위`
    const instruction = solo ? '친구에게 초대 링크를 보내세요. 친구가 보낸 결과 링크를 열면 순위표가 완성돼요.'
      : host ? '친구의 새 결과가 오면 링크를 열어 추가하세요. 최신 순위표는 직접 공유해 주세요.'
      : '같이 보려면 결과 링크를 친구에게 보내세요. 점수는 자동으로 전송되지 않아요.'
    panel('친구 대결', `<div id="friend-board">
      <div class="friend-cover" data-course="${F.course(id)[2].id}">
        <small>3홀 완주 · 마지막 홀 ${result(me.scores[2])}</small><h3>${headline}</h3>
      </div>
      ${standings(players, me)}
      <button class="primary" data-do="friendShare">${solo ? '친구 초대하기' : host ? '순위표 공유하기' : '친구에게 결과 보내기'} ${icon('arrow', 21)}</button>
      <p class="friend-note">${instruction}</p>
      ${InviteGate.afterMatch()}
      <button class="friend-paste-link" data-do="friendPaste">받은 링크 입력</button>
      </div>${controls()}`, room)
    if (!solo) watchLeaderboard()
  }

  // Sharing always starts with a preview. The browser share sheet and clipboard
  // each require their own user gesture. Manual selection also works offline.
  function share() {
    const room = here()
    if (!room || remaining(room)) return lobby()
    const players = B.players(room)
    const title = players.length === 1 ? '친구 초대' : '경기 결과 공유'
    panel(title, `
      <div class="friend-cover">
        <small>골퍼 메이커 · 3홀 대결</small><h3>${room.me.name} · ${12 + total(room.me)}타</h3>
        <div class="friend-group">${players.map(face).join('')}</div>
      </div>
      <p>${players.length === 1 ? '함께 칠 친구에게 보내세요. 친구가 보낸 결과 링크를 열면 점수를 모을 수 있어요.'
        : '단체 채팅방에 최신 링크를 보내세요. 각자 이 링크를 열면 같은 결과를 확인할 수 있어요.'}</p>
      <small>링크에 ${players.length}명의 선수 이름·외형·레벨과 홀별 공략·점수가 포함돼요. 링크를 받은 사람은 누구나 볼 수 있어요.</small>
      ${navigator.share ? `<button class="primary" data-do="friendSend">${title}하기 ${icon('arrow', 20)}</button>` : ''}
      <div class="friend-copy">
        <input type="text" readonly id="friend-url" aria-label="대결 링크">
        <button data-do="friendCopy">링크 복사</button>
      </div>
      <div id="friend-copy-note" role="status"></div>
      <button class="friend-exit" data-do="friendRoom" data-n="${room.id}">내 경기로 돌아가기</button>`, room)
    const field = $('friend-url')
    field.value = url(players)
    field.onclick = () => field.select()
  }
  function fallback(field) {
    field.focus()
    field.select()
    field.setSelectionRange(0, field.value.length)
    $('friend-copy-note').textContent = '선택된 링크를 길게 눌러 복사하세요.'
  }
  async function copy() {
    const field = $('friend-url')
    const outcome = shareOutcome()
    try {
      await navigator.clipboard.writeText(field.value)
      outcome('success')
      if (field.isConnected) $('friend-copy-note').textContent = '링크를 복사했어요. 친구에게 붙여 넣어 주세요.'
    } catch (error) {
      outcome(error.name)
      if (field.isConnected) fallback(field)
    }
  }
  async function send() {
    const field = $('friend-url')
    const outcome = shareOutcome()
    try {
      // A single URL can be pasted into an installed app from a messenger.
      await navigator.share({ title: '골퍼 메이커 · 친구 대결', url: field.value })
      outcome('success')
    } catch (err) {
      outcome(err.name)
      if (err.name !== 'AbortError' && field.isConnected) fallback(field)
    }
  }
  function paste() {
    panel('링크 입력', `
      <label for="friend-input">친구가 보낸 초대 또는 결과 링크</label>
      <textarea rows="3" id="friend-input" maxlength="512" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="여기에 붙여 넣으세요"></textarea>
      <p id="friend-error" role="alert" hidden></p>
      <button class="primary" data-do="friendRead">스코어카드 확인 ${icon('arrow', 21)}</button>${lobbyButton}`)
  }
  function read() {
    if (InviteGate.fromLink($('friend-input').value)) return
    const token = OnlineBook.token($('friend-input').value)
    if (token) {
      inviteOpened()
      return OnlineView.invite(token)
    }
    const cards = FriendlyLink.parse($('friend-input').value)
    if (cards) {
      inviteOpened()
      return preview(cards)
    }
    $('friend-error').textContent = '링크를 읽지 못했어요. 주소 끝까지 복사했는지 확인하세요.'
    $('friend-error').hidden = false
  }

  function preview(cards) {
    load()
    if (readError) return lobby()
    const { status: mode, room, additions } = B.review(book, cards)
    if (mode === 'same') return openRoom(room.id)
    if (mode === 'conflict') return problem('같은 선수의 기록이 달라 추가하지 않았어요. 친구에게 최신 링크를 요청하세요.')
    if (mode === 'full')
      return panel('4인 대결', `<p>참가 인원이 4명을 넘을 수 없어 링크의 결과만 표시해요.</p>${standings(cards)}${lobbyButton}`)
    if (mode === 'join' && book.length >= B.limit)
      return problem('보관한 경기가 12개예요. 대결 목록에서 지난 경기를 하나 삭제한 후 링크를 다시 열어 주세요.')
    incoming = cards
    const joining = mode === 'join'
    const host = cards[0]
    const previewPlayers = joining ? cards : B.players(B.merge(book, cards, Date.now())[0])
    panel(joining ? '친구의 초대' : '친구의 경기 결과', `
      <div class="friend-cover" data-course="${F.course(host.id)[0].id}">
        <small>같은 코스 · 3홀 스트로크 플레이</small><h3>${host.name}의 라운드</h3>
      </div>
      ${joining ? '' : '<small>결과를 추가한 뒤의 순위표</small>'}
      ${InviteGate.guide()}
      ${standings(previewPlayers, room?.me)}
      ${joining ? `<div class="friend-player">${face(state.player)}<b>${playerName()} · Lv.${g.level(state)}</b></div>
        <button class="primary" data-do="friendJoin">이 선수로 참가하기 ${icon('arrow', 21)}</button>
        <p class="friend-note">3홀을 마친 뒤 친구에게 결과 링크를 보내세요. 설치한 앱에 내 선수가 있다면 앱의 ‘친구 대결’에서 링크를 입력하세요.</p>`
        : `<button class="primary" data-do="friendMerge">내 순위표에 ${additions.length}명 추가</button>
        <small>이미 저장한 점수는 그대로 유지돼요.</small>`}
      ${lobbyButton}`, room)
    if (joining) matchInviteViewed()
  }
  function accept(joining) {
    if (!incoming) return lobby()
    const next = joining ? B.join(book, state, incoming, randomId(), Date.now())
      : B.merge(book, incoming, Date.now())
    if (!commit(next)) return
    if (joining) usage.record('link_round_joined')
    incoming = null
    openRoom(book[0].id)
  }

  function welcome() {
    return InviteGate.banner()
  }
  function receive() {
    if (popup.open) return
    if (location.hash === '#firebase') {
      history.replaceState(history.state, '', location.pathname + location.search)
      return MemberView.open()
    }
    if (InviteGate.pendingFriend() && !creating && state.phase === 'plan') return InviteGate.receiveFriend()
    const match = location.hash.startsWith('#match=')
    if (!match && !location.hash.startsWith('#friends=') && !InviteGate.pendingFriend()) return
    if (creating) {
      const builder = document.querySelector('#creator .builder')
      if (!builder) return
      builder.querySelector('.friend-welcome')?.remove()
      builder.insertAdjacentHTML('afterbegin', welcome())
      return
    }
    if (state.phase !== 'plan') return
    const cards = match ? OnlineBook.token(location.hash) : FriendlyLink.parse(location.hash)
    // Leave the fragment intact until a golfer is ready, including across
    // a reload during creation, a tournament or a pending season rollover.
    history.replaceState(history.state, '', location.pathname + location.search)
    if (cards) inviteOpened()
    if (match && cards) return OnlineView.invite(cards)
    if (cards) preview(cards)
    else problem('올바른 대결 링크가 아니에요. 친구에게 링크를 다시 받아 주세요.')
  }
  function listen() {
    OnlineView.listen()
    if (creating && location.hash === '#firebase') receive()
    window.addEventListener('hashchange', receive)
    popup.addEventListener('close', receive)
    window.addEventListener('storage', (event) => {
      if (event.key !== key && event.key !== null) return
      // A match in another tab cannot replace a decision on the screen.
      if (popup.open && $('friendly')) return
      load()
      if (!creating && state.phase === 'plan') schedule()
    })
  }
  return {
    link, pending, teaser, welcome, receive, listen,
    face, nameFor, teeBody, teeStatus, toggleFocus, standings, animate,
    actions: {
      friends: lobby, friendStart: create, friendRoom: openRoom, friendPlay: play, friendFocus: focus,
      friendPaste: paste, friendRead: read, friendJoin: () => accept(true), friendMerge: () => accept(false),
      friendShare: share, friendCopy: copy, friendSend: send, friendRemove: remove, friendDelete: deleteRoom,
    },
  }
})()
