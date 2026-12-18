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
    const { index, course, round } = active
    const ghost = TourView.ghost()
    const rest = index === 8 && active.phase === 'result'
    // An in-progress approach doesn't count towards the running total.
    const completed = round.holes.filter(h => h.strokes)
    const total = completed.reduce((sum, h) => sum + h.strokes - h.par, 0)
    const tally = completed.length && active.phase !== 'result'
      ? `<small class="tp-tally" data-private><span>누적 </span>${score(total)}</small>` : ''
    const track = Array.from({ length: T.length }, (_, i) =>
      `<i class="${i < completed.length ? 'played' : i === index ? 'playing' : ''}"></i>`).join('')
    show(`<span class="tp-hole">${index + 1}<span>/${T.length}홀</span></span> ${title}${tally}`,
      `<section id="tour-play" class="tp-${active.phase}"${TourView.friendly() ? ' data-friendly' : ''}>
        <div class="tp-track" aria-hidden="true" data-private>${track}</div>
        ${ghost ? Ghost.pace(ghost, round, active.phase === 'result') : ''}
        ${active.phase === 'read' ? '' : headline(course)}${body}
        <button class="tp-hub" data-do="tourHub">${rest ? '저장하고 쉬기' : ghost ? '기록 대결로' : '대결 목록으로'}</button></section>`)
    // A new putt button may land under the preceding strike or read button.
    // Ignore the second tap of a double-tap without blocking keyboard access.
    if (active.phase === 'arrival' || active.phase === 'read') {
      const panel = $('tour-play')
      panel.classList.add('tp-settling')
      setTimeout(() => panel.classList.remove('tp-settling'), 300)
    }
  }

  function predictions() {
    const { round, index, course, setup } = active
    const plan = T.plan(round, index, setup)
    const f = T.forecast(round, index, setup)
    const coverage = 1 - ((1 - plan.tail) * Math.exp(-2) + plan.tail * Math.exp(-0.5))
    return `<div class="tp-target">
      <div class="tp-map">${FieldDuel.model.map(course, plan)}
        <b>${icon('pinFlag', 16)}핀까지 ${course.distance}m</b></div>
      <div class="tp-numbers" aria-live="polite" aria-atomic="true">
        <span>그린<b>${rate(f.green)}</b></span><span>벙커<b>${rate(f.sand)}</b></span>
        <span>물<b>${rate(f.water)}</b></span><span>홀 예상<b>${f.strokes.toFixed(2)}타</b></span>
      </div></div>
      <div class="tp-caption">점선 안 약 ${rate(coverage)} · 캐리 ${Math.round(plan.distance - plan.roll)}m · 런 ${Math.round(plan.roll)}m</div>`
  }

  const direction = aim => aim ? side(aim) + ' ' + Math.abs(aim) + 'm' : '핀 정면'
  function distance(n) {
    const plan = T.plan(active.round, active.index, { ...active.setup, club: n })
    return (plan.swing < 100 ? plan.swing + '% ' : '') + Math.round(plan.distance) + 'm'
  }
  function approachNote() {
    const { round, index, setup } = active
    const style = T.styleBonus(round, index, setup.route)
    const { swing } = T.plan(round, index, setup)
    const note = swing < 100 ? `<div>${swing}% 부분 스윙 · 거리 오차가 조금 늘어요.</div>` : ''
    return note + (style ? `<div><b>${style.name}</b> ${style.birdie ? '컨트롤 +' + style.birdie : '멘탈 +' + style.bogey}</div>` : '')
  }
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
      <div class="tp-options" id="tp-clubs" data-amp-block role="group" aria-label="그린을 노릴 클럽과 예상 비거리">${clubs()}</div>
      <div class="tp-options" data-amp-block role="group" aria-label="구질 선택">
        ${T.specialties.map((s, i) => `<button data-do="tourShape" data-n="${i}" aria-pressed="${i === setup.shape}">
          ${i === round.specialty ? '<span class="tp-star" aria-hidden="true" data-private>★</span><span class="tp-sr" data-private>주특기</span>' : ''}${s.name}</button>`).join('')}
      </div>
      <div class="tp-step" data-amp-block role="group" aria-label="조준">
        <button data-do="tourAim" data-n="-2" aria-label="왼쪽으로 2m">${icon('left', 22)}</button>
        <span aria-live="polite" data-private><small>지도를 밀어 조준 · 2m씩</small><b id="tp-aim">${direction(setup.aim)}</b></span>
        <button data-do="tourAim" data-n="2" aria-label="오른쪽으로 2m">${icon('chevron', 22)}</button>
      </div>
      <button class="primary" data-do="tourStrike">${course.par === 3 ? '티샷 치기' : '이 공략으로 그린까지'}</button>
      <div class="tp-note">
        ${course.par === 3 ? '' : `<div id="tp-route">${routes[setup.route].description}</div>`}
        <div id="tp-approach-note" data-private>${approachNote()}</div>
        <div data-private><b>★ 주특기</b> ${skill.description}</div>
        <div><b>${season.name}</b> ${season.description}</div>
      </div>`)
    // The map redraws inside this stable target. Changing the course view
    // while aiming must not detach the element holding pointer capture.
    active.reportAim = Field.reporter(() => setup.aim, 'aim', true)
    Field.slide($('tp-forecast'), {
      report: active.reportAim,
      get: () => setup.aim,
      set: n => adjust('aim', n, true),
      active: () => active.setup === setup && active.phase === 'tee',
      step: 2, pixels: () => 16, min: -18, max: 18, control: 'aim', tour: true,
    })
  }

  // Keep focus and scroll position when the player compares clubs.
  function adjust(key, value, sliding = false) {
    if (active.phase !== 'tee' || (!sliding && Field.busy())) return
    const { setup, round, index } = active
    const previous = setup[key]
    if (previous === value) return
    setup[key] = value
    if (!sliding && key === 'aim') active.reportAim(previous, 'button')
    if (key === 'club' || key === 'shape') Field.adjust(key, 'button', true)
    if (key === 'route') {
      active.course = T.course(round, index, value)
      setup.club = T.bag(round, index, value)[1]
      $('tp-clubs').innerHTML = clubs()
      $('tp-route').textContent = active.routes[value].description
      $('tp-approach-note').innerHTML = approachNote()
      for (const button of $('tour-play').querySelectorAll('[data-do=tourRoute]'))
        button.setAttribute('aria-pressed', String(value === Number(button.dataset.n)))
    }
    $('tp-forecast').innerHTML = predictions()
    $('tp-aim').textContent = direction(setup.aim)
    if (key === 'aim') {
      for (const button of $('tour-play').querySelectorAll('[data-do=tourAim]'))
        button.disabled = Math.abs(setup.aim + Number(button.dataset.n)) > 18
      return
    }
    for (const button of $('tour-play').querySelectorAll('[data-do=tourClub]')) {
      const n = Number(button.dataset.n)
      button.setAttribute('aria-pressed', String(setup.club === n))
      button.querySelector('small').textContent = distance(n)
    }
    for (const button of $('tour-play').querySelectorAll('[data-do=tourShape]'))
      button.setAttribute('aria-pressed', String(setup.shape === Number(button.dataset.n)))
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
    const contours = Array.from({ length: 13 }, (_, i) => {
      const offset = (i - 1) * 19
      return `<path d="M-10 ${offset - drift * 20}q180 ${grade * 50} 360 ${drift * 40}"/>`
    }).join('')
    const slope = drift || grade ? `<g fill="none" stroke="#f8ffe4" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      ${[42, 298].map(left => `<g transform="translate(${left} 96) rotate(${Math.atan2(grade * 2, drift) * 180 / Math.PI})">
        <circle r="17" fill="#173b2f" fill-opacity=".52" stroke-opacity=".42" stroke-width="1"/>
        <path class="tp-flow" d="M-8 0H8M2 -6L8 0L2 6"/></g>`).join('')}
    </g>` : ''
    return `<svg class="tp-green" viewBox="0 0 340 192" role="img"
      aria-label="${stroke ? '첫 퍼트의 경로' : '조준선과 공이 흐르는 방향'} · ${readText(green)}">
      <defs>
        <radialGradient id="tp-grass" cx=".38" cy=".27" r=".87">
          <stop stop-color="#9fbe67"/><stop offset=".6" stop-color="#5e924d"/><stop offset="1" stop-color="#275940"/>
        </radialGradient>
        <radialGradient id="tp-cover" cx=".32" cy=".27" r=".72">
          <stop stop-color="white"/><stop offset=".54" stop-color="#fffef6"/><stop offset="1" stop-color="#b7c4ba"/>
        </radialGradient>
        <pattern id="tp-mow" width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
          <rect width="32" height="64" fill="#e4fbb2" opacity=".064"/>
          <rect width="64" height="32" fill="#dbedb1" opacity=".058"/>
        </pattern>
        <pattern id="tp-grain" width="17" height="21" patternUnits="userSpaceOnUse">
          <path d="M0 4l1-1M5 2l1-2M9 8l1-1m-3 0l1 2m5-7l1 1M16 8l-1-2M5 13l-2 1M7 15l1 1M12 13l1-2M15 14l1 2M10 19l2-2M1 18l1 1" stroke="#ffffbb" opacity=".16"/>
          <path d="M1 8l1-2M10 4l2-1M7 5l-1-2M13 9l2-1M7 11l1-2M4 15l1-1M12 17l2-2M7 20l-2-1M16 18l-1 2" stroke="#183c27" opacity=".18"/>
        </pattern>
        <linearGradient id="tp-cup" x2="0" y2="1">
          <stop stop-color="#071713"/><stop offset=".68" stop-color="#1c3829"/><stop offset=".7" stop-color="#adba9d"/><stop offset="1" stop-color="#f7f6d8"/>
        </linearGradient>
      </defs>
      <rect width="340" height="192" fill="url(#tp-grass)"/>
      <rect width="340" height="192" fill="url(#tp-mow)"/>
      <rect width="340" height="192" fill="url(#tp-grain)"/>
      <g fill="none" stroke="#f1f7c7" stroke-width="1" opacity=".31">${contours}</g>
      ${slope}
      <circle cx="170" cy="${pin}" r="${cup / 2 + 2}" fill="#163821" fill-opacity=".42" stroke="#def3a3" stroke-opacity=".6"/>
      <circle cx="170" cy="${pin}" r="${cup / 2}" fill="url(#tp-cup)" stroke="#254d29" stroke-width="1.2"/>
      ${stroke ? `<polyline points="${steps.map(p => x(p.x).toFixed(2) + ',' + y(p.z).toFixed(2)).join(' ')}"
          fill="none" stroke="#fffcd6" stroke-opacity=".64" stroke-width="1.5" stroke-linecap="round"
          stroke-dasharray="${lengths.at(-1)}">
          ${animate('stroke-dashoffset', (_, i) => lengths.at(-1) - lengths[i])}
        </polyline>`
        : `<path d="M170 170L${target} ${pin}" stroke="white" stroke-width="1.7" stroke-dasharray="4 6"/>
          <circle cx="${target}" cy="${pin}" r="7" fill="none" stroke="#ffe4a0" stroke-width="1.4"/>
          <circle cx="${target}" cy="${pin}" r="3" stroke="#302916" fill="#ffe4a0" stroke-width="1.1"/>`}
      ${ball(2, 2.4, '#0829168a') + ball(0, 0, 'url(#tp-cover)')}
    </svg>`
  }

  const aimLine = n => n ? side(n) + ' ' + (Math.abs(n) === 0.5 ? '반' : Math.abs(n)) + ' 컵' : '홀 중앙'
  function read() {
    if (active.phase !== 'arrival' || !active.hole.green.distance) return
    active.phase = 'read'
    const { green, before } = active.hole
    const choice = { aim: 0, power: green.distance }
    active.choice = choice
    active.reportAim = Field.reporter(() => choice.aim, 'aim', true)
    active.reportPower = Field.reporter(() => choice.power, 'power', true)
    const { lo, hi } = PuttModel.ruler(green.distance)
    panel('그린 읽기', `<div class="tp-target" data-private>
        <div id="tp-read">${greenMap(green, active.choice)}</div>
        <div class="tp-readout"><strong>${name(before + 1)} 퍼트 · ${metres(green.distance)}</strong>
          <span>${readText(green)}</span></div>
      </div>
      <div class="tp-caption">점선은 출발 방향${green.drift || green.grade ? ' · 화살표는 경사' : ''}</div>
      <div class="tp-step" data-amp-block role="group" aria-label="퍼트 방향">
        <button data-do="tourLine" data-n="-0.5" aria-label="왼쪽으로 반 컵">${icon('left', 22)}</button>
        <span data-private aria-live="polite"><small>그린을 밀어 조준 · 반 컵씩</small><b id="tp-line">홀 중앙</b></span>
        <button data-do="tourLine" data-n="0.5" aria-label="오른쪽으로 반 컵">${icon('chevron', 22)}</button>
      </div>
      <div class="tp-step" data-amp-block role="group" aria-label="평지 기준 퍼트 세기">
        <button data-do="tourPace" data-n="-0.1" aria-label="10cm 짧게">${icon('minus', 20)}</button>
        <div id="tp-ruler" data-private role="slider" tabindex="0" aria-label="평지 기준 거리" aria-valuemin="${lo}" aria-valuemax="${hi}">
          평지 기준 <b id="tp-power">${metres(green.distance)}</b>
          <i aria-hidden="true" style="--ticks:${Math.round((hi - lo) * 10)}"></i>
        </div>
        <button data-do="tourPace" data-n="0.1" aria-label="10cm 길게">${icon('plus', 20)}</button>
        <output class="tp-sr" data-private aria-live="polite"></output>
      </div>
      <button class="primary" data-do="tourPutt" data-n="1">이대로 퍼트하기</button>${delegate}`)
    const ruler = $('tp-ruler')
    const ready = () => active.choice === choice && active.phase === 'read'
    Field.slide($('tp-read'), {
      report: active.reportAim,
      get: () => choice.aim,
      set: n => readAdjust('aim', n, 'drag'),
      active: ready, control: 'aim', tour: true,
      min: -2, max: 2, step: 0.5, pixels: () => 24,
    })
    Field.slide(ruler, {
      report: active.reportPower,
      get: () => choice.power,
      set: n => readAdjust('power', n, 'drag'),
      active: ready, control: 'power', method: 'slider', tour: true,
      min: lo, max: hi, step: 0.1,
      pixels: () => ruler.querySelector('i').clientWidth / Math.round((hi - lo) * 10),
    })
    ruler.onkeydown = e => {
      const power = { ArrowLeft: choice.power - .1, ArrowRight: choice.power + .1,
        ArrowDown: choice.power - .1, ArrowUp: choice.power + .1, Home: lo, End: hi }
      if (!Object.hasOwn(power, e.key) || !ready()) return
      e.preventDefault()
      readAdjust('power', power[e.key], 'keyboard')
    }
    readAdjust('power', choice.power, 'init')
    usage.record('tour_read_opened')
  }

  function readAdjust(key, value, method = 'button') {
    if (active.phase !== 'read' || (method !== 'drag' && Field.busy())) return
    const { choice, hole: { green } } = active
    const { lo, hi } = key === 'aim' ? { lo: -2, hi: 2 } : PuttModel.ruler(green.distance)
    const next = Field.clamp(Math.round(value * 100) / 100, lo, hi)
    const previous = choice[key]
    if (method !== 'init' && next === previous) return
    choice[key] = next
    if (method === 'button' || method === 'keyboard') {
      const report = key === 'aim' ? active.reportAim : active.reportPower
      report(previous, method)
    }
    if (key === 'aim') {
      $('tp-line').textContent = aimLine(choice.aim)
      $('tp-read').innerHTML = greenMap(green, choice)
    } else {
      const ruler = $('tp-ruler')
      $('tp-power').textContent = metres(next)
      ruler.setAttribute('aria-valuenow', next)
      ruler.setAttribute('aria-valuetext', metres(next))
      ruler.style.setProperty('--pos', (next - lo) * 100 / (hi - lo) + '%')
      // A button tap leaves focus outside the slider. Announce its new value once.
      ruler.parentNode.querySelector('output').textContent = method === 'button' ? metres(next) : ''
    }
    const buttons = key === 'aim' ? '[data-do=tourLine]' : '[data-do=tourPace]'
    for (const b of $('tour-play').querySelectorAll(buttons))
      b.disabled = Number(b.dataset.n) < 0 ? next <= lo : next >= hi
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
      const mark = !h ? 'pending' : h.strokes < h.par ? 'under' : h.strokes > h.par ? 'over' : 'par'
      return `<div ${i === index ? 'aria-current="step"' : ''}>
        ${i + 1}<span class="tp-sr">홀</span><b class="${mark}">${h ? h.strokes + '<span class="tp-sr">타 · 파' + h.par + '</span>' : '—'}</b></div>`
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
      <button class="primary" data-do="tourNext">${T.done(round) ? (TourView.competing() && !TourView.ghost() ? '18홀 점수 보내기' : '최종 결과 보기') : (index + 2) + '번 홀로'}</button>`)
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
    if (Field.busy() || active.phase !== 'tee' || active.round !== TourView.current()) return
    if (!TourView.hit(active.setup)) return
    const route = active.course.par === 3 ? 'none' : active.setup.route ? 'attack' : 'safe'
    usage.record('tour_shot_played', { ...progress(), par: active.course.par, shot_route: route })
    render(TourView.current())
    const { result, green } = active.hole
    Field.impact()
    FieldDuel.shotSound(result, result.lie === 'green' && !green.distance)
  }

  function finish(direct) {
    if (Field.busy() || active.round !== TourView.current() || !['arrival', 'read'].includes(active.phase)) return
    if (direct && active.phase !== 'read') return
    if (!TourView.putt(direct ? active.choice : null)) return
    if (active.hole.green.distance) {
      const mode = direct ? 'direct' : 'auto'
      usage.record('tour_putt_played', { ...progress(), putt_mode: mode })
    }
    usage.record('tour_hole_completed', progress())
    if (T.done(TourView.current())) TourView.completed()
    render(TourView.current())
    // Only the first putt is animated. A tap-in counted in the summary has no drop.
    const { putts, result, strokes, par } = active.hole
    const drop = strokes < par ? 'birdie-drop' : 'cup'
    if (!putts) {
      if (result.lie !== 'green') playCue(drop) // Holed the automatic recovery.
      else if (strokes < par) playCue('birdie') // The ball already dropped at arrival.
      return
    }
    if (direct) Field.impact()
    if (reducedMotion.matches && putts === 1) return playCue(drop)
    playCue('putt')
    if (putts === 1) Field.cueAtEnd(popup.querySelector('.tp-green animate[attributeName="r"]'), drop)
  }

  const actions = {
    tourRoute: n => adjust('route', n),
    tourClub: n => adjust('club', n),
    tourShape: n => adjust('shape', n),
    tourAim: n => adjust('aim', active.setup.aim + n),
    tourStrike: strike,
    tourRead: read,
    tourLine: n => readAdjust('aim', active.choice.aim + n),
    tourPace: n => readAdjust('power', active.choice.power + n),
    tourPutt: finish,
    tourNext: () => {
      if (active.phase === 'result' && active.round === TourView.current()) TourView.advance()
    },
  }
  return { render, actions, greenMap }
})()
