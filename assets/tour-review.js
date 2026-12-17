'use strict'

// A read-only view of completed tournament cards. Rewatching never makes a draw,
// adds a title or modifies a saved score. No account or player object is shared.
const TourReview = (() => {
  const T = typeof module === 'undefined' ? TourMatch : require('./tour-match.js')
  const lie = { green: '그린', sand: '벙커', rough: '러프', water: '물', fairway: '페어웨이' }
  const side = n => n < 0 ? '왼쪽' : '오른쪽'
  const length = n => n.toFixed(n < 1 ? 2 : 1) + 'm'
  const cm = h => Math.round(100 * h.result.miss)
  const stroke = h => h.strokes
  const green = h => h.result.lie === 'green'
  const shape = i => T.specialties[i].name

  // All strokes, including recovery shots and penalties, belong to exactly
  // one part of the hole. The approach includes the tee shot on a par 3.
  const parts = h => [h.lead.strokes, h.before - h.lead.strokes, h.putts]
  const totals = card => card.holes.reduce((sum, h) =>
    parts(h).map((n, i) => sum[i] + n), [0, 0, 0])

  // Match the scorecard's gross strokes and centimetre tie-break exactly.
  // Find the largest contribution to the result, preferring the final hole
  // if two swings had the same weight. Solo reviews start on the costliest hole.
  function turningPoint(mine, other) {
    const holes = mine.holes
    const rival = other?.holes
    const gross = rival ? T.gross(mine) - T.gross(other) : 0
    const distance = rival ? T.pin(mine) - T.pin(other) : 0
    const metric = !gross && distance ? cm : stroke
    const swing = holes.map((h, i) => rival && (gross || distance)
      ? (metric(h) - metric(rival[i])) * Math.sign(gross || distance)
      : h.strokes - h.par)
    const index = swing.lastIndexOf(Math.max(...swing))
    return { index, gross, distance, delta: swing[index] }
  }

  function tip(mine, other) {
    const { index, gross, distance, delta } = turningPoint(mine, other)
    const h = mine.holes[index]
    if (!other) {
      const saved = mine.holes.filter(green).length
      return h.strokes <= h.par ? `보기 없이 완주 · 그린 공략 성공 ${saved}/${mine.holes.length}` :
        `${index + 1}홀 · 파${h.par}에서 ${h.strokes}타, 그중 ${h.putts}퍼트였어요.`
    }
    if (!gross) return distance
      ? `동타 · 그린 공략 후 핀 거리 합계가 ${(Math.abs(distance) / 100).toFixed(2)}m ${distance > 0 ? '더 멀었어요.' : '더 가까웠어요.'}`
      : '타수와 그린 공략 후 핀 거리 합계까지 같아요.'
    const rival = parts(other.holes[index])
    const gaps = parts(h).map((n, i) => Math.sign(gross) * (n - rival[i]))
    const part = gaps.indexOf(Math.max(...gaps))
    const why = ['페어웨이 공략', '그린 공략', '퍼트'][part]
    const margin = gross > 0 ? '뒤졌어요.' : '앞섰어요.'
    return gaps[part] === delta
      ? `승부처 ${index + 1}홀 · ${why}에서 ${delta}타 ${margin}`
      : `${index + 1}홀에서 ${delta}타 ${margin} ${why}에서 ${gaps[part]}타 차이가 났어요.`
  }

  function lesson(h, rival, distanceDecides) {
    const { result: r, putts, before } = h
    const puttLoss = rival && putts > 1 && putts > rival.putts && before <= rival.before
    if (!distanceDecides && h.par === 5 && h.lead.shots.length === 1 &&
      (h.lead.lie !== 'fairway' || !green(h)))
      return { skill: 2, note: '투온을 노렸지만 두 번 만에 그린에 올리지 못했어요. 다음에는 레이업과 그린 적중 확률을 비교해 보세요.' }
    if (!distanceDecides && rival?.par === 5 && rival.before === 2 && green(rival)
      && rival.lead.shots.length === 1 && h.lead.shots.length === 2 && h.strokes > rival.strokes)
      return { skill: 1, note: '상대는 두 번 만에 그린에 올렸어요. 롱 아이언의 예상 범위를 보고 투온에 도전할지 결정해 보세요.' }
    if (!distanceDecides && h.lead.lie !== 'fairway' && h.lead.shots.length &&
      (!rival || h.lead.strokes > rival.lead.strokes))
      return { skill: 4, note: `그린을 노리기 전에 ${lie[h.lead.lie]}에서 ${h.lead.strokes - h.lead.shots.length}타를 더 썼어요. 다음에는 페어웨이 공략의 위험도를 먼저 비교해 보세요.` }
    if (!distanceDecides && (putts === 3 || puttLoss || (green(h) && putts > 1 && h.green.distance <= 5)))
      return { skill: 3, note: `첫 퍼트 뒤 ${length(h.miss)}가 남았어요. 경사에 맞춰 세기를 먼저 정하고 라인을 읽어 보세요.` }
    if (r.lie === 'water')
      return { skill: 4, note: '물에 빠져 1벌타를 받았어요. 처음 떨어지는 곳부터 공이 구를 거리까지 살펴보세요.' }
    if (r.lie === 'sand')
      return { skill: 2, note: '벙커에서 한 번 더 쳤어요. 예상 범위가 모래와 덜 겹치도록 조준해 보세요.' }
    if (Math.abs(r.x) > Math.abs(r.y) && Math.abs(r.x) > 1)
      return { skill: 2, note: `핀보다 ${side(r.x)}으로 ${length(Math.abs(r.x))} 빗나갔어요. 바람과 구질을 함께 보고 조준해 보세요.` }
    if (r.y < -1)
      return { skill: 1, note: `핀까지 ${length(-r.y)} 짧았어요. 다음에는 한 클럽 긴 채의 예상 거리를 확인해 보세요.` }
    if (r.y > 1)
      return { skill: 2, note: `핀을 ${length(r.y)} 지나쳤어요. 한 클럽 짧은 채나 런이 짧은 페이드도 비교해 보세요.` }
    return { skill: 2, note: '핀 가까이 붙였어요. 같은 구질로 바람이 달라져도 이 거리를 지켜 보세요.' }
  }

  // The 20-card window belongs to the current golfer's tour book. Titles
  // reflect this sample, so an old result can leave the window without a write.
  function profile(cards) {
    const rounds = cards.filter(T.done).slice(0, 20)
    const holes = rounds.flatMap(c => c.holes)
    const shots = T.specialties.map((s, i) => {
      const attempts = holes.filter(h => h.setup.shape === i)
      const hits = attempts.filter(green).length
      return { i, hits, count: attempts.length, rate: attempts.length ? hits / attempts.length : 0 }
    })
    const eligible = shots.filter(s => s.count >= 3 && s.hits)
      .sort((a, b) => b.rate - a.rate || b.count - a.count)
    const awards = [
      ['무결점 라운드', '보기 없는 18홀 완주', 1,
        rounds.filter(c => c.holes.every(h => h.strokes <= h.par)).length],
      ['그린 리더', '3m 이상 직접 원 퍼트', 5,
        holes.filter(h => h.putt && h.putts === 1 && h.green.distance >= 3).length],
      ['파 세이버', '러프나 벙커에서 파 이하', 5,
        holes.filter(h => ['rough', 'sand'].includes(h.result.lie) && h.strokes <= h.par).length],
      ['핀 사냥꾼', '그린에 핀 3m 이내로 올리기', 3,
        holes.filter(h => green(h) && h.result.miss <= 3).length],
      ['구질의 달인', '그린에 3회 이상 올린 구질 수', 3, shots.filter(s => s.hits >= 3).length],
    ].map(([name, rule, goal, value]) => ({ name, rule, value, goal, earned: value >= goal }))
    return {
      count: rounds.length, shots, awards,
      forward: holes.filter(h => h.setup.route === 1).length,
      routes: holes.filter(h => h.par > 3).length,
      best: eligible[0]?.i ?? null,
      title: awards.find(a => a.earned)?.name ?? '',
    }
  }

  // Reconstruct the incoming flight from the shot and observed first contact.
  // Its terminal tangent follows the recorded run. If a hazard stopped the ball
  // on contact the shot's curve gives the tangent. Crop to the visible map.
  function path(r, edge) {
    const carry = Math.max(0.01, r.carry)
    const slope = r.y - r.startY > 0.001
      ? (r.x - r.startX) / (r.y - r.startY) : (r.startX + r.curve) / carry
    const height = Math.min(carry, edge / 1.55 + 1 + r.startY)
    const begin = r.startX - slope * height + (slope * carry - r.startX) * (height / carry) ** 2
    return `M${begin} ${height - r.startY} Q${r.startX - slope * height / 2} ${height / 2 - r.startY} ${r.startX} ${-r.startY}`
  }

  function trace(r, index, edge) {
    const route = path(r, edge)
    const run = `M${r.startX} ${-r.startY} L${r.x} ${-r.y}`
    return `<g class="tr-trace tr-p${index}">
      <path class="tr-flight tr-shadow" d="${route}" pathLength="100"/>
      <path class="tr-flight" d="${route}" pathLength="100"/>
      <g class="tr-run">
        <path d="${run}" stroke-dasharray="1.1 .7" class="tr-shadow"/>
        <circle cx="${r.startX}" cy="${-r.startY}" r=".82"/>
      </g>
      <circle class="tr-rest" r="${index ? 2.4 : 1.62}" cx="${r.x}" cy="${-r.y}"/>
      ${reducedMotion.matches ? '' : `<circle r="1.25">
        <animateMotion dur=".93s" path="${route}" fill="freeze"/>
        ${r.run > 0 ? `<animateMotion begin=".93s" dur=".29s" path="${run}" fill="freeze"/>` : ''}
      </circle>`}
    </g>`
  }

  function approach(course, holes) {
    const results = holes.map(h => h.result)
    const extent = key => Math.max(...results.flatMap(r => [
      Math.abs(r[key]), Math.abs(r[key === 'x' ? 'startX' : 'startY']),
    ]))
    const wind = (course.cross > 0 ? '→ ' : '← ') + Math.abs(course.cross) + 'm/s' +
      (course.tail ? ' · ' + (course.tail > 0 ? '뒷바람 ' : '맞바람 ') + Math.abs(course.tail) + 'm/s' : '')
    return `<span class="tr-wind">${wind}</span>` + FieldDuel.model.map(course, {
      x: 0, y: 0, sigmaX: 0, sigmaY: 0, distance: course.distance, curve: 0,
    }, null, {
      farX: extent('x'), farY: extent('y'),
      overlay: edge => results.map((r, i) => trace(r, i, edge)).reverse().join(''),
    })
  }

  function strategy(card, i) {
    const { index } = current
    const h = card.holes[index]
    const { setup, result } = h
    const aim = setup.aim ? side(setup.aim) + ' ' + Math.abs(setup.aim) + 'm' : '정면'
    const club = setup.club === 10 ? 'PW' : setup.club + '번'
    const route = h.lead.shots.length ? `<small>${T.routes(card, index)[setup.route].name} · ${lie[h.lead.lie]}</small>
      <small>${h.lead.shots.join('m · ')}m → ${T.course(card, index, setup.route).distance}m 남김</small>` : ''
    return `<div class="tr-entry tr-p${i}">
      <b>${i ? '상대' : '나'}</b>
      <span>${route}${club} ${shape(setup.shape)} · ${aim}
        <small>${lie[result.lie]} · 핀까지 ${length(result.miss)} · ${h.putts}퍼트</small></span>
      <strong>${h.strokes}타</strong>
    </div>`
  }

  function roll(card, index) {
    const h = card.holes[index]
    const putt = h.putt
    const line = !putt ? '선수에게 맡김' :
      (putt.aim ? side(putt.aim) + ' ' + Math.abs(putt.aim) + '컵' : '정면') + ' · 세기 ' + length(putt.power)
    return `${TourPlay.greenMap(h.green, putt, T.roll(card, index))}
      <div class="tr-roll">
        <strong>${length(h.green.distance)} 첫 퍼트 · ${h.putts === 1 ? '성공' : length(h.miss) + ' 남김'}</strong>
        <div>${line}</div><small>총 ${h.putts}퍼트 · ${h.strokes}타로 마무리</small>
      </div>`
  }

  let current
  function review() {
    const { cards, index, stage } = current
    const holes = cards.map(card => card.holes[index])
    const course = T.course(cards[0], index, holes[0].setup.route)
    const picture = stage ? roll(cards[stage - 1], index)
      : approach(course, holes) + cards.map(strategy).join('')
    const labels = [course.par === 3 ? '티샷' : '그린 공략', '내 퍼트', '상대 퍼트']
    const { skill, note } = lesson(holes[0], holes[1], current.distanceDecides)
    const tabs = labels.slice(0, 1 + cards.length).map((name, i) =>
      i && !holes[i - 1].putts ? '' :
        `<button data-do="tourReviewStage" data-n="${i}" aria-pressed="${i === stage}">${name}</button>`
    ).join('')
    return `<div class="tr-line">
        <strong data-private>${index + 1}홀 · 파${course.par} · ${course.length}m</strong>
        <button data-do="tourReviewMotion">${icon('reset', 18)}다시 보기</button>
      </div>
      <div class="tr-tabs" role="group" aria-label="샷 선택">${tabs}</div>
      <div class="tr-map amp-private" data-private aria-live="polite">${picture}</div>
      <div class="tr-coach">
        <div data-private><strong>${index + 1}홀 · ${Training.skills[skill].name} 훈련 추천</strong>
          <p>${note}</p>
          ${cards[0].daily ? '<small>훈련 효과는 내 선수로 경기할 때 적용돼요.</small>' : ''}
        </div>
        ${state.phase === 'plan' ? `<button data-do="tourReviewTrain">추천 훈련 보기 ${icon('arrow', 19)}</button>` : ''}
      </div>`
  }

  function selectHole(index) {
    const list = $('tr-holes')
    const buttons = [...list.children]
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
    const active = buttons[index]
    list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2
    const prev = list.previousElementSibling, next = list.nextElementSibling
    prev.disabled = index === 0
    next.disabled = index === buttons.length - 1
    prev.dataset.n = index - 1
    next.dataset.n = index + 1
  }

  function comparison(mine, other) {
    const own = totals(mine)
    const rival = totals(other)
    return `<div class="tr-compare" data-private>
      <div><strong>18홀 타수 비교</strong><b>나</b><b>상대</b></div>
      ${['파4·5 페어웨이 공략', '그린 공략과 탈출', '퍼트'].map((label, i) => `
        <div><span>${label}</span><span>${own[i]}</span><span>${rival[i]}</span></div>`).join('')}
      <small>벌타는 해당 구간에 포함했어요. 파3 티샷은 그린 공략으로 계산해요.</small>
    </div>`
  }

  function open(mine, other = null, competition = false) {
    const { index, gross, distance } = turningPoint(mine, other)
    const drawn = competition && other && !gross
    current = { cards: other ? [mine, other] : [mine], index, stage: 0, distanceDecides: !drawn && !gross && !!distance }
    function control(i, text, label = '') {
      return `<button data-do="tourReviewHole" data-n="${i}"${label ? ` aria-label="${label}"` : ''}>${text}</button>`
    }
    show('라운드 복기', `<section id="tour-review">
      <p class="tr-tip" data-private>${drawn ? '18홀 합계가 같아 무승부예요. 홀마다 두 사람의 공략을 비교해 보세요.' : tip(mine, other)}</p>
      <div class="tr-nav" role="group" aria-label="홀 선택">
        ${control(index - 1, icon('left', 21), '이전 홀')}
        <div class="tr-tabs" id="tr-holes">
          ${mine.holes.map((h, i) => control(i, `${i + 1}홀<small data-private>${h.strokes}${other ? ' : ' + other.holes[i].strokes : '타'}</small>`)).join('')}
        </div>
        ${control(index + 1, icon('chevron', 21), '다음 홀')}
      </div>
      <div id="tr-hole">${review()}</div>
      ${other ? comparison(mine, other) : ''}
      <button data-do="tourBoard" class="tr-back">결과로 돌아가기</button>
    </section>`)
    selectHole(index)
    usage.record('tour_review_viewed')
  }

  function change(index, stage) {
    current.index = index
    current.stage = stage
    const focus = document.activeElement?.dataset.do
    $('tr-hole').innerHTML = review()
    selectHole(index)
    if (focus === 'tourReviewStage' || focus === 'tourReviewMotion')
      $('tr-hole').querySelector(`[data-do="${focus}"]${focus === 'tourReviewStage' ? '[data-n="' + stage + '"]' : ''}`)
        ?.focus({ preventScroll: true })
  }

  function dna(cards) {
    const { count, shots, awards, title, best, routes, forward } = profile(cards)
    const top = Math.max(...shots.map(s => s.count))
    const favourite = shots.filter(s => s.count === top)
    const style = !count ? '첫 18홀을 마쳐 보세요.' : favourite.length > 1
      ? '여러 구질을 고루 쓰는 편이에요.'
      : `그린 공략 ${T.length * count}번 중 ${top}번은 ${shape(favourite[0].i)}였어요.`
    show('내 골프 DNA', `<section id="tour-dna">
      <div class="amp-private" data-private>
        <div class="tr-crest">${icon('medal', 34)}
          <div><h3>${title || '나만의 칭호에 도전'}</h3><p>${style}</p></div>
        </div>
        ${routes ? `<p class="tr-fine">파4·5 공략 ${routes}번 중 ${forward}번은 드라이버, 긴 레이업 또는 투온을 택했어요.</p>` : ''}
        <h4>구질별 그린 공략 성공</h4>
        ${shots.map(s => `<div class="tr-rate">
          <b>${shape(s.i)}</b>
          <span aria-hidden="true"><i style="width:${s.rate * 100}%"></i></span>
          <strong>${s.count ? s.hits + ' / ' + s.count + '회' : '기록 전'}</strong>
        </div>`).join('')}
        <p class="tr-advice">${best === null ? '같은 구질로 3번 이상 공략하고 한 번이라도 그린에 올리면 주특기를 추천해요.' :
          `<strong>다음 주특기 추천 · ${shape(best)}</strong><br>3번 이상 쓴 구질 중 그린 적중률이 가장 높아요.`}</p>
        <h4>나의 칭호 · ${awards.filter(a => a.earned).length}/${awards.length}</h4>
        ${awards.map(a => `<div class="tr-award">
          <span><b>${a.name}</b><small>${a.rule}</small></span>
          ${a.earned ? `<strong>${icon('check', 18)}달성</strong>` : `<span>${a.value} / ${a.goal}</span>`}
        </div>`).join('')}
        <p class="tr-fine">최근에 완주한 18홀 대결 최대 20경기로 계산해요. 현재 ${count}경기 기준이며 기록이 바뀌면 칭호도 달라져요.</p>
      </div>
      <button data-do="tourHub" class="tr-back">대결 목록으로</button>
    </section>`)
    usage.record('tour_dna_viewed')
  }

  const actions = {
    tourReviewHole: index => change(index, 0),
    tourReviewStage: stage => change(current.index, stage),
    tourReviewMotion: () => {
      change(current.index, current.stage)
      usage.record('tour_trajectory_replayed')
    },
    tourReviewTrain: () => {
      const { cards, index, distanceDecides } = current
      const { skill } = lesson(cards[0].holes[index], cards[1]?.holes[index], distanceDecides)
      TrainingView.actions.training(skill)
      if ($('training')) usage.record('tour_training_opened')
    },
  }

  return {
    open, dna, tip, actions, tag: cards => profile(cards).title, suggest: cards => profile(cards).best,
    model: { profile, turningPoint, lesson, path, totals },
  }
})()

if (typeof module !== 'undefined') module.exports = TourReview
