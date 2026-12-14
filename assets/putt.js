// Weekly putting green. Distance in metres, break in cups (+ right), pace adjustment in metres.
const Putting = (() => {
  const greens = [
    [3.5, 1, 0.5],
    [4, -1, 0],
    [2.5, 0, -0.5],
    [5, -1, 0.5],
    [4.5, 1, -0.5],
    [3, 0, 0.5],
    [5.5, -1, -0.5],
    [4, 1, 0],
    [3.5, -1, 0.5],
    [5, 1, -0.5],
    [2.5, -1, 0],
    [4.5, 1, 0.5],
  ]
  const metres = (n) => n.toFixed(1) + ' m'

  function green(x, y) {
    return `<svg viewBox="0 0 500 284" aria-hidden="true">
      <defs>
        <radialGradient id="putt-ball" cx="35%" cy="22%" r="76%">
          <stop stop-color="#fff"/><stop offset=".53" stop-color="#fdfbf2"/>
          <stop offset=".85" stop-color="#ced9db"/><stop offset="1" stop-color="#8199a2"/>
        </radialGradient>
        <linearGradient id="putt-flag">
          <stop stop-color="#a5251e"/><stop offset=".37" stop-color="#ff5b38"/>
          <stop offset=".68" stop-color="#d42c24"/><stop offset="1" stop-color="#ff6040"/>
        </linearGradient>
        <linearGradient id="putt-steel" x2=".18" y2="1">
          <stop stop-color="#fffef5"/><stop offset=".34" stop-color="#aab7bf"/>
          <stop offset=".66" stop-color="#f7fbfd"/><stop offset="1" stop-color="#697983"/>
        </linearGradient>
        <pattern id="putt-dimples" width="6" height="5" patternUnits="userSpaceOnUse" fill="#43565e">
          <circle cx="1" cy="1" r=".86"/><circle cx="4" cy="3.5" r=".86"/>
        </pattern>
      </defs>
      <g transform="translate(${x} ${y})">
        <path d="M0 0L78 10L80 8L65 0L70 7Z" fill="#245203" opacity=".36"/>
        <ellipse rx="17" ry="7.5" fill="#538327"/>
        <ellipse rx="15.5" ry="6.5" fill="#fdfbdc"/>
        <ellipse cy="1.6" rx="14.5" ry="5.4" fill="#17322b"/>
        <path d="M0 1V-83" stroke="#3c542b" stroke-width="5"/>
        <path d="M0 0V-83" stroke="white" stroke-width="3"/>
        <path d="M0 -12V-25 M0 -38V-51" stroke="#374e45" stroke-width="3"/>
        <path d="M1 -81C17 -83 25 -72 50 -70C30 -64 16 -62 1 -54Z" fill="url(#putt-flag)" stroke="#ad331d"/>
        <circle cy="-83" r="3" fill="#fcdf83" stroke="#865321"/>
        <ellipse class="putt-ring" rx="16" ry="8" fill="none" stroke="#fffcc8" stroke-width="4"/>
      </g>
      <path class="putt-route" fill="none" stroke-linecap="round" stroke-width="4" stroke="#fff" stroke-dasharray="1 10"/>
      <ellipse class="putt-target" rx="10" ry="5" stroke="#fff" stroke-width="2.5" fill="#184c4566"/>
      <g class="putt-head">
        <ellipse cx="5" cy="13" rx="32" ry="5" fill="#203c1e" opacity=".38"/>
        <path d="M-30 0H30L29 12Q28 15 22 15H-22Q-28 15-29 12Z" fill="#27343d" stroke="#15232a"/>
        <path d="M-30 0H30L29 10Q28 13 23 13H16L13 7H-13L-16 13H-23Q-28 13-29 10Z" fill="url(#putt-steel)"/>
        <path d="M-27 1H27" stroke="white" stroke-width="1.6"/>
        <path d="M0 3V13" stroke="#fff4ba" stroke-width="2.3"/>
        <circle cx="21" cy="7" r="2.5" fill="#b3975d" stroke="#65552f"/>
        <path d="M-22 7L-27 3L-300-143" fill="none" stroke="#26373b" stroke-width="6"/>
        <path d="M-22 7L-27 3L-300-143" fill="none" stroke="#b2c0c8" stroke-width="4"/>
        <path d="M-23 5L-300-144" stroke="#fffef2" stroke-width="1.35"/>
      </g>
      <g class="putt-ball">
        <ellipse cx="4" rx="14" ry="4.5" fill="#144c18" opacity=".46"/>
        <circle cy="-11" r="12" fill="url(#putt-ball)" stroke="#395342" stroke-opacity=".45"/>
        <circle cy="-11" r="11" fill="url(#putt-dimples)" opacity=".3"/>
      </g>
    </svg>`
  }

  function open({ week, previous, resolve, player, stats }) {
    const [distance, drift, grade] = greens[(week - 1) % greens.length]
    const x = 255 + ((week % 3) - 1) * 32
    const y = 123 - (distance - 2.5) * 10
    const slope = drift
      ? (drift > 0 ? '오른쪽' : '왼쪽') + '으로 1컵 흘러요.'
      : '좌우 경사가 없어요.'
    const pace =
      grade > 0 ? '오르막이라 0.5 m 길게' : grade < 0 ? '내리막이라 0.5 m 짧게' : '평지라 거리만큼'
    show(
      '퍼팅 연습장',
      `<section class="putting">
      <div class="putt-green">${green(x, y)}<strong>홀까지 ${metres(distance)}</strong></div>
      <div class="putt-read">${slope} ${pace} 치세요.</div>
      <div class="putt-controls">
        <div role="group" aria-label="조준 방향" class="putt-aim">
          <button data-aim="-1">왼쪽 1컵</button>
          <button data-aim="0">홀 중앙</button>
          <button data-aim="1">오른쪽 1컵</button>
        </div>
        <div class="putt-pace">
          <b>보낼 거리</b>
          <button data-step="-0.5" aria-label="0.5 m 줄이기">−</button>
          <output></output>
          <button data-step="0.5" aria-label="0.5 m 늘리기">+</button>
        </div>
        <div class="putt-prize">${previous?.prize ? `이번 주 보상 ${previous.prize} G 지급 완료 · 자유 연습` : previous ? '자유 연습' : '첫 퍼트 보상 · 성공 200 G / 실패 100 G'}</div>
        <button id="putt-hit">퍼팅하기</button>
      </div>
      <div id="putt-result" aria-live="polite" hidden>
        <h3></h3><div class="putt-feedback"></div>
        <div class="putt-actions"><button id="putt-retry">다시 연습</button><button data-do="close">마치기</button></div>
      </div>
    </section>`,
    )

    const root = document.querySelector('#popup .putting')
    const find = (s) => root.querySelector(s)
    const hit = find('#putt-hit')
    const ball = find('.putt-ball')
    const head = find('.putt-head')
    const touch = (stats?.[2] ?? 42) / 100
    const tempo = [310, 420, 365][player?.personality] ?? 365
    const target = find('.putt-target')
    const route = find('.putt-route')
    const result = find('#putt-result')
    let aim = 0
    let power = distance

    // The ball starts on the chosen line and breaks progressively as it slows.
    // A putt struck too firmly on the correct line grazes the lip and rolls on.
    function point(t) {
      const lip =
        power > distance + grade && aim === -drift
          ? (drift || 1) * 17 * Math.exp(-120 * (t - 1) ** 2)
          : 0
      const bend = drift * 32 * t ** 3
      return [200 + (x - 200 + 32 * aim) * t + bend + lip, 223 + (y - 223) * t]
    }
    const travel = () => (power - grade) / distance
    // Follow the tangent before the green starts to break. Only the takeaway
    // opens the face; at contact every player delivers the line they chose.
    function address(offset) {
      const angle = (Math.atan2(x - 200 + 32 * aim, 223 - y) * 180) / Math.PI
      const arc = ((1 - touch) * offset) / 25
      head.setAttribute(
        'transform',
        `translate(200 212) rotate(${angle}) translate(${-4 * arc * arc} ${12 + offset}) rotate(${12 * arc})`,
      )
    }
    function preview() {
      root
        .querySelectorAll('[data-aim]')
        .forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.aim) === aim))
      root
        .querySelectorAll('[data-step]')
        .forEach((b) => (b.disabled = Math.abs(power + Number(b.dataset.step) - distance) > 1))
      find('output').textContent = metres(power)
      route.setAttribute(
        'd',
        'M' + Array.from({ length: 41 }, (_, i) => point((i * travel()) / 40)).join(' L'),
      )
      target.setAttribute('transform', `translate(${point(travel())})`)
      ball.setAttribute('transform', 'translate(200 223)')
      address(4)
    }

    function finish(holed, reward, unlocked) {
      const miss =
        power < distance + grade
          ? '거리가 짧았어요'
          : power > distance + grade
            ? '거리가 길었어요'
            : aim + drift > 0
              ? '오른쪽으로 벗어났어요'
              : '왼쪽으로 벗어났어요'
      const line = drift ? (drift > 0 ? '왼쪽' : '오른쪽') + ' 1컵' : '홀 중앙'
      find('h3').textContent =
        (holed ? '나이스 퍼트!' : miss) + (reward ? ` · +${reward.prize} G` : '')
      find('.putt-feedback').textContent =
        `${line}, ${metres(distance + grade)}${holed ? '로 홀인했어요.' : '로 다시 도전해 보세요.'}`
      if (unlocked) find('.putt-feedback').insertAdjacentHTML('beforeend', Clubhouse.badge(3))
      find('.putt-controls').hidden = true
      result.hidden = false
      if (holed) {
        root.classList.add('holed')
        playCue('cup')
      }
      find('#putt-retry').focus({ preventScroll: true })
    }

    function putt() {
      const holed = aim === -drift && power === distance + grade
      const { reward, unlocked } = resolve(holed)
      previous = previous || reward || {}
      root.querySelectorAll('.putt-controls button').forEach((b) => (b.disabled = true))
      target.style.display = 'none'
      route.style.opacity = '0.4'
      hit.textContent = '퍼팅 중…'
      const start = performance.now()
      const dimples = find('#putt-dimples')
      const motion = matchMedia('(prefers-reduced-motion: reduce)')
      const stroke = tempo * (1.12 - 0.24 * touch)
      const backswing = 11 + 2 * power + 6 * (1 - touch)
      let following = true,
        struck = false
      function roll(now) {
        if (!root.isConnected || !root.closest('dialog').open) return
        const elapsed = motion.matches ? Infinity : Math.max(0, now - start)
        const sinceHit = elapsed - stroke
        if (sinceHit < 0) {
          const phase = elapsed / stroke
          address(
            phase < 0.64
              ? 4 + ((backswing - 4) * (1 - Math.cos((Math.PI * phase) / 0.64))) / 2
              : backswing * Math.sin((Math.PI * (1 - phase)) / 0.72),
          )
          return requestAnimationFrame(roll)
        }
        if (!struck) {
          if (sinceHit < 100 || (motion.matches && !holed)) playCue('putt')
          struck = true
        }
        if (following) {
          const follow = Math.min(1, sinceHit / 200)
          address(-9 * Math.sin((follow * Math.PI) / 2))
          head.style.opacity = 1 - follow ** 2
          following = follow < 1
        }
        const t = Math.min(1, sinceHit / (830 + 100 * power))
        const progress = Math.min(1, holed ? t / 0.88 : t)
        const drop = holed ? Math.max(0, (t - 0.88) / 0.12) : 0
        const rolled = travel() * (1 - (1 - progress) ** 2)
        const position = point(rolled)
        dimples.setAttribute(
          'patternTransform',
          `translate(${position[0] - 200} ${position[1] - 223})`,
        )
        ball.setAttribute(
          'transform',
          `translate(${position}) scale(${(1 - drop) * (1 - 0.4 * progress)})`,
        )
        if (t < 1) return requestAnimationFrame(roll)
        finish(holed, reward, unlocked)
      }
      roll(start)
    }

    root.querySelectorAll('[data-aim]').forEach(
      (b) =>
        (b.onclick = () => {
          aim = Number(b.dataset.aim)
          preview()
        }),
    )
    root.querySelectorAll('[data-step]').forEach(
      (b) =>
        (b.onclick = () => {
          power += Number(b.dataset.step)
          preview()
        }),
    )
    hit.onclick = putt
    find('#putt-retry').onclick = () => open({ week, previous, resolve, player, stats })
    preview()
  }

  return { open }
})()
