'use strict'

// The lobby owns the persisted round. Only the controls for the next stroke
// are transient. Returning to a hole never rolls the approach or putt again.
const TourPlay = (() => {
  const T = TourMatch
  const metres = n => (Math.round(n * 100) % 10 ? n.toFixed(2) : n.toFixed(1)) + 'm'
  const rate = n => Math.round(n * 100) + '%'
  const club = n => n === 10 ? 'PW' : n + '번'
  const lie = { green: '그린', rough: '러프', sand: '벙커', water: '물' }
  const side = n => n < 0 ? '왼쪽' : '오른쪽'
  const name = n => n === 1 ? '홀인원' :
    ['알바트로스', '이글', '버디', '파', '보기', '더블 보기', '트리플 보기', '쿼드러플 보기', '퀸튜플 보기'][n - active.course.par + 3]
  const progress = () => ({ half: active.index < 9 ? 'front' : 'back', hole_index: active.index + 1 })
  const delegate = '<button class="secondary" data-do="tourPutt" data-n="0">선수에게 맡기기</button>'
  let active

  function headline(course) {
    const cross = course.cross < 0 ? '←' : '→'
    const tail = course.tail ? (course.tail < 0 ? '맞바람 ' : '뒷바람 ') + Math.abs(course.tail) + 'm/s' : ''
    return `<div class="tp-head">
      <strong>${course.name} · 파${course.par} · ${course.length}m</strong>
      <span><span aria-hidden="true">${cross}</span> <span class="tp-sr">${side(course.cross)} 바람</span> ${Math.abs(course.cross)}m/s ${tail}</span>
    </div>`
  }

  function panel(title, body) {
    const { index, course } = active
    const rest = index === 8 && active.phase === 'result'
    show(`${index + 1}/${T.length}홀 · ${title}`,
      `<section id="tour-play">${headline(course)}${body}
        <button class="tp-hub" data-do="tourHub">${rest ? '저장하고 쉬기' : '대결 목록으로'}</button></section>`)
  }

  function predictions() {
    const { round, index, course, setup } = active
    const plan = T.plan(round, index, setup)
    const f = T.forecast(round, index, setup)
    const coverage = 1 - ((1 - plan.tail) * Math.exp(-2) + plan.tail * Math.exp(-0.5))
    return `<div class="tp-target">
      <div class="tp-map">${FieldDuel.model.map(course, plan)}
        <b>그린 공략 · ${course.distance}m</b></div>
      <div class="tp-numbers" aria-live="polite" aria-atomic="true">
        <span>그린<b>${rate(f.green)}</b></span><span>벙커<b>${rate(f.sand)}</b></span>
        <span>물<b>${rate(f.water)}</b></span><span>홀 예상<b>${f.strokes.toFixed(2)}타</b></span>
      </div></div>
      <div class="tp-caption">점선 안 약 ${rate(coverage)} · 캐리 ${Math.round(plan.distance - plan.roll)}m · 런 ${Math.round(plan.roll)}m</div>`
  }

  const direction = aim => aim ? side(aim) + ' ' + Math.abs(aim) + 'm' : '핀 정면'
  const distance = n => Math.round(T.plan(active.round, active.index, { ...active.setup, club: n }).distance) + 'm'
  function clubs() {
    const { round, index, setup } = active
    return T.bag(round, index, setup.route).map(n => `<button data-do="tourClub" data-n="${n}" aria-pressed="${n === setup.club}">
      ${club(n)}<small data-private>${distance(n)}</small></button>`).join('')
  }

  function address() {
    const { round, course, routes, setup } = active
    const season = T.season(round.day)
    const skill = T.specialties[round.specialty]
    const routeOptions = course.par === 3 ? '' : `<div class="tp-options tp-routes" role="group" aria-label="티샷부터 그린 앞까지의 공략">
      ${routes.map((r, n) => `<button data-do="tourRoute" data-n="${n}" aria-pressed="${n === setup.route}">
        ${r.name}<small data-private>${course.length - r.distance}m · 위험 ${rate(r.risk)}</small></button>`).join('')}</div>`
    panel(course.par === 3 ? '티샷 공략' : '코스 공략', `${routeOptions}
      <div id="tp-forecast" data-private>${predictions()}</div>
      <div class="tp-options" id="tp-clubs" role="group" aria-label="그린을 노릴 클럽과 예상 비거리">${clubs()}</div>
      <div class="tp-options" role="group" aria-label="구질 선택">
        ${T.specialties.map((s, i) => `<button data-do="tourShape" data-n="${i}" aria-pressed="${i === setup.shape}">
          ${i === round.specialty ? '<span class="tp-star" aria-hidden="true" data-private>★</span><span class="tp-sr" data-private>주특기</span>' : ''}${s.name}</button>`).join('')}
      </div>
      <div class="tp-step" role="group" aria-label="조준">
        <button data-do="tourAim" data-n="-2" aria-label="왼쪽으로 2m">←</button>
        <span aria-live="polite" data-private>조준 · <b id="tp-aim">${direction(setup.aim)}</b></span>
        <button data-do="tourAim" data-n="2" aria-label="오른쪽으로 2m">→</button>
      </div>
      <button class="primary" data-do="tourStrike">${course.par === 3 ? '티샷 치기' : '이 공략으로 그린까지'}</button>
      <div class="tp-note">
        ${course.par === 3 ? '' : `<div id="tp-route" data-private>${routes[setup.route].description}</div>`}
        <div data-private><b>★ 주특기</b> ${skill.description}</div>
        <div><b>${season.name}</b> ${season.description}</div>
      </div>`)
  }

  // Keep focus and scroll position when the player compares clubs.
  function adjust(key, value) {
    if (active.phase !== 'tee') return
    const { setup, round, index } = active
    if (setup[key] === value) return
    setup[key] = value
    if (key === 'route') {
      active.course = T.course(round, index, value)
      setup.club = T.bag(round, index, value)[1]
      $('tp-clubs').innerHTML = clubs()
      $('tp-route').textContent = active.routes[value].description
      for (const button of $('tour-play').querySelectorAll('[data-do=tourRoute]'))
        button.setAttribute('aria-pressed', String(value === Number(button.dataset.n)))
    }
    $('tp-forecast').innerHTML = predictions()
    $('tp-aim').textContent = direction(setup.aim)
    for (const button of $('tour-play').querySelectorAll('[data-do=tourClub]')) {
      const n = Number(button.dataset.n)
      button.setAttribute('aria-pressed', String(setup.club === n))
      button.querySelector('small').textContent = distance(n)
    }
    for (const button of $('tour-play').querySelectorAll('[data-do=tourShape]'))
      button.setAttribute('aria-pressed', String(setup.shape === Number(button.dataset.n)))
    for (const button of $('tour-play').querySelectorAll('[data-do=tourAim]'))
      button.disabled = Math.abs(setup.aim + Number(button.dataset.n)) > 18
  }

  function flight(path, roll) {
    if (reducedMotion.matches) return ''
    return `<circle fill="#fff" stroke="#153f34" stroke-width=".3" r="0">
      <animate attributeName="r" values="2;1;1.3;1;0" keyTimes="0;.6;.68;.94;1" dur="1s"/>
      <animateMotion path="${path}" dur=".6s" fill="freeze"/>
      <animateMotion path="${roll}" begin=".6s" dur=".4s" fill="freeze"
        keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0 0 .58 1"/>
    </circle>`
  }

  function approach() {
    const { course, round, index, hole } = active
    const { result, setup, lead } = hole
    const outcome = { fairway: '페어웨이', rough: '러프 탈출 +1타', water: '물 · 벌타 포함 +2타' }
    const route = !lead.shots.length ? '' :
      `<div class="tp-lead">${active.routes[setup.route].name} · ${lead.shots.join('m + ')}m · ${outcome[lead.lie]}</div>`
    return `${route}<div class="tp-target">${FieldDuel.model.map(course, T.plan(round, index, setup), result, { flight })}
      <div class="tp-numbers">
        <span>낙구<b>${lie[result.lie]}</b></span><span>캐리<b>${Math.round(result.carry)}m</b></span>
        <span>런<b>${result.run.toFixed(1)}m</b></span><span>핀까지<b>${result.miss.toFixed(1)}m</b></span>
      </div></div>`
  }

  function readText(green) {
    const { drift, grade } = green
    const line = drift ? side(drift) + '으로 휘어요' : '곧은 라인'
    const slope = !grade ? '평지' : grade < 0 ? '내리막' : '오르막'
    return `${slope} · ${line}`
  }

  function arrival() {
    const { green, result, before } = active.hole
    if (!green.distance) {
      panel('홀아웃', `<div data-private>${approach()}</div>
        <button class="primary" data-do="tourPutt" data-n="0">홀아웃 기록하기</button>`)
      return
    }
    const recovery = result.lie === 'water' ? '물에 빠져 1벌타를 받고 그린에 올렸어요.'
      : result.lie !== 'green' ? lie[result.lie] + '에서 그린에 올렸어요.' : before + '타 만에 그린에 올렸어요.'
    panel('그린 공략', `<div data-private>${approach()}</div>
      <div class="tp-feedback" data-private>
        <div>${recovery}</div>
        <strong>${name(before + 1)} 퍼트 · ${metres(green.distance)}</strong>
        <div>${readText(green)}</div>
      </div>
      <button class="primary" data-do="tourRead">직접 퍼트하기</button>${delegate}
      <div class="tp-caption">첫 퍼트가 빗나가면 선수가 마무리해요.</div>`)
  }

  // Sample the actual roll in time, including the lip and drop. The green is
  // a line-reading diagram with a compressed depth axis. The ball and cup
  // share a scale, even for a very short tap-in or a long downhill putt.
  function greenMap(green, choice, stroke = null) {
    const { distance, drift, grade } = green
    const cup = 19
    const radius = cup * PuttModel.ball / PuttModel.cup / 2
    const steps = stroke ? Array.from({ length: 49 }, (_, i) => stroke.point(i / 48)) : []
    const width = Math.max(PuttModel.cup * 8, ...steps.map(p => Math.abs(p.x)))
    const length = Math.max(distance + 0.15, distance * 1.15, ...steps.map(p => p.z))
    const x = v => 170 + v * 152 / width
    const y = v => 170 - v * 148 / length
    const pin = y(distance)
    const target = 170 + (choice?.aim || 0) * cup
    const values = fn => steps.map((p, i) => fn(p, i).toFixed(2)).join(';')
    const end = steps.at(-1) || { x: 0, z: 0, drop: 0 }
    const motion = stroke && !reducedMotion.matches
    const duration = Math.min(2.8, stroke?.duration || 0)
    const animate = (attr, fn) => motion ? `<animate attributeName="${attr}" dur="${duration}s" values="${values(fn)}" fill="freeze"/>` : ''
    // Reveal only the ground covered by the rolling ball, including a lip-out.
    const lengths = [0]
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1], b = steps[i]
      lengths.push(lengths[i - 1] + Math.hypot(x(b.x) - x(a.x), y(b.z) - y(a.z)))
    }
    const ball = (dx, dy, fill) => `<circle cx="${x(end.x) + dx}" cy="${y(end.z) + dy}"
      r="${radius * (1 - end.drop)}" fill="${fill}">
      ${animate('cx', p => x(p.x) + dx)}${animate('cy', p => y(p.z) + dy)}
      ${animate('r', p => radius * (1 - p.drop))}
    </circle>`
    const contours = Array.from({ length: 10 }, (_, i) => {
      const offset = (i - 1) * 24
      return `<path d="M-10 ${offset - drift * 20}q180 ${grade * 50} 360 ${drift * 40}"/>`
    }).join('')
    const slope = drift || grade ? `<g fill="none" stroke="#f8ffe4" stroke-width="1.55" opacity=".73" stroke-linecap="round">
      ${[43, 297].map(left => `<g transform="translate(${left} 96) rotate(${Math.atan2(grade * 2, drift) * 180 / Math.PI})">
        <path d="M-16 -5l5 5 -5 5m10 -10l5 5 -5 5m10 -10l5 5 -5 5"/></g>`).join('')}
    </g>` : ''
    return `<svg class="tp-green" viewBox="0 0 340 192" role="img"
      aria-label="${stroke ? '첫 퍼트의 경로' : '조준선과 공이 흐르는 방향'} · ${readText(green)}">
      <defs>
        <radialGradient id="tp-grass" cx=".38" cy=".27" r=".87">
          <stop stop-color="#90ba69"/><stop offset=".6" stop-color="#578b54"/><stop offset="1" stop-color="#265842"/>
        </radialGradient>
        <radialGradient id="tp-cover" cx=".32" cy=".27" r=".72">
          <stop stop-color="white"/><stop offset=".54" stop-color="#fffef6"/><stop offset="1" stop-color="#b7c4ba"/>
        </radialGradient>
        <pattern id="tp-mow" width="46" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <rect width="23" height="12" fill="#ddfabb" opacity=".075"/>
        </pattern>
      </defs>
      <rect width="340" height="192" fill="url(#tp-grass)"/>
      <rect width="340" height="192" fill="url(#tp-mow)"/>
      <g fill="none" stroke="#e6ffc7" stroke-width="1" opacity=".34">${contours}</g>
      ${slope}
      <circle cx="170" cy="${pin}" r="${cup / 2}" fill="#0c241b" stroke="#e6f1cd" stroke-width="1.3"/>
      <path d="M161.5 ${pin}a8.5 8.5 0 0 0 17 0" fill="none" stroke="#9cb9ab" stroke-width="1.6"/>
      ${stroke ? `<polyline points="${steps.map(p => x(p.x).toFixed(2) + ',' + y(p.z).toFixed(2)).join(' ')}"
          fill="none" stroke="#fffcd6" stroke-opacity=".64" stroke-width="1.5" stroke-linecap="round"
          stroke-dasharray="${lengths.at(-1)}">
          ${animate('stroke-dashoffset', (_, i) => lengths.at(-1) - lengths[i])}
        </polyline>`
        : `<path d="M170 170L${target} ${pin}" stroke="white" stroke-width="1.7" stroke-dasharray="4 6"/>
          <circle cx="${target}" cy="${pin}" r="4.8" stroke="#fff7c1" fill="#264c33" stroke-width="1.8"/>`}
      ${ball(2, 2.4, '#0829168a') + ball(0, 0, 'url(#tp-cover)')}
    </svg>`
  }

  const aimLine = n => n ? side(n) + ' ' + (Math.abs(n) === 0.5 ? '반' : Math.abs(n)) + ' 컵' : '홀 중앙'
  function read() {
    if (active.phase !== 'arrival' || !active.hole.green.distance) return
    active.phase = 'read'
    const { green, before } = active.hole
    active.choice = { aim: 0, power: green.distance }
    panel('그린 읽기', `<div class="tp-target" data-private>
        <div id="tp-read">${greenMap(green, active.choice)}</div>
        <div class="tp-readout"><strong>${name(before + 1)} 퍼트 · ${metres(green.distance)}</strong>
          <span>${readText(green)}</span></div>
      </div>
      <div class="tp-caption">${green.drift || green.grade ? '화살표는 공이 흐르는 방향이에요. ' : ''}점선은 처음 보낼 방향만 보여 줘요.</div>
      <div class="tp-step" role="group" aria-label="퍼트 방향">
        <button data-do="tourLine" data-n="-0.5" aria-label="왼쪽으로 반 컵">←</button>
        <span data-private aria-live="polite">방향 · <b id="tp-line">홀 중앙</b></span>
        <button data-do="tourLine" data-n="0.5" aria-label="오른쪽으로 반 컵">→</button>
      </div>
      <div class="tp-step" role="group" aria-label="평지 기준 퍼트 세기">
        <button data-do="tourPace" data-n="-0.1" aria-label="10cm 짧게">−</button>
        <span data-private aria-live="polite">세기 · <b id="tp-power">${metres(green.distance)}</b></span>
        <button data-do="tourPace" data-n="0.1" aria-label="10cm 길게">+</button>
      </div>
      <button class="primary" data-do="tourPutt" data-n="1">이대로 퍼트하기</button>${delegate}`)
    readAdjust('power', 0)
    usage.record('tour_read_opened')
  }

  function readAdjust(key, step) {
    if (active.phase !== 'read') return
    const { choice, hole: { green } } = active
    const { lo, hi } = key === 'aim' ? { lo: -2, hi: 2 } : PuttModel.ruler(green.distance)
    choice[key] = Math.max(lo, Math.min(hi, Math.round((choice[key] + step) * 100) / 100))
    if (key === 'aim') {
      $('tp-line').textContent = aimLine(choice.aim)
      $('tp-read').innerHTML = greenMap(green, choice)
    } else $('tp-power').textContent = metres(choice.power)
    const buttons = key === 'aim' ? '[data-do=tourLine]' : '[data-do=tourPace]'
    for (const b of $('tour-play').querySelectorAll(buttons))
      b.disabled = Number(b.dataset.n) < 0 ? choice[key] <= lo : choice[key] >= hi
  }

  function feedback(hole, stroke) {
    if (!stroke) return hole.before === 1 ? '티샷이 그대로 들어갔어요!' : '그린 밖에서 한 번에 넣었어요!'
    if (stroke.holed) return `${metres(hole.green.distance)} 퍼트를 한 번에 넣었어요.`
    const reason = stroke.lipOut ? '홀 가장자리를 맞고 나왔어요.'
      : Math.abs(stroke.depth) > Math.abs(stroke.lateral)
        ? (stroke.depth > 0 ? '홀을 지나쳤어요.' : '조금 짧았어요.')
        : side(stroke.lateral) + '으로 빗나갔어요.'
    return `${reason} 남은 ${metres(hole.miss)}는 선수가 ${hole.putts - 1}타에 마무리했어요.`
  }

  function result() {
    const { round, index, hole } = active
    const stroke = T.roll(round, index)
    const gross = T.gross(round)
    const total = gross - round.holes.reduce((sum, h) => sum + h.par, 0)
    const scores = Array.from({ length: 9 }, (_, column) => {
      const i = (index < 9 ? 0 : 9) + column
      const h = round.holes[i]
      return `<div ${i === index ? 'aria-current="step"' : ''}>
        ${i + 1}<span class="tp-sr">홀</span><b>${h ? h.strokes + '<span class="tp-sr">타</span>' : '—'}</b></div>`
    }).join('')
    const stage = index === 8 ? '전반 9홀 완료' : T.done(round) ? '정규 18홀 완료' : index < 9 ? '전반 스코어' : '후반 스코어'
    panel('홀 결과', `<div class="tp-target" data-private>
        ${stroke ? greenMap(hole.green, hole.putt, stroke) : approach()}
        <div class="tp-readout"><strong>${name(hole.strokes)} · ${hole.strokes}타</strong>
          <span>${stroke ? (hole.putt ? '직접 공략' : '선수 공략') + ' · ' + hole.putts + '퍼트' : '퍼트 없이 홀아웃'}</span></div>
      </div>
      <div class="tp-caption" data-private>${feedback(hole, stroke)}</div>
      <div data-private>
        <div class="tp-head"><strong>${stage}</strong><b>누적 ${gross}타 · ${total === 0 ? '이븐' : total > 0 ? '+' + total : total}</b></div>
        <div class="tp-score">${scores}</div>
      </div>
      ${index === 8 ? '<div class="tp-caption">9홀 기록을 저장했어요. 지금 쉬어도 10번 홀부터 이어갈 수 있어요.</div>' : ''}
      <button class="primary" data-do="tourNext">${T.done(round) ? '최종 결과 보기' : (index + 2) + '번 홀로'}</button>`)
  }

  function render(round, next = false) {
    const last = round.holes.at(-1)
    const tee = !last || (next && last.strokes && !T.done(round))
    const index = round.holes.length - (tee ? 0 : 1)
    const phase = tee ? 'tee' : last.strokes ? 'result' : 'arrival'
    const course = T.course(round, index, tee ? 0 : last.setup.route)
    active = { round, index, course, routes: T.routes(round, index), phase, hole: tee ? null : last }
    if (tee) {
      active.setup = { club: T.bag(round, index)[1], shape: round.specialty, aim: 0, route: 0 }
      address()
    } else if (last.strokes) result()
    else arrival()
  }

  function strike() {
    if (active.phase !== 'tee' || active.round !== TourView.current()) return
    if (!TourView.hit(active.setup)) return
    swingSound(0, 'iron')
    const route = active.course.par === 3 ? 'none' : active.setup.route ? 'attack' : 'safe'
    usage.record('tour_shot_played', { ...progress(), par: active.course.par, shot_route: route })
    render(TourView.current())
  }

  function finish(direct) {
    if (active.round !== TourView.current() || !['arrival', 'read'].includes(active.phase)) return
    if (direct && active.phase !== 'read') return
    if (!TourView.putt(direct ? active.choice : null)) return
    if (active.hole.green.distance) {
      const mode = direct ? 'direct' : 'auto'
      usage.record('tour_putt_played', { ...progress(), putt_mode: mode })
      playCue('putt')
    } else playCue('cup')
    usage.record('tour_hole_completed', progress())
    if (T.done(TourView.current())) TourView.completed()
    render(TourView.current())
  }

  const actions = {
    tourRoute: n => adjust('route', n),
    tourClub: n => adjust('club', n),
    tourShape: n => adjust('shape', n),
    tourAim: n => adjust('aim', active.setup.aim + n),
    tourStrike: strike,
    tourRead: read,
    tourLine: n => readAdjust('aim', n),
    tourPace: n => readAdjust('power', n),
    tourPutt: finish,
    tourNext: () => {
      if (active.phase === 'result' && active.round === TourView.current()) TourView.advance()
    },
  }
  return { render, actions, greenMap }
})()
