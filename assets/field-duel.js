'use strict'

// All positions are metres from the pin. Positive x is right, positive y is long.
// One layout supplies the drawing, forecast, first contact and scored lie.
const FieldDuel = (() => {
  const browser = typeof module === 'undefined'
  const game = browser ? Golf : require('../engine.js')
  const training = browser ? Training : require('./training.js')
  const layouts = [
    { name: '남해', distance: 134, green: [-5, 1, 17, 13], water: [34, -12, 27, 26],
      sand: [[-19, -9, 8, 4], [-2, 16, 8, 3]] },
    { name: '솔숲', distance: 146, green: [2, 5, 19, 14], water: [-10, -25, 31, 17],
      sand: [[20, 0, 6, 7], [-16, 10, 7, 4]] },
    { name: '동백', distance: 123, green: [6, -1, 16, 15], water: [-34, 12, 26, 24],
      sand: [[4, -17, 11, 4], [19, 9, 6, 5]] },
  ]
  const shots = [
    { id: 'draw', name: '드로', curve: -5, wind: 1.08, roll: 5, length: 2 },
    { id: 'fade', name: '페이드', curve: 5, wind: 1.36, roll: 2, length: -2 },
    { id: 'stinger', name: '스팅어', curve: 0, wind: 0.62, roll: 11, length: 4 },
  ]
  const lies = { green: '그린', rough: '러프', sand: '벙커', water: '물' }
  const penalty = { green: 0, rough: 30000, sand: 40000, water: 50000 }
  const standard = { power: 55, control: 63, nerve: 57, touch: 55, ranks: [1, 1, 1] }
  const bounded = (n, limit) => Math.min(limit, Math.max(0, n))
  const date = () => game.life.koreaDay(Date.now())
  const label = n => n === 10 ? 'PW' : n + '번'
  const metres = n => n.toFixed(1) + 'm'
  const pct = n => Math.round(n * 100) + '%'

  function profile(s, day) {
    const base = training.bonus(s, 1, true, day)
    const form = i => training.form(s, i, day).power
    return {
      power: s.stats[0] + form(1),
      control: s.stats[1] + base.birdie,
      nerve: s.stats[3] + base.bogey,
      touch: s.stats[2] + form(3),
      ranks: shots.map(shot => game.signature.profile(s, shot.id).level),
    }
  }

  function random(seed) {
    let x = seed >>> 0
    return () => {
      x = (x + 0x9e3779b9) >>> 0
      let v = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
      v = Math.imul(v ^ (v >>> 15), 0x735a2d97)
      return (((v ^ (v >>> 15)) >>> 0) + 0.5) / 4294967296
    }
  }
  function course(id) {
    const key = id >>> 0
    const next = random(key)
    return { ...layouts[key % layouts.length], index: key % layouts.length,
      cross: (next() < 0.5 ? -1 : 1) * (1 + Math.floor(5 * next())),
      tail: Math.round(6 * next()) - 3 }
  }
  const seven = player => 135 + (player.power - 45) * 0.3
  const gap = player => 8 + 0.04 * player.power
  const stock = (p, club) => seven(p) + (7 - club) * gap(p)
  function bag(player, hole) {
    const centre = Math.max(5, Math.min(9, Math.round(7 + (seven(player) - hole.distance) / gap(player))))
    return [centre - 1, centre, centre + 1]
  }

  // Keep the three real clubs on a short approach. A common partial swing
  // puts the 9-iron near the pin, with an 8-iron and PW on either side.
  function shortSwing(player, hole) {
    const stillAir = hole.distance - hole.tail
    if (stillAir > stock(player, 10) + gap(player) / 2) return 100
    return Math.max(70, Math.round(20 * stillAir / stock(player, 9)) * 5)
  }

  function plan(p, hole, setup, swing = 100) {
    const shot = shots[setup.shape]
    const length = stock(p, setup.club) * (swing / 100)
    const rank = p.ranks[setup.shape]
    const drift = hole.cross * shot.wind * length / 135
    const x = setup.aim + shot.curve + drift
    const y = length + shot.length + hole.tail * shot.wind - hole.distance
    // Learned control tightens the angular scatter. Mental training makes
    // the occasional large miss less likely, including at high levels.
    const angle = Math.max(1.35, 5 - 0.026 * p.control - 0.16 * rank)
    const sigmaX = length * Math.tan(angle * Math.PI / 180)
    const stockError = length * Math.max(0.022, 0.07 - 0.00036 * p.control - 0.0018 * rank)
    // Judging the shorter backswing adds an independent carry error. Cap
    // this at 6 m so extra power doesn't make a short green unreachable.
    const sigmaY = swing === 100 ? stockError : Math.hypot(stockError, Math.min(6, (100 - swing) * 0.35))
    const tail = Math.max(0.02, 0.11 - 0.0008 * p.nerve)
    const roll = shot.roll * length / 135
    return { x, y, sigmaX, sigmaY, tail, roll, distance: hole.distance + y, curve: shot.curve + drift }
  }

  function inside([cx, cy, rx, ry], x, y) {
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
  }
  // The flight can clear a hazard. A ball carrying short stops at the
  // first water or sand it touches during its run along the entry line.
  function land(hole, target, dx, dy) {
    const endX = target.x + dx * target.sigmaX
    const endY = target.y + dy * target.sigmaY
    const carry = Math.max(0, hole.distance + endY - target.roll)
    const startY = carry - hole.distance
    const startX = endX - target.roll * (endX + target.curve) / target.distance
    let first = 1, hazard = ''
    function intercept([cx, cy, rx, ry], lie) {
      const x = (startX - cx) / rx, y = (startY - cy) / ry
      const u = (endX - startX) / rx, v = (endY - startY) / ry
      const a = u * u + v * v, b = x * u + y * v, c = x * x + y * y - 1
      const d = b * b - a * c
      if (c > 0 && (d < 0 || b >= 0)) return
      const t = c <= 0 ? 0 : (-b - Math.sqrt(d)) / a
      if (t <= first) {
        first = t
        hazard = lie
      }
    }
    intercept(hole.water, 'water')
    for (const bunker of hole.sand) intercept(bunker, 'sand')
    const x = startX + (endX - startX) * first, y = startY + (endY - startY) * first
    const lie = hazard || (inside(hole.green, x, y) ? 'green' : 'rough')
    const miss = Math.hypot(x, y)
    const score = penalty[lie] + Math.min(9999, Math.round(miss * 100))
    return { startX, startY, x, y, lie, score, miss, carry, run: first * target.roll }
  }

  function play(hole, target, seed) {
    const next = random(seed)
    const radius = Math.sqrt(-2 * Math.log(next())) * (next() < target.tail ? 2 : 1)
    const theta = 2 * Math.PI * next()
    return land(hole, target, radius * Math.cos(theta), radius * Math.sin(theta))
  }

  // Approximate remaining strokes for this game. Forecast integrates the
  // same two normal components as play() without revealing the match draw.
  function expected(p, result) {
    const { lie, miss } = result
    if (lie === 'green') return 1 + 1 - Math.exp(-miss / (1.45 + p.touch * 0.015)) + 0.012 * miss
    return (lie === 'rough' ? 2.62 : lie === 'sand' ? 2.94 : 3.94) + miss * 0.012
  }
  function forecast(player, hole, target, remaining = expected) {
    const stats = { green: 0, water: 0, sand: 0, rough: 0, strokes: 1 }
    for (let i = 0; i < 512; i++) {
      const theta = i * Math.PI * (3 - Math.sqrt(5))
      const r = Math.sqrt(-2 * Math.log((i + 0.5) / 512))
      for (const scale of [1, 2]) {
        const weight = (scale === 1 ? 1 - target.tail : target.tail) / 512
        const result = land(hole, target, scale * r * Math.cos(theta), scale * r * Math.sin(theta))
        stats[result.lie] += weight
        stats.strokes += weight * remaining(player, result, i)
      }
    }
    return stats
  }

  // The book never leaves this browser. Each service account and the guest
  // have independent daily first attempts, club aggregates and checkpoints.
  const storageKey = () => 'golfer-maker-field-1:' + (MemberView.profile()?.uid || MemberView.localOwner() || 'guest')
  const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
  function valid(book) {
    const p = book?.snapshot?.player
    const daily = book?.daily
    return Array.isArray(book?.clubs) && book.clubs.length <= 11 &&
      book.clubs.every(c => c === null || (integer(c.count, 1e7) && c.count > 0 &&
        integer(c.green, c.count) && integer(c.total, c.count * 9999))) &&
      (!book.snapshot || (integer(book.snapshot.day, 1e6) && p &&
        [p.power, p.control, p.nerve, p.touch].every(n => integer(n, 180)) &&
        Array.isArray(p.ranks) && p.ranks.length === 3 && p.ranks.every(n => integer(n, 4)))) &&
      (!daily || (integer(daily.day, 1e6) && integer(daily.score, 59999) &&
        Object.hasOwn(lies, daily.lie) && daily.score - daily.score % 10000 === penalty[daily.lie]))
  }
  function read() {
    try {
      const text = localStorage.getItem(storageKey())
      if (text === null) return { clubs: [] }
      const book = JSON.parse(text)
      if (valid(book)) return book
    } catch {}
    return null
  }
  function write(book) {
    try {
      if (book && valid(book) && current.key === storageKey()) {
        localStorage.setItem(current.key, JSON.stringify(book))
        return true
      }
    } catch {}
    usage.record('field_save_failed')
    return false
  }
  const pending = () => (read()?.daily?.day ?? -1) < date()
  // Keep optional play out of the first-run checklist. Once tried, flag
  // each new Korean day until that day's first attempt is saved.
  const returning = () => read()?.daily?.day < date()
  function recordClub(book, setup, result, day, player) {
    const stats = book.clubs[setup.club] ??= { count: 0, green: 0, total: 0 }
    stats.count++
    stats.green += Number(result.lie === 'green')
    stats.total += result.score % 10000
    book.snapshot ??= { player, day }
  }

  let current
  function map(hole, t, result, { overlay, flight, farX = 0, farY = 0 } = {}) {
    const oval = ([x, y, rx, ry], attrs) =>
      `<ellipse cx="${x}" cy="${-y}" rx="${rx}" ry="${ry}" ${attrs}/>`
    // Art stays anchored to the layout as the player zooms or changes club.
    // Every surface uses the exact ellipse tested by land(), including its lip.
    const paint = (bounds, id) => oval(bounds, `fill="url(#fd-${id})"`)
    const grove = random(713 + hole.index)
    const trees = Array.from({ length: 62 }, (_, i) => {
      const side = i % 2 ? -1 : 1
      const x = side * Math.round(33 + grove() * 20)
      const y = Math.round(76 * grove() - 38)
      const size = (0.54 + grove() * .92).toFixed(2)
      return `<use href="#fd-pine" transform="translate(${x} ${y}) scale(${size})"/>`
    }).join('')
    const width = Math.max(51, Math.abs(t.x) + 2 * t.sigmaX + 2, Math.abs(result?.x ?? 0) + 5)
    const height = Math.max(32, Math.abs(t.y) + 2 * t.sigmaY + 1,
      Math.abs(result?.y ?? 0) + 4, Math.abs(result?.startY ?? 0) + 2)
    const edge = Math.max(width, height * 1.55, Math.abs(farX) + 5, (Math.abs(farY) + 5) * 1.55)
    const point = result || t
    const contactX = result?.startX ?? t.x
    const contactY = result?.startY ?? t.y
    // Match the plotted approach tangent to the simulated run.
    const slope = (point.x + t.curve) / t.distance
    const bottom = edge + contactY
    const path = `M ${contactX - slope * bottom + t.curve * (bottom / t.distance) ** 2} ${edge}
      Q ${contactX - slope * bottom / 2} ${bottom / 2 - contactY} ${contactX} ${-contactY}`
    const roll = `M${contactX} ${-contactY}L${point.x} ${-point.y}`
    return `<svg class="fd-map" viewBox="${-edge} ${-edge / 1.55} ${edge * 2} ${edge * 2 / 1.55}"
      role="img" aria-label="그린 위에서 본 핀과 벙커, 워터 해저드. ${overlay ? '공이 날아간 경로' : '점선 타원은 공이 멈출 예상 범위'}">
      <defs>
        <radialGradient id="fd-turf" cx=".44" cy=".4" r=".66">
          <stop stop-color="#9aaf54"/><stop offset=".48" stop-color="#568047"/><stop offset=".8" stop-color="#265838"/><stop offset="1" stop-color="#123d32"/>
        </radialGradient>
        <radialGradient id="fd-tree" cx=".28" cy=".2" r=".79">
          <stop stop-color="#8ba843"/><stop offset=".52" stop-color="#396531"/><stop offset="1" stop-color="#0a3928"/>
        </radialGradient>
        <g id="fd-pine">
          <ellipse cx="2.2" cy="2.5" rx="4.4" ry="4.1" fill="#08271c" opacity=".32"/>
          <path fill="url(#fd-tree)" d="M-3 -2Q-4 -4 -2 -3Q0 -6 1 -3Q5 -3 3 -1Q6 1 3 2Q3 5 1 4Q-1 6 -2 3Q-5 3 -4 1Q-6 -1 -3 -2"/>
          <path fill="url(#fd-tree)" d="M-3 0l1.5-1-1-1.5 1.7.5 .5-1.6 .8 1.3 2.2-.2-.8 1.3L3 0 1 1l.5 1.8-1.6-.9L-2 3l.4-2z"/>
        </g>
        <radialGradient id="fd-lake" cx=".6" cy=".62" r=".6">
          <stop stop-color="#133f52"/><stop offset=".75" stop-color="#167177"/><stop offset=".93" stop-color="#50a793"/><stop offset="1" stop-color="#286966"/>
        </radialGradient>
        <radialGradient id="fd-bunker" cx=".52" cy=".68" r=".66">
          <stop stop-color="#fff1c8"/><stop offset=".67" stop-color="#e8c792"/><stop offset=".87" stop-color="#be945d"/><stop offset="1" stop-color="#836339"/>
        </radialGradient>
        <linearGradient id="fd-sward" x2=".78" y2="1">
          <stop stop-color="#d0e594"/><stop offset=".62" stop-color="#a0c96f"/><stop offset="1" stop-color="#78aa59"/>
        </linearGradient>
        <pattern id="fd-cut" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(29)">
          <rect width="3.5" height="7" fill="#ecffa2" opacity=".12"/>
          <rect width="7" height="3.5" fill="#e1ffba" opacity=".08"/>
        </pattern>
        <pattern id="fd-wave" width="23" height="9" patternUnits="userSpaceOnUse">
          <path d="M0 1h2l.5.3h2m3-.8h5m-4 .6h1m5 1h7M0 5h5l.6.3h2m1-2h6m1 2h3m-13 2h3m8 .4h5" fill="none" stroke="#b8fff4" stroke-width=".17" opacity=".24"/>
        </pattern>
        <pattern id="fd-blades" width="6" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 1l1-.2M1 3l1-.5M2 2l.5-.2M5 4l.4-.1M5 2l.6-.3M2 4l.5-.3" stroke="#122c17" stroke-width=".25" opacity=".17"/>
          <path d="M2 1l1-.2M4 2l.6-.3M0 4l.5-.3M4 4l.6-.2M3 3l1-.5" stroke="#fffead" stroke-width=".25" opacity=".14"/>
        </pattern>
        <path id="fd-lane" d="M-18 85C-9 46 -27 32 -13 8Q0 -8 11 9C26 37 13 48 18 85"/>
      </defs>
      <rect x="${-edge}" y="${-edge / 1.55}" width="${edge * 2}" height="${edge * 2 / 1.55}" fill="url(#fd-turf)"/>
      <path d="M-31 -50C-49 -14 -23 -18 -30 11S-46 21 -36 50M45 -50C14 -5 51 -13 34 4S26 29 35 58" stroke="#dcc598" fill="none" stroke-width="1.25" opacity=".62"/>
      ${trees}
      <use href="#fd-lane" fill="#69994a" stroke="#547e38" stroke-width="1"/>
      <use href="#fd-lane" fill="url(#fd-cut)"/>
      ${oval(hole.green.map((n, i) => i < 2 ? n : n + 1.6), 'fill="#75a147" stroke="#537f36" stroke-width=".45"')}
      ${oval(hole.green, 'class="fd-green"')}${paint(hole.green, 'cut')}
      <rect x="-80" y="-80" width="160" height="160" fill="url(#fd-blades)"/>
      ${hole.sand.map(bunker => oval(bunker, 'class="fd-sand"')).join('')}
      ${oval(hole.water, 'class="fd-water"')}${paint(hole.water, 'wave')}
      <g fill="white" stroke="#06261e" stroke-width=".7" paint-order="stroke">
        <path d="M-44 25v2h10v-2" fill="none" stroke="white" stroke-width=".5"/>
        <text x="-39" y="24" font-size="4" text-anchor="middle">10m</text>
      </g>
      ${overlay ? '' : `${oval([t.x, t.y, 2 * t.sigmaX, 2 * t.sigmaY], 'class="fd-zone"')}
      <path d="${path}" class="fd-arc ${result ? 'fd-hit' : 'fd-guide'}" pathLength="100"/>
      <g transform="translate(${t.x} ${-t.y})" stroke="#17372b" stroke-width=".6">
        <circle r="1.5" fill="#ffecad"/><path d="M-3 0H3M0 -3V3"/>
      </g>`}
      <path d="M0 0l5 4-.5 1.2L9 7l.6-1.2L5 4" fill="#173320" stroke="#173320" stroke-width=".38" opacity=".34"/>
      <ellipse rx="1.4" ry=".9" fill="#16291d"/>
      <path d="M0 0V-10" stroke="#173526" stroke-width="1"/>
      <path d="M0 0V-10" stroke="#fff" stroke-width=".6"/>
      <path d="M0 -10q1.3-1 3.4.2T7 -10v4.2q-1.6 1-3.6-.2T0 -6z" fill="#cc3d2d" stroke="#fff" stroke-width=".28"/>
      ${overlay ? overlay(edge) : result ? `${flight?.(path, roll) || ''}<g class="fd-arrival">
        <path d="${roll}" stroke="#183528" stroke-width=".6" stroke-dasharray=".8 .6"/>
        <circle cx="${contactX}" cy="${-contactY}" r=".85" fill="#184a40"/>
        <circle cx="${point.x}" cy="${-point.y}" r="2.8" stroke="#10261d" stroke-width=".34" fill="none"/>
        <circle cx="${point.x}" cy="${-point.y}" r=".92" fill="white" stroke="#193926" stroke-width=".38"/>
      </g>` : ''}
    </svg>`
  }

  function wind(h) {
    return `${h.cross < 0 ? '←' : '→'} ${Math.abs(h.cross)}m/s` +
      (h.tail ? ` · ${h.tail < 0 ? '맞바람' : '뒷바람'} ${Math.abs(h.tail)}m/s` : '')
  }
  function tip(h, t, f) {
    if (f.water > 0.2) return '물이 가까워요. 공이 처음 떨어질 곳부터 살펴보세요.'
    if (f.sand > 0.2) return '모래를 조심하세요. 벙커에서는 공이 바로 멈춰요.'
    if (Math.abs(t.y) > 5) return `평균적으로 핀보다 ${metres(Math.abs(t.y))} ${t.y > 0 ? '길어요.' : '짧아요.'}`
    if (Math.abs(t.x) > 4) return `바람과 구질을 더하면 핀 ${t.x < 0 ? '왼쪽' : '오른쪽'} ${metres(Math.abs(t.x))}에 모여요.`
    return ['오른쪽 물가에서 핀까지 여유가 좁아요.', '그린 앞은 물이에요. 캐리가 짧으면 위험해요.', '그린 입구에 벙커가 길게 놓였어요.'][h.index]
  }

  const title = mode => ({ daily: '오늘의 나라면?', playoff: '동점 결판 · 니어핀', practice: '코스 공략실' })[mode]
  const status = score => lies[score.lie] + ' · ' + ((score.score % 10000) / 100).toFixed(2) + 'm'
  const exit = '<button class="fd-sub" data-do="fieldExit">친구 대결 목록</button>'
  const panel = body => show(title(current.mode), `<section id="field-duel">${body}</section>`)
  function banner() {
    const { mode, rental, hole } = current
    return `<div class="fd-brief"><strong>${hole.name} · 파3 · ${hole.distance}m</strong><span>${wind(hole)}</span></div>
      <div class="fd-context">${rental ? '공통 골퍼' : '내 골퍼'} · ${mode === 'playoff'
        ? '동타일 때만 비교해요. 그린, 러프, 벙커, 물 순으로 같은 곳에서는 핀에 가까울수록 유리해요.'
        : mode === 'practice' ? '체력 소모 없이 자유롭게 연습해요.'
        : first() ? '한국 자정까지 이 기기의 첫 샷만 기록해요.'
        : current.official ? '오늘은 모두 같은 바람과 구질별 오차로 도전해요.' : '연습 중 · 첫 기록은 그대로예요.'}</div>`
  }
  function setupView() {
    const { mode, player, hole, setup, book } = current
    const t = plan(player, hole, setup)
    const f = forecast(player, hole, t)
    const angle = setup.aim ? (setup.aim < 0 ? '왼쪽 ' : '오른쪽 ') + Math.abs(setup.aim) + 'm' : '핀 정면'
    const coverage = (1 - t.tail) * (1 - Math.exp(-2)) + t.tail * (1 - Math.exp(-0.5))
    return `${banner()}
      <div data-private>${map(hole, t)}
        <div class="fd-numbers" aria-live="polite">
          <span>그린 <b>${pct(f.green)}</b></span><span>물 <b>${pct(f.water)}</b></span>
          <span>벙커 <b>${pct(f.sand)}</b></span><span>예상 <b>${f.strokes.toFixed(2)}타</b></span>
        </div>
        <p class="fd-guide-text"><b>캐디</b> · 점선 안 약 ${pct(coverage)} · ${tip(hole, t, f)}</p>
      </div>
      <div class="fd-options" data-amp-block role="group" aria-label="클럽과 예상 비거리">
        ${bag(player, hole).map(n => `<button data-do="fieldClub" data-n="${n}" aria-pressed="${n === setup.club}">
          ${label(n)}<small data-private>${Math.round(plan(player, hole, { ...setup, club:n }).distance)}m</small>
        </button>`).join('')}
      </div>
      <div class="fd-options" data-amp-block role="group" aria-label="구질">
        ${shots.map((s, i) => `<button data-do="fieldShape" data-n="${i}" aria-pressed="${setup.shape === i}">${s.name}</button>`).join('')}
      </div>
      <div class="fd-adjust" data-amp-block role="group" aria-label="조준">
        <button data-do="fieldAim" data-n="-2" aria-label="왼쪽으로 2m" ${setup.aim <= -18 ? 'disabled' : ''}>←</button>
        <span aria-live="polite">조준 · ${angle}</span>
        <button data-do="fieldAim" data-n="2" aria-label="오른쪽으로 2m" ${setup.aim >= 18 ? 'disabled' : ''}>→</button>
      </div>
      <div class="fd-context" data-private>캐리 ${metres(t.distance - t.roll)} · 런 ${metres(t.roll)}${player.ranks[setup.shape] ? ' · 구질 Lv.' + player.ranks[setup.shape] : ''}</div>
      ${mode === 'daily' && !first() ? `<div class="fd-record" data-private>오늘 첫 샷 · ${status(book.daily)}</div>` : ''}
      <button class="primary" data-do="fieldStrike">${mode === 'playoff' ? '결판 샷 치기' : first() ? '오늘의 한 타 기록하기' : '연습 샷 치기'}</button>
      ${mode === 'practice' ? `<div class="fd-links">
        <button class="fd-sub" data-do="fieldCourse">${layouts[(hole.index + 1) % 3].name} 코스로</button>
        <button class="fd-sub" data-do="fieldNotes">클럽 노트</button>
      </div>` : ''}
      ${exit}`
  }

  function compare() {
    const { previous: past, hole, setup, seed, target, result } = current
    if (!past) return ''
    const prior = plan(past.player, hole, setup)
    const old = play(hole, prior, seed)
    return `<div class="fd-card" data-private><strong>${game.life.dateInfo(past.day).md}의 나와 비교</strong>
      <p>같은 바람과 같은 실수로 다시 친다면</p>
      <div class="fd-row"><span>기준 샷</span><b>${status(old)}</b></div>
      <div class="fd-row"><span>지금</span><b>${status(result)}</b></div>
      <div class="fd-row"><span>예상 폭</span><b>${metres(prior.sigmaX * 4)} → ${metres(target.sigmaX * 4)}</b></div>
    </div>`
  }

  function resultView() {
    const { mode, setup, hole, target, result, book, saved, previous, official } = current
    const right = result.x > 0 ? '오른쪽' : '왼쪽'
    return `${banner()}
      <div data-private>${map(hole, target, result)}
        <div class="fd-outcome" role="status"><strong>${status(result)}</strong> ${label(setup.club)} · ${shots[setup.shape].name}</div>
        <p class="fd-context">핀에서 ${right} ${metres(Math.abs(result.x))} · ${metres(Math.abs(result.y))} ${result.y > 0 ? '길어요' : '짧아요'}</p>
        <p class="fd-context">캐리 ${metres(result.carry)} · 런 ${metres(result.run)}</p>
      </div>
      ${!saved ? '<p role="alert">기록을 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.</p>' : ''}
      ${mode === 'playoff' ? '<button class="primary" data-do="fieldConfirm">결과 확정하고 3홀 시작</button>'
        : `${mode === 'daily' && saved ? `<div class="fd-record" data-private>${official ? '첫 기록을 남겼어요' : '오늘 첫 샷'} · ${status(book.daily)}</div>` : ''}
          ${mode === 'practice' && saved ? previous ? compare() : '<p class="fd-context">첫 샷을 기준으로 저장했어요. 다음 샷부터 성장 전과 비교할 수 있어요.</p>' : ''}
          <button class="primary" data-do="fieldRetry">${mode === 'daily' ? '같은 조건으로 다시 연습' : '한 번 더 치기'}</button>
          ${mode === 'practice' ? '<button class="fd-sub" data-do="fieldNotes">클럽 노트</button>'
            : '<button class="fd-sub" data-do="fieldCopy">스포일러 없이 초대 문구 복사</button><div id="fd-copy" role="status"></div>'}`}
      ${exit}`
  }

  function notesView(message = '') {
    const { book, player } = current
    const rows = book?.clubs.map((club, n) => !club ? '' : `
      <li><b>${label(n)} · ${club.count}회</b>
        <span>그린 ${pct(club.green / club.count)} · 평균 ${metres(club.total / club.count / 100)}</span>
      </li>`).join('')
    panel(`<div class="fd-card" data-private>
      <strong>내 클럽 노트</strong>
      <p>이 기기에서 내 골퍼로 연습한 샷의 그린 적중률과 핀까지 평균 거리예요.</p>
      ${rows ? `<ul>${rows}</ul>` : '<p>아직 기록이 없어요. 첫 샷을 쳐 보세요.</p>'}
    </div>
    <div class="fd-card" data-private>
      <strong>성장 비교 · ${book?.snapshot ? game.life.dateInfo(book.snapshot.day).md + ' 기준' : '첫 샷부터 자동 저장'}</strong>
      <p>기준 골퍼와 같은 클럽, 조준, 바람으로 비교해요. 새로 저장하면 이전 기준을 교체해요.</p>
      <div class="fd-row">현재 7번 비거리 <b>${metres(seven(player))}</b></div>
      ${message ? `<p role="status">${message}</p>` : ''}
    </div>
    <button class="primary" data-do="fieldSnapshot">지금의 골퍼를 기준으로 저장</button>
    <button class="fd-sub" data-do="fieldReturn">공략실로 돌아가기</button>`)
  }

  const first = () => current.mode === 'daily' && (current.book?.daily?.day ?? -1) < current.day
  function start(mode, id, callback, rental = false, prior = null) {
    const day = date()
    const daily = mode === 'daily'
    const hole = course(daily ? day : id)
    const player = rental ? standard : profile(state, day)
    const book = read()
    const middle = bag(player, hole)[1]
    const setup = prior && bag(player, hole).includes(prior.club) ? { ...prior } :
      { club: middle, shape: 0, aim: 0 }
    current = { mode, day, player, rental, hole, setup, callback, book, key: storageKey(),
      seed: daily ? day ^ 0x397146f5 : mode === 'playoff' ? id ^ 0xcd09b3c5 : crypto.getRandomValues(new Uint32Array(1))[0] }
    if (daily && book?.daily?.day > day) {
      panel(`<p role="alert">마지막 기록보다 날짜가 빨라요. 기기의 시간을 확인해 주세요.</p>${exit}`)
      return
    }
    panel(setupView())
    if (first()) usage.record('daily_challenge_started')
    else usage.record('field_session_started')
  }
  const open = id => start('practice', id)
  const daily = () => start('daily', date(), null, true)
  const playoff = (id, callback, rental = false) => start('playoff', id, callback, rental)
  function setupChange(key, value) {
    if (current.result || current.setup[key] === value) return
    const focus = document.activeElement?.dataset
    current.setup[key] = value
    const body = $('field-duel')
    body.innerHTML = setupView()
    if (focus?.do) {
      const button = body.querySelector(`[data-do="${focus.do}"][data-n="${focus.n}"]`)
      if (button && !button.disabled) button.focus({ preventScroll: true })
    }
    shotSetupChanged()
  }
  // Attach only to a fresh shot, never when restoring the map from notes or a save.
  // The tour shows the roll separately, so a ball rolling into water sounds later.
  function shotSound(result, holed = false) {
    const hazard = result.lie === 'water' || result.lie === 'sand'
    const cue = holed ? 'cup' : hazard ? result.lie : 'grass'
    if (reducedMotion.matches && (holed || hazard)) return playCue(cue)
    swingSound(0, 'iron')
    if (reducedMotion.matches) return
    const roll = (holed || (hazard && result.run > 0)) && popup.querySelector('.fd-map animateMotion[begin]')
    if (roll) Field.cueAtEnd(roll, cue)
    else Field.cueAtEnd(popup.querySelector('.fd-hit'), cue, 'animationend')
  }

  function strike() {
    const shot = current
    const { player, mode, hole, setup, day, seed } = shot
    if (shot.result || shot.key !== storageKey()) return
    if (mode === 'daily' && day !== date()) return daily()
    shot.target = plan(player, hole, setup)
    shot.result = play(hole, shot.target, seed)
    shotPlayed()
    shot.saved = true
    if (mode === 'playoff') usage.record('decisive_shot_played')
    else {
      const book = read()
      shot.book = book
      if (mode === 'practice') {
        shot.previous = book?.snapshot
        if (book) recordClub(book, setup, shot.result, day, player)
        shot.saved = write(book)
      } else if (first()) {
        const { score, lie } = shot.result
        if (book) book.daily = { score, lie, day }
        shot.saved = write(book)
        if (shot.saved) {
          shot.official = true
          usage.record('daily_challenge_completed')
          schedule()
        }
      }
    }
    panel(resultView())
    shotSound(shot.result)
    shotResultViewed()
  }
  function snapshot() {
    const book = read()
    if (book) book.snapshot = { day: current.day, player: current.player }
    if (!write(book)) return notesView('저장하지 못했어요. 기기 저장 공간을 확인해 주세요.')
    current.book = book
    notesView('새 기준을 저장했어요. 다음 샷부터 비교해요.')
    usage.record('field_snapshot_saved')
  }
  async function copy() {
    const el = $('fd-copy')
    if (date() !== current.day) return daily()
    const text = `골퍼 메이커 · ${game.life.dateInfo(current.day).md} 오늘의 나라면?\n같은 골퍼와 바람으로 한 샷 어때요? 친구 대결에서 오늘의 나라면?을 열어 보세요.\nhttps://crazydann.github.io/golfer_maker/`
    const outcome = shareOutcome()
    try {
      await navigator.clipboard.writeText(text)
      if (el.isConnected) el.textContent = '문구를 복사했어요. 친구에게 붙여 넣어 주세요.'
      outcome('success')
    } catch (error) {
      if (el.isConnected) el.textContent = '다음 문구를 길게 눌러 복사하세요.\n' + text
      outcome(error.name)
    }
  }
  const actions = {
    fieldDuel: open, fieldDaily: daily,
    fieldShape: n => setupChange('shape', n),
    fieldClub: n => setupChange('club', n),
    fieldAim: n => setupChange('aim', Math.max(-18, Math.min(18, current.setup.aim + n))),
    fieldCourse: () => open((current.hole.index + 1) % layouts.length),
    fieldStrike: strike,
    fieldNotes: () => {
      notesView()
      usage.record('club_notes_viewed')
    },
    fieldSnapshot: snapshot,
    fieldReturn: () => panel(current.result ? resultView() : setupView()),
    fieldConfirm: () => {
      if (!current.result || !current.callback || current.key !== storageKey()) return
      const send = current.callback
      current.callback = null
      send(current.result.score)
    },
    fieldRetry: () => {
      const { mode, hole, rental, day, setup } = current
      if (mode === 'playoff' || !current.result) return
      if (mode === 'daily' && day !== date()) return daily()
      start(mode, hole.index, null, rental, setup)
    },
    fieldCopy: copy,
    fieldExit: () => {
      if (!current.result || current.callback) usage.record('field_session_cancelled')
      current = null
      FriendlyView.actions.friends()
    },
  }
  return { actions, open, daily, playoff, pending, returning, shotSound,
    model: { course, profile, standard, plan, play, forecast, bag, shortSwing, land, recordClub, valid, map } }
})()

if (typeof module !== 'undefined') module.exports = FieldDuel
