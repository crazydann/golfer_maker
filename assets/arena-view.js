'use strict'

// Render snapshots only. Opening or refreshing a scorecard never reserves G or enters a match.
const ArenaView = (() => {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' })
  const deadline = ms => ms ? Golf.life.dateInfo(Golf.life.koreaDay(ms)).md + ' ' + clock.format(ms) : ''
  const returning = () => `<button class="friend-exit" data-do="arenaHub" aria-label="18홀 대결 목록으로">${icon('left', 22)}</button>`
  const result = { win: '승리', tie: '무승부', loss: '패배' }
  const won = row => result[row.result] || (row.rank ? row.rank + '위' : '완주')
  const closed = r => ArenaBook.final(r.status)
  const play = r => r.status === 'play' || (r.status === 'waiting' && r.holes < 18)
  const unsent = r => r.status === 'unsent' || (r.status === 'waiting' && r.holes === 18 && !r.sent)
  const next = r => play(r) || unsent(r) || r.status === 'invited'
  const title = r => r.kind === 'weekly' ? '주간 클럽 오픈' : r.name ? esc(r.name) : r.kind === 'friend' ? '친구 대결' : '공개 대결'
  const task = pending => pending ? 'friends' : 'none'
  const remaining = ms => {
    const minutes = Math.ceil((ms - Date.now()) / 60000)
    if (minutes <= 0) return '마감'
    if (minutes <= 60) return minutes + '분 남음'
    if (minutes > 2880) return deadline(ms) + ' 마감'
    return Math.floor(minutes / 60) + '시간' + (minutes % 60 ? ' ' + minutes % 60 + '분' : '') + ' 남음'
  }
  function status(r) {
    switch (r.status) {
      case 'complete': return won(r)
      case 'waiting': return r.kind === 'friend' ? '수락 대기' : '상대 모집 중'
      case 'submitted': return r.kind === 'weekly' ? '순위 확정 대기' : '상대 완주 대기'
      case 'invited': return '받은 초대'
      case 'open': return '참가 가능'
      case 'play': return r.holes ? '진행 중' : '시작 가능'
      case 'restore': return '저장 확인 필요'
      case 'checking': return '참가 확인 중'
      case 'withdraw': return '초대 보류'
      case 'unsent': return '점수 전송 필요'
      case 'cancelled': return '취소'
      case 'declined': return '초대 거절'
      case 'expired': return '기한 종료'
      case 'invalid': return '카드 오류'
      case 'full': return '정원 마감'
      case 'available': return '접수 중'
    }
  }
  function link(pending = false) {
    return `<button class="arena-link" data-do="arenaHub" data-task="${task(pending)}">
      ${icon('trophy', 23)}<span><b>온라인 18홀</b>
      <small>${pending ? '내 경기와 받은 초대 확인' : '공개·친구 1대1 · 주간 클럽 오픈'}</small></span>${icon('chevron', 18)}</button>`
  }
  function plan(r) {
    if (r.status === 'restore') return '이 기기에 참가 기록이 없어요'
    if (r.status === 'checking') return '잠시 후 새로고침해 주세요'
    if (r.status === 'withdraw') return '초대를 취소하면 참가비를 돌려받아요'
    if (unsent(r)) return '18홀 완주 · 전송하기'
    if (play(r)) return (r.holes + 1) + '번 홀 ' + (r.holes ? '이어 치기' : '시작')
    if (r.status === 'submitted' || r.status === 'waiting') return '내 점수 제출 완료'
    if (r.status === 'open' || r.status === 'invited') return '참가 조건 보기'
    if (closed(r)) return r.reward == null ? '전적 제외' : r.status === 'complete' ? '수령 ' + money(r.reward) : '참가비 반환 ' + money(r.reward)
    return '참가 ' + (r.players || 0) + '/20명'
  }
  function match(r, blocked) {
    const end = closed(r) ? deadline(r.ends) : remaining(r.ends)
    return `<button class="ar-row" data-do="arenaDetail" data-field="${esc(r.id)}" data-task="${task(next(r))}" ${blocked ? 'disabled' : ''}>
      <span class="ar-line"><b data-amp-block>${title(r)}</b><strong class="ar-tag" data-amp-block>${blocked ? '재참가 대기' : status(r)}</strong></span>
      <span class="ar-line"><small data-amp-block>${blocked ? '공개 대결' : plan(r)}</small><small>${end}</small></span>
    </button>`
  }
  function summary(w, d, l) {
    const total = w + d + l
    const rate = total ? Number((100 * w / total).toFixed(1)) + '%' : '—'
    return `<div class="ar-cover">
      <small>전체 1대1 승률</small>
      <div class="ar-line" data-amp-block>
        <strong>${rate}</strong><b>${w}승　${d}무　${l}패</b>
      </div>
      <p>${total ? '완료한 대결 기준 · 무승부 포함' : '첫 대결을 마치면 전적이 쌓여요.'}</p>
    </div>`
  }
  function lobby({ balance, wins = 0, ties = 0, losses = 0, week, rows = [], notice, loading, cooldown = 0 }) {
    const group = (label, matches) => matches.length ? `<div class="ar-group"><h3>${label}</h3>${matches.map(r =>
      match(r, cooldown > 0 && r.status === 'open')).join('')}</div>` : ''
    const active = rows.filter(r => r.status !== 'open' && !closed(r))
      .sort((a, b) => Number(next(b)) - Number(next(a)) || a.ends - b.ends)
    const unavailable = !week && !rows.length && notice
    const goBack = `<button class="friend-exit" data-do="friends" data-task="none" aria-label="친구 대결로 돌아가기">${icon('left', 22)}</button>`
    show('18홀 대결', `<section class="arena" id="arena-hub" aria-busy="${!!loading}">
      ${notice ? `<p class="ar-note" role="status" data-amp-block>${esc(notice)}</p>` : ''}
      ${loading ? '<p role="status">초대와 경기 기록을 확인하고 있어요…</p>' : `
        ${unavailable ? '<button class="primary" data-do="tourHub">무료 18홀 치기</button>' : summary(wins, ties, losses)}
        <div class="ar-line"><b class="ar-balance" data-amp-block>${icon('coin', 19)}${money(balance)}</b>
          <button class="ar-refresh" data-do="arenaHub">${icon('reset', 17)}${unavailable ? '다시 연결하기' : '새로고침'}</button></div>
        ${group('내 경기와 초대', active)}
        ${!unavailable ? `<div class="ar-options">
          <button class="primary" data-do="arenaPublic" ${cooldown > 0 ? 'disabled' : ''}>공개 대결 열기</button>
          <button class="secondary" data-do="social">친구 선택</button>
        </div>
        ${cooldown > 0 ? `<p class="ar-note" role="status" data-amp-block>최근 공개 대결을 여러 번 마치지 못했어요. ${cooldown}분 뒤 새로고침하면 다시 참가할 수 있어요. 친구 대결과 주간 대회는 지금도 할 수 있어요.</p>`
          : '<p>같은 코스와 바람, 48시간 안에 따로 쳐요. 한 경기당 3 G로 횟수 제한 없이 도전할 수 있어요.</p>'}` : ''}
        ${week ? `<button class="ar-week" data-do="arenaWeekly" data-field="${esc(week.id || '')}" data-task="${task(next(week))}">
          <span class="ar-line"><b>주간 클럽 오픈</b><strong class="ar-tag" data-amp-block>${week.status === 'available' ? '참가비 10 G' : status(week)}</strong></span>
          <span class="ar-line"><small data-amp-block>${plan(week)}</small><small>${remaining(week.ends)}</small></span>
        </button>` : ''}
        ${group('모집 중인 공개 경기', rows.filter(r => r.status === 'open'))}
        ${group('지난 경기', rows.filter(closed))}
      `}
    </section>`, true, goBack)
  }

  function inbox(rows) {
    const group = (title, list) => list.length ? `<div class="ar-group"><h3>${title} · ${list.length}</h3>
      ${list.map(r => match(r, false)).join('')}</div>` : ''
    const active = rows.filter(r => !closed(r) && !['open','available','full'].includes(r.status))
      .sort((a, b) => a.ends - b.ends)
    const past = rows.filter(closed).sort((a, b) => b.ends - a.ends)
    const goBack = `<button class="friend-exit" data-do="friends" data-task="none" aria-label="대결 라운지로 돌아가기">${icon('left', 22)}</button>`
    show('대결함', `<section class="arena" id="arena-inbox">
      <div class="ar-line"><b>온라인 18홀</b>
        <button class="ar-refresh" data-do="arenaInbox">${icon('reset', 17)}새로고침</button></div>
      ${group('받은 초대', active.filter(r => r.status === 'invited'))}
      ${group('진행 중', active.filter(r => r.status !== 'invited' && r.status !== 'waiting'))}
      ${group('보낸 초대 · 공개 모집', active.filter(r => r.status === 'waiting'))}
      ${!active.length ? '<p>지금은 진행 중인 경기나 기다리는 초대가 없어요.</p>' : ''}
      <button class="secondary" data-do="golfBrowse">전체 골퍼 둘러보기 ${icon('chevron', 18)}</button>
      ${group('지난 경기', past)}
    </section>`, true, goBack)
  }

  function prizes() {
    const ranks = ['1위', '2위', '3위', '4~10위', '11~20위']
    return `<div class="ar-sheet"><h3>순위별 수령액</h3>
      ${[1, 2, 3, 4, 11].map(ArenaBook.prize).map((amount, i) => `<div class="ar-prize">
        <span>${ranks[i]}</span><i aria-hidden="true" style="width:${amount * 2}%"></i><b>${money(amount)}</b>
      </div>`).join('')}
      <p>완주자만 순위를 매겨요. 동점이면 해당 순위의 보상을 합쳐 똑같이 나눠요. 소수점은 버려요.</p></div>`
  }
  function setup({ balance, kind, name, ends, id, direct, aliasInvite }) {
    const cup = kind === 'weekly'
    const fee = cup ? 10 : 3
    const target = name ? `<span data-amp-block>${esc(name)} 님과 1대1</span>` : title({ kind })
    const label = cup ? '대회 참가' : id ? '대결 참가' : direct ? '대결 신청' : kind === 'friend' ? '친구 초대' : '공개 모집'
    const disclosure = aliasInvite ? '대결명으로 받은 신청이에요. 수락하면 상대에게 내 회원 닉네임과 계정 ID, 참가·제출 여부가 보여요.' : cup ? '회원에게 닉네임·계정 ID와 참가·제출 여부가 보여요. 대회가 끝나면 참가자끼리 공략과 점수를 공유해요.'
      : direct ? '신청하면 상대에게 내 회원 닉네임·계정 ID와 참가·제출 여부가 보여요.'
      : kind === 'friend' ? '상대에게 닉네임·계정 ID와 참가·제출 여부가 보여요.'
        : '모집 중에는 회원에게 닉네임·계정 ID와 참가·제출 여부가 보여요. 참가 후에는 상대만 볼 수 있어요.'
    const allowed = balance >= fee
    show('참가 조건', `<section class="arena" id="arena-setup">
      <div class="ar-cover ${cup ? 'ar-cup' : ''}">
        <small>정규 18홀 · 파72 · ${cup ? '최대 20명' : '1대1'}</small><h3>${target}</h3>
        <p>${(cup || id) && ends ? deadline(ends) + ' 마감 · 한국 시간' : '개설 후 48시간 안에 완주'}</p>
      </div>
      ${cup ? prizes() : `<div class="ar-sheet">
        <h3>결과별 코인 변화</h3>
        <div class="ar-trio">${['승리', '무승부', '패배'].map((s, i) =>
          `<div><small>${s}</small><b>${['+3', '±0', '−3'][i]} G</b></div>`).join('')}</div>
        <p>참가할 때 3 G를 먼저 빼요. 둘 다 마치면 승리 6 G, 무승부 3 G, 패배 0 G를 받아요.</p></div>`}
      <div class="ar-line"><b>참가비 ${money(fee)}</b><span data-amp-block>${allowed ? money(balance) + ' → ' + money(balance - fee) : '보유 ' + money(balance)}</span></div>
      <p>${cup ? '매주 한 번 참가할 수 있어요. 미완주 시 참가비를 돌려드려요.' : '둘 다 완주해야 서로의 공략과 점수가 공개돼요. 한 명이라도 마치지 못하면 전적에서 빼고 참가비를 돌려드려요.'} 이 기기에서 이어 치세요.</p>
      ${kind === 'public' ? '<p>상대가 정해진 공개 경기에서 최근 7일간 두 번째 미완주부터 30분씩 재참가 대기가 늘어요. 최대 2시간이에요.</p>' : ''}
      ${direct ? '<p>같은 골퍼에게는 24시간에 한 번 신청할 수 있어요. 수락을 기다리는 동안에는 다시 보낼 수 없어요.</p>' : ''}
      <p>${disclosure} G는 현금화할 수 없는 게임 전용 코인이에요.</p>
      ${allowed ? `<button class="primary" data-do="arenaConfirm">${label} · ${money(fee)}${icon('arrow', 19)}</button>`
        : '<p role="alert">참가비가 부족해요.</p><button class="secondary" data-do="tourHub">무료 18홀 치기</button>'}
    </section>`, true, returning())
    if (!allowed) {
      const alert = popup.querySelector('#arena-setup [role=alert]')
      observeMilestone(alert, alert, () => usage.record('interaction_blocked'))
    }
  }

  function board(list, mine = null) {
    const gap = p => p.me ? '기준' : p.score === mine ? '동타' : signed(p.score - mine) + '타'
    const prize = p => p.reward == null ? '—' : money(p.reward)
    return `<table class="ar-board" data-amp-block>
      <thead><tr><th>순위</th><th>선수</th><th>타수</th><th>${mine == null ? '수령액' : '나와 차이'}</th></tr></thead>
      <tbody>${list.map(p => `<tr ${p.me ? 'aria-current="true"' : ''}><td>${p.rank}</td><th scope="row">${p.me ? '나' : esc(p.name)}</th>
        <td>${p.score}</td><td>${mine == null ? prize(p) : gap(p)}</td></tr>`).join('')}</tbody>
    </table>`
  }
  function standings(r) {
    const list = r.leaders || []
    const me = list.findIndex(p => p.me)
    const nearest = me < 0 ? [] : list.slice(Math.max(0, me - 2), me + 3)
    const finish = closed(r)
    return `<div class="ar-sheet">
      <div class="ar-line"><h3>${finish ? '최종 순위' : '대회 현황'}</h3><small data-amp-block>완주 ${r.finished || 0} / 참가 ${r.players || 0}명</small></div>
      ${!list.length ? `<p>${finish ? '순위를 매길 완주 기록이 없어요.' : '마감되거나 20명이 모두 완주하면 참가자에게 순위를 공개해요.'}</p>` :
        me < 0 ? board(list) : `${board(nearest, list[me].score)}
        <details><summary data-do="arenaRanks">전체 순위와 수령액 ${icon('down', 18)}</summary>${board(list)}</details>`}
    </div>`
  }
  function detail(r) {
    const cup = r.kind === 'weekly'
    const field = `data-field="${esc(r.id)}"`
    const done = r.status === 'complete'
    const mine = r.mine != null ? r.mine + '타' : ''
    const showScores = done && !cup && mine && r.other != null
    const activity = play(r) || unsent(r) || r.sent
    const headline = showScores ? `나 ${mine}　:　상대 ${r.other}타`
      : done && cup ? `${mine} · ${won(r)}` : plan(r)
    show(cup ? '주간 클럽 오픈' : '1대1 대결', `<section class="arena" id="arena-detail">
      <div class="ar-cover ${cup ? 'ar-cup' : ''}">
        <small data-amp-block>${cup ? '정규 18홀 · 파72' : title(r)} · ${done && cup ? '대회 종료' : status(r)}</small>
        <h3 data-amp-block>${headline}</h3>
        ${!closed(r) ? `<p>${deadline(r.ends)} 마감 · 한국 시간</p>` : ''}
      </div>
      ${done && r.reward != null ? `<div class="ar-line" data-amp-block><span>${plan(r)}</span>
        <b>참가비 차감 후 ${signed(r.reward - ArenaBook.fee(r.id))} G</b></div>` : ''}
      ${done && cup && r.awards?.length ? `<div class="ar-awards" data-amp-block>
        ${r.awards.map(a => `<span>${icon('medal', 19)}${esc(a)}</span>`).join('')}</div>` : ''}
      ${!closed(r) && activity ? `<div data-amp-block><div class="ar-line"><b>내 기록</b><span>${r.holes} / 18홀 ${mine}</span></div>
        <progress value="${r.holes}" max="18" aria-label="내 18홀 진행률"></progress></div>` : ''}
      ${r.status === 'waiting' ? '<p>상대가 참가하기 전에 먼저 쳐도 돼요. 기다리는 동안에는 취소할 수 있어요.</p>' : ''}
      ${r.status === 'restore' ? '<p>참가한 기기에서 기존 선수의 저장 기록을 확인해 주세요. 기록이 남아 있지 않으면 이 경기를 이어 칠 수 없어요. 참가비는 다시 차감하지 않아요.</p>' : ''}
      ${r.status === 'submitted' && !cup ? '<p>상대도 18홀을 마치면 점수를 비교할 수 있어요.</p>' : ''}
      ${r.status === 'invalid' ? '<p>제출한 카드가 경기 조건과 맞지 않아 전적에 포함하지 않았어요.</p>' : ''}
      ${play(r) ? `<button class="primary" data-do="arenaPlay" ${field} data-task="friends">${r.holes ? '이어 치기' : '첫 홀로'}${icon('arrow', 19)}</button>` : ''}
      ${unsent(r) ? `<button class="primary" data-do="arenaSubmit" ${field} data-task="friends">점수 전송하기</button>` : ''}
      ${['waiting', 'withdraw'].includes(r.status) ? `<button class="secondary" data-do="arenaCancel" ${field}>취소하고 3 G 돌려받기</button>` : ''}
      ${r.status === 'invited' && r.aliasInvite ? '<p>대결명으로 받은 신청이에요. 수락하면 서로 회원 닉네임을 볼 수 있어요.</p>' : ''}
      ${['invited', 'open'].includes(r.status) ? `<button class="primary" data-do="arenaJoin" ${field}>참가 조건 보기 · 3 G</button>` : ''}
      ${r.status === 'invited' ? `<button class="secondary" data-do="arenaDecline" ${field}>초대 거절</button>` : ''}
      ${done && mine ? `<button class="primary" data-do="arenaReview" ${field}>홀별 점수와 샷 복기</button>` : ''}
      ${done && r.kind === 'friend' && r.uid && SocialView.relationsReady() && !SocialView.blocked(r.uid) ? `<button class="secondary" data-do="${SocialView.connection(r.uid) === 'accepted' ? 'arenaFriend' : 'golfPlayer'}" data-field="${esc(r.uid)}" data-amp-block>다시 도전</button>` : ''}
      ${cup ? standings(r) + prizes() : ''}
    </section>`, true, returning())
  }
  return { link, lobby, setup, detail, inbox }
})()
