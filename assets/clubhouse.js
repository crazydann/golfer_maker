'use strict'
// A projection of the device's existing online scorecards. No extra club IDs,
// writes or clocks. Count a round only when everyone has published all 3 holes.
const ClubCup = (() => {
  const sum = values => values.reduce((a, b) => a + b, 0)
  const calendar = time => {
    const local = new Date(time + 9 * 3600000)
    return {
      week: Math.floor((local.getTime() / 86400000 + 3) / 7), // Monday in Korea
      month: local.getUTCFullYear() * 12 + local.getUTCMonth(),
    }
  }

  function groups(book) {
    const byRoster = new Map()
    for (const entry of [...book].sort((a, b) => b.updated - a.updated)) {
      const { uid, players, updated } = entry
      const members = Object.keys(players).sort((a, b) => players[a].id - players[b].id)
      if (members.length < 2 || members.some(id => players[id].scores.length !== 3)) continue
      // Seat order, display names and player appearance may change every week.
      const key = JSON.stringify([uid, ...[...members].sort()])
      if (!byRoster.has(key)) byRoster.set(key, { key, uid, members, rounds: [] })
      byRoster.get(key).rounds.push({ entry, ...calendar(updated) })
    }
    return [...byRoster.values()]
  }

  // Keep week order stable. Past honors are rebuilt from the same confirmed
  // cards as the cup, so changing an old challenge would rewrite club history.
  const missions = [
    {
      name: '파 행진', rule: '파나 버디를 잡을 때마다 1점', quota: 4,
      points: p => p.scores.filter(n => n <= 0).length,
    },
    {
      name: '공략 바꾸기', rule: '한 경기에서 안전과 과감을 모두 쓰면 1점', quota: 1,
      points: p => Number(p.picks.includes(0) && p.picks.includes(1)),
    },
    {
      name: '동반 세이브', rule: '같은 홀에서 두 명 이상이 파나 버디를 잡으면 성공한 사람마다 1점', quota: 3,
      points: (p, team) => p.scores.filter((n, i) =>
        n <= 0 && team.some(mate => mate !== p && mate.scores[i] <= 0)).length,
    },
    {
      name: '집중의 한 타', rule: '집중을 쓴 홀에서 파나 버디를 잡으면 1점', quota: 1,
      points: p => Number(p.focus >= 0 && p.scores[p.focus] <= 0),
    },
  ]
  const honors = [
    { weeks: 1, name: '첫 호흡' }, { weeks: 2, name: '찰떡 호흡' },
    { weeks: 4, name: '환상의 팀' }, { weeks: 6, name: '명예의 동반자' },
  ]
  const challenge = week => missions[week % missions.length]
  const thisWeek = now => challenge(calendar(now).week)

  function cooperation({ members, rounds }, now) {
    const { week } = calendar(now)
    function progress(w) {
      const { name, rule, quota, points } = challenge(w)
      const cards = rounds.filter(r => r.week === w).map(r => r.entry.players)
      const contributions = members.map(id => ({
        id, points: sum(cards.map(team => points(team[id], Object.values(team)))),
      }))
      const total = sum(contributions.map(c => c.points))
      const goal = quota * members.length
      const contributors = contributions.filter(c => c.points).length
      return { week: w, name, rule, goal, total, contributions, contributors,
        achieved: total >= goal && contributors === members.length }
    }
    const current = progress(week)
    const completed = [...new Set(rounds.map(r => r.week))].filter(w => w <= week)
      .map(w => w === week ? current : progress(w)).filter(m => m.achieved)
    const honor = honors.filter(h => completed.length >= h.weeks).at(-1)
    const nextHonor = honors.find(h => completed.length < h.weeks)
    return { current, completed, honor, nextHonor, honors, next: challenge(week + 1) }
  }

  function standings(members, rounds, weeks = 3) {
    if (!rounds.length) return []
    const table = members.map(id => {
      const best = new Map()
      for (const { entry, week } of rounds) {
        const total = sum(entry.players[id].scores)
        best.set(week, Math.min(best.get(week) ?? Infinity, total))
      }
      const scores = [...best.values()].sort((a, b) => a - b).slice(0, weeks)
      return { id, scores, total: sum(scores) }
    }).sort((a, b) => a.total - b.total)
    return table.map(row => ({ ...row, place: 1 + table.filter(t => t.total < row.total).length }))
  }

  function season({ members, rounds }, now) {
    const { week, month } = calendar(now)
    const quarter = Math.floor(month / 3)
    const cup = standings(members, rounds.filter(r => Math.floor(r.month / 3) === quarter), 6)
    const weekly = standings(members, rounds.filter(r => r.week === week))
    const monthly = m => standings(members, rounds.filter(r => r.month === m))
    const archive = [...new Set(rounds.map(r => r.month))].filter(m => m < month).map(m => ({
      month: m, champions: monthly(m).filter(p => p.place === 1),
    }))
    const cards = members.map(id => {
      const holes = rounds.map(r => r.entry.players[id].scores)
      return { id, best: Math.min(...holes.map(sum)), birdies: holes.flat().filter(n => n < 0).length }
    })
    const best = Math.min(...cards.map(c => c.best))
    const birdies = Math.max(...cards.map(c => c.birdies))
    return {
      weekly, quarter: quarter % 4 + 1, cup, monthly: monthly(month), archive, best, birdies,
      medalists: cards.filter(c => c.best === best),
      birdieLeaders: birdies ? cards.filter(c => c.birdies === birdies) : [],
    }
  }

  function round(players) {
    const rules = typeof module === 'undefined' ? Friendly : require('./friendly.js')
    const seats = Object.values(players).sort((a, b) => a.id - b.id)
    // Two golfers play head-to-head. In a fourball the highest-level golfer
    // faces the other three in seat order, one distinct opponent per hole.
    const captain = seats.length === 4
      ? seats.reduce((top, p) => p.level > top.level ? p : top)
      : seats[0]
    const challengers = seats.filter(p => p !== captain)
    const duels = [2, 4].includes(seats.length) ? captain.scores.map((value, i) => {
      const opponent = challengers[i % challengers.length]
      return { opponent, result: Math.sign(opponent.scores[i] - value) }
    }) : []
    const flags = new Map(seats.map(p => [p.id, 0]))
    let carry = 0
    const holes = rules.bestBall(seats).map((low, i) => {
      const tied = seats.filter(p => p.scores[i] === low)
      const count = ++carry
      if (tied.length > 1) return { count, winner: null }
      const winner = tied[0]
      flags.set(winner.id, flags.get(winner.id) + count)
      carry = 0
      return { count, winner }
    })
    // Entry order is public and fixed before results. Never rebalance by score.
    const teams = seats.length === 4 ? [0, 1].map(i => seats.filter((_, n) => n % 2 === i)) : [seats]
    return {
      seats, holes, flags, carry, captain, duels,
      teams: teams.map(team => {
        const scores = rules.bestBall(team)
        return { team, scores, total: sum(scores) }
      }),
    }
  }
  return { groups, season, round, cooperation, thisWeek }
})()
if (typeof module !== 'undefined') module.exports = ClubCup

const Clubhouse = (() => {
  const marker = (id, size = 48) =>
    `<img class="ball-marker" width="${size}" height="${size}" src="assets/markers/${id}.${id === 6 ? 'svg' : 'webp'}" alt="">`
  const count = (s) => Club.tasks(s).filter(Boolean).length
  const metres = (d) => d.toFixed(1) + ' m'
  const signed = (error) => (error < 0 ? '−' : error > 0 ? '+' : '') + metres(Math.abs(error))
  const offset = (error) =>
    error === 0 ? '핀 정중앙' : (error < 0 ? '핀 앞 ' : '핀 뒤 ') + signed(error)
  const tasks = ['니어핀 한 번 치기', '일정 한 번 확인하기', '오늘의 한 수 풀기']
  const aimKey = 'golfer-maker-near-aim'
  let manualChoice
  try {
    if (localStorage.getItem(aimKey) === 'manual') manualChoice = true
  } catch {
    // A blocked store still allows switching modes for this session.
  }
  const playerPin = () =>
    Club.worn(state) === null ? icon('medal', 21) : marker(Club.worn(state), 29)
  function collectionLink() {
    const worn = Club.worn(state)
    const done = state.introPaid
    return `<button class="club-mission" data-do="markers">
      ${marker(done ? worn : 5, 48)}
      <span><b>${done ? '나의 볼 마커' : '입문 미션 ' + count(state) + ' / 3'}</b>
      <small>${done ? Club.markers[worn][0] + ' 사용 중' : '세 가지를 마치면 100 G와 단풍 마커'}</small></span>
      ${
        done
          ? `<strong>${Club.owned(state).length} / ${Club.markers.length}</strong>`
          : `<span class="mission-progress" aria-hidden="true">${Club.tasks(state)
              .map((v) => `<i class="${v ? 'filled' : ''}"></i>`)
              .join('')}</span>`
      }
      ${icon('chevron', 17)}</button>`
  }
  function collection() {
    const owned = Club.owned(state)
    const worn = Club.worn(state)
    const { routes, repair, d, k } = DailyActions.read(state, Date.now())
    const paths = ['near', repair ? 'repairSlot' : 'toSlot', 'lesson']
    show(
      `나의 볼 마커 · ${owned.length} / ${Club.markers.length}`,
      `
      ${
        !state.introPaid
          ? `<div class="intro-task"><b>입문 미션 · ${count(state)} / 3</b>
      <p>순서는 자유예요. 세 가지를 마치면 단풍 마커와 100 G를 받아요.</p>
      ${Club.tasks(state)
        .map((done, i) => {
          const key = paths[i]
          if (done || !(routes[key] || key === 'repairSlot'))
            return `<span>${icon(done ? 'check' : 'flag', 19)}${tasks[i]}${done ? ' · 완료' : ''}</span>`
          const slot = key === 'repairSlot' ? ` data-day="${d}" data-n="${k}"` : ''
          return `<button data-do="${key}"${slot}>${icon('flag', 19)}${tasks[i]}${icon('chevron', 16)}</button>`
        })
        .join('')}</div>`
          : ''
      }
      <p>모은 마커를 골라 선수 카드에 달아 보세요.</p>
      <div class="pin-grid">${Club.markers
        .map(([label, condition], i) => {
          const earned = owned.includes(i)
          return `<button data-do="equip" data-n="${i}" aria-pressed="${i === worn}" ${earned ? '' : 'disabled'}>
          ${marker(i, 78)}<b>${label}</b>
          <small>${i === worn ? '사용 중' : earned ? '선수 카드에 달기' : condition}</small></button>`
        })
        .join('')}</div>
      ${state.near ? `<div class="life-note">니어핀 최고 기록 · 핀까지 ${metres(state.near.record)}</div>` : ''}
      ${back()}`,
    )
  }
  function equip(n) {
    if (!Club.equip(state, n)) return
    if (save()) usage.record('marker_equipped')
    render()
    popup.close()
    toast(Club.markers[n][0] + ' 마커를 달았어요.')
  }
  function newMarkers(previous) {
    return Club.owned(state).filter((n) => !previous.includes(n))
  }
  const badge = (id) =>
    `<div class="new-pin">${marker(id, 43)}<span>${Club.markers[id][0]} 마커 획득${id === 5 ? ' · +100 G' : ''}</span></div>`
  const tryPlayer = () => `<div class="try-player">
        <button class="primary" data-do="trialShot">첫 샷 날리기 ${icon('arrow', 22)}</button>
        <button data-do="customizePlayer">직접 꾸미기 ${icon('down', 18)}</button>
        <small>먼저 한 타 쳐 보고 키울 선수를 정하세요.</small>
      </div>`
  function near(trip, trial) {
    // The creator's practice green uses the same controls and scoring as
    // today's challenge, with its own unsaved golfer until the user starts.
    const golfer = trial?.game ?? state
    if (golfer.phase !== 'plan') return
    const target = trip ? Journey.tee(state, trip.i, trip.duo) : Club.target(golfer, Date.now())
    if (!target) return
    const resort = trip && Journey.courses[trip.i]
    const limit = target.limit ?? 3
    const { hole, center, width, distance, day } = target
    if (!trip && golfer.near?.day > day) {
      show(
        '니어핀 도전',
        '<p>오늘보다 나중에 기록된 샷이 있어요. 기기의 날짜와 시간을 확인해 주세요.</p>' + back(),
      )
      return
    }
    const retry = popup.open && popup.querySelector('.near-result:not([hidden]), #putt-result:not([hidden])')
    const today = golfer.near?.day === day ? golfer.near : null
    const card = trip && Journey.card(state, hole)
    const last = trip ? (card?.last?.duo === trip.duo ? card.last.error : null) : today?.last
    const reference = Number.isFinite(last) ? Club.aimAt(target, last) : null
    // A stat increase can move a very wide miss outside the available scale.
    const comparable = reference != null && Club.errorAt(target, reference / 1000) === last
    const priorBest = trip ? (trip.duo ? card?.team : card?.solo) : today?.best
    const scale = `<div class="${trip ? 'shot-scale' : 'field-scale'}" style="--spot:${center * 100}%;--size:${(width * 100 * limit) / 3}%">
      <div class="target-zone"></div>
      ${comparable ? `<span class="last-shot" style="left:${reference / 10}%" aria-hidden="true"></span>` : ''}
      <i class="needle"></i>
      <input type="range" min="0" max="1000" id="near-aim" aria-label="샷 세기 조절" aria-describedby="near-read" hidden>
    </div>`
    const shorter = `<button id="near-less" aria-label="10 cm 짧게">${icon('minus', 21)}</button>`
    const longer = `<button id="near-more" aria-label="10 cm 길게">${icon('plus', 21)}</button>`
    const readout = '<div id="near-read" aria-atomic="true"><b></b><small></small></div>'
    const lastLabel = comparable ? `<span class="last-label">직전 ${signed(last)}</span>` : ''
    let view
    if (trip) {
      const heading = trip.duo ? '서진과 합계 ' + resort.goal + ' m 이내' : '핀에서 3 m 안에 붙이기'
      show(
        resort.name + (trip.duo ? ' · 팀 도전' : ' · 티오프'),
        `<section class="closest">
        <div class="pin-landscape" style="background-image:url(assets/escape-${hole}.svg)">
          <canvas width="960" height="540" role="img" aria-label="${playerName()} 선수의 니어핀 샷"></canvas>
          <strong><span>${resort.time} · </span>핀까지 ${distance} m</strong>
        </div>
        <div class="near-play">
          <div class="near-copy"><h3>${heading}</h3>${trip.duo ? `<div class="team-target">서진 ${resort.friend} m · 내 공은 ${limit} m 이내</div>` : ''}<p></p></div>
          ${scale}
          <div class="shot-scale-label">
            <span>짧게</span>${shorter}${readout}${longer}<span>길게</span>
          </div>
          <button class="primary" id="near-hit">샷 하기 ${icon('arrow', 22)}</button>
          <div class="near-controls">
            ${lastLabel || `<span>내 최고 · ${priorBest == null ? '도전 전' : metres(priorBest)}</span>`}
            <button id="near-mode"></button>
          </div>
          <button class="trip-back" data-do="travel" data-n="${hole}" data-day="${Number(trip.duo)}">${icon('left', 18)} 초대장으로</button>
        </div>
        <div class="near-result" role="status" hidden></div>
      </section>`,
      )
    } else {
      const next = Club.nextReward(priorBest)
      const info = `<details class="near-guide field-utility">
        <summary aria-label="점수와 보상">${icon('info', 20)}</summary>
        <div>
          <b>${g.holes[hole].name} · 핀에서 3 m 안에 붙이기</b>
          ${priorBest == null ? '' : `<p>오늘 최고 ${metres(priorBest)}${next ? ` · ${next.goal} m 이내 +${next.prize} G` : ''}</p>`}
          <p>핀에 가까울수록 좋아요. 정확도가 오르면 초록 구간이 넓어져요.</p>
          <p>기본 20 G · 8 m 이내 40 G · 3 m 이내 60 G · 1 m 이내 80 G · 0.1 m 이내 홀인원 100 G</p>
          <p>한국 시간 하루 최고 보상까지 차액만 받아요. 여러 번 쳐도 일정과 체력은 그대로예요.</p>
        </div>
      </details>`
      view = Field.open(
        'closest pin-landscape daily-pin' + (trial ? ' trial-green' : ''),
        trial ? '첫 샷 체험' : '오늘의 니어핀',
        `${Field.header(
          '01',
          '니어핀 · 3 m 이내' + info,
          distance,
          `<div class="near-copy field-utility"><p></p>${lastLabel}</div>`,
        )}
        <button class="field-utility" id="near-mode"></button>
        <div class="near-play field-bottom">
          ${readout}
          <div class="field-dial">${shorter}${scale}${longer}</div>
          <button class="field-button" id="near-hit" data-task="near" data-task-day="${day}" disabled>샷 하기</button>
        </div>
        <div class="near-result field-result field-bottom" role="status" hidden></div>`,
      )
      view.get('.field-skip').id = 'near-skip'
      const guide = view.get('.near-guide')
      view.root.addEventListener('pointerdown', (e) => {
        if (!guide.contains(e.target)) guide.open = false
      })
    }
    const root = popup.querySelector('.closest')
    const find = (q) => root.querySelector(q)
    const hit = find('#near-hit')
    const aim = find('#near-aim')
    const needle = find('.needle')
    const mode = find('#near-mode')
    const label = find('#near-read')
    const carry = find('#near-read b')
    const margin = find('#near-read small')
    const less = find('#near-less')
    const more = find('#near-more')
    const approach =
      view &&
      ApproachScene.create(view, () => {
        hit.disabled = false
        if (!trial) DailyActions.paint(root)
      }, golfer)
    const present = () => root.isConnected && popup.open
    // Start within five taps of the zone. Timed play keeps its own moving
    // needle, so switching modes doesn't erase a carefully adjusted shot.
    let manualAim = comparable ? reference : Club.aimAt(target, -limit - 0.5)
    let manual = manualChoice ?? reducedMotion.matches,
      fired = false,
      frame,
      paint,
      position = 0
    let scene
    if (trip) {
      const player = g.normalizePlayer(state.player)
      const form = typeof Swing !== 'undefined' && SwingMotion.form(player, state)
      const course = new Image()
      scene = (error) => {
        if (typeof Swing !== 'undefined' && window.Path2D && course.naturalWidth) {
          paint = Swing.scene(find('canvas'), course, player, hole, {
            form,
            near: { error, distance, limit, pin: target.pin, partner: target.partner },
          })
        }
      }
      course.onload = () => {
        if (!present() || fired) return
        scene(0)
        paint?.(0)
      }
      course.src = `assets/escape-${hole}.svg`
    }
    function move(x) {
      position = x
      needle.style.left = 100 * x + '%'
      const error = Club.errorAt(target, x)
      const inside = Math.abs(error) <= limit
      needle.classList.toggle('inside', inside)
      label.classList.toggle('inside', inside)
      carry.textContent = '예상 ' + metres(distance + error)
      margin.textContent = offset(error)
      if (manual) {
        less.disabled = error === Club.errorAt(target, 0)
        more.disabled = error === Club.errorAt(target, 1)
        aim.setAttribute('aria-valuetext', carry.textContent + ', ' + margin.textContent)
      }
    }
    function adjust(value) {
      manualAim = value
      aim.value = String(value)
      move(Number(aim.value) / 1000)
    }
    function setup() {
      cancelAnimationFrame(frame)
      aim.hidden = !manual
      root.classList.toggle('manual', manual)
      mode.textContent = manual ? '타이밍으로 치기' : '직접 조절하기'
      label.setAttribute('aria-live', manual ? 'polite' : 'off')
      find('.near-copy p').textContent = manual
        ? '끌어서 조준 · ±로 10 cm씩'
        : '초록 구간에서 샷을 눌러요.'
      if (manual) {
        adjust(manualAim)
        return
      }
      const start = performance.now()
      function run(now) {
        if (!present() || fired) return
        const cycle = ((now - start) / 2200) % 2
        move(Math.max(0, 1 - Math.abs(1 - cycle)))
        frame = requestAnimationFrame(run)
      }
      run(start)
    }
    mode.onclick = () => {
      manual = !manual
      manualChoice = manual
      try {
        if (manual) localStorage.setItem(aimKey, 'manual')
        else localStorage.removeItem(aimKey)
      } catch {
        // Keep the current session preference.
      }
      setup()
    }
    aim.oninput = () => adjust(aim.valueAsNumber)
    function nudge(by) {
      adjust(Club.aimAt(target, Club.errorAt(target, position) + by))
      shotSetupChanged()
    }
    less.onclick = () => nudge(-0.1)
    more.onclick = () => nudge(0.1)
    setup()
    practiceStarted(!!retry)
    hit.onclick = () => {
      if (fired || !present()) return
      if (staleSeason()) return location.reload()
      const previous = Club.owned(golfer)
      const previousBest = golfer.near?.record
      const now = Date.now()
      const milestones = activityMilestones(now)
      const receipt = trip
        ? Journey.play(state, hole, trip.duo, position)
        : Club.hit(golfer, day, position, now)
      if (!receipt) {
        near(undefined, trial)
        findExpired()
        return
      }
      // Keep the green anchored when the controls give way to the downswing.
      const details = find('details')
      if (details) details.open = false
      if (trip) {
        root.style.minHeight = root.offsetHeight + 'px'
        root.classList.add('in-flight')
      }
      fired = true
      shotPlayed()
      cancelAnimationFrame(frame)
      if (!trial && !trip) {
        Training.practice(state, now, 'near')
        Journey.remember(state, target, receipt)
        Club.collect(state)
      }
      if (!trial && save()) {
        if (trip) usage.record('journey_completed')
        else milestones()
      }
      if (!trial) render()
      const unlocked = trial ? [] : newMarkers(previous)
      const { error, best, prize } = receipt
      const miss = Math.abs(error)
      const won = miss <= limit
      const feedback =
        miss <= 0.1 ? '홀인원!' : won ? '나이스 온!' : error < 0 ? '짧았어요' : '길었어요'
      const next = Club.nextReward(best)
      const record = receipt.improved && priorBest != null ? '오늘 최고 갱신' : '오늘 최고'
      const tip = '방금보다 ' + metres(miss) + (error < 0 ? ' 더 길게' : ' 더 짧게') + ' 쳐 보세요.'
      const result = find('.near-result')
      let finished = false
      let cupPlayed = false
      let silence
      function stop() {
        cancelAnimationFrame(frame)
        silence?.()
        popup.removeEventListener('close', stop)
      }
      function finish() {
        if (finished || !present()) return
        finished = true
        stop()
        if (paint) paint(Swing.duration)
        find('.near-play').hidden = true
        result.hidden = false
        result.innerHTML = trial
          ? `<h3>${feedback}</h3>
            <div class="field-figures">
              <span>핀까지<b>${metres(miss)}</b></span>
              <span>시작 보상<b>+${prize} G</b></span>
            </div>
            <p>지금 시작하면 이 선수의 첫 샷과 보상이 저장돼요.</p>
            <div class="near-options"><div class="near-end">
              <button class="secondary" data-do="customizePlayer">직접 꾸미기</button>
              <button class="primary field-button" id="trial-start">육성 시작</button>
            </div></div>`
          : trip
          ? GolfStory.roundResult(hole, trip.duo, receipt)
          : `<h3>${feedback}</h3>
          <div class="field-figures">
            <span>${record}<b>${metres(best)}</b></span>
            <span>이번 보상<b>${prize ? '+' + prize : 0} G</b></span>
            ${next ? `<span class="near-goal">다음 +${next.prize} G<b>${next.goal} m 이내</b></span>` : ''}
          </div>
          ${GolfStory.friendly(previousBest, miss, tip, priorBest)}
          <div class="near-options">
            <div class="near-end">
              <button class="${won ? 'secondary' : 'primary field-button'}" data-do="near">다시 치기</button>
              <button class="${won ? 'primary field-button' : 'secondary'}" data-do="close">육성 홈</button>
            </div>
            ${miss > 0.1 && miss <= 15 ? `<button class="near-putt">${metres(miss)} 퍼팅 ${icon('chevron', 16)}</button>` : ''}
          </div>
          ${unlocked.length ? `<div class="earned-pins">${unlocked.map((i) => marker(i, 31)).join('')}<small>${unlocked.map((i) => Club.markers[i][0]).join(' · ')} 마커 획득${unlocked.includes(5) ? ' · +100 G' : ''}</small></div>` : ''}`
        result
          .querySelector('h3')
          .insertAdjacentHTML(
            'afterend',
            `<div class="near-distance field-summary">${metres(distance + error)} · ${offset(error)}</div>`,
          )
        shotResultViewed()
        if (trial) {
          find('#trial-start').onclick = () => {
            if (present()) trial.start({ target, now, position, player: golfer.player })
          }
        } else GolfStory.keepShot(result, target, receipt, !!trip)
        const putt = find('.near-putt')
        if (putt) {
          putt.onclick = () => {
            if (staleSeason()) return location.reload()
            Putting.open({
              week: state.week,
              stats: state.stats,
              follow: { distance: miss, replay: () => near(), label: '니어핀', par: 3 },
            })
          }
        }
        if (miss <= 0.1) {
          // The daily green plays its own cup drop in ApproachScene.
          if (!view && !cupPlayed) playCue('cup')
        } else if (won) playCue(unlocked.length ? 'reward' : 'birdie')
        else if (reducedMotion.matches) swingSound(0, 'iron')
        result.querySelector('.primary').focus({ preventScroll: true })
      }
      if (view) {
        root.querySelectorAll('.field-utility').forEach((el) => (el.hidden = true))
        return approach.play(ApproachModel.near(golfer, distance, error), finish)
      }
      scene(error)
      if (reducedMotion.matches || !paint) return finish()
      find('.near-play').innerHTML = `
        <div class="flight-cue"><small>${trip ? resort.name : g.holes[hole].name} · ${distance} m</small>
        <h3>${playerName()}의 샷</h3><div><i></i></div></div>
        <button class="secondary full" id="near-skip">바로 결과 보기</button>`
      find('#near-skip').onclick = finish
      popup.addEventListener('close', stop, { once: true })
      const progress = find('.flight-cue i')
      let start,
        impact = false,
        landed = false
      function swing(now) {
        if (finished) return
        if (!present()) return stop()
        start ??= now
        const t = (now - start) / 1000
        if (!impact && t >= Swing.impact - 0.15) {
          impact = true
          if (t < Swing.impact + 0.06) silence = swingSound(Swing.impact - t, 'iron')
        }
        if (t > Swing.duration) return finish()
        if (!landed && t >= paint.contact) {
          landed = true
          if (t < paint.contact + 0.12) playCue('grass')
        }
        if (miss <= 0.1 && !cupPlayed && t >= Swing.landing) {
          cupPlayed = true
          playCue('cup')
        }
        paint(t)
        progress.style.width = (100 * t) / Swing.duration + '%'
        frame = requestAnimationFrame(swing)
      }
      frame = requestAnimationFrame(swing)
    }
    function findExpired() {
      const copy = popup.querySelector('.near-copy p')
      if (copy) copy.textContent = '새 코스가 열렸어요. 3 m 안에 붙여 보세요.'
    }
  }
  // Buttons carry transient indexes only, never a room token or member UID.
  let groupKeys = [], selection, roundTokens = []
  const dayLabel = entry => g.life.dateInfo(g.life.koreaDay(entry.updated)).md
  const locality = () => `<small>이 기기에 보관된 온라인 경기 최대 ${OnlineBook.limit}개를 마지막 반영일(한국 시간)로 집계해요. 기기별 반영일과 추가 참가, 기록 삭제에 따라 순위와 칭호가 달라질 수 있어요.</small>`
  const groupBack = '<button class="friend-exit" data-do="clubhouse">모임 목록으로</button>'
  const backToGroup = () => `<button class="secondary full" data-do="clubGroup" data-n="${selection}">모임 기록으로</button>`
  const onlineList = () => `<button class="secondary full" data-do="online" data-task="${OnlineView.pending() ? 'friends' : 'none'}">온라인 경기 목록</button>`
  function createRound(offerList = true) {
    if (!OnlineSync.configured()) return '<p>온라인 연결을 준비 중이에요. 저장한 기록은 볼 수 있어요.</p>'
    if (OnlineSync.rooms().length >= OnlineBook.limit)
      return `<p>보관함이 가득 찼어요. 지난 경기를 정리하면 새 경기를 열 수 있어요.</p>${offerList ? onlineList() : ''}`
    return `<button class="primary" data-do="onlineCreate">정기전 열기 ${icon('arrow', 19)}</button>
      <small>참가하면 계정 식별자와 선수 이름·외형·레벨, 홀별 공략·점수를 Firebase에 저장해요. 참가한 선수끼리 경기 기록을 볼 수 있어요.</small>`
  }
  function labels(group) {
    const { players } = group.rounds[0].entry
    const seats = group.members.map(id => players[id])
    return id => FriendlyView.nameFor(players[id], seats) + (id === group.uid ? ' (나)' : '')
  }
  function groupLinks() {
    const groups = ClubCup.groups(OnlineSync.rooms())
    groupKeys = groups.map(group => group.key)
    roundTokens = []
    if (!groups.length) return OnlineSync.rooms().length
      ? '<h4>첫 모임 진행 중</h4><p>온라인 경기 목록에서 친구를 초대하거나 남은 홀을 이어 치세요. 참가자 모두 3홀을 마치면 여기에 기록이 쌓여요.</p>'
      : '<h4>첫 모임 만들기</h4><p>정기전을 열고 <b>친구 초대하기</b>로 링크를 보내세요. 2명 이상이 각자 3홀을 마치면 모임이 생겨요.</p>'
    return '<h4>내 모임</h4>' + groups.map((group, i) => {
      const label = labels(group)
      const { current, honor } = ClubCup.cooperation(group, Date.now())
      return `<button class="cup-link" data-do="clubGroup" data-n="${i}">
        <span class="amp-private"><b>${group.members.filter(id => id !== group.uid).map(label).join(' · ')}</b>
        <small>${group.members.length}인 · ${group.rounds.length}경기 · 최근 ${dayLabel(group.rounds[0].entry)}</small>
        <small class="cup-status">협동 ${missionStatus(current)}${honor ? ' · ' + honor.name : ''}</small></span>
        ${icon('chevron', 17)}</button>`
    }).join('')
  }
  function missionStatus(m) {
    if (m.achieved) return '달성'
    if (m.total >= m.goal) return `참여 ${m.contributors} / ${m.contributions.length}명`
    return `${m.total} / ${m.goal}점`
  }
  function open() {
    const snapshot = OnlineSync.rooms()
    const mission = ClubCup.thisWeek(Date.now())
    show('클럽하우스', `<section id="clubhouse">
      <div class="friend-cover" data-course="1"><small>이번 주 협동 미션 · 2~4인</small>
      <h3>${mission.name}</h3>
      <p>${mission.rule}. 모두 1점 이상 보태서 팀 목표를 채워 보세요.</p>
      <small>2인 ${mission.quota * 2}점 · 3인 ${mission.quota * 3}점 · 4인 ${mission.quota * 4}점</small></div>
      <div id="cup-list">${groupLinks()}</div>
      ${createRound(false)}${onlineList()}
      <p>같은 멤버로 다시 치면 협동 점수와 월례회 기록이 쌓여요. 4인 베스트볼은 참가 순서 1·3번 대 2·4번이에요.</p>
      ${SocialView.link()}${locality()}
      <button class="friend-exit" data-do="friends" data-task="none">친구 대결로 돌아가기</button>
      </section>`)
    usage.record('clubhouse_viewed')
    const list = $('cup-list')
    OnlineSync.refresh().then(() => {
      if ($('cup-list') === list && OnlineSync.rooms() !== snapshot) list.innerHTML = groupLinks()
    })
  }
  function currentGroup(index) {
    return ClubCup.groups(OnlineSync.rooms()).find(group => group.key === groupKeys[index])
  }
  function clubGroup(index) {
    const group = currentGroup(index)
    if (!group) return open()
    selection = index
    roundTokens = group.rounds.map(r => r.entry.token)
    const label = labels(group)
    const names = rows => rows.map(row => label(row.id)).join(' · ')
    const now = Date.now()
    const cup = ClubCup.season(group, now)
    const { current } = ClubCup.cooperation(group, now)
    const roundLink = ({ entry }, i) => `<button class="cup-link" data-do="clubRound" data-n="${i}">
      <span>${dayLabel(entry)} · 제${group.rounds.length - i}경기
      ${i ? '' : '<small>최근 베스트볼 · 스킨스 복기</small>'}</span>
      ${icon('chevron', 18)}</button>`
    const board = rows => rows.length ? `<div class="cup-standings"><ol class="cup-board amp-private">${rows.map(row =>
      `<li><em>${row.place}위</em><span>${label(row.id)}
      ${row.scores.length > 1 ? `<small>${row.scores.map(score).join(' / ')}</small>` : ''}</span>
      <strong>${score(row.total)}</strong></li>`).join('')}</ol></div>` : '<p>아직 완주한 경기가 없어요.</p>'
    show('모임 기록', `<section id="clubhouse"><div id="club-group">
      <div class="friend-cover amp-private" data-course="2">
        <small>${group.members.length}인 모임 · ${group.rounds.length}경기</small>
        <h3>${group.members.map(label).join(' · ')}</h3></div>
      <button class="cup-link cup-coop" data-do="clubMission">
        ${icon('pair', 24)}<span><b>이번 주 협동 · ${current.name}</b>
        <small>${missionStatus(current)} · 기여도와 팀 칭호 보기</small></span>${icon('chevron', 17)}
      </button>
      ${roundLink(group.rounds[0], 0)}
      <h4>이번 주 정기전</h4><small>월요일부터 일요일까지 개인별 최고 3홀 성적</small>
      ${board(cup.weekly)}
      <h4>이달의 월례회 컵</h4><small>이번 달 주별 최고 성적 중 가장 좋은 3주를 합산해요. 적은 타수가 앞서요.</small>
      ${board(cup.monthly)}
      <h4>${cup.quarter}분기 시즌 컵</h4>
      <small>세 달 동안 가장 잘 친 6주의 합계로 겨뤄요. 1·4·7·10월에 새 컵이 시작돼요.</small>
      ${board(cup.cup)}
      <h4>${icon('medal', 20)} 명예의 전당</h4>
      <div class="cup-honors amp-private">
        ${cup.archive.map(({month, champions}) => `<p><small>${Math.floor(month / 12)}년 ${month % 12 + 1}월 우승 · ${score(champions[0].total)}</small>${names(champions)}</p>`).join('')}
        <p><small>최저타 · ${score(cup.best)}</small>${names(cup.medalists)}</p>
        ${cup.birdies ? `<p><small>최다 버디 · ${cup.birdies}개</small>${names(cup.birdieLeaders)}</p>` : ''}
      </div>
      ${group.rounds.length > 1 ? '<h4>지난 라운드 복기</h4>' + group.rounds.slice(1).map((r, i) => roundLink(r, i + 1)).join('') : ''}
      ${locality()}
      <p>다시 같은 멤버를 초대하면 다음 경기로 이어져요. 4인 팀은 참가 순서 1·3번과 2·4번이에요.</p>
      ${createRound()}${groupBack}</div></section>`)
    usage.record('club_group_viewed')
  }
  function clubMission() {
    const group = currentGroup(selection)
    if (!group) return open()
    const label = labels(group)
    const { current, completed, honor, nextHonor, honors, next } = ClubCup.cooperation(group, Date.now())
    const { week, name, rule, goal, total, achieved, contributors, contributions } = current
    const missing = contributions.length - contributors
    const remaining = Math.max(goal - total, missing)
    const hint = achieved ? '이번 주 목표 달성! 함께 메달을 땄어요.'
      : `앞으로 ${remaining}점 더 모아요. ${missing ? '아직 점수가 없는 멤버도 1점씩 보태 주세요.' : '누가 득점해도 좋아요.'}`
    const monday = w => g.life.dateInfo(w * 7 - 3).md
    show('협동 미션', `<section id="clubhouse"><div id="club-mission">
      <div class="friend-cover" data-course="1">
        <small>${monday(week)} ~ ${g.life.dateInfo(week * 7 + 3).md} · 한국 시간</small>
        <h3>${name}</h3><p>${rule}</p></div>
      <div class="cup-honors cup-points amp-private">
        <div><strong>팀 ${total} / ${goal}점</strong><span>${contributors} / ${contributions.length}명 기여</span></div>
        <progress max="${goal}" value="${Math.min(total, goal)}" aria-label="팀 점수"></progress>
        <p class="cup-verdict">${hint}</p>
        <ul>${contributions.map(c => `<li><span>${label(c.id)}</span><b>${c.points}점</b></li>`).join('')}</ul>
      </div>
      <small>모두 1점 이상 기여하고 합계가 목표에 닿으면 매주 메달 한 개를 받아요. 전원이 3홀을 마친 경기만 합산해요.</small>
      <h4>우리 팀 칭호</h4>
      <div class="cup-honors">
        <ol class="cup-badges" aria-label="칭호에 필요한 메달 수">
          ${honors.map(h => `<li class="${completed.length >= h.weeks ? 'earned' : ''}"
            aria-label="${h.weeks}개 · ${h.name} ${completed.length >= h.weeks ? '달성' : '도전 중'}">
            ${icon('medal', 22)}${h.weeks}개</li>`).join('')}
        </ol>
        <p><strong>${honor?.name ?? '첫 메달 도전 중'} · 메달 ${completed.length}개</strong>
        <small>${nextHonor ? `${nextHonor.weeks - completed.length}개 더 모으면 ‘${nextHonor.name}’` : '가장 높은 칭호를 얻었어요.'}</small></p>
        ${completed.map(m => `<small>${monday(m.week)} 주간 · ${m.name}</small>`).join('')}
      </div>
      <p>다음 월요일부터 ‘${next.name}’<small>${next.rule}</small></p>
      <p>같은 친구들을 초대하면 각자 편할 때 이어갈 수 있어요.</p>
      ${createRound()}${backToGroup()}
      ${locality()}
    </div></section>`)
    if (!document.hidden) usage.record('club_mission_viewed')
    if (achieved) observeMilestone(popup.querySelector('.cup-verdict'), $('club-mission'),
      () => usage.record('club_mission_achieved_viewed'))
  }
  function clubRound(index) {
    const group = currentGroup(selection)
    if (!group) return open()
    const match = group.rounds.find(r => r.entry.token === roundTokens[index])
    if (!match) return clubGroup(selection)
    const { seats, teams, holes, flags, carry, captain, duels } = ClubCup.round(match.entry.players)
    const name = p => FriendlyView.nameFor(p, seats) + (p.id === match.entry.players[group.uid].id ? ' (나)' : '')
    const teamNames = ['홀수 팀', '짝수 팀']
    const title = teams.length === 1 ? '우리 팀' : teams[0].total === teams[1].total ? '무승부'
      : teamNames[teams[0].total < teams[1].total ? 0 : 1] + ' 승리'
    show('라운드 복기', `<section id="clubhouse"><div id="club-round">
      <div class="friend-cover" data-course="0"><small>${dayLabel(match.entry)} · ${seats.length}인 베스트볼</small>
      <h3>${title}</h3></div>
      <p>각 홀에서 팀의 가장 좋은 스코어만 더해요.</p>
      <div class="cup-honors amp-private">
        ${teams.map(({team, scores, total}, i) => `<p><small>${teams.length === 2 ? teamNames[i] + ' · ' : ''}${team.map(name).join(' · ')}</small>
          ${scores.map(score).join(' / ')}　<strong>합계 ${score(total)}</strong></p>`).join('')}
      </div>
      ${duels.length ? `<h4>${seats.length === 4 ? '1 대 3 캡틴전' : '매치플레이'}</h4>
        <small>${seats.length === 4 ? '레벨이 높은 한 명이 나머지 세 명과 한 홀씩 겨뤄요. 같은 레벨이면 먼저 참가한 사람이 캡틴이에요.' : '타수 차이와 관계없이 이긴 홀 수로 겨뤄요.'}</small>
        <div class="cup-honors amp-private">
          <p><b>${name(captain)} · ${duels.filter(d => d.result > 0).length}승 ${duels.filter(d => d.result === 0).length}무 ${duels.filter(d => d.result < 0).length}패</b></p>
          ${duels.map(({opponent, result}, i) => `<small>${i + 1}홀 · ${result ? name(result > 0 ? captain : opponent) + ' 승' : '동점'}${seats.length === 4 ? ' (상대 ' + name(opponent) + ')' : ''}</small>`).join('')}
        </div>` : ''}
      <h4>스킨스</h4><small>단독 최저타가 깃발을 가져가요. 비기면 다음 홀로 이월해요.</small>
      <div class="cup-standings"><ol class="cup-board amp-private">${holes.map(({winner, count}, i) =>
        `<li><em>${i + 1}홀</em><span>${winner ? name(winner) : i < 2 ? '이월' : '미획득'}</span><strong>${count}개</strong></li>`).join('')}</ol></div>
      <h4>획득한 깃발</h4>
      <div class="cup-honors amp-private">${seats.slice().sort((a, b) => flags.get(b.id) - flags.get(a.id)).map(p =>
        `<p>${name(p)} · ${flags.get(p.id)}개</p>`).join('')}
        ${carry ? `<small>마지막 홀까지 남은 ${carry}개는 이 경기에서 소멸해요.</small>` : ''}</div>
      ${backToGroup()}
      </div></section>`)
    usage.record('club_round_viewed')
  }

  return {
    open,
    marker,
    playerPin,
    collectionLink,
    badge,
    metres,
    tryPlayer,
    trial: (game, start) => near(undefined, { game, start }),
    trip: (i, duo) => near({ i, duo }),
    actions: { clubhouse: open, clubGroup, clubMission, clubRound, near: () => near(), markers: collection, equip },
  }
})()
