'use strict'

// Match cards are independent from the season. A link is an offer to join
// or add results, never an instruction to change either golfer's save.
const FriendlyView = (() => {
  const guestKey = 'golfer-maker-friends-1'
  let key = guestKey, owner = null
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
  function useAccount(uid, legacy = false) {
    const destination = uid ? guestKey + '-' + uid : guestKey
    if (legacy) {
      const previous = localStorage.getItem(guestKey)
      if (previous !== null) {
        const stored = localStorage.getItem(destination)
        if (stored !== null && stored !== previous) throw Error('conflict')
        localStorage.setItem(destination, previous)
        localStorage.removeItem(guestKey)
      }
    }
    owner = uid
    key = destination
    incoming = null
    load()
  }

  function panel(title, body, room, gameplay = false) {
    show(title, `<section id="friendly" data-id="${room?.id || ''}" ${gameplay ? 'data-replay-game' : ''}>${body}</section>`)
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
      if (owner !== localStorage.getItem('gm-session')) return false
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
    return Arena.pending() || Ghost.pending() || SocialView.pending() || OnlineView.pending() || Relay.pending() || TourView.pending() || book.some(remaining) || FieldDuel.returning()
  }
  function teaser() {
    if (Arena.pending()) return '18홀 승부 · 내 차례 확인'
    if (SocialView.pending()) return SocialView.teaser()
    if (Ghost.pending()) return '기록 대결 이어 치기'
    if (OnlineView.pending()) return OnlineView.teaser()
    if (TourView.pending()) return '정규 18홀 · 코스 열기'
    const open = book.find(remaining)
    if (open) return open.me.playoff !== undefined ? '3홀 작전 정하기' : `${open.me.scores.length + 1}번 홀 이어하기`
    if (Relay.pending()) return '릴레이 이어 치기'
    if (FieldDuel.returning()) return '오늘의 나라면? · 첫 도전'
    if (OnlineSync.rooms().length) return OnlineView.teaser()
    if (!book.length) return '정규 18홀 · 빠른 3홀'
    return book[0].others.length ? '순위표 보기' : '친구 초대하기'
  }
  function link() {
    return `<button class="friend-link" data-do="friends">
      <span><b>대결 라운지</b><small data-amp-block>${teaser()}</small></span>${icon('chevron', 18)}
    </button>`
  }
  function cardList(room) {
    const { me, id, others, updated } = room
    const playing = remaining(room)
    const host = me.id === id ? me : others[0]
    const people = [me, ...others]
    const label = playing ? me.playoff !== undefined ? '3홀 작전 정하기' : `${me.scores.length + 1}번 홀 이어하기`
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
    if (readError) return panel('대결 라운지', Lounge.menu() +
      '<p role="alert">이 기기의 3홀 기록을 읽을 수 없어요. 브라우저 저장 설정을 확인해 주세요. 육성 기록은 그대로예요.</p>' + back())
    const full = book.length >= B.limit
    const rooms = [...book.filter(remaining), ...book.filter((r) => !remaining(r))]
    panel('대결 라운지', `
      ${Lounge.menu()}
      <h3 class="friend-sub">자유 라운드 <small>혼자 또는 친구와</small></h3>
      <button class="tv-entry match-tour" data-do="tourHub" data-task="${TourView.pending() ? 'friends' : 'none'}">
        <span><small>무료 · 혼자 치기와 카드 공유</small><b>정규 18홀</b>
        <span class="friend-player">${face(state.player)}${playerName()} · Lv.${g.level(state)}</span></span>${icon('chevron', 20)}
      </button>
      ${OnlineView.link()}
      ${rooms.length && remaining(rooms[0]) ? cardList(rooms[0]) : ''}
      <div class="friend-hub">
        <button data-do="relay" data-task="${Relay.pending() ? 'friends' : 'none'}">${icon('relay', 22)}<b>릴레이 골프</b><small>${Relay.pending() ? '내 차례 이어 치기' : '한 공을 번갈아 치기'}</small></button>
        <button data-do="fieldDaily" data-task="${FieldDuel.returning() ? 'friends' : 'none'}">${icon('sunrise', 22)}<b>오늘의 나라면?</b><small>${FieldDuel.pending() ? '같은 조건으로 한 샷' : '오늘의 기록 확인'}</small></button>
        <button data-do="fieldDuel" data-n="0">${icon('target', 22)}<b>공략 연습</b><small>클럽 선택과 구질</small></button>
        <button data-do="clubhouse">${icon('trophy', 22)}<b>클럽하우스</b><small>주간 협동과 월례회</small></button>
      </div>
      <h3 class="friend-sub">링크 대결 <small>3홀 · 2~4명</small></h3>
      ${rooms.length ? remaining(rooms[0]) ? '' : cardList(rooms[0]) :
        '<p>먼저 3홀을 치고 친구에게 링크를 보내세요. 같은 코스에서 합계 타수가 적은 선수가 이겨요.</p>'}
      ${full ? '<p>경기 보관함이 가득 찼어요. 지난 경기를 열어 삭제하면 새로 시작할 수 있어요.</p>'
        : `<button class="primary" data-do="friendStart">${icon('pinFlag', 21)} ${rooms.length ? '새 대결 시작' : '3홀 먼저 치기'}</button>`}
      ${full ? '' : '<button class="secondary full" data-do="friendSetup">작전 대결 · 동점은 니어핀으로</button>'}
      ${offerCard()}
      <button class="secondary full" data-do="friendPaste">초대·결과 링크 입력</button>
      ${rooms.length > 1 ? `<h3 class="friend-sub">다른 경기 <small>${rooms.length} / ${B.limit}</small></h3>
        <div>${rooms.slice(1).map(cardList).join('')}</div>` : ''}
      <details><summary>친구와 경기하는 방법 ${icon('down', 17)}</summary>
        <ol>
          <li>참가할 때의 능력치와 컨디션, 훈련 효과로 3홀을 쳐요. 체력과 일정은 소모하지 않아요.</li>
          <li>한 번만 쓸 수 있는 ‘집중’을 켜면 그 홀에서 버디 확률이 4%p 오르고 보기 확률이 2%p 내려가요. 이전 규정 경기는 기존 효과를 유지해요.</li>
          <li>일반 대결은 친구가 경기를 마친 뒤 결과 링크를 돌려보내요. 받은 링크를 열어 순위표에 추가하세요.</li>
          <li>일반 대결에서는 단체 채팅방에 최신 순위표를 다시 공유해 주세요. 동점이면 공동 순위예요.</li>
        </ol>
        <p>이 기기에 최대 ${B.limit}경기를 보관해요. 친구끼리 즐기는 친선 경기로 공식 순위나 상금은 없어요.</p>
      </details>`, null, true)
    watchOffer()
  }
  function offerCard() {
    return MemberView.isGuest() ? `<button class="friend-benefits" data-do="memberBenefits">
      <span><b>내 골퍼와 계속할까요?</b><small>무료 가입으로 선수 백업, 친구 목록과 전용 배지를 이용하세요.</small></span>${icon('chevron', 18)}
    </button>` : ''
  }
  function watchOffer() {
    const offer = popup.querySelector('[data-do="memberBenefits"]')
    if (offer) observeMilestone(offer, offer, () => {
      if (MemberView.isGuest() && !document.querySelector('#consent-center[open]'))
        usage.record('membership_offer_viewed')
    })
  }
  function memberBenefits() {
    usage.record('membership_offer_opened')
    MemberView.open()
  }

  const formats = ['내 골퍼', '같은 골퍼', '핸디캡']
  const formatLabel = seat => formats[FriendlyLink.format(seat) - 3]
  function playoffLabel(value) {
    const lie = ['그린', '', '', '러프', '벙커', '물'][Math.floor(value / 10000)]
    return lie + ' ' + ((value % 10000) / 100).toFixed(2) + 'm'
  }
  let opening = 0, draft
  function setup() {
    opening = 0
    panel('작전 대결', `
      <div class="friend-cover" data-course="0"><small>작전 대결 · 링크로 2~4명</small>
        <h3>어디서 시작할까요?</h3></div>
      <div class="friend-courses" role="group" aria-label="시작 홀">
        ${g.holes.map((h,i) => `<button data-do="friendCourse" data-n="${i}" aria-pressed="${!i}">${h.name}<small>파 ${h.par}</small></button>`).join('')}
      </div>
      <p>먼저 동점에 대비해 니어핀 한 샷을 쳐요. 이어서 3홀 공략을 한 번에 제출하면 서로의 결과를 볼 수 있어요.</p>
      <div class="friend-formats">
        ${['내가 키운 실력으로 3홀 합계 겨루기', '같은 능력과 운으로 공략만 비교하기', '선수별 예상 타수를 반 타 단위로 빼기'].map((note, i) =>
          `<button data-do="friendDuel" data-n="${i}"><span><b>${formats[i]}</b><small>${note}</small></span>${icon('chevron', 18)}</button>`).join('')}
      </div>
      <small>동점이면 그린, 러프, 벙커, 물 순으로 비교해요. 같은 곳에서는 핀에 가까운 사람이 이겨요. 거리도 같으면 공동 순위예요.</small>${lobbyButton}`, null, true)
    if (!document.hidden) usage.record('match_setup_viewed')
  }
  function chooseCourse(index) {
    if (!g.holes[index]) return
    opening = index
    popup.querySelector('.friend-cover').dataset.course = index
    for (const b of popup.querySelectorAll('[data-do=friendCourse]'))
      b.setAttribute('aria-pressed', Number(b.dataset.n) === index)
  }
  function startDuel(index) {
    if (!formats[index]) return
    let id = randomId()
    while (F.course(id)[0].id !== opening) id = id === 0xffffffff ? 1 : id + 1
    FieldDuel.playoff(id, value => createRound(B.create(book, state, id, Date.now(), index + 3, value)), index === 1)
  }
  function plan(room) {
    const { me, id } = room
    draft = { id, focus: -1, picks: [0, 0, 0] }
    panel('3홀 작전', `<div class="friend-cover" data-private data-course="${F.course(id)[0].id}">
      <small>${formatLabel(me)} · 동점용 니어핀</small><h3>${playoffLabel(me.playoff)}</h3>
    </div>
    ${me.allowance === undefined ? '' : `<small data-private>내 예상 기록은 ${12 + me.allowance / 2}타예요. 이보다 더 많이 줄인 사람이 이겨요.</small>`}
    <p>홀마다 공략을 고르세요. 한 홀에 집중하면 버디가 4%p 늘고 보기가 2%p 줄어요.</p>
    <div class="friend-plan" id="friend-plan"></div>
    <button class="primary" data-do="friendSubmit">3홀 확정하고 결과 보기</button>
    <small>확정 후에는 바꿀 수 없어요. 나갔다 돌아오면 공략을 다시 골라요.</small>${controls()}`, room, true)
    refreshPlan(room)
  }
  function refreshPlan(room) {
    const focus = document.activeElement?.dataset
    $('friend-plan').innerHTML = F.course(room.id).map((h,i) => {
      const active = draft.focus === i
      const options = F.odds(room.me, i, active)
      return `<div class="friend-leg"><div><b>${i + 1}H · ${h.name} · 파${h.par}</b>
        <button aria-label="${i + 1}번 홀 집중" data-do="friendPlanFocus" data-n="${i}" aria-pressed="${active}">${icon('target', 16)} 집중</button></div>
        <small>${h.text}</small><div>
          ${h.choices.map((line, j) => `<button data-do="friendPlan" data-day="${i}" data-n="${j}" aria-pressed="${draft.picks[i] === j}">
            <b>${j ? '과감' : '안전'}</b>${line}<small>버디 ${options[j][0]}% · 보기 ${options[j][2]}%</small></button>`).join('')}
        </div></div>`
    }).join('')
    if (focus?.do === 'friendPlan' || focus?.do === 'friendPlanFocus') {
      const day = focus.day === undefined ? '' : `[data-day="${focus.day}"]`
      $('friend-plan').querySelector(`[data-do="${focus.do}"][data-n="${focus.n}"]${day}`)?.focus({preventScroll:true})
    }
  }
  function submitPlan() {
    const room = here()
    if (!room || room.id !== draft?.id || !$('friend-plan') || room.me.scores.length) return
    let next = book
    const played = []
    for (let i = 0; i < 3; i++) {
      next = B.play(next, room.id, i, draft.picks[i], draft.focus === i, Date.now())
      if (!next) return problem('작전을 저장하지 못했어요. 경기 목록에서 다시 열어 주세요.')
      played.push(next[0].me)
    }
    if (!commit(next)) return
    draft = null
    usage.record('match_plan_submitted')
    for (const me of played) matchHolePlayed('link', me)
    completed()
    board(book[0])
  }
  function completed() {
    usage.record('link_round_completed')
  }
  function create() {
    createRound(B.create(book, state, randomId(), Date.now()))
  }
  function createRound(next) {
    if (commit(next)) {
      usage.record('link_round_created')
      openRoom(book[0].id)
    }
  }
  function openRoom(id) {
    const room = book.find((r) => r.id === id)
    if (!room) return lobby()
    if (remaining(room) && room.me.playoff !== undefined) plan(room)
    else if (remaining(room)) tee(room)
    else board(room)
  }
  const controls = () => `<div class="friend-tools">${lobbyButton}
    <button data-do="friendRemove">기록 삭제</button></div>`
  function remove() {
    const room = here()
    if (!room) return lobby()
    panel('대결 기록 삭제', `
      <h3 data-amp-block>${room.me.name} · ${g.life.dateInfo(g.life.koreaDay(room.updated)).md}</h3>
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
        <small>버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</small>
        <span aria-hidden="true" class="match-odds" style="--birdie:${birdie}%;--par:${par}%"></span></button>`
    }).join('')
  }
  function tee(room) {
    panel('친구 대결', teeBody(room, B.roster(room)) + controls(), room, true)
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
          <small>${i + 1} / 3 홀 · 파${hole.par} · ${me.rules === 2 ? '대결 규정' : '이전 규정'}</small><h3>${hole.name}</h3>
          <div data-private>${g.activities[hole.id].stat} ${me.stats[hole.id]}</div>
        </div>
        <div class="friend-context" data-private>${teeStatus(room, players)}</div>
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
    matchHolePlayed('link', book[0].me)
    if (book[0].me.scores.length === 3) completed()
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

  function leadChart(leads) {
    if (!leads.length) return ''
    const scale = 18 / Math.max(1, ...leads.map(Math.abs))
    const points = leads.map((n, i) => [50 + 100 * i, 24 - n * scale])
    const label = n => n === undefined ? '대기' : !n ? '동점' : Math.abs(n) + '타 ' + (n > 0 ? '앞섬' : '뒤짐')
    return `<figure class="turn-chart">
      <figcaption>홀별 누적 타수 차이</figcaption>
      <svg viewBox="0 0 300 48" aria-hidden="true">
        <path d="M0 24h300" stroke="currentColor" stroke-dasharray="3 4" opacity=".4"/>
        <polyline points="${points.join(' ')}" stroke="currentColor" stroke-width="2.5" fill="none"/>
        ${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="currentColor"/>`).join('')}
      </svg>
      <div>${[0, 1, 2].map(i => `<span>${i + 1}H<b>${label(leads[i])}</b></span>`).join('')}</div>
    </figure>`
  }

  function turnCard(me, other) {
    const turn = F.turningPoint(me, other)
    if (!turn) return ''
    const { leads, kind, outcome, at } = turn
    const resultText = { win: '승리', loss: '패배', tie: '무승부' }[outcome]
    const hole = at === 2 ? '마지막 홀' : (at + 1) + '번 홀'
    let title, note
    if (kind === 'waiting') {
      title = leads.length === 2 ? '친구의 마지막 홀이 남았어요' : '친구가 경기 중이에요'
      note = '친구가 완주하면 최종 결과를 볼 수 있어요.'
    } else if (kind === 'playoff') {
      title = outcome === 'tie' ? '니어핀까지 동점이에요' : '니어핀으로 갈린 ' + resultText
      note = (me.allowance === undefined ? '3홀 합계' : '핸디캡 적용 후') + ' 동점으로 두 선수의 니어핀 기록을 비교했어요.'
    } else if (kind === 'adjusted') {
      title = `핸디캡 적용 후 ${Math.abs(turn.net)}타 차 ${resultText}`
      note = '아래는 실제로 친 타수 차이예요. 최종 순위는 각자의 예상 타수를 뺀 점수로 정했어요.'
    } else if (kind === 'draw' && !at) {
      title = '세 홀 모두 동점이에요'
      note = '나와 친구가 매 홀 같은 타수로 마쳤어요.'
    } else {
      const player = outcome === 'win' ? '내가' : '친구가'
      title = kind === 'draw' ? `${hole}에서 동점이 됐어요`
        : kind === 'comeback' ? `${hole}에서 ${player} 역전했어요`
          : `${hole}에서 ${player} 앞섰어요`
      note = `나는 ${result(me.scores[at])}, 친구는 ${result(other.scores[at])}. ` +
        (outcome === 'tie' ? '무승부로 마쳤어요.' : `최종 ${Math.abs(leads[2])}타 차 ${resultText}예요.`)
    }
    return `<div class="friend-turn" data-private>
      <div class="${outcome ? 'turn-verdict' : 'turn-pending'}">
        <small>${outcome ? '승부가 갈린 순간' : '경기 진행 상황'}</small>
        <strong>${title}</strong><span>${note}</span>
      </div>${leadChart(leads)}
    </div>`
  }

  function standings(players, me, course = players[0].id, recap = '') {
    const ranking = F.rank(players)
    const best = F.bestBall(players)
    const line = ranking.map(({seat, place, total}) =>
      `<div class="friend-standing" data-holes="3" data-id="${seat.id}" data-total="${total}" data-place="${place}">
        <span>${players.length === 1 ? '–' : place}</span>${face(seat)}
        <span><b>${nameFor(seat, players)}${seat.id === me?.id ? ' <em>나</em>' : ''}</b>
        <small>${seat.standard ? '같은 골퍼' : 'Lv.' + seat.level} · ${12 + total}타${seat.allowance === undefined ? '' : ' · 예상 ' + (12 + seat.allowance / 2) + '타'}</small>
        ${seat.playoff === undefined ? '' : `<small>니어핀 · ${playoffLabel(seat.playoff)}</small>`}</span>
        <strong>${score(total - (seat.allowance ?? 0) / 2)}</strong>
      </div>`
    ).join('')
    const detail = (seat) => `<div class="friend-scores"><span>${nameFor(seat, players)}${seat.id === me?.id ? ' (나)' : ''}</span>
      ${seat.scores.map((value, i) => `<span>${result(value)}<small>${seat.picks[i] ? '과감' : '안전'}${seat.focus === i ? '✦' : ''}</small></span>`).join('')}</div>`
    const format = formatLabel(players[0])
    return `${format ? `<small>${format} · ${players[0].allowance === undefined ? '3홀 합계' : '실타수 − 예상 타수'} 동점 시 니어핀으로 결정해요.</small>` : ''}<div class="friend-table">${line}</div>
      ${recap}
      ${players.length > 1 ? `<div class="friend-team">
        <div><b>우리 팀 베스트볼</b><strong>${score(best.reduce((sum, n) => sum + n, 0))}</strong></div>
        <small>홀마다 가장 좋은 기록을 합쳤어요.</small>
        <div>${best.map((n,i) => `<span>${i + 1}H · ${result(n)}</span>`).join('')}</div>
      </div>` : ''}
      <details class="friend-details" ${format ? 'open' : ''}>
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
    const ranks = F.rank(players)
    const place = ranks.find(row => row.seat.id === me.id).place
    const tie = ranks.some(row => row.seat.id !== me.id && row.place === place)
    const headline = solo ? `${12 + total(me)}타 · ${score(total(me))}` : `${players.length}명 중 ${tie ? '공동 ' : ''}${place}위`
    const instruction = solo ? '친구에게 초대 링크를 보내세요. 친구가 보낸 결과 링크를 열면 순위표가 완성돼요.'
      : host ? '친구의 새 결과가 오면 링크를 열어 추가하세요. 최신 순위표는 직접 공유해 주세요.'
      : '같이 보려면 결과 링크를 친구에게 보내세요. 점수는 자동으로 전송되지 않아요.'
    panel('친구 대결', `<div id="friend-board">
      <div class="friend-cover" data-private data-course="${F.course(id)[2].id}">
        <small>3홀 완주 · 마지막 홀 ${result(me.scores[2])}</small><h3>${headline}</h3>
      </div>
      ${standings(players, me, id, players.length === 2 ? turnCard(me, room.others[0]) : '')}
      <button class="primary" data-do="friendShare">${solo ? '친구 초대하기' : host ? '순위표 공유하기' : '친구에게 결과 보내기'} ${icon('arrow', 21)}</button>
      <p class="friend-note">${instruction}</p>
      ${offerCard()}
      ${InviteGate.afterMatch()}
      <button class="friend-paste-link" data-do="friendPaste">받은 링크 입력</button>
      </div>${controls()}`, room, true)
    watchOffer()
    if (!solo) watchLeaderboard('link', players, me)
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
        <small>골퍼 메이커 · 3홀 대결</small><h3 data-amp-block>${room.me.name} · ${12 + total(room.me)}타</h3>
        <div class="friend-group">${players.map(face).join('')}</div>
      </div>
      <p>${players.length === 1 ? '함께 칠 친구에게 보내세요. 친구가 보낸 결과 링크를 열면 점수를 모을 수 있어요.'
        : '단체 채팅방에 최신 링크를 보내세요. 각자 이 링크를 열면 같은 결과를 확인할 수 있어요.'}</p>
      <small>링크에 ${players.length}명의 선수 이름·외형·레벨과 홀별 공략·점수${room.me.playoff === undefined ? '' : '와 니어핀 결과' + (room.me.allowance === undefined ? '' : ' 및 예상 타수')}가 포함돼요. 링크를 받은 사람은 누구나 볼 수 있어요.</small>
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
    const matchId = $('friendly').dataset.match
    const outcome = shareOutcome()
    try {
      await navigator.clipboard.writeText(field.value)
      if (matchId) OnlineSync.rememberLink(matchId, 'copied')
      outcome('success')
      if (field.isConnected) $('friend-copy-note').textContent = '링크를 복사했어요. 친구에게 붙여 넣어 주세요.'
    } catch (error) {
      outcome(error.name)
      if (field.isConnected) fallback(field)
    }
  }
  async function send() {
    const field = $('friend-url')
    const matchId = $('friendly').dataset.match
    const outcome = shareOutcome()
    try {
      // A single URL can be pasted into an installed app from a messenger.
      await navigator.share({ title: '골퍼 메이커 · 친구 대결', url: field.value })
      if (matchId) OnlineSync.rememberLink(matchId, 'shared')
      outcome('success')
    } catch (err) {
      outcome(err.name)
      if (err.name !== 'AbortError' && field.isConnected) fallback(field)
    }
  }
  function paste() {
    panel('링크 입력', `
      <label for="friend-input">친구가 보낸 초대 또는 결과 링크</label>
      <textarea rows="3" id="friend-input" maxlength="4096" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="여기에 붙여 넣으세요"></textarea>
      <p id="friend-error" role="alert" hidden></p>
      <button class="primary" data-do="friendRead">스코어카드 확인 ${icon('arrow', 21)}</button>${lobbyButton}`)
  }
  function read() {
    if (TourView.fromLink($('friend-input').value)) return
    if (Relay.fromLink($('friend-input').value)) return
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
        <small>같은 코스 · 3홀 스트로크 플레이</small><h3 data-amp-block>${host.name}의 라운드</h3>
      </div>
      ${joining ? '' : '<small>결과를 추가한 뒤의 순위표</small>'}
      ${InviteGate.guide()}
      ${joining && host.playoff !== undefined ? `<p>${formatLabel(host)} · 먼저 니어핀 한 샷을 쳐요. 동점일 때만 쓰여요. 3홀 작전을 확정하면 친구의 결과도 보여요.</p>
        ${host.standard ? '<small>양쪽 모두 동일한 능력과 난수로 겨뤄요.</small>' : host.allowance !== undefined ? '<small>예상 타수를 반 타 단위로 빼고 비교해요.</small>' : ''}` : standings(previewPlayers, room?.me)}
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
    const host = incoming[0]
    if (joining && host.playoff !== undefined) {
      const cards = incoming
      return FieldDuel.playoff(host.id, value => {
        if (incoming === cards) acceptRound(true, value)
      }, !!host.standard)
    }
    acceptRound(joining)
  }
  function acceptRound(joining, playoff) {
    const next = joining ? B.join(book, state, incoming, randomId(), Date.now(), playoff)
      : B.merge(book, incoming, Date.now())
    if (!commit(next)) return
    if (joining) usage.record('link_round_joined')
    incoming = null
    openRoom(book[0].id)
  }

  function welcome() {
    if (location.hash.startsWith('#tour=')) return `<div class="friend-welcome">정규 18홀 초대가 왔어요. 선수를 만들면 친구의 카드가 열려요.${InviteGate.guide(location.hash)}</div>`
    if (location.hash.startsWith('#relay=')) return '<p class="friend-welcome">릴레이 골프 초대가 왔어요. 선수를 만들면 이어서 열려요.</p>'
    return InviteGate.banner()
  }
  function receive() {
    if (popup.open) return
    const tour = location.hash.startsWith('#tour=')
    if (tour && !creating) return TourView.receive()
    if (location.hash.startsWith('#relay=') && !creating) return Relay.receive()
    if (location.hash === '#firebase') {
      history.replaceState(history.state, '', location.pathname + location.search)
      return MemberView.open()
    }
    if (InviteGate.pendingFriend() && !creating && state.phase === 'plan') return InviteGate.receiveFriend()
    const match = location.hash.startsWith('#match=')
    if (!match && !tour && !location.hash.startsWith('#relay=') && !location.hash.startsWith('#friends=') && !InviteGate.pendingFriend()) return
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
      if (event.key?.startsWith('gm-tour-1-') && !creating && state.phase === 'plan') schedule()
      if (event.key !== key && event.key !== null) return
      // A match in another tab cannot replace a decision on the screen.
      if (popup.open && $('friendly')) return
      load()
      if (!creating && state.phase === 'plan') schedule()
    })
  }
  return {
    link, pending, teaser, welcome, receive, listen, useAccount,
    face, nameFor, teeBody, teeStatus, toggleFocus, standings, turnCard, animate,
    actions: {
      friendSetup: setup, friendCourse: chooseCourse, friendDuel: startDuel, friendSubmit: submitPlan,
      friendPlan: (n, day) => { draft.picks[day] = n; refreshPlan(here()) },
      friendPlanFocus: n => { draft.focus = draft.focus === n ? -1 : n; refreshPlan(here()) },
      friends: lobby, memberBenefits, friendStart: create, friendRoom: openRoom, friendPlay: play, friendFocus: focus,
      friendPaste: paste, friendRead: read, friendJoin: () => accept(true), friendMerge: () => accept(false),
      friendShare: share, friendCopy: copy, friendSend: send, friendRemove: remove, friendDelete: deleteRoom,
    },
  }
})()
