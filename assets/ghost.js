'use strict'

// A ghost is an opt-in scorecard. It has no profile, player stats, shot path,
// account ID or invitation. Only the local golfer plays a new Tour round.
const Ghost = (() => {
  const T = typeof module === 'undefined' ? TourMatch : require('./tour-match.js')
  const today = () => Golf.life.koreaDay(Date.now())
  const account = () => MemberView.profile()?.uid
  const ready = () => account() && !creating && state.phase === 'plan' && !staleSeason()
  const validScores = scores => Array.isArray(scores) && T.done({ holes: scores.map(strokes => ({ strokes })) })
  const sameCourse = (a, b) => a.seed === b.seed && a.day === b.day && a.daily === b.daily
  const sum = scores => scores.reduce((total, n) => total + n, 0)
  const outcome = (mine, other) => mine < other ? 'win' : mine > other ? 'loss' : 'tie'
  const prize = { win: 4, tie: 2, loss: 1 }
  const labels = { win: '승리', tie: '무승부', loss: '패배' }
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0
  function card(source) {
    const { seed, day, daily, scores } = source || {}
    if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff ||
        !Number.isInteger(day) || day < 1 || day > 1e6 || typeof daily !== 'boolean' ||
        (daily && T.dailySeed(day) !== seed) || !validScores(scores)) return null
    return { seed, day, daily, scores: scores.slice() }
  }
  // The same public card can be reached from more than one profile. Count
  // it once per Korean day, independent of who opened or republished it.
  const key = c => c.day + '.' + c.seed + '.' + c.scores.map(n => n.toString(36)).join('')
  function read(saved) {
    const { wins, ties, losses, active, last, claimedDay, claimed } = saved || {}
    const target = card(active?.card)
    const previous = card(last?.card)
    const playable = target && T.valid(active.round) && !T.done(active.round) && sameCourse(target, active.round)
    const reviewed = previous && validScores(last.scores) && outcome(sum(last.scores), sum(previous.scores))
    return {
      wins: count(wins), ties: count(ties), losses: count(losses),
      active: playable ? { card: target, round: active.round } : null,
      last: reviewed ? { card: previous, scores: last.scores, result: reviewed,
        reward: last.reward === prize[reviewed] ? last.reward : 0 } : null,
      claimedDay: count(claimedDay),
      claimed: Array.isArray(claimed) ? claimed.filter(v => typeof v === 'string' && /^\d+\.\d+\.[1-9a]{18}$/.test(v)) : [],
    }
  }
  const eligible = (book, target, day) => day > book.claimedDay ||
    (day === book.claimedDay && !book.claimed.includes(key(target)))
  function settle(book, round, day) {
    const target = book.active?.card
    if (!target || !sameCourse(target, round) || !T.done(round) || !T.valid(round)) return null
    const scores = round.holes.map(h => h.strokes)
    const result = outcome(sum(scores), sum(target.scores))
    const reward = eligible(book, target, day) ? prize[result] : 0
    const next = { ...book, active: null, last: { card: target, scores, result, reward } }
    if (reward) {
      next[{ win: 'wins', tie: 'ties', loss: 'losses' }[result]]++
      next.claimedDay = day
      next.claimed = [...(book.claimedDay === day ? book.claimed : []), key(target)]
    }
    return next
  }

  const shelf = () => read(state.journey?.ghost)
  const pending = () => !!account() && !!state.journey?.ghost?.active && !!shelf().active
  let owner
  function saveFailed() {
    usage.record('ghost_save_failed')
    toast('저장하지 못했어요. 로그인과 저장 공간을 확인한 뒤 다시 시도해 주세요.')
    return false
  }
  function saveRound(target, round, previous) {
    const book = shelf()
    const before = state.money, journey = state.journey
    // Only the view that owns this exact shot can advance. A stale event
    // must not overwrite a resumed round or pay the last putt twice.
    const current = previous ? book.active?.round === previous && key(book.active.card) === key(target)
      : !book.active && !round.holes.length
    if (!ready() || owner !== account() || !current || !sameCourse(target, round)) return saveFailed()
    const done = T.done(round)
    const next = done ? settle(book, round, today()) : { ...book, active: { card: card(target), round } }
    if (!next || (!done && !next.active.card)) return saveFailed()

    const reward = done ? next.last.reward : 0
    state.journey = { ...journey, ghost: next }
    state.money += reward
    if (!save()) {
      state.journey = journey
      state.money = before
      return saveFailed()
    }
    if (done) {
      const band = next.last.result
      usage.record('ghost_settled', { result_band: band })
      if (reward) {
        renderHeader()
        usage.record('ghost_reward_claimed')
      }
    }
    if (!previous || done) schedule()
    return true
  }

  const back = '<button class="tv-back" data-do="friends" data-task="none">대결 라운지로 돌아가기</button>'
  const terms = '승리 4 G · 무승부 2 G · 패배 1 G'
  const choose = '<button class="primary" data-do="golfGhosts">상대 고르기</button>'
  function record(book) {
    const total = book.wins + book.ties + book.losses
    return `<div class="ghost-record" data-amp-block><span>${book.wins}승　${book.ties}무　${book.losses}패</span>
      <b>${total ? '승률 ' + Math.round(book.wins * 100 / total) + '%' : '첫 도전'}</b></div>`
  }
  function hub(message = '') {
    const member = account()
    const book = member && shelf()
    const round = book?.active?.round
    const last = book?.last
    const n = round?.holes.filter(h => h.strokes).length
    show('기록 대결', `<section id="ghost-hub" class="tv">
      ${message ? '<p role="status">' + message + '</p>' : ''}
      <div class="tv-cover" data-quarter="${T.season(round?.day || today()).index}">
        <small>GHOST　/　18 HOLES</small>
        <h3 data-amp-block>${round ? (n + 1) + '번 홀 ' + (round.holes.length > n ? '퍼팅' : '공략') : '기록에 도전하기'}</h3>
        <p>상대의 기록(고스트)과 같은 코스, 같은 바람에서 겨뤄요. 홀마다 상대 타수를 확인하세요.</p>
        ${member ? record(book) : ''}
      </div>
      ${!member ? '<button class="primary" data-do="member">로그인하고 시작하기</button>' :
        round ? '<button class="primary" data-do="ghostResume" data-task="friends">이어서 치기</button>' : choose}
      ${last ? `<button class="tv-row" data-do="ghostBoard">
        <span><b>지난 대결</b><small data-amp-block>나 ${sum(last.scores)}타 · 고스트 ${sum(last.card.scores)}타</small></span>
        <strong data-amp-block>${labels[last.result]}</strong>${icon('chevron', 17)}</button>` : ''}
      <p><b>${terms}</b><br>같은 기록은 하루 첫 완주만 전적과 보상에 반영해요. 한국 자정까지는 연습으로 다시 칠 수 있어요.</p>
      ${member ? '<button class="secondary" data-do="golfPublish">내 18홀 기록 공개하기</button>' : ''}
      ${back}</section>`)
    if (!document.hidden) usage.record('ghost_hub_viewed')
  }
  function open(profile) {
    if (!profile || !account()) return hub()
    const target = card(profile.ghost)
    if (!target || target.day > today() || !profile.uid || profile.uid === account())
      return hub('도전할 수 없는 기록이에요. 다른 상대를 골라 주세요.')
    if (!ready()) return hub('다시 접속한 뒤 대결을 시작해 주세요.')
    const book = shelf()
    if (book.active) return hub('이전 대결을 먼저 마쳐 주세요. 한 번에 한 경기씩 진행해요.')
    owner = account()
    TourView.competition({ ...target, type: 'ghost', ranked: eligible(book, target, today()) })
    const name = $('ghost-opponent')
    if (name) name.textContent = profile.nickname || '고스트'
  }
  function resume() {
    const active = account() && shelf().active
    if (!active || !ready()) return hub()
    owner = account()
    TourView.competition({ ...active.card, type: 'ghost' }, active.round)
  }
  function note(target) {
    const golfer = target.daily ? '같은 대여 골퍼로' : '내 골퍼로'
    return `<p><b id="ghost-opponent" data-amp-block></b> 님의 기록에 ${golfer} 도전해요.
      홀마다 타수를 비교하고 18홀 합계로 승부를 가려요.</p>
      <small data-amp-block>${target.ranked ? terms : '오늘 이미 도전한 기록이에요. 재도전은 전적과 보상 없이 연습으로 즐겨요.'}</small>`
  }
  function pace(target, round, reveal) {
    const mine = round.holes.filter(h => h.strokes).map(h => h.strokes)
    const other = target.scores.slice(0, mine.length)
    if (!mine.length) return '<div class="ghost-pace" data-amp-block>첫 홀을 마치면 상대 타수가 열려요.</div>'
    const diff = sum(other) - sum(mine)
    const gap = !diff ? '동타' : Math.abs(diff) + '타 ' + (diff > 0 ? '앞섬' : '뒤짐')
    return `<div class="ghost-pace" data-amp-block>
      ${reveal ? `<span>이번 홀</span><span>나 ${mine.at(-1)}타</span><span>고스트 ${other.at(-1)}타</span>` : ''}
      <b>누적 · ${gap}</b><span>나 ${sum(mine)}타</span><span>고스트 ${sum(other)}타</span></div>`
  }
  function board() {
    const book = account() && shelf()
    if (!book?.last) return hub()
    const { card: target, scores, result, reward } = book.last
    const season = T.season(target.day)
    const line = (name, row) => `<div><b>${name}</b><span>${sum(row.slice(0, 9))}</span>
      <span>${sum(row.slice(9))}</span><strong>${sum(row)}</strong></div>`
    show('기록 대결 결과', `<section class="tv" id="ghost-board">
      <div class="tv-cover" data-quarter="${season.index}" data-amp-block>
        <small>${season.name}　/　18 HOLES</small>
        <h3>${labels[result]} · ${reward ? '+' + money(reward) : '연습 경기'}</h3>
        ${record(book)}
      </div>
      <div class="tv-table" data-amp-block>
        <div><span>파 72</span><span>전반</span><span>후반</span><span>합계</span></div>
        ${line('나', scores)}${line('고스트', target.scores)}
      </div>
      <details><summary data-do="tourScorecard">홀별 스코어카드 ${icon('down', 18)}</summary>
        <div class="tv-table" data-amp-block><div><span>홀</span><span>파</span><span>나</span><span>고스트</span></div>
          ${scores.map((n, i) => `<div><b>${i + 1}H</b><span>${T.course(target, i).par}</span>
            <span>${n}</span><span>${target.scores[i]}</span></div>`).join('')}
        </div></details>
      ${book.active ? '' : choose}
      <button class="tv-back" data-do="ghostHub">기록 대결로 돌아가기</button></section>`)
    if (!document.hidden) usage.record('ghost_result_viewed')
  }
  return { card, pending, open, saveRound, note, pace, board,
    actions: { ghostHub: () => hub(), ghostResume: resume, ghostBoard: board },
    model: { read, eligible, settle } }
})()
if (typeof module !== 'undefined') module.exports = Ghost
