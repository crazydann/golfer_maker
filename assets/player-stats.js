'use strict'

// A read-only view until a player explicitly saves a change to the weekly plan.
// The calendar still owns each check-in, and individual skill timers run separately.
const PlayerStats = (() => {
  const L = typeof module === 'undefined' ? Golf.life : require('../engine.js').life
  const condition = () => state.life || L.base()
  const meter = n => `<i class="ps-meter" aria-hidden="true" style="--fill:${n}%"></i>`
  const heart = () => `<span class="ps-heart">${icon('heart', 22)}</span>`

  // A new golfer has a real starting point. For old saves, the first
  // post-upgrade save can only establish a baseline for that Korean day.
  const initial = (stats, day) => ({ since: day, opening: [...stats], changes: [] })
  function begin(s, now = Date.now()) {
    s.statHistory = initial(s.stats, L.koreaDay(now))
  }

  const validStats = stats => Array.isArray(stats) && stats.length === 4 &&
    stats.every(n => Number.isInteger(n) && n >= 0 && n <= 100)
  function validHistory(h) {
    return Number.isSafeInteger(h?.since) && h.since >= 0 &&
      validStats(h.opening) && Array.isArray(h.changes) && h.changes.length <= 8 &&
      h.changes.every((row, i) => Number.isSafeInteger(row?.day) && validStats(row.stats) &&
        row.day <= h.since + 7 && (i ? row.day > h.changes[i - 1].day : row.day >= h.since))
  }

  function previousStats(previous, fallback) {
    try {
      const stats = previous && JSON.parse(previous)?.game?.stats
      if (validStats(stats)) return stats
    } catch {
      // A bad optional history must never prevent a valid golfer from saving.
    }
    return fallback
  }

  // Keep only the last closing values on days that changed. The value at
  // Korean midnight carries over during absences.
  function openingAt(history, day) {
    return history.changes.findLast(record => record.day < day)?.stats || history.opening
  }

  // Stage a replacement for serialization. Install it on the live golfer only
  // after localStorage succeeds, as a failed save must not advance history.
  function checkpoint(s, previous, now = Date.now()) {
    const today = L.koreaDay(now)
    const prior = validHistory(s.statHistory) ? s.statHistory : initial(previousStats(previous, s.stats), today)
    const latest = prior.changes.at(-1)
    const last = latest?.stats || prior.opening
    if (last.every((n, i) => n === s.stats[i]))
      return prior === s.statHistory ? s : { ...s, statHistory: prior }
    // A corrected device clock cannot place a new change before the last one.
    const history = today < (latest?.day ?? prior.since) ? initial(last, today) : prior
    const since = Math.max(history.since, today - 7)
    const opening = openingAt(history, since)
    const changes = history.changes.filter(record => record.day >= since && record.day < today)
    changes.push({ day: today, stats: [...s.stats] })
    return { ...s, statHistory: { since, opening, changes } }
  }

  function trend(s, now) {
    const history = s.statHistory
    const day = L.koreaDay(now)
    if (!validHistory(history) || day < (history.changes.at(-1)?.day ?? history.since)) return null
    const elapsed = day - history.since
    if (elapsed < 7) return { elapsed }
    const previous = openingAt(history, day - 7)
    return { elapsed, delta: s.stats.map((n, i) => n - previous[i]) }
  }

  function link() {
    if (state.phase !== 'plan') return ''
    const { focus, fatigue } = condition()
    return `<button class="ps-link" data-do="playerStats" data-task="trainClaim">
      <span data-amp-block>${heart()}<b aria-label="현재 체력 ${state.energy}">${state.energy}</b><span>집중 ${focus}</span><span>피로 ${fatigue}</span></span>
      <b>전체 스탯 ${icon('chevron', 16)}</b>
    </button>`
  }

  function overview() {
    const { focus, fatigue } = condition()
    return `<section class="ps-condition">
      <div class="ps-heading"><h3>${heart()}현재 체력</h3><span><strong>${state.energy}</strong> / 100</span></div>
      ${meter(state.energy)}
      <div class="ps-vitals">
        <span>집중 <b>${focus}</b></span><span>피로 <b>${fatigue}</b></span>
        <small>${state.energy < -g.cost(state, 0) ? '휴식 추천' : fatigue >= 35 ? '피로 누적' :
          focus < 40 ? '집중 부족' : focus >= 80 ? '높은 집중' : '양호'}</small>
      </div>
    </section>`
  }

  const dayLink = () => `<button class="ps-continue" data-do="toSlot">하루 일정 보기 ${icon('arrow', 18)}</button>`
  function outcome(choice, { d, before, after }) {
    const name = g.activities[choice].name
    if (!after.stats)
      return `<p>${name}에 필요한 체력이 ${-g.cost(state, choice) - before.energy}만큼 부족해요.
        휴식이나 가벼운 훈련을 골라 보세요.</p>`
    const gains = after.stats.map((n, i) => n > before.stats[i]
      ? `<b>${g.activities[i].stat} +${n - before.stats[i]}</b>` : '').join('')
    const planned = state.plan[d] === choice
    return `<div class="ps-result">
      <strong>${choice === 4 ? '휴식' : '훈련'} 전후 체력 <span>${before.energy} → ${after.energy}</span></strong>
      <div><span>집중 ${signed(after.life.focus - before.focus)}</span>
        <span>피로 ${signed(after.life.fatigue - before.fatigue)}</span>
        ${gains || (choice === 4 ? '' : '<b>능력치 최대</b>')}</div>
    </div>
    ${planned ? dayLink() : `<button class="ps-continue" data-do="set" data-day="${d}" data-n="${choice}">${name} 일정 저장 ${icon('check', 18)}</button>`}`
  }

  function planner() {
    const d = L.start(state)
    if (d >= 5) return `<p>이번 주 훈련을 모두 마쳤어요. 남은 생활 일정에서 컨디션을 관리하세요.</p>${dayLink()}`
    const planned = state.plan[d]
    const first = planned ?? 0
    const result = L.nextWorkout(state, first)
    if (!result.before) return `<p>훈련 전에 앞 일정을 먼저 조정해 주세요.</p>${Routine.warning(result.after)}`
    const { k, before } = result
    const prior = g.activities[planned]?.name
    const drills = g.activities.map(({ name }, i) => {
      const energy = Math.min(100 - before.energy, g.cost(state, i))
      return `<button data-do="statsPreview" data-n="${i}" aria-pressed="${i === first}" aria-controls="ps-outcome">
        ${art(i, 33)}<span>${name}<small>체력 ${energy ? signed(energy) : '유지'}</small></span>
      </button>`
    }).join('')
    return `<div class="ps-heading"><h3>미리 보기</h3>
        <small>${Routine.dayName(d)} ${L.times[k]} · ${prior ? prior + ' 예정' : '미정'}</small></div>
      <div class="ps-drills" role="group" aria-label="훈련 효과 미리 보기">${drills}</div>
      <div id="ps-outcome" aria-live="polite" aria-atomic="true">${outcome(first, result)}</div>
      <p>수면과 앞선 일정을 반영했어요. 해당 시간에 일정을 확인하면 실제로 적용돼요.</p>`
  }

  function preview(i) {
    const root = $('player-stats')
    if (!root || !popup.open || !g.activities[i]) return
    const buttons = root.querySelectorAll('.ps-drills button')
    if (!buttons[i] || buttons[i].getAttribute('aria-pressed') === 'true') return
    const result = L.nextWorkout(state, i)
    if (!result?.before) return
    buttons.forEach((button, n) => button.setAttribute('aria-pressed', String(i === n)))
    const panel = $('ps-outcome')
    panel.innerHTML = outcome(i, result)
    DailyActions.paint(panel)
    if (!document.hidden) usage.record('activity_previewed')
  }

  function ratings(now) {
    const rows = L.history(condition())
    const coach = state.coaching?.week === state.week ? state.coaching.stat : -1
    const history = trend(state, now)
    const delta = history?.delta
    const heading = delta
      ? '<small>이번 주</small><small>7일 전 대비</small>'
      : `<small>${history ? '기록 ' + (history.elapsed + 1) + '일째 · ' : ''}이번 주 성장</small>`
    return `<div class="ps-ratings${delta ? ' ps-seven' : ''}" data-day="${L.koreaDay(now)}">
      <div class="ps-heading"><h3>기본 실력</h3>${heading}</div>
      ${state.stats.map((n, i) => {
        const weekly = rows.reduce((sum, row) => sum + row.gains[i], Number(i === coach))
        return `<div class="ps-rating"><span>${g.activities[i].stat}</span>${meter(n)}
          <b>${n}</b><span>${signed(weekly)}</span>${delta ? `<span>${signed(delta[i])}</span>` : ''}</div>`
      }).join('')}
      ${delta ? `<p>한국 시간 ${L.dateInfo(L.koreaDay(now) - 7).md} 하루 시작 시점과 비교했어요.</p>` :
        '<p>기록이 7일 쌓이면 7일 전과도 비교해 드려요.</p>'}
    </div>`
  }

  function abilities(now) {
    return `${ratings(now)}
      <p>지구력은 모든 홀에서 실력을 발휘하도록 도와요. 훈련으로 소모되는 건 현재 체력이에요.</p>
      <button class="ps-detail" data-do="growth">특기와 성장 ${icon('chevron', 17)}</button>`
  }

  function duration(ms) {
    const seconds = Math.ceil(ms / 1000)
    if (seconds < 60) return seconds + '초'
    const minutes = Math.ceil(seconds / 60)
    const hours = Math.floor(minutes / 60)
    return [hours && hours + '시간', minutes % 60 && minutes % 60 + '분'].filter(Boolean).join(' ')
  }

  function skillStatus(row, now, behind) {
    if (row.job) return row.job.ready ? '완료 확인' : duration(row.job.end - now) + ' 남음'
    if (behind) return '기기 시간 확인'
    if (row.lost) return '감각 −' + row.lost + ' · 1분 복습'
    if (row.locked) return '승급 조건 보기'
    return row.canStart ? duration(row.duration) + ' 훈련' : '최고 레벨'
  }

  function skills(session, now) {
    return `<h3>개인 훈련</h3><p>체력 소모 없이 여러 종목을 동시에 훈련할 수 있어요.</p>
      ${session.rows.map((row, i) => `<button class="ps-skill" data-do="training" data-task="skillPick" data-n="${i}">
        <b>${Training.skills[i].name}</b><span>Lv.${row.level}</span>
        <small>${skillStatus(row, now, session.behind)}</small>${icon('chevron', 16)}
      </button>`).join('')}`
  }

  // Reuse the existing training clock without resetting focus, scroll, or the selected preview.
  function update(now, session) {
    const root = popup.open && $('player-stats')
    if (!root) return
    const summary = root.querySelector('.ps-ratings')
    if (Number(summary.dataset.day) !== L.koreaDay(now)) summary.outerHTML = ratings(now)
    root.querySelectorAll('.ps-skill small').forEach((el, i) => {
      const label = skillStatus(session.rows[i], now, session.behind)
      if (el.textContent !== label) el.textContent = label
    })
  }

  function equipment() {
    const kit = ClubGear
    const gear = Array.isArray(state.clubJobs?.gear) ? state.clubJobs.gear : []
    const points = kit.bonus(gear)
    const gearRow = (title, text) => `<div class="ps-gear"><b>${title}</b><span>${text}</span></div>`
    const base = { ...state, owned: [] }
    const weekly = g.gear.map(({ name }, i) => {
      if (!state.owned.includes(i)) return ''
      const bonus = i === 4 ? '휴식 체력 ' + signed(g.cost(state, i) - g.cost(base, i))
        : g.activities[i].stat + ' 성장 ' + signed(g.gain(state, i) - g.gain(base, i))
      return gearRow(name, bonus)
    }).join('')
    const clubs = kit.clubs.map((name, i) => {
      const level = Number(state.clubJobs?.levels?.[i]) || 1
      const value = Number(kit.value(i, level, points).toFixed(1))
      return gearRow(`${name} Lv.${level}`, `${kit.stats[i]} ${value}${kit.unit[i]}`)
    }).join('')
    const effects = points.map((n, i) => {
      if (!n) return ''
      const items = kit.goods.filter(([, , t], j) => t === i && gear[j]?.active).map(([name]) => name)
      return `<div class="ps-effect">${gearRow(kit.traits[i] + ' +' + n, kit.perks[i] + ' ' + kit.effect(i, n))}
        <small>${items.join(' · ')}</small></div>`
    }).join('')
    return `<h3>나의 장비</h3>
      <h4>주간 훈련</h4>${weekly || '<p>장비를 구매하면 해당 훈련에 바로 적용돼요.</p>'}
      <button class="ps-detail" data-do="shop">훈련 장비 상점 ${icon('chevron', 17)}</button>
      ${state.player ? `<h4>오늘의 골프 전용</h4>${clubs}
        ${effects || '<p>장착한 프로숍 용품이 없어요.</p>'}
        <button class="ps-detail" data-do="clubStore">프로숍 ${icon('chevron', 17)}</button>` : ''}`
  }

  function open() {
    if (state.phase !== 'plan') return
    const now = Date.now()
    show('나의 스탯', `<div id="player-stats" class="amp-block">
      ${overview()}
      <section>${planner()}</section>
      <section>${abilities(now)}</section>
      <section>${skills(Training.read(state, now), now)}</section>
      <section>${equipment()}</section>
    </div>`)
    if (!document.hidden) usage.record('player_stats_viewed')
  }

  return { actions: { playerStats: open, statsPreview: preview }, link, update, begin, checkpoint, trend }
})()
if (typeof module !== 'undefined') module.exports = PlayerStats
