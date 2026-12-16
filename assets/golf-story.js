'use strict'

// One personal invitation, in the gap between check-ins. This view is read
// only until the player actively pins a path or plays a shot.
const GolfStory = (() => {
  const J = Journey
  const distance = (n) => n.toFixed(1) + '\u00a0m'
  const result = (n) => (n <= 0.1 ? '홀인원' : distance(n))
  const retry = (s) => ReturnShot.summary(s)
  const tasks = (s, id) => J.list(s, id, retry(s))
  const count = (s, id) => tasks(s, id).filter((t) => t.done).length
  const pending = (s) => J.interest(s)?.id
  const address = (s, i, duo) => {
    const available = J.courses.map((_, i) => i).filter((i) => J.unlocked(s, i))
    return Number.isInteger(i) && J.courses[i]
      ? i
      : (available.find((j) => !J.cleared(s, j, duo)) ?? available.at(-1))
  }
  function suggestion(s) {
    const shot = retry(s)
    if (shot && !shot.won) return 'return'
    if (J.improved(s) && [0, 1, 3].includes(s.checkin?.result?.id)) return 'swing'
    if (J.next(s, false) !== -1) return 'trip'
    if (J.next(s, true) !== -1) return 'team'
    if (s.near?.best > 3) return 'record'
    return J.improved(s) ? 'swing' : 'return'
  }
  function scene(s, id) {
    const p = J.path(id)
    if (!p)
      return {
        title: '나의 골프',
        tip: '가장 기대되는 순간을 골라 보세요.',
        cta: '버킷리스트 열기',
        glyph: 'flag',
        tag: '오늘의 초대',
        action: 'journey',
      }
    const common = { glyph: p.icon, tag: p.short, action: 'storyPlay', field: id }
    if (id === 'trip' || id === 'team') {
      const duo = id === 'team',
        i = address(s, null, duo),
        c = J.courses[i]
      const entry = J.card(s, i)
      const best = duo ? entry?.team : entry?.best
      return {
        ...common,
        title: duo
          ? best == null
            ? '서진의 초대'
            : best <= J.goal(i, true)
              ? '우리 팀의 기록'
              : '이번엔 붙여 볼까?'
          : c.name + ' 티타임',
        tip: duo ? c.name + ' · 내 공은 ' + J.goal(i, true) + ' m 안에' : c.time + ' · ' + c.title,
        cta: duo ? '한 팀으로 도전' : entry ? '여행 기록 보기' : '초대장 열기',
        image: 'assets/escape-' + i + '.svg',
      }
    }
    if (id === 'swing') {
      const ready = J.improved(s)
      const base = J.origin(s)
      const n = [0, 1, 3].reduce((n, i) => n + s.stats[i] - base.stats[i], 0)
      return {
        ...common,
        title: ready ? '첫날과 지금' : '나의 다음 스윙',
        tip: ready ? '파워·정확도·지구력 합계 +' + n : '고르게 훈련한 모습을 미리 보세요.',
        cta: ready ? '스윙 비교하기' : '훈련 예시 보기',
        image: 'assets/daily/range.webp',
      }
    }
    if (id === 'return') {
      const r = retry(s)
      return {
        ...common,
        title: r?.title || '딱 한 번 더 친다면',
        tip: r?.tip || '아직 생각나는 한 타를 골라 보세요.',
        cta: r && !r.won ? '다시 도전하기' : '장면 고르기',
        image:
          r?.stat === 2
            ? 'assets/putting.webp'
            : r?.stat === 1
              ? 'assets/holes/2.webp'
              : 'assets/holes/1.webp',
      }
    }
    const best = s.near?.record
    return {
      ...common,
      title: best <= 0.1 ? '홀인원을 한 번 더' : best <= 3 ? '나의 최단 거리' : '핀 옆에 붙이는 날',
      tip: best == null ? '핀에서 3 m 안에 도전하세요.' : '내 최고 기록 · ' + result(best),
      cta: '니어핀 도전',
      image: 'assets/holes/2.webp',
    }
  }
  function home() {
    const id = pending(state) || (state.journey?.focus === 'auto' ? suggestion(state) : null)
    const proposed = scene(state, id)
    if (id && pending(state)) proposed.tag = '버킷리스트 ' + count(state, id) + ' / 3'
    if (id === 'record' && state.journey?.pin && state.near?.record <= 3) {
      return { ...proposed, title: '나의 베스트 샷', cta: '기록 다시 보기', action: 'storyReplay' }
    }
    if (id === 'record' && state.near?.record > 3)
      return { ...proposed, action: 'journey', cta: '내 목표와 기록 보기' }
    return proposed
  }
  function pin() {
    const p = J.interest(state)
    return `<button class="story-pin" data-do="journey">${icon(p?.icon || 'flag', 18)}${p?.short || '나의 골프'}${icon('chevron', 14)}</button>`
  }
  function selector() {
    const selected = creating ? draftGoal : state.journey?.focus
    const options = J.paths.map((p) => {
      const n = creating ? 0 : count(state, p.id)
      return `<button class="dream" data-do="pickDream" data-field="${p.id}" aria-pressed="${p.id === selected}">
       ${icon(p.icon, 25)}<span><b>${p.title}</b><small>${p.detail}</small></span>
       ${p.id === selected ? icon('check', 20) : n ? `<small>${n}/3</small>` : icon('chevron', 16)}
      </button>`
    })
    show(
      '나의 골프',
      `<section class="dream-list">
      <h3>어떤 순간을 꿈꾸세요?</h3>
      <p>고른 관심사를 홈에서 먼저 보여 드려요.<br>나중에 바꿔도 쌓아 둔 기록은 그대로예요.</p>
      ${options.join('')}
      <button class="secondary full" data-do="pickDream" data-field="auto">플레이에 맞춰 추천받기${selected === 'auto' ? icon('check', 17) : ''}</button>
      ${creating ? '' : '<button class="dream-cancel" data-do="close">다음에 고르기</button>'}
    </section>`,
    )
  }
  function select(id) {
    const previous = creating ? draftGoal : state.journey?.focus
    if (creating) {
      draftGoal = id
      $('dream-label').textContent = J.path(id)?.short || '맞춤 추천'
      popup.close()
    } else if (J.choose(state, id)) {
      save()
      render()
      open()
    } else return
    if (previous !== id) usage.record('focus_selected')
  }
  function milestones(s, id) {
    const list = tasks(s, id)
    return `<div class="dream-tasks">
      <h3>버킷리스트 <small>${list.filter((m) => m.done).length} / 3</small></h3>
      ${list
        .map(
          (m) => `<div class="dream-task${m.done ? ' earned' : ''}">
        <i aria-hidden="true">${m.done ? icon('check', 17) : ''}</i>
        <span class="sr-only">${m.done ? '달성' : '진행 중'} </span>
        <span><b>${m.title}</b><small>${m.note}</small></span>
      </div>`,
        )
        .join('')}</div>`
  }
  function open(id) {
    const current = J.interest(state)
    const p =
      J.path(id) || current || (state.journey?.focus === 'auto' && J.path(suggestion(state)))
    if (!p) return selector()
    const feature = scene(state, p.id)
    const other = J.paths.filter((item) => item.id !== p.id)
    show(
      '나의 골프',
      `<section class="story-hub">
      <div class="story-heading"><span>${icon(p.icon, 19)}${p.short}</span>
      ${
        current === p || (!current && !id)
          ? '<button data-do="dreams">관심사 변경</button>'
          : `<button data-do="pickDream" data-field="${p.id}">홈에 두기</button>`
      }</div>
      <div class="story-cover"><img src="${feature.image}" alt=""><div>
        <h3>${feature.title}</h3><span>${feature.tip}</span>
      </div></div>
      <button class="primary" data-do="storyPlay" data-field="${p.id}">${feature.cta} ${icon('arrow', 21)}</button>
      ${p.id === 'record' && state.journey?.pin ? `<button class="trip-other" data-do="bestShot" data-n="-1">${icon('play', 18)}내 베스트 샷 다시 보기</button>` : ''}
      ${milestones(state, p.id)}
      <h3>다른 즐거움</h3>
      <div class="other-dreams">${other.map((t) => `<button data-do="storyPage" data-field="${t.id}">${icon(t.icon, 20)}${t.short}</button>`).join('')}</div>
      ${!current && !id ? '<small>최근 플레이에 맞춰 추천하고 있어요.</small>' : ''}
    </section>`,
    )
  }
  function play(id) {
    if (state.phase !== 'plan') return
    if (id === 'swing') return studio(state, () => open(id))
    if (id === 'return') return ReturnShot.open(() => open(id))
    if (id === 'trip' || id === 'team') return travel(null, id === 'team')
    if (id === 'record') return Clubhouse.actions.near()
    open()
  }
  function studio(s, onBack) {
    SwingStudio.open({
      ...J.comparison(s),
      onBack,
      show: (title, html) => show(title, html, state.phase === 'plan'),
    })
  }
  function link(s) {
    const p = J.interest(s)
    return `<button class="story-link" data-do="journey">
      ${icon(p?.icon || 'flag', 25)}
      <span><b>나의 골프</b><small>${p ? p.short + ' · 버킷리스트 ' + count(s, p.id) + '/3' : '버킷리스트와 관심사'}</small></span>${icon('chevron', 18)}</button>${album(s)}`
  }

  // One unobtrusive toggle on the result. If the album is full, make room
  // right here so the new shot is not lost while reviewing an older one.
  let lastShot
  function keepShot(container, target, receipt, trip) {
    lastShot = J.snapshot(state, target, receipt, trip)
    if (!lastShot) return
    container.querySelector('.near-end').insertAdjacentHTML('afterend', keepButton())
  }
  function keepButton() {
    const kept = J.favoriteIndex(state, lastShot) !== -1
    return `<button class="shot-keep" data-do="toggleFavorite" aria-pressed="${kept}" aria-label="이 샷 간직하기">
      ${icon('star', 19)}${kept ? '기록실에 간직한 샷' : '이 샷 간직하기'}</button>`
  }
  function saveFavorites() {
    if (save()) usage.record('favorite_changed')
  }
  function toggleFavorite() {
    const button = popup.querySelector('.shot-keep')
    if (!button || !lastShot) return
    const n = J.favoriteIndex(state, lastShot)
    if (n === -1 && J.favorites(state).length >= J.favoriteLimit) {
      let list = popup.querySelector('.shot-album')
      if (!list) {
        button.insertAdjacentHTML('afterend', album(state, true))
        list = button.nextElementSibling
      }
      list.open = true
      list.querySelector('summary').focus()
      return
    }
    const changed = n === -1 ? J.addFavorite(state, lastShot) : J.removeFavorite(state, n)
    if (!changed) return
    saveFavorites()
    button.outerHTML = keepButton()
    popup.querySelector('.shot-keep').focus({ preventScroll: true })
  }
  function album(s, full = false, confirm = -1) {
    const shots = J.favorites(s)
    if (!shots.length) return ''
    const index = graduates.indexOf(s)
    const editable = s === state && s.phase === 'plan'
    return `<details class="shot-album" ${full ? 'open' : ''}>
      <summary>${icon('star', 18)}간직한 샷 <span>${shots.length} / ${J.favoriteLimit}</span>${icon('down', 17)}</summary>
      ${full ? '<p>자리가 다 찼어요. 하나를 지우고 이번 샷을 간직해 보세요.</p>' : ''}
      ${shots
        .map((shot, n) => {
          const { hole, trip, near } = shot
          const course = trip ? J.courses[hole].name : g.holes[hole].name
          const src = trip ? `assets/escape-${hole}.svg` : `assets/holes/${hole}.webp`
          const title = `${course}${near.partner ? ' 팀' : ''} · ${near.distance} m`
          const when =
            shot.recordedOn == null
              ? `${shot.season}시즌 ${shot.week}주 ${shot.weekday + 1}일차`
              : g.life.dateInfo(shot.recordedOn).label
          const miss = Math.abs(near.error)
          const score =
            miss <= 0.1 ? '홀인원' : distance(miss) + (near.error < 0 ? ' 짧게' : ' 길게')
          return `<div class="shot-item">
          <button data-do="replayFavorite" data-day="${index}" data-n="${n}">
            <span class="shot-scene"><img src="${src}" alt="">${icon('play', 16)}</span>
            <span>${title}<small><span>${when}</span> <span>${score}</span></small><span class="sr-only"> 다시 보기</span></span>
          </button>
          ${editable && confirm !== n ? `<button data-do="editFavorite" data-n="${n}" aria-label="${title} ${when} ${score} 샷 삭제">삭제</button>` : ''}
          ${
            confirm === n
              ? `<div class="shot-confirm">이 샷을 지울까요?
            <button data-do="editFavorite" data-field="cancel" data-n="${n}">취소</button>
            <button data-do="editFavorite" data-field="remove" data-n="${n}">지우기</button></div>`
              : ''
          }
        </div>`
        })
        .join('')}
    </details>`
  }
  function replayFavorite(n, day) {
    const s = day >= 0 ? graduates[day] : state
    const shot = s && J.favorites(s)[n]
    if (shot) replayMemory({ ...shot, favorite: true })
  }
  function editFavorite(n, _, action) {
    const list = popup.querySelector('.shot-album')
    if (!list || !J.favorites(state)[n] || state.phase !== 'plan') return
    const keep = popup.querySelector('.shot-keep')
    if (action === 'remove') {
      if (!J.removeFavorite(state, n)) return
      saveFavorites()
      if (keep || !J.favorites(state).length) {
        list.remove()
        return (keep || popup.querySelector('.story-link')).focus()
      }
    }
    list.outerHTML = album(state, !!keep, action ? -1 : n)
    const next = popup.querySelector('.shot-album')
    next.open = true
    const focus =
      action === 'remove'
        ? 'summary'
        : action === 'cancel'
          ? `[data-do="editFavorite"][data-n="${n}"]`
          : '[data-field="cancel"]'
    next.querySelector(focus).focus()
  }

  function voice(text) {
    const face = portrait(state.player) === 'assets/players/2-0.webp' ? '2-1' : '2-0'
    return `<div class="story-friend"><img src="assets/players/${face}.webp" alt=""><div><small>동반자 서진</small><p>${text}</p></div></div>`
  }
  function friendly(old, miss, tip, todayBest) {
    const milestone = !(old <= 3) && miss <= 3
    const line = reaction(old, miss, tip, todayBest)
    return (
      line +
      (milestone && pending(state) === 'record'
        ? `<small class="moment">버킷리스트 ${count(state, 'record')}/3 · 니어핀 3 m 달성</small>`
        : '')
    )
  }
  function reaction(old, miss, tip, todayBest) {
    if (old == null)
      return voice(
        miss <= 0.1
          ? '첫 공부터 들어갔어! 이건 평생 기억할 거야.'
          : miss <= 3
            ? '첫 샷이 ' + distance(miss) + '라니. 다음엔 나랑 같은 팀 하자.'
            : '첫 공은 ' + distance(miss) + '. 이 거리, 내가 기억해 둘게.',
      )
    if (miss <= 0.1 && old > 0.1) return voice('들어갔다! 홀인원이야. 오늘 이 공은 내가 챙겨 줄게.')
    if (miss <= 0.1) return voice('또 들어갔어! 이번에도 네가 먼저 쳐 줘.')
    if (todayBest != null && miss < todayBest)
      return voice('같은 핀에 ' + distance(todayBest - miss) + ' 더 붙였어. 오늘 최고야!')
    if (miss < old) return voice('개인 최고 기록이야! 오늘 이 샷, 간직해 둘까?')
    return '<p>' + tip + '</p>'
  }
  function teammate(i) {
    const last = J.card(state, i)
    const prior = J.courses.findIndex((c, n) => n !== i && J.cleared(state, n, true))
    if (last?.team <= 0.1) return '여기서 네가 홀인원 했던 날 기억나? 오늘도 기대할게.'
    if (last?.team != null)
      return last.team <= J.goal(i, true)
        ? '지난번에 ' + distance(last.team) + '로 같이 해냈잖아. 이번엔 얼마나 붙일 수 있을까?'
        : '여기서 우리 둘이 ' +
            distance(last.team + J.courses[i].friend) +
            '까지 왔지. 한 번만 더 해 보자.'
    if (prior !== -1)
      return J.courses[prior].name + '에서 네가 붙인 그 공, 아직 생각나. 이번에도 우리 한 팀 하자.'
    if (last?.best <= 0.1 || state.near?.record <= 0.1)
      return '홀인원하던 그 스윙으로 한 번 더 부탁해. 내가 먼저 쳤어.'
    if (last?.best > 5 || (!last && state.near?.record > 5))
      return '지난번엔 좀 아쉬웠지? 내가 먼저 쳐 둘게. 오늘은 편하게 쳐 봐.'
    if (last)
      return '여기서 ' + distance(last.best) + '까지 붙여 봤다며? 난 벌써 쳤어. 이제 네 차례야.'
    if (state.near)
      return (
        '니어핀에서 ' +
        distance(state.near.record) +
        '까지 붙이던 거 기억나. 오늘은 나랑 같이 쳐 보자.'
      )
    return '오늘은 두 공이 핀에 얼마나 붙었는지 합쳐 보자. 내가 먼저 칠게.'
  }
  function travel(n, duo) {
    const i = address(state, n, duo),
      c = J.courses[i],
      entry = J.card(state, i)
    const locked = !J.unlocked(state, i)
    const left = c.days - J.days(state)
    const memory = entry?.clip
      ? `<button class="story-souvenir" data-do="bestShot" data-n="${i}" aria-label="${c.name} 베스트 샷 다시 보기">${icon('flag', 20)} <span>${entry.age ? entry.age + '세 · ' : ''}${entry.season}시즌 ${entry.week}주차</span> <b>최고 ${result(entry.best)}</b>${icon('play', 16)}</button>`
      : ''
    show(
      duo ? '서진과 한 팀' : '골프 여행',
      `<section class="trip">
      <div class="trip-tabs">${J.courses.map((place, j) => `<button data-do="travel" data-n="${j}" data-day="${+duo}" aria-pressed="${i === j}">${place.name}${J.cleared(state, j, duo) ? icon('check', 15) : ''}</button>`).join('')}</div>
      <div class="postcard"><img src="assets/escape-${i}.svg" alt="${c.place} 골프장">
       <div><b>${c.stamp}</b><small>${c.time} · ${c.distance} m</small></div>
      </div>
      ${memory}
      ${
        locked
          ? `<h3>게임 속 ${left}일 후에 만나요</h3><p>일정에서 하루 세 활동을 확인하면 하루가 지나가요. 지난 코스는 언제든 다시 갈 수 있어요.</p>
         <button class="primary" data-do="travel" data-n="${address(state, null, duo)}" data-day="${+duo}">열린 코스 보기</button>`
          : (duo
              ? `${voice(teammate(i))}<div class="team-card"><span>팀 목표 <b>${c.goal} m 이내</b></span><span>서진 <b class="gold-ball">${c.friend} m</b></span><span>내 거리 <b>${J.goal(i, true)} m 이내</b></span></div>`
              : `<h3>${c.title}</h3><p>${c.text}</p>`) +
            `<button class="primary" data-do="tripShot" data-n="${i}" data-day="${+duo}">${duo ? '서진과 함께 도전' : c.name + '에서 샷 하기'} ${icon('arrow', 21)}</button>
        <button class="trip-other" data-do="travel" data-n="${i}" data-day="${+!duo}">${icon(duo ? 'flag' : 'pair', 19)}${duo ? '혼자 둘러보기' : '서진과 한 팀으로 치기'}</button>`
      }
      <button class="trip-back" data-do="storyPage" data-field="${duo ? 'team' : 'trip'}">${icon('left', 17)} 버킷리스트</button>
    </section>`,
    )
  }
  function roundResult(i, duo, r) {
    const c = J.courses[i],
      d = Math.abs(r.error)
    const next = r.won ? J.next(state, duo) : -1
    const kept = J.card(state, i)
    const headline =
      d <= 0.1
        ? '홀인원!'
        : duo
          ? r.won
            ? '우리 팀 성공!'
            : '팀 목표까지 ' + distance(d - J.goal(i, true))
          : r.won
            ? '3 m 안에 붙였어요'
            : r.error < 0
              ? '조금 짧았어요'
              : '조금 길었어요'
    const words = duo
      ? voice(
          d <= 0.1
            ? '홀인원이라니! 나 오늘부터 네 고정 파트너 할래.'
            : r.won
              ? r.firstWin
                ? '네가 ' + distance(d) + '에 붙여 줘서 해냈어. 다음에도 우리 한 팀이야.'
                : '오늘도 해냈다! 이래서 너랑 치는 게 좋아.'
              : r.old != null && d < r.old
                ? '지난번보다 ' + distance(r.old - d) + '나 가까워졌어. 조금만 더!'
                : r.error < 0
                  ? '딱 조금만 더 길게 보내 볼까?'
                  : '다음엔 힘을 조금만 빼 보자.',
        )
      : '<p>' +
        (r.won
          ? c.end
          : '핀에 붙이려면 ' +
            distance(d) +
            (r.error < 0 ? ' 더 길게' : ' 더 짧게') +
            ' 쳐 보세요.') +
        '</p>'
    const record = duo
      ? `<span>두 공 합계 ${distance(d + c.friend)}</span><span>내 최고 ${result(r.best)}</span>`
      : c.name + ' · 개인 최고 ' + result(r.best)
    const badge = duo ? r.firstWin : kept.tries === 1
    const retryBtn = `<button class="${r.won ? 'secondary' : 'primary'}" data-do="tripShot" data-n="${i}" data-day="${+duo}">다시 치기</button>`
    const keepBtn = `<button class="${r.won ? 'primary' : 'secondary'}" data-do="travel" data-n="${next !== -1 ? next : i}" data-day="${+duo}">${next !== -1 ? '다음 초대' : '여행 기록'} ${icon('arrow', 18)}</button>`
    return `<h3>${headline}</h3><b class="trip-record">${record}</b>
      ${words}
      ${badge ? `<small class="moment">${duo ? '우리 팀' : '골프 여행'} · 버킷리스트 ${count(state, duo ? 'team' : 'trip')}/3</small>` : ''}
      <div class="near-end">${r.won ? retryBtn + keepBtn : keepBtn + retryBtn}</div>`
  }

  // Companion lines describe only results actually stored for this player.
  function cheers(s) {
    const last = s.results.at(-1)
    const saved = last.holes.findIndex((v, i) => v <= 0 && last.holes[i - 1] === 1)
    const older = s.results.slice(0, -1)
    const best = Math.min(...older.map((r) => r.score))
    const old = older.at(-1)
    const recovery = !old
      ? -1
      : last.holes.findIndex(
          (v, i) =>
            v <= 0 &&
            old.holes[(g.tour[older.length].focus + i - g.tour[older.length - 1].focus + 3) % 3] ===
              1,
        )
    const first =
      last.holes.includes(-1) &&
      !older.some((r) => r.holes.includes(-1)) &&
      !s.journey?.past?.birdie
    return voice(
      first
        ? '대회에서 첫 버디야! ' + (last.holes.indexOf(-1) + 1) + '번 홀, 그 공은 오래 기억하자.'
        : recovery >= 0
          ? g.holes[(g.tour[older.length].focus + recovery) % 3].name +
            ' 기억나? 지난 대회에선 보기였는데 이번엔 ' +
            (last.holes[recovery] === -1 ? '버디' : '파') +
            '야.'
          : older.length && last.score < best
            ? '지난번 최고 기록보다 ' + (best - last.score) + '타 줄였네. 오늘 저녁은 내가 살게.'
            : saved !== -1
              ? '보기 다음 홀에 바로 마음을 다잡았구나. 그 한 홀이 난 제일 좋았어.'
              : last.rank === 1
                ? '우승이라니! 우리 첫날에 이 장면을 상상이나 했을까?'
                : !last.holes.includes(1)
                  ? '세 홀 내내 보기 하나 안 줬어. 역시 믿음직하네.'
                  : '마지막 홀까지 같이 걸어서 좋았다. 다음 라운드도 같이 가자.',
    )
  }
  function season(s) {
    const interest = J.interest(s)
    const trips = J.courses.filter((_, i) => J.card(s, i))
    const index = graduates.indexOf(s)
    return `<div class="story-year">
      <div>${icon('flag', 20)} ${J.season(s)}번째 시즌${interest ? ' · ' + interest.short + ' ' + count(s, interest.id) + '/3' : ''}</div>
      ${
        s.journey?.pin || trips.length
          ? `<details><summary>베스트 샷 다시 보기</summary><div class="story-clips">
        ${[-1, 0, 1, 2]
          .map((i) => {
            const clip = i < 0 ? s.journey?.pin : J.card(s, i)?.clip
            if (!clip) return ''
            return `<button data-do="bestShot" data-day="${index}" data-n="${i}">${icon('play', 16)}${i < 0 ? '니어핀' : J.courses[i].name} · ${result(Math.abs(clip.near.error))}</button>`
          })
          .join('')}</div></details>`
          : ''
      }
      ${album(s)}
      <button class="secondary full" data-do="filmYear" data-n="${index}">${icon('play', 17)} ${J.improved(s) ? '첫날과 스윙 비교' : '스윙 훈련 예시'}</button></div>`
  }
  function filmYear(n) {
    const s = n < 0 ? state : graduates[n]
    if (!s) return
    const children = [...popup.children],
      scroll = popup.scrollTop,
      active = document.activeElement,
      close = canClose
    studio(s, () => {
      SwingStudio.stop()
      popup.replaceChildren(...children)
      canClose = close
      popup.scrollTop = scroll
      active?.focus({ preventScroll: true })
    })
  }
  return {
    pin,
    home,
    link,
    friendly,
    roundResult,
    keepShot,
    cheers,
    season,
    actions: {
      replayFavorite,
      editFavorite,
      toggleFavorite,
      storyReplay: () => replayMemory(state.journey?.pin),
      journey: () => open(),
      dreams: selector,
      pickDream: (_, d, id) => select(id),
      storyPage: (_, d, id) => open(id),
      storyPlay: (_, d, id) => play(id),
      travel: (i, d) => travel(i, !!d),
      tripShot: (i, d) => Clubhouse.trip(i, !!d),
      studio: () => studio(state, () => open('swing')),
      filmYear,
    },
  }
})()
