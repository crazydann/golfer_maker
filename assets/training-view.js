'use strict'

const TrainingView = (() => {
  const { skills, read, rhythm, day } = Training
  const glyphs = ['wind', 'fitness', 'balanced', 'putt', 'calm']
  const drills = ['어깨 회전 늘리기', '하체 지지력 키우기', '어드레스 정렬하기', '퍼트 거리 맞추기', '샷 전 호흡 가다듬기']
  const duration = (ms) => {
    const t = Math.ceil(ms / 1000)
    return [Math.floor(t / 3600) + '시간', Math.floor(t / 60) % 60 + '분', t % 60 + '초']
      .filter((value) => !value.startsWith('0'))
      .join(' ')
  }
  function teaser(now, session = read(state, now)) {
    const { rows, job, available } = session
    if (job) {
      const name = skills[job.index].name
      if (job.ready) return name + ' · 완료 확인'
      return name + ' · ' + duration(job.end - now) + ' 남음'
    }
    const restore = rows.findIndex((row) => row.lost)
    if (restore >= 0) return skills[restore].name + ' · 1분 복습'
    const { count, discount } = rhythm(state, day(now))
    if (!available) return '전 종목 최고 레벨'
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

  // Keep the same KST date as the card or the start of the tournament.
  function applied(id, today = day(Date.now())) {
    if (!state.journey?.training) return ''
    const { bonus } = rhythm(state, today)
    const effects = [id + 1, 0, 4].flatMap((i) => {
      const row = Training.form(state, i, today)
      return row.active ? [skills[i].name + ' Lv.' + row.active] : []
    })
    if (bonus) effects.push('연습 보너스 · 버디 +' + bonus + '%p')
    if (!effects.length) return ''
    return `<div class="training-applied">${icon('activity', 18)}<span>${effects.join(' · ')} 반영</span></div>`
  }

  function week(today) {
    const { count, bonus, discount } = rhythm(state, today)
    const days = state.journey?.training?.days || []
    const stamps = Array.from({ length: 7 }, (_, i) => {
      const date = today - 6 + i
      const done = days.includes(date)
      const { label, weekday } = g.life.dateInfo(date)
      return `<span class="${done ? 'practised' : ''}" aria-label="${label} ${done ? '연습 완료' : '연습 전'}">
        <i>${done ? icon('check', 17) : ''}</i>${i === 6 ? '오늘' : weekday}</span>`
    }).join('')
    const target = count < 3 ? 3 : 5
    const benefit = bonus
      ? `버디 +${bonus}%p · 훈련 시간 −${discount}%`
      : '3일 달성 시 버디 +1%p · 시간 −10%'
    return `<section class="training-rhythm">
      <div><b>최근 7일 중 <strong>${count}일</strong></b>
        <small>${count >= 5 ? '최대 혜택 적용 중' : (target - count) + '일 더 연습'}</small></div>
      <div class="training-days">${stamps}</div>
      <p>${benefit}</p>
    </section>`
  }

  function choices({ rows, job }, index) {
    return skills.map(({ name }, i) => {
      const row = rows[i]
      return `<button data-do="skillPick" data-n="${i}" aria-pressed="${index === i}">
        ${icon(glyphs[i], 22)}${name}
        <small class="${row.lost ? 'faded' : ''}">${job?.index === i ? (job.ready ? '완료' : '진행 중') : (row.lost ? '↓ Lv.' : 'Lv.') + row.active}</small>
      </button>`
    }).join('')
  }

  function detail(index, row, today) {
    const { name, effect, maintain } = skills[index]
    const { level, lost, active, nextDay } = row
    const next = lost ? level : Math.min(5, level + 1)
    const levels = `Lv.${active}${active !== next ? ' → ' + next : ' · 최고'}`
    const hint = lost ? `배운 Lv.${level}은 그대로예요. 1분이면 감각을 되찾아요.`
      : nextDay && nextDay - today <= 2 ? `${g.life.dateInfo(nextDay).md}에 감각 −1단계 예정` : ''
    const segments = Array.from({ length: 5 }, (_, i) =>
      `<span class="${i < active ? 'earned' : i < level ? 'recover' : i === active ? 'target' : ''}"></span>`).join('')
    return `<div class="training-focus">
      <h3>${name} <small>${levels}</small></h3>
      <div class="training-meter" aria-hidden="true">${segments}</div>
      <b>${drills[index]}</b>
      <p>한 단계마다 ${effect}</p>
      ${hint ? `<p class="training-hint">${hint}</p>` : ''}
      <small>감각 유지 · ${maintain}</small>
    </div>`
  }

  function action(session, index, now) {
    const { rows, job } = session
    if (job) {
      const name = skills[job.index].name
      const level = rows[job.index].level + Number(!job.restore)
      const label = job.ready ? `${name} Lv.${level} ${job.restore ? '회복' : '완료'} 확인`
        : `${name} · ${duration(job.end - now)} 남음`
      return `<button class="primary" data-do="trainClaim" ${job.ready ? '' : 'disabled'}>${label}</button>
        <small>${job.ready ? '확인하면 실전에 반영되고 다음 훈련이 열려요.' : '앱을 닫아도 훈련은 계속돼요.'}</small>`
    }
    const row = rows[index]
    if (!row.duration) return '<small>이 종목의 최고 레벨을 달성했어요.</small>'
    return `<button class="primary" data-do="trainStart" data-n="${index}" data-day="${day(now)}">
        ${row.lost ? '복습' : '훈련'} 시작 · ${duration(row.duration)}
      </button>
      <small>한 번에 한 종목씩, 끝나면 직접 확인해 주세요.</small>`
  }

  function recommended(rows, today) {
    // Suggest a skill for the next playable hole, giving a lapsed skill priority.
    const card = Invite.card(state, today)
    const key = (card.ready ? card.current : card.next).id + 1
    const restore = rows.findIndex((row) => row.lost)
    if (restore >= 0) return restore
    if (rows[key].duration) return key
    return Math.max(0, rows.findIndex((row) => row.duration))
  }

  function open(selected, message = '') {
    if (state.phase !== 'plan') return
    const now = Date.now()
    const today = day(now)
    const session = read(state, now)
    const { rows, job } = session
    const index = selected ?? job?.index ?? recommended(rows, today)
    show('개인 훈련', `<section id="training" data-index="${index}" data-day="${today}">
      ${week(today)}
      <div class="training-picks" role="group" aria-label="훈련 종목">${choices(session, index)}</div>
      ${message ? `<div role="status" class="training-earned">${icon('check', 18)}${message}</div>` : ''}
      ${detail(index, rows[index], today)}
      <div class="training-action">${action(session, index, now)}</div>
      <details>
        <summary>훈련 효과와 감각 유지 ${icon('down', 17)}</summary>
        <p>개인 훈련이나 감각 유지 일정을 완료하면 연습한 날로 기록돼요. 니어핀, 퍼팅 연습, 샷 기록 저장, 원포인트 레슨도 포함해요. 하루 한 번, 한국 시간 기준이에요.</p>
        <p>최근 7일 중 3일 연습하면 버디 +1%p와 훈련 시간 10% 단축, 5일이면 버디 +2%p와 20% 단축을 받아요. 연속으로 하지 않아도 돼요.</p>
        <p>레벨별 훈련은 1분, 15분, 1시간, 4시간, 8시간이에요. 2단계부터 시작할 때의 할인율로 시간이 정해져요.</p>
        <p>종목별로 7일, 14일 쉬면 실전 감각만 한 단계씩 내려가요. 배운 레벨은 남아요. 1분 복습이나 관련 일정 한 번으로 회복할 수 있어요. 진행 중인 훈련은 직접 완료해 주세요.</p>
        <p>정규 대회와 하루 한 홀의 확률에 반영돼요. 하루 한 홀의 두 번째 공략이 과감한 선택이에요. 버디는 최대 97%, 보기는 최소 0%예요.</p>
      </details>
    </section>`)
  }

  function start(index, displayed) {
    const now = Date.now()
    if (displayed !== day(now) || !Training.start(state, index, now)) return open()
    save()
    render()
    open(index)
  }

  function claim() {
    const result = Training.claim(state, Date.now())
    if (!result) return open()
    save()
    playCue('confirm')
    render()
    const { index, level, restore } = result
    open(index, skills[index].name + ' Lv.' + level + (restore ? ' 회복' : ' 달성'))
  }

  function update(now, session) {
    const { job } = session
    for (const row of document.querySelectorAll('.training-link small, .training-clock'))
      row.textContent = teaser(now, session)
    const panel = popup.open && popup.querySelector('#training')
    if (panel) {
      const button = panel.querySelector('[data-do=trainClaim]')
      if (Number(panel.dataset.day) !== day(now) || (button && job && button.disabled === job.ready))
        open(Number(panel.dataset.index))
      else if (job && button?.disabled)
        button.textContent = skills[job.index].name + ' · ' + duration(job.end - now) + ' 남음'
    }
    return job && !job.ready ? (job.end - now) % 1000 || 1000 : Infinity
  }

  return {
    applied, link, teaser, update,
    actions: {
      training: () => open(),
      skillPick: (i) => {
        open(i)
        popup.querySelector(`[data-do=skillPick][data-n="${i}"]`).focus({ preventScroll: true })
      },
      trainStart: start,
      trainClaim: claim,
    },
  }
})()
