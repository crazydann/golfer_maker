'use strict'

const TrainingView = (() => {
  const { skills, read, rhythm, day, effect, maxLevel } = Training
  const glyphs = ['wind', 'fitness', 'balanced', 'putt', 'calm']
  const drills = ['어깨 회전 늘리기', '하체 지지력 키우기', '어드레스 정렬하기', '퍼트 거리 맞추기', '샷 전 호흡 가다듬기']
  const duration = (ms) => {
    const t = Math.ceil(ms / 1000)
    return [Math.floor(t / 3600) + '시간', Math.floor(t / 60) % 60 + '분', t % 60 + '초']
      .filter((value) => !value.startsWith('0'))
      .join(' ')
  }
  function countdown(now, session) {
    const job = session.jobs[session.readyCount]
    return job ? skills[job.index].name + ' · ' + duration(job.end - now) + ' 남음' : ''
  }

  function teaser(now, session = read(state, now)) {
    const { rows, jobs, available, readyCount, startCount } = session
    if (readyCount) return readyCount === 1 ? skills[jobs[0].index].name + ' · 완료 확인' : `${readyCount}종목 완료 확인`
    if (session.behind) return '기기 시간 확인 필요'
    if (session.styleReady) return '플레이 스타일 선택 가능'
    if (jobs.length) return startCount ? `진행 중 ${jobs.length} · 시작 가능 ${startCount}` : countdown(now, session)
    const restore = rows.findIndex((row) => row.lost)
    if (restore >= 0) return skills[restore].name + ' · 1분 복습'
    const { count, discount } = rhythm(state, day(now))
    if (!available) {
      const next = rows.filter(r => r.goal).sort((a, b) => a.level - b.level)[0]
      return next ? goalHint(session.year, next.goal, day(now)) : '전 종목 최고 레벨'
    }
    if (session.style) return session.style.name + ' · 집중 훈련'
    if (discount) return count + '일 연습 · 시간 −' + discount + '%'
    return count ? '최근 7일 중 ' + count + '일 연습' : '1분부터 시작'
  }

  function link(now) {
    if (state.phase !== 'plan') return ''
    return `<button data-do="training" class="training-link">
      ${icon('activity', 24)}
      <span><b>개인 훈련</b><small>${teaser(now)}</small></span>
      ${icon('chevron', 18)}
    </button>`
  }

  function week(today) {
    const { count, bonus, discount } = rhythm(state, today)
    const days = state.journey?.training?.days || []
    const stamps = Array.from({ length: 7 }, (_, i) => {
      const date = today - 6 + i
      const done = days.includes(date)
      const { label, weekday } = g.life.dateInfo(date)
      return `<span class="${done ? 'practised' : ''}" role="img" aria-label="${label} ${done ? '연습 완료' : '연습 전'}">
        <i>${done ? icon('check', 17) : ''}</i>${i === 6 ? '오늘' : weekday}</span>`
    }).join('')
    // Days also roll out of this window, so a fixed "N more days" would be misleading.
    const target = count < 3 ? '3일 목표' : count < 5 ? '5일 목표' : '최대 혜택'
    return `<section class="training-rhythm">
      <div><b>최근 7일 중 <strong>${count}일</strong> 연습</b><small>${target}</small></div>
      <div class="training-days">${stamps}</div>
      <p>${bonus ? `버디 +${bonus}%p · 훈련 시간 −${discount}%` : '3일 달성 시 버디 +1%p · 시간 −10%'}</p>
    </section>`
  }

  function choices({ rows }, index) {
    return skills.map(({ name }, i) => {
      const { active, lost, job } = rows[i]
      const label = job ? (job.ready ? '완료' : '진행 중') : (lost ? '↓ ' : '') + 'Lv.' + active
      return `<button data-do="skillPick" data-n="${i}" aria-pressed="${index === i}">
        ${icon(glyphs[i], 22)}${name}
        <small class="${job?.ready ? 'ready' : lost && !job ? 'faded' : ''}">${label}</small>
      </button>`
    }).join('')
  }

  // This is the maximum effect of this skill alone. The course card applies
  // the probability caps together with the player's other bonuses.
  function benefit(index, before, after) {
    const label = index === 4 ? '모든 홀 보기' : index === 0
      ? '과감한 공략 버디' : `파${g.holes[index - 1].par} 버디`
    const amount = (n) => n ? (index === 4 ? '−' : '+') + n : '0'
    return `<p class="training-effect">${label} 최대
      <strong>${before === after ? '' : amount(before) + ' → '}${amount(after)}%p</strong></p>`
  }

  function goalHint(year, goal, today) {
    const log = state.journey?.training
    if (year.field < goal.field && log?.field?.last !== today) return '실전 연습 · 니어핀 한 번'
    if (year.practice < goal.practice && log?.days?.at(-1) !== today) return '오늘의 연습 · 퍼팅 한 번'
    if (year.field < goal.field) return '실전 ' + (goal.field - year.field) + '일 더'
    if (year.practice < goal.practice) return '연습 ' + (goal.practice - year.practice) + '일 더'
    return g.life.dateInfo(today + goal.elapsed - year.elapsed).md + ' · Lv.' + goal.level + ' 열림'
  }

  function requirements({ year }, { goal, locked, job, lost }) {
    if (!goal || job || lost) return ''
    const target = (label, n, total) => `<span class="${n >= total ? 'met' : ''}">
      ${label}<b>${n >= total ? icon('check', 14) : n + '/'}${total}일</b></span>`
    return `<div class="training-goal">
      <b>Lv.${goal.level} 승급 ${locked ? '조건' : '준비 완료'}</b>
      <div>${target('육성', year.elapsed, goal.elapsed)}
        ${target('연습', year.practice, goal.practice)}${target('실전', year.field, goal.field)}</div>
    </div>`
  }

  function detail(index, session, today, receipt) {
    const { name, maintain } = skills[index]
    const row = session.rows[index]
    const { level, lost, active, nextDay, job, power } = row
    const target = job ? level + Number(!job.restore) : lost ? level : Math.min(maxLevel, level + 1)
    const block = Math.floor(((receipt ? level : target) - 1) / 5) * 5
    const segments = Array.from({ length: 5 }, (_, i) => {
      const n = block + i
      const part = n < active ? 'earned' : n < level ? 'recover' : n < target ? 'target' : ''
      return `<span class="${part}"></span>`
    }).join('')
    const levels = lost ? `실전 Lv.${active} · 배운 Lv.${level}`
      : active === maxLevel ? `Lv.${maxLevel} · 마스터` : `Lv.${active} → Lv.${target}`
    const title = receipt
      ? `<h3>${icon('medal', 24)}${name} Lv.${level} ${receipt.restore ? '회복' : '달성'}</h3>`
      : `<h3>${name} <small>${levels}</small></h3>`
    const warning = !job && nextDay && nextDay - today <= 2
      ? `<p class="training-hint">${g.life.dateInfo(nextDay).md}에 감각 −1단계 예정</p>` : ''
    const activities = maintain.split(' · ').map((activity) => `<span>${activity}</span>`).join(' · ')
    const boost = Training.boosts.find(n => n > level)
    const hint = boost && level >= 5 && !lost && !job
      ? `Lv.${boost}에서 효과 강화` : '감각 유지 · ' + activities
    return `<div class="training-focus${receipt ? ' training-earned' : ''}" ${receipt ? 'role="status"' : ''}>
      ${title}
      <div class="training-meter" aria-hidden="true">${segments}</div>
      ${receipt || level >= 5 ? '' : `<b>${drills[index]}</b>`}
      ${receipt ? benefit(index, receipt.before, power) : benefit(index, power, effect(target))}
      ${warning}
      <small>${hint}</small>
      ${requirements(session, row)}
    </div>`
  }

  const pad = (n) => String(n).padStart(2, '0')
  function clock(ms) {
    const seconds = Math.ceil(ms / 1000)
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':')
  }
  function moment(time, now) {
    const date = day(time) - day(now)
    const label = date === 0 ? '오늘' : date === 1 ? '내일' : g.life.dateInfo(day(time)).md
    return label + ' ' + new Date(time + 9 * 3600000).toISOString().slice(11, 19)
  }
  const finish = (end, now) => moment(end, now) + ' 완료 · 한국 시간'

  function action(session, index, now) {
    const { rows, jobs, year } = session
    const row = rows[index]
    const job = row.job
    if (job) {
      const name = skills[job.index].name
      const level = rows[job.index].level + Number(!job.restore)
      if (!job.ready)
        return `<button class="primary" data-do="trainClaim" data-n="${index}" disabled>
          ${name} ${job.restore ? '복습' : '훈련'} 중 <span>${clock(job.end - now)}</span></button>
          <small class="training-time">${finish(job.end, now)}</small>`
      return `<button class="primary" data-do="trainClaim" data-n="${index}">
          ${name} Lv.${level} ${job.restore ? '회복' : '완료'} 확인</button>
        <small>확인하면 실전에 반영돼요.</small>`
    }
    // A clock set back cannot finish a new session early.
    if (session.behind)
      return `<p class="training-hint training-behind" role="status">기기 시간이 마지막 훈련 기록보다 이전이에요.
        날짜와 시간을 자동 설정으로 맞춰 주세요.</p>
        <small>시간이 맞다면 ${moment(session.resume, now)}부터 시작할 수 있어요 · 한국 시간</small>`
    if (!row.duration) {
      const wait = row.locked ? `<small>${goalHint(year, row.goal, day(now))}</small>` : ''
      if (!session.startCount && !jobs.length) {
        if (wait) return wait
        return rows.every(r => r.level === maxLevel)
          ? '<small>모든 종목에서 마스터 레벨을 달성했어요.</small>'
          : '<small>다른 종목의 승급 조건을 확인해 보세요.</small>'
      }
      const next = recommended(session, day(now))
      return `${wait}<button class="primary" data-do="trainNext" data-task="skillPick" data-n="${next}">
        다음 종목 · ${skills[next].name} 보기 ${icon('chevron', 19)}</button>`
    }
    const label = row.lost ? '감각 회복 · 1분 복습' : `Lv.${row.level + 1} 훈련 시작 · ${duration(row.duration)}`
    return `<button class="primary" data-do="trainStart" data-n="${index}" data-day="${day(now)}">
        ${label}
      </button>
      <small>${row.focused && !row.lost && row.level
        ? session.style.name + ' 집중 훈련 · 시간 10% 추가 단축' : '다른 종목도 동시에 훈련할 수 있어요.'}</small>`
  }

  function recommended({ rows, jobs, readyCount, startCount }, today) {
    // Follow the dot to a result or an open skill. A running timer is
    // the default only when there is no action left.
    if (readyCount || !startCount) return jobs[0]?.index ?? Math.max(0, rows.findIndex(r => r.level < maxLevel))
    const restore = rows.findIndex((row) => row.lost && row.canStart)
    if (restore >= 0) return restore
    const card = Invite.card(state, today)
    const key = (card.ready ? card.current : card.next).id + 1
    return rows[key].canStart ? key : rows.findIndex((row) => row.canStart)
  }

  // Saving a different lesson clones the training log. Hold one local token
  // per skill and milestone for this golfer, independent of clone identity.
  const milestoneKeys = new WeakMap()
  function milestoneKey(kind, index, stamp) {
    if (!milestoneKeys.has(state)) milestoneKeys.set(state, { ready: [], recovery: [] })
    const keys = milestoneKeys.get(state)[kind]
    if (!keys[index] || keys[index].stamp !== stamp) keys[index] = { stamp }
    return keys[index]
  }
  // A skill's timer survives save clones. Parallel skills can share a start
  // time, so use both locally. Only the detailed adapter’s scoped ID may leave.
  const trainingContext = job => ({ trainingKey: job.start * skills.length + job.index })

  function watchAction({ job, lost }, index) {
    const log = state.journey?.training
    const behind = popup.querySelector('.training-behind')
    if (job?.ready) {
      observeMilestone(popup.querySelector('[data-do=trainClaim]:enabled'), milestoneKey('ready', index, job.end),
        () => usage.record('training_ready_seen', trainingContext(job)))
    } else if (behind) {
      // Once per opened panel, however often the clock or plan refreshes.
      observeMilestone(behind, $('training'), () => usage.record('training_clock_blocked'))
    } else if (lost && !job) {
      observeMilestone(popup.querySelector('[data-do=trainStart]'), milestoneKey('recovery', index, log.skills[index].day),
        () => usage.record('form_recovery_offered'))
    }
  }

  function styleLink({ style, styleReady, year }) {
    const info = style ? `${style.name} ${style.rank}단계` : styleReady ? '선택 가능' : '5가지 강점'
    return `<button data-do="trainStyles" class="training-style-link">
      ${icon('medal', 23)}
      <span><b>플레이 스타일</b>
        <small>${year.elapsed ? `육성 ${year.elapsed}일째 · 실전 ${year.field}일` : '첫 연습부터 1년간 키워 보세요'}</small>
      </span>
      <strong>${info}</strong>${icon('chevron', 16)}</button>`
  }

  function styleCard(option, session, today) {
    const { index, name, rank, selected, count, label, pair, level, nextDays, nextLevel } = option
    const skillsText = pair.map(i => skills[i].name).join(' · ')
    const status = rank ? `${rank}단계` : '준비 중'
    const daysLeft = count >= nextDays ? '달성' : `${count}/${nextDays}일`
    const skillLeft = level >= nextLevel ? '달성' : '필요'
    const next = nextLevel
      ? `<small>${rank + 1}단계 목표 · ${label} ${daysLeft}<br>두 종목 중 하나 Lv.${nextLevel} ${skillLeft}</small>`
      : `<small>${label} ${count}일 · 최고 단계 달성</small>`
    const selectable = !session.behind && option.canSelect
    const select = selectable
      ? `<button data-do="trainStylePick" data-n="${index}" data-day="${today}" aria-label="${name} 선택">선택</button>`
      : selected ? `<strong>${icon('check', 15)} 적용 중</strong>` : ''
    return `<section class="style-card">
      <div><h3>${name} <small>${status}</small></h3>${select}</div>
      <b>${rank ? '' : '해금 시 '}${option.effect}${rank || 1}%p</b>
      <p>집중 훈련 · ${skillsText}</p>
      <div>${next}</div>
    </section>`
  }

  function stylesPanel() {
    if (state.phase !== 'plan') return
    const refreshing = popup.open && popup.querySelector('#play-styles')
    const now = Date.now()
    const today = day(now)
    const session = read(state, now)
    const locked = state.journey?.training?.style?.day === today
    const hint = session.behind ? '기기 시간을 확인해 주세요.' : locked
      ? '오늘 선택을 마쳤어요. 내일부터 바꿀 수 있어요.'
      : '하루 한 번, 한 가지를 선택해요. 바꾸기 전까지 유지돼요.'
    show('플레이 스타일', `<div id="play-styles" data-day="${today}" data-behind="${session.behind}">
      <p role="status">${hint}</p>
      <small>집중 훈련 두 종목의 시간이 10% 더 짧아져요. 해당 활동을 한 날과 훈련 레벨에 따라 5단계까지 성장해요.</small>
      ${session.options.map(t => styleCard(t, session, today)).join('')}
    </div>`)
    if (!refreshing) observeMilestone(popup.querySelector('#play-styles > p'), $('play-styles'),
      () => usage.record('play_styles_viewed'))
  }

  function chooseStyle(index, displayed) {
    const now = Date.now()
    const draft = trainingDraft()
    if (displayed !== day(now) || !Training.selectStyle(draft, index, now)) {
      usage.record('play_style_blocked')
      return stylesPanel()
    }
    if (!commitAction(draft, `[data-do=trainStylePick][data-n="${index}"]`)) return
    usage.record('play_style_selected')
    playCue('confirm')
    render()
    menuBack()
    toast(PlayStyles.chosen(state.journey.training).name + ' 스타일을 적용했어요.')
  }

  function roadmap() {
    const rows = Training.milestones.map(m => `<tr><th scope="row">Lv.${m.level}</th>
      <td>${m.elapsed}일</td><td>${m.practice}일</td><td>${m.field}일</td></tr>`).join('')
    return `<table class="training-road">
      <caption>주요 레벨별 훈련 시작 조건</caption>
      <thead><tr><th>목표</th><th>육성</th><th>연습</th><th>실전</th></tr></thead>
      <tbody>${rows}</tbody></table>`
  }

  function open(selected, receipt) {
    if (state.phase !== 'plan') return
    const now = Date.now()
    const today = day(now)
    const session = read(state, now)
    const index = selected ?? recommended(session, today)
    const content = `<div class="training-plan" data-index="${index}" data-day="${today}" data-ready="${session.readyCount}" data-behind="${session.behind}">
      ${week(today)}
      <div class="training-picks" role="group" aria-label="훈련 종목">${choices(session, index)}</div>
      ${detail(index, session, today, receipt)}
      <div class="training-action">${action(session, index, now)}</div>
      ${styleLink(session)}
    </div>`
    const plan = popup.open && popup.querySelector('.training-plan')
    if (plan) {
      // An automatic unlock should not dismiss the rules or take the keyboard
      // away from someone reading them. Only replace the changing part.
      const rules = plan.nextElementSibling
      const top = rules.getBoundingClientRect().top
      const focus = plan.contains(document.activeElement)
      plan.outerHTML = content
      DailyActions.paint(popup)
      watchAction(session.rows[index], index)
      if (focus)
        popup.querySelector(`[data-do=skillPick][data-n="${index}"]`).focus({ preventScroll: true })
      if (rules.open && popup.scrollTop > 0)
        popup.scrollTop += rules.getBoundingClientRect().top - top
      return
    }
    show('개인 훈련', `<section id="training">${content}
      <details>
        <summary>1년 성장 목표와 훈련 규칙 ${icon('down', 17)}</summary>
        <p>첫 연습일이 육성 1일째예요. 시즌이 바뀌거나 쉬어도 쌓은 날은 유지돼요. 365일이 지난 뒤에도 계속 도전할 수 있어요.</p>
        <p>개인 훈련이나 감각 유지 일정을 완료하면 연습일이 쌓여요. 니어핀, 퍼팅 연습, 샷 기록 저장, 오늘의 한 수나 원포인트 레슨, 하루 한 홀 중 하나를 하면 실전일과 연습일이 함께 쌓여요. 각각 한국 날짜로 하루 한 번이에요.</p>
        ${roadmap()}
        <p>최근 7일 중 3일 연습하면 버디 +1%p와 훈련 시간 10% 단축, 5일이면 버디 +2%p와 20% 단축을 받아요. 연속으로 하지 않아도 돼요.</p>
        <p>Lv.1~5는 1분, 15분, 1시간, 4시간, 8시간이에요. Lv.6부터는 9~24시간이 걸려요. Lv.2부터 시작할 때의 할인율로 시간이 정해져요. 여러 종목을 동시에 진행할 수 있어요.</p>
        <p>Lv.5까지 한 단계마다, 이후 Lv.10·20·35·50에 효과가 1%p씩 커져요. 대회, 하루 한 홀, 친구 대결에서 홀과 공략에 따라 달라져요. 버디는 최대 97%, 보기는 최소 0%예요.</p>
        <p>7일, 14일 쉬면 한 단계씩 실전 감각과 효과가 떨어져요. 배운 레벨은 남아요. 1분 복습, 관련 일정이나 실전 활동으로 회복해요. 이미 훈련 중이라면 완료를 확인하세요.</p>
      </details>
    </section>`)
    watchAction(session.rows[index], index)
  }

  function start(index, displayed) {
    const now = Date.now()
    const draft = trainingDraft()
    if (displayed !== day(now) || !Training.start(draft, index, now)) return open()
    if (!commitAction(draft, '[data-do=trainStart]')) return
    usage.record('training_started', trainingContext(draft.journey.training.jobs.at(-1)))
    playCue('start')
    render()
    open(index)
  }

  // Only the current training dialog can qualify its own return to Home.
  // Neither a saved receipt nor a later sign-in can replay this opportunity.
  let pendingGuide, offeredSession
  function guideAfterClaim() {
    pendingGuide?.abort()
    const session = usage.memberGuideSession?.()
    const panel = $('training')
    if (!session || offeredSession === session || !panel || !popup.open ||
        !Routine.isToday() || document.hidden || location.hash || location.search) return

    const guard = new AbortController()
    pendingGuide = guard
    const cancel = () => guard.abort()
    const once = { once: true, signal: guard.signal }
    document.addEventListener('visibilitychange', cancel, once)
    window.addEventListener('offline', cancel, once)
    window.addEventListener('pagehide', cancel, once)
    window.addEventListener('hashchange', cancel, once)
    popup.addEventListener('close', () => {
      cancel()
      const sameHome = () => !popup.open && panel.isConnected && !creating && state.phase === 'plan' &&
        Routine.isToday() && !staleSeason() && usage.memberGuideSession() === session
      if (!sameHome()) return
      usage.onMemberGuideView('home', () => {
        if (!sameHome() || offeredSession === session) return
        offeredSession = session
        void usage.record('pilot_training_home_viewed')
      })
    }, once)
  }

  function claim(index) {
    const now = Date.now()
    const { rows } = read(state, now)
    const milestones = activityMilestones(now)
    const draft = trainingDraft()
    const result = Training.claim(draft, now, index)
    if (!result) return open()
    if (!commitAction(draft, '[data-do=trainClaim]')) return
    usage.record('training_claimed', trainingContext(rows[result.index].job))
    if (!result.restore) usage.record('skill_level_changed')
    milestones()
    guideAfterClaim()
    playCue(result.restore ? 'confirm' : 'reward')
    render()
    open(result.index, { restore: result.restore, before: rows[result.index].power })
  }

  function update(now, session) {
    for (const row of document.querySelectorAll('.training-link small'))
      row.textContent = teaser(now, session)
    for (const clock of document.querySelectorAll('.training-clock'))
      clock.textContent = countdown(now, session)
    const plan = popup.open && popup.querySelector('.training-plan')
    const styles = popup.open && popup.querySelector('#play-styles')
    if (styles && (Number(styles.dataset.day) !== day(now) || styles.dataset.behind !== String(session.behind)))
      stylesPanel()
    if (plan) {
      const index = Number(plan.dataset.index)
      const job = session.rows[index].job
      if (Number(plan.dataset.day) !== day(now) || Number(plan.dataset.ready) !== session.readyCount ||
          plan.dataset.behind !== String(session.behind))
        open(index)
      else if (job && !job.ready) {
        const timer = plan.querySelector('[data-do=trainClaim] span')
        if (timer) timer.textContent = clock(job.end - now)
      }
    }
    // An unclaimed result must not stop the other clocks.
    const next = session.jobs[session.readyCount]
    const wait = next ? (next.end - now) % 1000 || 1000 : Infinity
    // A clock behind the latest record unblocks by itself when it passes it.
    return session.behind ? Math.min(wait, session.resume - now) : wait
  }

  return {
    link,
    teaser,
    countdown,
    update,
    actions: {
      training: (index) => open(Number.isInteger(index) ? index : undefined),
      trainStyles: stylesPanel,
      trainStylePick: chooseStyle,
      skillPick: (i) => open(i),
      trainNext: (i) => open(i),
      trainStart: start,
      trainClaim: claim,
    },
  }
})()
