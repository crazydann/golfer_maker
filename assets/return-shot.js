'use strict'

// Every situation has a personal shot history. A weekly coached attempt can
// improve one skill. Free play and all retries leave the season unchanged.
const ReturnShot = (() => {
  const scenes = [
    {
      title: '첫 홀 슬라이스',
      memory: '오른쪽 숲으로 사라진 티샷',
      image: 'holes/1',
      training: '드라이버',
      skill: '파워',
      task: '페어웨이 중앙에서 4 m 이내',
      hint: '오른쪽으로 휘는 공이에요. 출발 방향을 조금 왼쪽으로 잡아 보세요.',
      success: '페어웨이 안착',
      line: '오늘은 주머니에서 새 공을 꺼낼 일이 없네요.',
      adjust: ['오른쪽으로 조금 옮겨 보세요.', '왼쪽으로 조금 옮겨 보세요.'],
      action: '티샷 치기',
      setup: (v) => '조준 · ' + (v ? (v < 0 ? '왼쪽 ' : '오른쪽 ') + Math.abs(v) + ' m' : '중앙'),
      start: [184, 199],
      target: [205, 139],
      scale: [5.4, 0],
      range: [-18, 18],
      neutral: 0,
      ideal: -12,
      tolerance: 4,
    },
    {
      title: '140 m 세컨드 샷',
      memory: '맞바람에 짧았던 아이언',
      image: 'holes/2',
      training: '아이언',
      skill: '정확도',
      task: '핀에서 2 m 이내',
      hint: '바람이 정면에서 불어요. 핀까지 거리보다 길게 보고 쳐 보세요.',
      success: '버디 기회',
      line: '지난번엔 그린 앞에서 멈췄는데, 이번엔 핀 옆이에요.',
      adjust: ['조금 더 길게 쳐 보세요.', '조금 더 짧게 쳐 보세요.'],
      action: '아이언 치기',
      setup: (v) => '보낼 거리 · ' + v + ' m',
      start: [100, 199],
      target: [301, 121],
      scale: [6.5, -0.9],
      range: [125, 155],
      neutral: 140,
      ideal: 149.5,
      tolerance: 2,
    },
    {
      title: '막홀 파 퍼트',
      memory: '홀을 지나친 1.2 m 내리막',
      image: 'putting',
      training: '퍼팅',
      skill: '퍼팅',
      task: '1.2 m 내리막에서 파 세이브',
      hint: '홀 뒤로도 내리막이 이어져요. 실제 거리보다 짧게 끊어 보세요.',
      success: '파 세이브',
      line: '마지막 홀에서, 그토록 아쉬웠던 한 타를 지켰어요.',
      adjust: ['조금 더 길게 굴려 보세요.', '조금 더 짧게 굴려 보세요.'],
      action: '퍼팅하기',
      setup: (v) => '보낼 거리 · ' + v * 5 + ' cm',
      start: [190, 200],
      target: [190, 100],
      scale: [0, -0.84],
      range: [12, 32],
      neutral: 24,
      ideal: 17,
      tolerance: 8,
    },
  ]
  const record = (s, i) => s.returnShot?.book?.[i]
  const won = (i, error) => Math.abs(error) <= scenes[i].tolerance
  const complete = (s, i) => won(i, record(s, i)?.best)
  const gain = (s, i) => Math.max(0, s.stats[i] - record(s, i).initial)
  const improvement = (s, i) => scenes[i].skill + ' +' + gain(s, i)
  const distance = (i, d) => (i === 2 ? d + ' cm' : d.toFixed(1) + ' m')
  const offset = (i, error) => {
    const delta = distance(i, Math.abs(error))
    if (i === 2 && won(i, error)) return '홀인'
    if (i === 0) return !error ? '중앙' : (error < 0 ? '왼쪽 ' : '오른쪽 ') + delta
    if (i === 1 && won(i, error)) return '핀까지 ' + delta
    return delta + (error < 0 ? ' 짧음' : ' 지나침')
  }
  function summary(s) {
    const i = s.returnShot?.active
    const r = record(s, i)
    if (!r) return null
    const scene = scenes[i]
    const tip = complete(s, i)
      ? scene.success + ' · ' + offset(i, r.best)
      : r.last && s.stats[i] > r.last.skill
        ? improvement(s, i) + ' · 같은 조건으로 다시'
        : r.last
          ? offset(i, r.last.error) + ' · 다시 도전'
          : scene.task
    return {
      title: scene.title,
      tip,
      won: complete(s, i),
      stat: i,
      attempts: r.attempts,
      totalAttempts: scenes.reduce((sum, _, j) => sum + (record(s, j)?.attempts ?? 0), 0),
      cleared: scenes.filter((_, j) => complete(s, j)).length,
    }
  }
  function archive(s) {
    return s.returnShot && structuredClone(s.returnShot)
  }
  function compare(i, shot, previous, first) {
    if (!previous) return ''
    // Only attribute a narrower miss to training if the aim was unchanged.
    const saved = Math.abs(previous.error) - Math.abs(shot.error)
    if (
      shot.setting === previous.setting &&
      shot.skill > previous.skill &&
      saved > 0 &&
      !won(i, previous.error)
    ) {
      if (i === 2 && won(i, shot.error)) return '같은 세기로 이번엔 홀인! '
      return '같은 조준으로 오차가 ' + distance(i, saved) + ' 줄었어요. '
    }
    return !won(i, first.error) && Math.abs(shot.error) < Math.abs(first.error)
      ? '첫 시도 ' + offset(i, first.error) + '. '
      : ''
  }
  function select(s, i) {
    if (s.phase !== 'plan' || !Number.isInteger(i) || !scenes[i]) return false
    const log = (s.returnShot ??= { book: {} })
    log.active = i
    log.book[i] ??= { initial: s.stats[i], attempts: 0 }
    return true
  }
  function canCoach(s) {
    return (
      s.phase === 'plan' &&
      !!s.lesson &&
      !s.lesson.coached &&
      s.coaching?.week !== s.week &&
      scenes.some((_, i) => s.stats[i] < 100)
    )
  }
  // Score the first ball at the current skill. The very next ball can show
  // what changed at exactly the same aim. A missed first ball also earns it.
  function play(s, i, setting, coached = false) {
    if (coached && (!canCoach(s) || s.stats[i] >= 100)) return false
    if (s.phase !== 'plan' || s.returnShot?.active !== i || !record(s, i)) return false
    const { range, ideal } = scenes[i]
    if (!Number.isInteger(setting) || setting < range[0] || setting > range[1]) return false
    const r = record(s, i)
    const skill = s.stats[i]
    // A fixed correction is always reachable. Training softens the same miss;
    // golfer skill at the first visit matters too. Putter ticks are 5 cm.
    const factor = Math.max(0.32, 1 - 0.004 * skill - Math.min(0.4, 0.025 * gain(s, i)))
    const miss = (setting - ideal) * factor
    const error = i === 2 ? Math.round(miss * 5) : Math.round(miss * 10) / 10
    const shot = { setting, skill, error }
    r.attempts++
    r.first ??= shot
    if (r.best == null || Math.abs(error) < Math.abs(r.best)) r.best = error
    r.last = shot
    if (coached) {
      s.coaching = { week: s.week, stat: i, before: skill }
      s.lesson.coached = true
      s.stats[i]++
    }
    return shot
  }

  // Project the three ground references into their original course paintings.
  // A putt that arrives too fast catches the right edge and misses the cup.
  function point(i, error, t) {
    const { start, target, scale } = scenes[i]
    const [x, y] = start.map((v, k) => v + (target[k] + error * scale[k] - v) * t)
    if (i === 2) {
      const lip = error > 0 ? 14 * Math.exp(-(((y - target[1]) / 19) ** 2)) : 0
      return [x + lip, y]
    }
    const air = Math.min(1, t / 0.9)
    const lift =
      air < 1
        ? (i ? 92 : 105) * 4 * air * (1 - air)
        : 6 * Math.abs(Math.sin((t - 0.9) * 20 * Math.PI)) * (1 - t) * 10
    return [x - (i ? 0 : 41 * 4 * air * (1 - air)), y - lift]
  }

  function course(i) {
    const scene = scenes[i]
    const [x, y] = scene.target
    return `<div class="retake-course" data-private style="background-image:url(assets/${scene.image}.webp)">
      <svg viewBox="0 0 400 225" aria-hidden="true">
        <defs>
          <radialGradient id="retake-ivory" cx=".38" cy=".19" r=".8">
            <stop stop-color="#fff"/><stop offset=".6" stop-color="#fffefa"/>
            <stop offset="1" stop-color="#afc1ca"/>
          </radialGradient>
        </defs>
        <g transform="translate(${x} ${y})">${
          i === 2
            ? '<ellipse rx="13" ry="6" fill="#fffedd"/><ellipse cy="1" rx="12" ry="5" fill="#142920"/>'
            : `<ellipse rx="${scene.scale[0] * scene.tolerance}" ry="6.5" fill="#fff68566" stroke="#173725" stroke-width="4"/>
             <ellipse rx="${scene.scale[0] * scene.tolerance}" ry="6.5" fill="none" stroke="#fffbb3" stroke-width="2.5"/>`
        }
        </g>
        <g stroke-linecap="round" fill="none">
          <path class="retake-old" stroke="#ffda8e" stroke-dasharray="4 6" stroke-width="2.5"/>
          <path class="retake-aim" stroke="#fff" stroke-width="2.4" stroke-dasharray="1 6"/>
          <circle class="retake-dot" r="6" stroke="#fff" fill="#173a3180" stroke-width="2.3"/>
          <path class="retake-path" stroke="#fff184" stroke-width="3.4"/>
        </g>
        <circle class="retake-ball" fill="url(#retake-ivory)" stroke="#264238" stroke-width="1"/>
      </svg>
    </div>`
  }

  function open(onBack = () => popup.close(), coaching = false) {
    if (state.phase !== 'plan') return
    if (coaching && !canCoach(state)) return onBack()
    const current = state.returnShot?.active
    if (coaching || !record(state, current) || complete(state, current)) list()
    else round(current)

    function list() {
      const cleared = summary(state)?.cleared || 0
      const title =
        cleared === 3
          ? '세 장면 모두 해냈어요!'
          : cleared
            ? '다음은 어떤 한 타인가요?'
            : '집에 오는 길에도 생각난<br>한 타가 있나요?'
      show(
        coaching ? '원포인트 레슨' : '그날의 한 타',
        `<section class="retake">
        <h3>${coaching ? '어떤 한 타가 아쉬웠나요?' : title}</h3>
        <p>${coaching ? '한 장면을 골라 샷을 치면 실력이 올라요. 게임 속 주 1회 · 체력 소모 없음' : cleared ? '다시 쳐도 가장 좋은 기록은 남아요.' : '비슷한 장면을 골라 다시 쳐 보세요. 대회 성적은 그대로예요.'}</p>
        <div class="retake-scenes">${scenes
          .map((scene, i) => {
            const r = record(state, i)
            const note = complete(state, i)
              ? icon('check', 18) + scene.success
              : r?.last
                ? '최고 · ' + offset(i, r.best)
                : scene.memory
            const value = state.stats[i]
            const growth =
              scene.skill + (value === 100 ? ' · 최고치' : ' ' + value + ' → ' + (value + 1))
            return `<button data-retake="${i}" ${coaching ? 'data-task="coach"' : ''} ${coaching && value >= 100 ? 'disabled' : ''} style="background-image:linear-gradient(90deg, #051913f5, #081e19b0 49%, #10261c1c),url(assets/${scene.image}.webp)">
            <span><b>${scene.title}</b><small data-private>${coaching ? growth : note}</small></span>${icon('chevron', 22)}
          </button>`
          })
          .join('')}</div>
        <button class="retake-back">돌아가기</button>
      </section>`,
      )
      popup.querySelector('.retake-back').onclick = () => onBack()
      for (const b of popup.querySelectorAll('[data-retake]'))
        b.onclick = () => {
          if (staleSeason()) return location.reload()
          const i = Number(b.dataset.retake)
          if (!select(state, i)) return
          save()
          render()
          round(i)
        }
    }

    function round(i) {
      const scene = scenes[i]
      const r = record(state, i)
      const [min, max] = scene.range
      show(
        coaching ? '원포인트 레슨' : '그날의 한 타',
        `<section class="retake">
        <div class="retake-title">
          <b>${scene.title}</b>
          <button class="retake-swap">장면 변경 ${icon('down', 18)}</button>
        </div>
        ${course(i)}
        <div class="retake-message" data-private role="status"><strong></strong><span></span></div>
        <div class="retake-control" data-amp-block>
          <button aria-label="${['왼쪽으로 1 m', '1 m 짧게', '5 cm 짧게'][i]}">${icon(i ? 'minus' : 'left')}</button>
          <div><output for="retake-range"></output>
            <input id="retake-range" type="range" min="${min}" max="${max}" value="${r.last?.setting ?? scene.neutral}" aria-label="${i ? '보낼 거리' : '조준 방향'}">
          </div>
          <button aria-label="${['오른쪽으로 1 m', '1 m 길게', '5 cm 길게'][i]}">${icon(i ? 'plus' : 'chevron')}</button>
        </div>
        <button class="primary retake-shot" ${coaching ? 'data-task="coach"' : ''}><span></span>${icon('arrow', 21)}</button>
        <div class="retake-footer">
          <button class="retake-back">${icon('left', 18)} 돌아가기</button>
          <small data-private>${coaching ? '첫 샷에 ' + scene.skill + ' +1' : gain(state, i) ? improvement(state, i) + ' · 오차 감소' : scene.training + ' 훈련으로 오차 감소'}</small>
        </div>
      </section>`,
      )
      const root = popup.querySelector('.retake')
      const find = (s) => root.querySelector(s)
      const range = find('input'),
        strike = find('.retake-shot')
      const [less, more] = root.querySelectorAll('.retake-control button')
      const previous = find('.retake-old'),
        trace = find('.retake-path')
      const ball = find('.retake-ball'),
        dot = find('.retake-dot'),
        guide = find('.retake-aim')
      const present = () => popup.open && root.isConnected
      let busy = false,
        coached = false,
        result
      find('.retake-swap').onclick = list
      find('.retake-back').onclick = () => onBack()

      function message(title, body, success = false) {
        const head = find('strong'),
          detail = find('.retake-message span')
        if (head.textContent !== title) head.textContent = title
        if (detail.textContent !== body) detail.textContent = body
        root.classList.toggle('is-won', success)
      }
      function place(node, x, y) {
        node.setAttribute('cx', x)
        node.setAttribute('cy', y)
      }
      function paint(path, shot, t) {
        const sink = i === 2 && won(i, shot.error)
        const error = sink ? 0 : shot.error
        const u = Math.min(1, t / (sink ? 0.87 : 1))
        const progress = 1 - (1 - u) ** (i === 2 ? 1.6 : 2.1)
        const pts = Array.from({ length: 61 }, (_, j) => point(i, error, (progress * j) / 60))
        path.setAttribute('d', 'M' + pts.join(' L'))
        if (path !== trace) return
        place(ball, ...pts.at(-1))
        const radius = (i === 2 ? 9 : 7.5) - 3 * progress
        ball.setAttribute('r', radius * (sink ? Math.min(1, (1 - t) / 0.13) : 1))
      }
      function aim(v) {
        if (busy) return
        result = null
        range.value = v
        const n = range.valueAsNumber
        const label = scene.setup(n)
        find('output').textContent = label
        range.setAttribute('aria-valuetext', label)
        less.disabled = n === min
        more.disabled = n === max
        trace.removeAttribute('d')
        const before = r.last
        if (before) paint(previous, before, 1)
        const end = scene.target.map(
          (v, k) => v + scene.scale[k] * (n - scene.neutral) * (i === 2 ? 5 : 1),
        )
        guide.setAttribute('d', 'M' + scene.start + ' L' + end)
        place(dot, ...end)
        dot.style.display = ''
        place(ball, ...scene.start)
        ball.setAttribute('r', i === 2 ? 9 : 7.5)
        const trained = before?.setting === n && state.stats[i] > before.skill
        let hint = scene.hint
        if (trained)
          hint = `지난 샷 이후 ${scene.skill} +${state.stats[i] - before.skill}. 같은 샷으로 비교해 보세요.`
        else if (before && before.setting !== n)
          hint = '금빛 점선은 지난 샷, 흰 점선은 이번 조준선이에요.'
        else if (before && !won(i, before.error))
          hint =
            '지난 샷은 ' + offset(i, before.error) + '. ' + scene.adjust[Number(before.error > 0)]
        message(scene.task, hint)
        strike.disabled = false
        if (!strike.querySelector('span')) strike.innerHTML = '<span></span>' + icon('arrow', 21)
        strike.querySelector('span').textContent = trained ? '같은 조건으로 치기' : scene.action
      }
      function finish(shot, previousShot) {
        busy = false
        result = shot
        strike.disabled = range.disabled = false
        less.disabled = shot.setting === min
        more.disabled = shot.setting === max
        const ok = won(i, shot.error)
        const label = offset(i, shot.error)
        const progress = compare(i, shot, previousShot, r.first)
        const prompt = ok ? scene.line : scene.adjust[Number(shot.error > 0)]
        message(ok ? scene.success + ' · ' + label : label, progress + prompt, ok)
        if (coached) {
          const gainText = scene.skill + ' ' + shot.skill + ' → ' + (shot.skill + 1)
          find('.retake-footer small').textContent = gainText + ' · 레슨 완료'
          message(
            ok ? scene.success : label,
            ok ? scene.line : '같은 조준으로 한 번 더 쳐 볼까요?',
            ok,
          )
        }
        shotResultViewed()
        if (ok) playCue(i === 2 ? 'cup' : 'birdie')
        else if (coached) playCue('confirm')
        if (coached && !ok) {
          strike.textContent = '같은 조준으로 다시 치기'
          return
        }
        strike.textContent = ok ? '다른 장면 고르기' : '다시 조준하기'
      }
      range.oninput = () => aim(range.value)
      function nudge(by) {
        if (busy) return
        aim(range.valueAsNumber + by)
        shotSetupChanged()
      }
      less.onclick = () => nudge(-1)
      more.onclick = () => nudge(1)
      aim(range.value)
      practiceStarted()
      let played = false
      strike.onclick = () => {
        if (!present() || busy) return
        if (staleSeason()) return location.reload()
        if (result && coached && !won(i, result.error)) aim(range.value)
        if (result) {
          if (won(i, result.error)) return list()
          aim(range.value)
          return range.focus({ preventScroll: true })
        }
        const previousShot = r.last
        coached = coaching
        const shot = play(state, i, range.valueAsNumber, coached)
        if (!shot) return
        if (played) practiceStarted(true)
        played = true
        shotPlayed()
        const now = Date.now()
        const milestones = activityMilestones(now)
        if (coached) Training.practice(state, now, 'lesson')
        coaching = false
        if (save()) milestones()
        render()
        if (!reducedMotion.matches || (!coached && !won(i, shot.error)))
          swingSound(0, ['driver', 'iron', 'putt'][i])
        busy = true
        strike.disabled = range.disabled = less.disabled = more.disabled = true
        strike.textContent = '공을 따라가는 중…'
        guide.removeAttribute('d')
        dot.style.display = 'none'
        const start = performance.now()
        function frame(now) {
          if (!present()) return
          const t = reducedMotion.matches ? 1 : Math.max(0, Math.min(1, (now - start) / 1300))
          paint(trace, shot, t)
          if (t < 1) requestAnimationFrame(frame)
          else finish(shot, previousShot)
        }
        frame(start)
      }
    }
  }
  return { open, summary, archive, select, play, canCoach }
})()
if (typeof module !== 'undefined') module.exports = ReturnShot
