'use strict'

const TourView = (() => {
  const T = TourMatch
  const B = TourBook
  const today = () => Golf.life.koreaDay(Date.now())
  const date = day => Golf.life.dateInfo(day).md
  const kind = ({ daily, other, arena }) => arena ? arena.type : daily ? 'daily' : other ? 'friendly' : 'career'
  const cup = round => T.season(round.day).name
  const label = round => round.daily ? '오늘의 코스' : '내 골퍼'
  const hubButton = '<button class="tv-back" data-do="tourHub">정규 18홀 목록</button>'
  const back = '<button class="tv-back" data-do="friends">대결 라운지로 돌아가기</button>'
  function key() {
    // The server profile may be unavailable after an offline restart. prepare()
    // sets the owner only after restoring the same local Firebase identity.
    const owner = MemberView.localOwner()
    const profile = MemberView.profile()
    if ((profile && profile.uid !== owner) || (owner && !MemberView.api()?.sameAccount(owner)))
      throw Error('Account switching')
    return B.storageKey(owner, localStorage.getItem('gm-session'))
  }
  const shelf = () => B.read(localStorage, key())
  let snapshot, active, draft, incoming, cached
  const cards = () => snapshot.rows.filter(row => !B.open(row)).map(row => row.round)
  const dailyRow = (rows, day) => rows.find(r => r.round.daily && r.round.day === day)
  function pending() {
    try {
      const k = key()
      if (cached?.key !== k || cached.raw !== localStorage.getItem(k)) cached = B.read(localStorage, k)
      const rows = cached.rows
      return rows.some(B.open) || (rows.some(r => r.round.daily) && !dailyRow(rows, today()))
    } catch { return false }
  }
  function error(message) {
    show('정규 18홀', `<section class="tv" id="tour-hub"><p role="alert">${message}</p>${back}</section>`)
  }
  function blocked(message) {
    usage.record('tour_entry_blocked')
    error(message)
  }
  function load() {
    try {
      snapshot = shelf()
      return true
    } catch {
      usage.record('tour_load_failed')
      error('기록을 열지 못했어요. 인터넷에 다시 연결한 뒤 로그인 계정과 기기 저장 공간을 확인해 주세요.')
      return false
    }
  }
  function save(round, other) {
    const arena = draft?.arena || active?.arena
    if (arena) {
      const saved = arena.type === 'ghost' ? Ghost.saveRound(arena, round, active?.round) : Arena.saveRound(arena.id, round)
      if (!saved) return false
      active = { round, arena, other: null }
      return true
    }
    try {
      snapshot = B.save(localStorage, key(), snapshot, round, other, today())
      active = B.find(snapshot.rows, round)
    } catch {
      usage.record('tour_save_failed')
      error('저장하지 못했어요. 다른 창이나 계정에서 기록이 바뀌었는지, 저장 공간이 충분한지 확인해 주세요.')
      return false
    }
    cached = snapshot
    schedule()
    return true
  }
  function rowButton(row) {
    const { round: r, other } = row
    const playing = B.open(row)
    const finished = r.holes.filter(h => h.strokes).length
    const status = playing ? `${finished + 1}번 홀 ${finished < r.holes.length ? '퍼팅' : '공략'}` : `${T.gross(r)}타`
    const note = other ? '친구 대결' : T.specialties[r.specialty].name
    return `<button class="tv-row" data-do="tourResume" data-n="${snapshot.rows.indexOf(row)}" data-task="${playing ? 'friends' : 'none'}">
      <span data-private><b>${label(r)} · ${note}</b><small>${date(r.day)} · ${cup(r)}</small></span>
      <strong data-private>${status}</strong>${icon('chevron', 17)}</button>`
  }
  function progress() {
    const n = active.round.holes.filter(h => h.strokes).length
    return { half: n < 9 ? 'front' : 'back', hole_index: n + 1 }
  }
  function exit() {
    if ($('tour-play') && active && B.open(active)) usage.record('tour_round_exited', progress())
    active = draft = null
  }
  function backToList() {
    const arena = active?.arena || draft?.arena
    if (!arena) return hub()
    const completed = T.done(active?.round)
    exit()
    if (arena.type === 'ghost') return completed ? Ghost.board() : Ghost.open()
    Arena.returnTo(arena.id)
  }
  function competition(arena, round) {
    exit()
    if (round) {
      active = { round, arena, other: null }
      resumePlay()
    } else setup(arena.type === 'ghost' && arena.daily, null, arena)
  }
  function hub() {
    exit()
    incoming = draft = null
    if (!load()) return
    const day = today()
    const season = T.season(day)
    const future = T.season(season.end + 1)
    const daily = dailyRow(snapshot.rows, day)
    const playing = snapshot.rows.filter(r => r !== daily && B.open(r))
    const completed = snapshot.rows.filter(r => r !== daily && !B.open(r))
    const title = TourReview.tag(cards())
    const todayTask = daily ? B.open(daily) : snapshot.rows.some(r => r.round.daily)
    const dailyNote = !daily ? '같은 골퍼로 하루 한 번' : B.open(daily) ? '이어 치기' : '오늘의 기록 보기'
    show('정규 18홀', `<section class="tv" id="tour-hub">
      <div class="tv-cover" data-quarter="${season.index}"><small>${date(season.end)}까지 · 파72</small>
        <h3>${season.name}</h3><p>${season.description}</p></div>
      ${playing.length ? '<h4>이어 치기</h4>' + playing.map(rowButton).join('') : ''}
      <div class="tv-choices">
        <button data-do="tourSetup" data-n="0"><b>내 골퍼로 치기</b><small>키운 실력으로 도전</small>${icon('arrow', 18)}</button>
        <button data-do="tourSetup" data-n="1" data-task="${todayTask ? 'friends' : 'none'}"><b>오늘의 코스</b><small>${dailyNote}</small>${icon('arrow', 18)}</button>
      </div>
      <p>18홀을 마치고 친구에게 내 카드를 보내세요. 친구가 카드를 돌려주면 두 사람의 샷을 겹쳐 볼 수 있어요.</p>
      <button class="tv-row tv-dna" data-do="tourDNA"><span><b>나의 골프 DNA</b><small data-private>${title || '샷 기록으로 찾는 플레이 스타일'}</small></span>${icon('chevron', 17)}</button>
      ${completed.length ? '<h4>지난 라운드</h4>' + completed.map(rowButton).join('') : ''}
      <details><summary data-do="tourDetails">보관 방법과 다음 시즌 ${icon('down', 18)}</summary>
        <p>이 기기에 완주한 경기 20개와 진행 중인 경기를 보관해요. 오늘의 코스는 한국 자정에 바뀌고 미완주한 일일 경기는 최근 6개까지 이어 칠 수 있어요.</p>
        <p>${date(future.start)}부터 ${future.name}이 열려요. ${future.description}</p></details>
      ${back}</section>`)
    if (!document.hidden) usage.record('tour_lobby_viewed')
  }

  function setup(daily, other = null, arena = null) {
    const day = arena?.day || other?.day || today()
    const seed = arena?.seed || other?.seed || (daily ? T.dailySeed(day) : crypto.getRandomValues(new Uint32Array(1))[0] || 1)
    draft = { day, seed, daily, other, specialty: 0, arena }
    const row = !arena && B.find(snapshot.rows, draft)
    if (row) return resume(snapshot.rows.indexOf(row))
    if (!arena && !B.allowed(snapshot.rows, draft, today())) return blocked('이어 치는 경기가 많아요. 먼저 한 경기를 마쳐 주세요.')
    const season = T.season(day)
    const recommended = arena ? -1 : TourReview.suggest(cards())
    const ghost = arena?.type === 'ghost'
    const note = arena ? '내 골퍼로 같은 코스에 도전해요. 마감 전에 18홀을 마치고 점수를 보내세요.' : daily ? '같은 선수와 바람으로 공략을 겨뤄요. 오늘은 처음 시작한 한 경기만 기록해요.'
      : '지금 내 골퍼의 실력으로 쳐요. 체력과 일정은 그대로예요.'
    show('정규 18홀 · ' + (ghost ? '기록 대결' : label(draft)), `<section class="tv" id="tour-setup">
      <div class="tv-cover" data-quarter="${season.index}"><small>${date(day)}　/　PAR 72</small>
        <h3>${season.name}</h3><p>${season.description}</p></div>
      ${ghost ? Ghost.note(arena) : `<p>${note} ${other ? '친구의 기록은 완주한 뒤에 열려요.' : ''}</p>`}
      <h4>이번 경기의 주특기</h4>
      <div class="tv-styles" data-amp-block>${T.specialties.map((s, i) => `<button data-do="tourStyle" data-n="${i}" aria-pressed="${i === 0}">
        <span><b>${s.name}</b>${recommended === i ? '<em data-private>내 그린 적중률 1위</em>' : ''}<small>${s.description}</small></span></button>`).join('')}</div>
      <small>선택한 구질로 칠 때만 효과가 있어요. 샷과 퍼팅은 한 번 칠 때마다 저장돼요.</small>
      <button class="primary" data-do="tourStart">첫 홀로 ${icon('arrow', 19)}</button>
      ${ghost ? '<button class="tv-back" data-do="tourHub">기록 대결로 돌아가기</button>' : hubButton}</section>`)
    if (!document.hidden) usage.record('tour_setup_viewed', { tour_type: kind(draft) })
  }
  function style(index) {
    if (!draft || !T.specialties[index] || index === draft.specialty) return
    draft.specialty = index
    for (const b of $('tour-setup').querySelectorAll('[data-do=tourStyle]'))
      b.setAttribute('aria-pressed', Number(b.dataset.n) === index)
    usage.record('tour_specialty_selected')
  }
  function start() {
    if (!draft || !$('tour-setup')) return
    const { seed, day, daily, specialty, other } = draft
    if (!draft.arena && (!other || daily) && day !== today()) return blocked('한국 자정이 지나 오늘의 코스가 바뀌었어요. 목록에서 새 코스를 선택하세요.')
    const round = T.create(state, seed, day, daily, specialty, draft.arena ? Math.max(day, today()) : today())
    if (!round) return blocked('선수 정보를 불러올 수 없어요. 홈에서 선수를 확인해 주세요.')
    if (!save(round, other)) return
    usage.record('tour_round_started', { tour_type: kind(draft) })
    draft = null
    TourPlay.render(round)
  }
  function resumePlay() {
    TourPlay.render(active.round, !!active.arena)
    usage.record('tour_round_resumed', progress())
  }
  function resume(index) {
    active = snapshot.rows[index]
    if (!active) return hub()
    if (B.open(active)) resumePlay()
    else board()
  }
  function advance() {
    if (!active) return hub()
    if (!T.done(active.round)) return TourPlay.render(active.round, true)
    const { arena } = active
    if (!arena) return board()
    if (arena.type === 'ghost') return backToList()
    // Only the final “18홀 점수 보내기” action submits an online score.
    exit()
    return Arena.submit(arena.id)
  }
  function stroke(fn, choice) {
    if (!active || !B.open(active)) return false
    const round = fn(active.round, choice)
    return !!round && save(round, active.other)
  }
  function completed() {
    if (active && T.done(active.round))
      usage.record('tour_round_completed', { tour_type: kind({ daily: active.round.daily, other: active.other, arena: active.arena }) })
  }

  function cardLine(name, card) {
    const out = card.holes.slice(0, 9).reduce((sum, h) => sum + h.strokes, 0)
    const gross = T.gross(card)
    return `<div><b>${name}</b><span>${out}</span><span>${gross - out}</span><strong>${gross}</strong></div>`
  }
  function board() {
    if (active?.arena) return backToList()
    if (!active || B.open(active)) return hub()
    const mine = T.card(active.round)
    const other = active.other
    const diff = other && T.compare(mine, other)
    const band = !other ? 'solo' : diff > 0 ? 'loss' : diff < 0 ? 'win' : 'tie'
    const headline = other ? { win: '승리', loss: '패배', tie: '무승부' }[band] : '완주'
    const season = T.season(mine.day)
    const team = other && mine.holes.reduce((sum, h, i) => sum + Math.min(h.strokes, other.holes[i].strokes), 0)
    const lines = mine.holes.map((h, i) => {
      const course = T.course(mine, i)
      return `<div><b>${i + 1}H</b><span>${course.par}</span><span>${h.strokes}</span><span>${other?.holes[i].strokes ?? '–'}</span></div>`
    }).join('')
    const distance = card => (T.pin(card) / 100).toFixed(2) + 'm'
    show('18홀 스코어카드', `<section class="tv" id="tour-board" data-compared="${!!other}" data-result="${band}">
      <div class="tv-cover" data-private data-quarter="${season.index}">
        <small>${date(mine.day)}　/　${season.name} · ${label(mine)}</small>
        <h3>${T.gross(mine)}타　${headline}</h3>
        <p>${TourReview.tip(mine, other)}</p>
      </div>
      <div class="tv-table" data-private>
        <div><span>파 72</span><span>전반</span><span>후반</span><span>합계</span></div>
        ${cardLine('나', mine)}${other ? cardLine('친구', other) : ''}
      </div>
      ${other ? `<p data-private class="tv-best"><b>둘이 한 팀이라면 · 베스트볼 ${team}타</b>
        홀마다 더 좋은 기록을 골랐어요. ${team <= T.par ? '파72를 지켰어요!' : '파72까지 ' + (team - T.par) + '타 남았어요.'}</p>` : ''}
      <details><summary data-do="tourScorecard">홀별 타수와 동점 규정 ${icon('down', 18)}</summary>
        <div class="tv-table" data-private><div><span>홀</span><span>파</span><span>나</span><span>친구</span></div>${lines}</div>
        <p>동타면 18홀에서 그린을 공략한 샷이 핀까지 남긴 거리 합계로 겨뤄요. 짧은 쪽이 이겨요. 같으면 무승부예요.<br>나 ${distance(mine)}${other ? ' · 친구 ' + distance(other) : ''}</p>
      </details>
      <button class="primary" data-do="tourReview">${other ? '승부처와 두 사람의 샷 보기' : '내 샷 복기와 훈련 추천'} ${icon('arrow', 18)}</button>
      <button class="secondary" data-do="tourShare">${other ? '내 카드 돌려보내기' : '친구에게 도전장 보내기'}</button>
      <p>${other ? '결과는 자동으로 전달되지 않아요. 친구도 함께 보려면 내 카드를 보내세요.' : '친구가 보낸 카드를 열면 이 기록과 바로 비교할 수 있어요.'}</p>
      ${hubButton}</section>`)
    if (document.hidden) return
    usage.record('tour_result_viewed')
    if (other) usage.record('tour_comparison_viewed', { result_band: band })
  }
  function share() {
    if (!active || B.open(active)) return hub()
    const mine = T.card(active.round)
    show('내 카드 보내기', `<section class="tv" id="tour-share">
      <div class="tv-cover" data-quarter="${T.season(mine.day).index}"><small>GOLFER MAKER　/　18 HOLES</small>
        <h3>${cup(mine)}</h3><p>${date(mine.day)} · ${label(mine)} · 파72</p></div>
      <p>${mine.daily ? '같은 날의 첫 기록으로 비교해요. 오늘 자정이 지나면 이미 시작한 친구만 비교할 수 있어요.' : '친구는 같은 코스에서 자기 골퍼로 쳐요. 두 사람 모두 완주하면 결과를 비교할 수 있어요.'}</p>
      <small>링크를 가진 사람은 내 게임 속 공략과 공의 궤적, 퍼팅, 타수를 볼 수 있어요. 이름과 계정, 능력치는 포함되지 않아요.</small>
      ${navigator.share ? `<button class="primary" data-do="tourSend">친구에게 공유 ${icon('arrow', 18)}</button>` : ''}
      <textarea class="amp-private" readonly aria-label="정규 18홀 링크" rows="2" spellcheck="false"></textarea>
      <button class="secondary" data-do="tourCopy">링크 복사</button><small role="status"></small>
      <button class="tv-back" data-do="tourBoard">스코어카드로 돌아가기</button></section>`)
    $('tour-share').querySelector('textarea').value = B.base(location) + B.encode(mine)
    if (!document.hidden) usage.record('tour_invite_created')
  }
  async function send(copy) {
    const field = $('tour-share').querySelector('textarea')
    const status = $('tour-share').querySelector('[role=status]')
    const outcome = shareOutcome()
    try {
      if (copy) await navigator.clipboard.writeText(field.value)
      else await navigator.share({ title: '골퍼 메이커 · 정규 18홀', url: field.value })
      outcome('success')
      status.textContent = copy ? '링크를 복사했어요. 친구에게 붙여 넣어 주세요.' : '공유 화면에서 돌아왔어요.'
    } catch (err) {
      outcome(err.name)
      if (!field.isConnected || err.name === 'AbortError') return
      field.focus()
      field.select()
      field.setSelectionRange(0, field.value.length)
      status.textContent = '선택된 링크를 길게 눌러 복사하세요.'
    }
  }

  function preview(card) {
    if (!load()) return
    incoming = card
    const row = B.find(snapshot.rows, card)
    if (!B.allowed(snapshot.rows, card, today())) {
      if (card.day > today()) return blocked('아직 열리지 않은 코스예요. 기기 날짜를 확인해 주세요.')
      if (card.daily) return blocked('지난 일일 대결이에요. 이 기기에 같은 날 시작한 라운드가 있어야 비교할 수 있어요.')
      return blocked('진행 중인 경기를 하나 완주한 후 이 링크를 다시 열어 주세요.')
    }
    const comparing = row && !B.open(row)
    show('정규 18홀 · 친구 대결', `<section class="tv" id="tour-invite">
      <div class="tv-cover" data-quarter="${T.season(card.day).index}"><small>${date(card.day)}　/　PAR 72</small>
        <h3>${cup(card)}</h3><p>${card.daily ? '오늘의 코스 · 같은 골퍼' : '각자 키운 골퍼로 대결'}</p></div>
      <p>${comparing ? '이미 완주한 코스예요. 내 첫 기록과 친구의 기록을 비교할 수 있어요.' :
        '같은 코스에서 총 타수가 적은 쪽이 이겨요. 친구의 기록은 18홀을 마치면 열려요.'}</p>
      ${InviteGate.guide(B.encode(card))}
      ${row?.other ? '<p>기존 비교 상대를 이 카드로 바꿔요. 내 기록은 그대로예요.</p>' : ''}
      <button class="primary" data-do="tourAccept">${comparing ? '내 기록과 비교하기' : row ? '이어 치기' : '친구의 도전 받기'}</button>
      <button class="tv-back" data-do="tourDecline">나중에 하기</button>
      <small>홈 화면에 추가한 앱에서 이어 치려면 친구 대결의 ‘초대·결과 링크 입력’을 이용하세요.</small></section>`)
    if (!document.hidden) usage.record('tour_invite_viewed')
  }
  function accept() {
    if (!incoming) return hub()
    const card = incoming
    incoming = null
    const row = B.find(snapshot.rows, card)
    if (row && !save(row.round, card)) return
    usage.record('tour_invite_accepted')
    if (row) return resume(snapshot.rows.indexOf(active))
    setup(card.daily, card)
  }
  function fromLink(value) {
    const hash = B.fragment(value, location)
    if (hash === null) return false
    const card = B.decode(hash)
    if (!card) {
      usage.record('tour_invite_rejected')
      const message = '정규 18홀 링크를 읽지 못했어요. 주소 끝까지 복사해 주세요.'
      const note = $('friend-error')
      if (popup.open && note) {
        note.textContent = message
        note.hidden = false
      } else error(message)
    } else {
      inviteOpened()
      preview(card)
    }
    return true
  }
  function receive() {
    const hash = location.hash
    // Keep the original URL through creation, consent and login restoration.
    function ready(tries) {
      if (location.hash !== hash || popup.open || creating || state.phase !== 'plan') return
      try {
        if (tries > 0 && localStorage.getItem('gm-session') && !MemberView.localOwner())
          return setTimeout(() => ready(tries - 1), 250)
      } catch {}
      history.replaceState(history.state, '', location.pathname + location.search)
      fromLink(hash)
    }
    ready(60)
  }

  return {
    competition,
    ghost: () => active?.arena?.type === 'ghost' ? active.arena : null,
    competitionReview(id, round, other) {
      active = { arena: { id }, round, other }
      TourReview.open(round, other, true)
    },
    pending, receive, fromLink, advance, completed, exit, current: () => active?.round, competing: () => !!active?.arena, friendly: () => !!active?.other,
    hit: setup => stroke(T.hit, setup), putt: choice => stroke(T.putt, choice),
    actions: {
      tourHub: backToList, tourSetup: n => setup(n === 1), tourStyle: style, tourStart: start,
      tourResume: resume, tourBoard: board, tourReview: () => TourReview.open(T.card(active.round), active.other),
      tourShare: share, tourSend: () => send(false), tourCopy: () => send(true),
      tourDNA: () => TourReview.dna(cards()), tourAccept: accept,
      tourDecline: () => { usage.record('tour_invite_declined'); hub() },
    },
  }
})()
