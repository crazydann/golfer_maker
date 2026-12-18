'use strict'

// Navigation only. Choosing a golfer or reviewing a round must never enter a
// competition, put a hold on the entry fee, or automatically send an invite.
const Lounge = (() => {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const open = () => FriendlyView.actions.friends()
  const back = `<button class="friend-exit" data-do="friends" data-task="none"
    aria-label="대결 라운지로 돌아가기">${icon('left', 22)}</button>`

  function inboxHint(rows) {
    const labels = {
      invited: '받은 초대', unsent: '점수 전송', play: '진행 중',
      waiting: '상대 대기', submitted: '결과 대기', complete: '완료',
    }
    for (const [state, label] of Object.entries(labels)) {
      const matches = rows.filter(row => row.status === state)
      if (!matches.length) continue
      if (state === 'waiting' && matches.every(row => row.kind === 'friend')) return '수락 대기 ' + matches.length + '건'
      return label + ' ' + matches.length + '건'
    }
    return '초대 · 진행 · 결과'
  }
  function menu() {
    const rows = Arena.history()
    const pending = Arena.pending()
    const weekly = rows.some(row => row.kind === 'weekly' && ['play', 'unsent'].includes(row.status))
    const ghost = Ghost.pending()
    return `<div class="lounge">
      <button class="lounge-hero" data-do="golfQuick">
        <span><small>1대1 · 정규 18홀</small><b>빠른 대결</b>초대를 받는 골퍼 추천</span>
        ${icon('arrow', 24)}
      </button>
      <div class="lounge-grid">
        <button data-do="golfBrowse">${icon('online', 23)}
          <span><b>전체 골퍼</b><small>비친구도 1대1 신청</small></span></button>
        ${SocialView.link()}
        <button data-do="arenaInbox" data-task="${pending ? 'friends' : 'none'}">${icon('book', 23)}
          <span><b>대결함</b><small data-amp-block>${inboxHint(rows)}</small></span></button>
        <button data-do="loungeRivals">${icon('medal', 23)}
          <span><b>라이벌</b><small>상대 전적 · 재대결</small></span></button>
        <button data-do="arenaWeekly" data-task="${weekly ? 'friends' : 'none'}">${icon('trophy', 23)}
          <span><b>주간 대회</b><small>${weekly ? '내 경기 확인' : '주간 클럽 오픈'}</small></span></button>
        <button data-do="ghostHub" data-task="${ghost ? 'friends' : 'none'}">${icon('flag', 23)}
          <span><b>기록 대결</b><small>${ghost ? '18홀 이어 치기' : '기다림 없이 도전'}</small></span></button>
      </div>
      ${ArenaView.link(pending)}
    </div>`
  }

  function rivalCard(rounds) {
    const latest = rounds[0]
    const { wins, ties, losses } = ArenaBook.record(rounds)
    const margin = latest.other - latest.mine
    const recent = margin === 0 ? '무승부' : Math.abs(margin) + '타 차 ' + (margin > 0 ? '승' : '패')
    const uid = esc(latest.uid)
    const friend = SocialView.connection(latest.uid) === 'accepted'
    const rival = Arena.rival(latest.uid)
    return `<article class="lounge-rival" data-amp-block>
      <div class="lounge-pair">
        <h3>${esc(latest.name)}</h3><small>${friend ? '내 친구' : '골퍼'}</small>
      </div>
      <div class="lounge-pair">
        <strong>${wins}승 ${ties}무 ${losses}패</strong><small>최근 ${recent}</small>
      </div>
      <div class="lounge-actions">
        <button class="secondary" data-do="arenaDetail" data-field="${esc(latest.id)}">지난 경기</button>
        ${friend ? `<button class="primary" data-do="arenaFriend" data-field="${uid}" data-task="${rival.canPlay ? 'friends' : 'none'}">${rival.pending ? '대결 확인' : '재대결'}</button>`
          : `<button class="primary" data-do="golfPlayer" data-field="${uid}">골퍼 보기</button>`}
      </div>
    </article>`
  }
  function results(fresh) {
    const rivals = new Map()
    const rows = Arena.history().filter(row => row.result && row.name && row.uid &&
      row.uid !== MemberView.profile()?.uid && !SocialView.blocked(row.uid))
    rows.sort((a, b) => b.ends - a.ends)
    for (const row of rows) {
      if (!rivals.has(row.uid)) rivals.set(row.uid, [])
      rivals.get(row.uid).push(row)
    }
    const retry = fresh ? '' : `<p role="status">최신 전적을 확인하지 못했어요.${rows.length ? ' 마지막으로 확인한 전적을 표시해요.' : ''}</p>
      <button class="secondary" data-do="loungeRivals">다시 확인</button>`
    if (!rows.length) return retry || `<div class="lounge-empty">
      ${icon('medal', 32)}<h3>첫 라이벌을 만나보세요</h3>
      <p>1대1로 18홀을 모두 마치면 상대별 승패와 지난 경기를 볼 수 있어요.</p>
      <button class="primary" data-do="golfBrowse">전체 골퍼 둘러보기 ${icon('arrow', 19)}</button></div>`
    return `${retry}<p>온라인 18홀에서 두 선수가 모두 완주한 1대1 기록이에요.</p>
      ${[...rivals.values()].map(rivalCard).join('')}`
  }
  async function rivals() {
    const account = MemberView.profile()?.uid
    show('라이벌', `<section id="lounge-rivals" class="arena">
      ${account ? '<p role="status">상대별 전적을 확인하고 있어요…</p>' :
        `<div class="lounge-empty">${icon('medal', 32)}<h3>나의 18홀 맞대결</h3>
          <p>가입하면 상대별 전적을 확인하고 다시 대결할 수 있어요.</p>
          <button class="primary" data-do="member">가입 · 로그인</button></div>`}
    </section>`, true, back)
    if (!account) return
    const screen = $('lounge-rivals')
    const [ready, fresh] = await Promise.all([SocialView.waitForList(), Arena.refresh()])
    if (!popup.open || !screen.isConnected || account !== MemberView.profile()?.uid) return
    if (ready) screen.dataset.fresh = String(fresh)
    screen.innerHTML = ready ? results(fresh) : `<p role="status">친구 목록을 불러오지 못했어요.</p>
      <button class="secondary" data-do="loungeRivals">다시 연결</button>`
    DailyActions.paint(screen)
  }
  function relationsChanged() {
    const screen = $('lounge-rivals')
    if (screen?.dataset.fresh) {
      screen.innerHTML = results(screen.dataset.fresh === 'true')
      DailyActions.paint(screen)
    }
  }
  return { menu, open, relationsChanged, actions: { loungeRivals: rivals } }
})()
