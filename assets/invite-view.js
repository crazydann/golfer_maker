'use strict'

const InviteView = (() => {
  const resultName = (value) => ['버디', '파', '보기'][value + 1]
  const skill = (hole) => g.activities[hole.id].stat
  const today = () => g.life.koreaDay(Date.now())
  function teaser(day) {
    const { current, tally } = Invite.card(state, day)
    return `서진과 ${current.number}번 홀 · 깃발 ${tally.carry + 1}개`
  }

  function link(day, compact = false) {
    if (state.phase !== 'plan') return ''
    const { ready, current, next, tally } = Invite.card(state, day)
    const course = ready ? current : next
    if (compact) return `<button data-do="invite" class="invite-link" data-hole="${course.id}">
      <span><b>하루 한 홀</b><small>${ready ? '서진과 · ' + current.number + '/9홀' : '오늘 완료'}</small></span>
      ${icon('chevron', 18)}
    </button>`
    const tip = ready
      ? current.number === 1
        ? '서진과 9홀 초청전'
        : `${current.number}번 홀 · 깃발 ${tally.carry + 1}개`
      : `내일 · ${next.name} 파${next.par}`
    return `<button data-do="invite" class="invite-link" data-hole="${course.id}">
      <span><b>하루 한 홀</b><small>${tip}</small></span>
      <span class="invite-count">${ready ? current.number + ' / 9' : icon('check', 17) + ' 오늘 완료'}${icon('chevron', 16)}</span>
    </button>`
  }

  function header({ ready, current, tally }) {
    const { id, number, par, name } = current
    const flag = ready ? '깃발 ' + (tally.carry + 1) + '개' : '오늘 완료'
    return `<div class="invite-course" style="background-image:url(assets/holes/${id}.webp)">
      <div><span>HOLE ${number} / 9</span><span>${icon(ready ? 'flag' : 'check', 16)}${flag}</span></div>
      <div><h3>${name}</h3><b>PAR ${par}</b></div>
    </div>`
  }

  function board({ holes, tally, ready }) {
    const progress = Array.from({ length: Invite.size }, (_, i) => {
      const won = tally.awards[i]
      if (won == null)
        return `<li ${ready && i === holes.length ? 'aria-current="step"' : ''}>${i + 1}</li>`
      const label = won > 0 ? '승' : won < 0 ? '패' : '무'
      return `<li class="played ${won > 0 ? 'mine' : won < 0 ? 'theirs' : ''}"><span class="sr-only">${i + 1}번 홀 </span>${label}</li>`
    }).join('')
    return `<div class="invite-board">
      <div><b>나 ${tally.mine}</b><span>${icon('flag', 16)} 획득한 깃발</span><b>서진 ${tally.theirs}</b></div>
      <ol aria-label="홀별 승부">${progress}</ol>
    </div>`
  }

  function options(card, day) {
    const { current, odds } = card
    return `<div class="invite-brief">
        <div><b>서진은 ${resultName(current.rival)}로 마쳤어요</b><span>${skill(current)} ${state.stats[current.id]}</span></div>
        <p>${current.text}</p>
      </div>
      ${OddsView.applied(current.id, day, true)}
      <div class="invite-lines">
        ${current.choices.map((label, i) => {
          const [birdie, par, bogey] = odds[i]
          return `<button data-do="invitePlay" data-day="${day}" data-n="${i}">
            <b><span class="invite-tactic">${i ? '과감' : '안전'}</span>${label}</b>
            <small>버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</small>
          </button>`
        }).join('')}
      </div>
      <small class="invite-caption">${current.number === 1 ? '서진보다 적게 치면 깃발을 얻어요.<br>' : ''}하루 한 번, 공략을 누르면 바로 쳐요.</small>`
  }

  function result(card, day) {
    const { current, holes, next, tally } = card
    const entry = holes.at(-1)
    const award = tally.awards.at(-1)
    const complete = holes.length === Invite.size
    const log = state.journey.invite
    const title = award > 0 ? `깃발 ${award}개 획득`
      : award < 0 ? `서진이 깃발 ${-award}개 획득`
        : complete ? '마지막 홀 무승부' : `무승부 · 깃발 ${tally.carry}개 이월`
    const verdict = tally.mine === tally.theirs ? '무승부' : tally.mine > tally.theirs ? '승리' : '패배'
    const first = complete && log.completed === 1
    const prize = first
      ? `<button class="invite-prize" data-do="equip" data-n="6" ${state.marker === 6 ? 'disabled' : ''}>
          ${Clubhouse.marker(6, 48)}<span><b>골든 나인 마커 획득</b>
          <small>${state.marker === 6 ? '선수 카드에 사용 중' : '선수 카드에 달기'}</small></span>
          ${icon(state.marker === 6 ? 'check' : 'chevron', 18)}</button>`
      : ''
    return `<div id="invite-result" role="status">
      <div class="invite-outcome">
        <b>나 ${resultName(entry.score)} · 서진 ${resultName(entry.rival)}</b>
        <strong>${title}</strong>
        <small>${current.choices[entry.pick]}</small>
      </div>
      ${complete ? `<div class="invite-final"><b>9홀 ${verdict} · ${tally.mine} 대 ${tally.theirs}</b>
        <span>${36 + tally.total}타 (${score(tally.total)})</span></div>` : ''}
      ${prize}
      <div class="invite-next">${icon('sunrise', 23)}
        <span>${day < entry.day ? '기기의 날짜를 확인해 주세요.' : complete ? '내일 새 9홀 시작' : '내일 ' + next.number + '번 홀 · 깃발 ' + (tally.carry + 1) + '개'}
        <b>${next.name} · 파${next.par} · ${skill(next)} 승부</b></span>
      </div>
    </div>`
  }

  function history(holes, label) {
    if (!holes?.length) return ''
    const { awards, total } = Invite.tally(holes)
    return `<details class="invite-history">
      <summary>${label} · ${score(total)} ${icon('down', 17)}</summary>
      <table>
        <thead><tr><th>홀</th><th>날짜</th><th>나</th><th>서진</th><th>깃발</th></tr></thead>
        <tbody>${holes.map((entry, i) => {
          const date = g.life.dateInfo(entry.day)
          const award = awards[i]
          return `<tr><th>${i + 1}</th><td><time datetime="${date.iso}">${date.iso.slice(5).replace('-', '/')}</time></td>
            <td>${resultName(entry.score)}</td><td>${resultName(entry.rival)}</td>
            <td>${award ? (award > 0 ? '나 ' : '서진 ') + Math.abs(award) : i + 1 === Invite.size ? '없음' : '이월'}</td></tr>`
        }).join('')}</tbody>
      </table>
    </details>`
  }

  function open() {
    if (state.phase !== 'plan') return
    const day = today()
    const card = Invite.card(state, day)
    const log = state.journey?.invite
    const record = log?.completed
      ? `<small class="invite-record">${log.completed}회 완주 · ${log.wins}승 · 개인 최고 ${36 + log.best}타</small>`
      : ''
    show('하루 한 홀', `<section id="invite">
      ${header(card)}
      ${board(card)}
      ${card.ready ? options(card, day) : result(card, day)}
      ${record}
      ${history(card.holes, '이번 스코어카드')}
      ${history(card.previous, '지난 스코어카드')}
      <details class="invite-rules">
        <summary>초청전 규칙과 보상 ${icon('down', 17)}</summary>
        <p>가상 동반자 서진과 하루 한 홀씩 돌아요. 더 적은 타수로 홀을 마치면 깃발을 얻고, 9홀 동안 깃발을 더 많이 모으면 이겨요.</p>
        <p>비기면 깃발은 다음 홀로 넘어가요. 9번 홀까지 비긴 깃발은 누구도 가져가지 않아요.</p>
        <p>선수의 기량과 컨디션이 확률에 반영돼요. 체력을 쓰지 않고 훈련 일정과 정규 대회 성적도 그대로예요.</p>
        <p>한국 시간 자정에 다음 홀이 열려요. 며칠 쉬어도 진행 상황은 유지돼요.</p>
      </details>
      ${log?.completed ? '' : `<div class="invite-gift">${Clubhouse.marker(6, 32)} 첫 9홀 완주 시 골든 나인 마커</div>`}
    </section>`)
  }

  function play(pick, day) {
    const now = Date.now()
    const milestones = activityMilestones(now)
    const entry = Invite.play(state, day, pick, now)
    if (!entry) return open()
    Training.practice(state, now, 'hole')
    const saved = save()
    render()
    const { current } = Invite.card(state, day)
    if (saved) {
      usage.record('daily_hole_completed')
      if (current.number === Invite.size) usage.record('daily_series_completed')
      milestones()
    }
    if (autoSwing && !reducedMotion.matches) {
      playSwing(current.id, entry.score, Boolean(pick), undefined, {
        number: current.number,
        restore: open,
      })
    } else {
      playCue(entry.score === -1 ? 'birdie' : 'confirm')
      open()
    }
  }

  function midnight() {
    if (popup.querySelector('#invite')) return open()
    const row = popup.querySelector('.invite-link')
    if (row) {
      row.outerHTML = link(today())
      DailyActions.paint(popup)
    }
  }
  return { link, teaser, midnight, actions: { invite: open, invitePlay: play } }
})()
