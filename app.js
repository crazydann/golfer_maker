'use strict'
const $ = (id) => document.getElementById(id)
const g = Golf
const days = ['월', '화', '수', '목', '금']
const playerName = () => state.player?.name || '한여름'
function portrait(player) {
  if (!player) return 'assets/players/0-1.webp'
  return `assets/players/${g.ageTier(player.age)}-${player.body + (player.gender === 'male' ? 3 : 0)}.webp`
}
let hasSeason = false
let creating = null
const saveKey = 'golfer-maker-season-1'
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const swingKey = 'golfer-maker-swing'
let autoSwing = true
const popup = $('popup')
const art = (i, size = 32) =>
  `<img class="art" width="${size}" height="${size}" alt="" src="assets/item-${i}.webp">`
const money = (n) => n.toLocaleString('ko-KR') + ' G'
const score = (n) => (n === 0 ? 'E' : (n > 0 ? '+' : '') + n)
const signed = (n) => (n > 0 ? '+' : '') + n
const next = (label) => `<button class="primary" data-do="proceed">${label} ${icon('play')}</button>`
const back = (action = 'close') => `<button class="secondary full" data-do="${action}">돌아가기</button>`
let state = g.create(),
  sound = true,
  line = 0,
  timer,
  audio
try {
  autoSwing = localStorage.getItem(swingKey) !== 'off'
  const saved = JSON.parse(localStorage.getItem(saveKey))
  if (saved?.game && saved.game.week >= 1 && saved.game.week <= 12) {
    state = saved.game
    if (state.player) state.player = g.normalizePlayer(state.player)
    sound = saved.sound
    hasSeason = true
  }
} catch {
  $('save-status').textContent = '저장한 게임을 불러올 수 없어요.'
}
function save() {
  if (creating) return
  try {
    localStorage.setItem(saveKey, JSON.stringify({ game: state, sound }))
    $('save-status').textContent = ''
  } catch {
    $('save-status').textContent = '자동 저장을 사용할 수 없어요. 새로고침하면 진행 상황을 잃습니다.'
  }
}
function chime(notes = [660]) {
  if (!sound || !window.AudioContext) return
  try {
    audio ??= new AudioContext()
    notes.forEach((freq, i) => {
      const osc = audio.createOscillator(),
        gain = audio.createGain()
      const t = audio.currentTime + i * 0.085
      osc.type = 'triangle'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.062, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
      osc.connect(gain).connect(audio.destination)
      osc.start(t)
      osc.stop(t + 0.15)
    })
  } catch {
    sound = false
  }
}
// Short filtered rush of air followed by the metallic ping at impact.
function swingSound(context) {
  const now = context.currentTime
  const noise = context.createBuffer(1, Math.floor(0.215 * context.sampleRate), context.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const whoosh = context.createBufferSource()
  whoosh.buffer = noise
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(440, now)
  filter.frequency.exponentialRampToValueAtTime(5300, now + 0.16)
  const volume = context.createGain()
  volume.gain.setValueAtTime(0, now)
  volume.gain.linearRampToValueAtTime(0.13, now + 0.14)
  volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.21)
  whoosh.connect(filter).connect(volume).connect(context.destination)
  whoosh.start(now)
  for (const frequency of [1740, 2780, 4210]) {
    const ping = context.createOscillator(),
      gain = context.createGain()
    ping.frequency.value = frequency
    gain.gain.setValueAtTime(0.052, now + 0.15)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34)
    ping.connect(gain).connect(context.destination)
    ping.start(now + 0.15)
    ping.stop(now + 0.35)
  }
}
function toast(msg) {
  clearTimeout(timer)
  $('toast').textContent = msg
  $('toast').classList.add('show')
  timer = setTimeout(() => $('toast').classList.remove('show'), 1800)
}
function speech() {
  const opener = g.isMatch(state)
    ? '이번 주말은 대회예요!<br>체력을 비축할까요?'
    : state.energy < 55
      ? '코치님, 조금 지쳤어요.<br>하루만 쉬어도 될까요?'
      : [
          '코치님, 이번 주는<br>어떤 훈련을 할까요?',
          '바람이 시원해요!<br>필드로 나가 볼까요?',
          '어제보다 조금 더 멀리!<br>잘 부탁드려요.',
          '',
          '첫 대회가 끝났어요.<br>다음 목표는 뭘까요?',
          '요즘 제 스윙에<br>힘이 좀 붙었죠?',
          '다음 주면 벌써<br>두 번째 대회예요!',
          '',
          '이제 한 달 남았어요.<br>꼭 프로가 될 거예요!',
          '아직 한 타 더<br>줄일 수 있어요!',
          '이번 주는 퍼팅에<br>집중해 볼까요?',
        ][state.week - 1]
  const greetings = [
    '이번엔 과감하게<br>버디를 노려 볼까요?',
    '호흡부터 가다듬고<br>차분하게 시작할게요.',
    '오늘도 신나게!<br>훈련할 준비 됐어요!',
  ]
  const hello = !state.player
    ? '이름을 누르면<br>선수를 등록할 수 있어요!'
    : state.week === 1
      ? greetings[state.player.personality]
      : opener
  const lines = [
    hello,
    '일정 카드를 누르면<br>훈련을 바꿀 수 있어요!',
    `다음 주엔 체력이<br>${g.recovery(state)} 올라요!`,
    '장비를 바꾸면<br>훈련 효과가 커져요!',
  ]
  $('speech').innerHTML = lines[line % lines.length] + '<i></i>'
}
function renderHeader() {
  $('tools').innerHTML = `
    <button data-do="sound" aria-label="효과음 ${sound ? '끄기' : '켜기'}" aria-pressed="${sound}">${icon(sound ? 'sound' : 'muted')}</button>
    <button data-do="settings" aria-label="설정">${icon('settings')}</button>`
  if (creating) {
    $('nav').innerHTML = ''
    $('tools').insertAdjacentHTML(
      'afterbegin',
      `<button class="guide" data-do="guide">${icon('records', 22)}게임 안내</button>`,
    )
    return
  }
  $('nav').innerHTML = [
    ['home', '육성 홈', icon('home')],
    ['tour', '대회 일정', art(5, 25)],
    ['shop', '상점', icon('shop')],
    ['records', '기록실', icon('records')],
  ]
    .map(([id, label, img]) => `<button data-do="${id}">${img}${label}</button>`)
    .join('')
  $('tools').insertAdjacentHTML(
    'afterbegin',
    `<button class="balance" data-do="shop">${icon('coin')}${money(state.money)}</button>`,
  )
  const image = document.querySelector('.player')
  image.src = portrait(state.player)
  image.alt = '골프 선수 ' + playerName()
  const temp = [22, 20, 21, 23, 24, 22, 23, 25, 26, 25, 28, 27][state.week - 1]
  $('date').innerHTML = `<div>${icon('calendar', 26)}1년차 <b>${g.date(state.week)}</b></div>
    <span>${icon('sun', 26)} 맑음 <strong>${temp}°C</strong></span>`
  speech()
}
function bar(i, label, value, iconName) {
  return `<div class="stat type${i}">${icon(iconName, 24)}<span>${label}</span>
    <div class="bar"><i style="width:${value}%"></i></div><b>${value}${i === 4 ? '<small> / 100</small>' : ''}</b></div>`
}
function profile() {
  const index = g.tourIndex(state),
    left = (index + 1) * 4 - state.week
  $('profile').innerHTML =
    `<button class="person" data-do="player" aria-label="선수 정보 ${playerName()}">
      <span class="player-label">${playerName()}</span>
      <span>Lv. ${g.level(state)}</span><strong>${state.player ? (state.results.some((r) => r.rank <= 3) ? '유망주' : '루키') : '선수 등록'}</strong>${icon(state.player ? 'records' : 'pencil', 18)}</button>
    <div class="stats">
      ${bar(4, '체력', state.energy, 'heart')}
      ${state.stats.map((n, i) => bar(i, g.activities[i].stat, n, g.activities[i].icon)).join('')}
    </div>
    <button class="upcoming" data-do="tour">${art(5, 45)}
      <span><small>다음 대회</small>${g.tour[index].name}</span>
      <b>${left ? left + '주 후' : '이번 주'}</b></button>`
}
const effect = (i) =>
  i === 4 ? '체력 +' + g.cost(state, i) : g.activities[i].stat + ' +' + g.gain(state, i)
function schedule() {
  const p = g.preview(state)
  const issue =
    p.tired != null
      ? days[p.tired] + '요일에 체력이 부족해요. 휴식을 넣어 주세요.'
      : p.missing != null
        ? days[p.missing] + '요일의 일정을 선택해 주세요.'
        : ''
  $('schedule').innerHTML = `<div class="section-top">
    <h2>${icon('calendar', 30)} 주간 일정</h2>
    <div class="controls">
      <button data-do="auto">${icon('wand', 20)}추천 편성</button>
      <button data-do="clear">${icon('reset', 18)}초기화</button>
    </div></div>
    <div class="cards">${state.plan
      .map(
        (i, d) => `
      <button data-do="edit" data-n="${d}" class="day type${i} ${p.tired === d ? 'warning' : ''}">
        <b>${days[d]}요일</b>
        ${
          i === null
            ? '<em>+</em>일정 선택'
            : `${art(i, 88)}
          <strong>${g.activities[i].name}</strong>
          <span class="delta">${icon('heart', 16)}${signed(g.cost(state, i))}</span>`
        }
      </button>`,
      )
      .join('')}</div>
    <div class="forecast" role="status">${
      issue ||
      `
      <span>${icon('heart', 21)}예상 체력 <b>${state.energy} → ${p.energy}</b></span>
      <div>${p.gains.map((v, i) => (v ? `<span title="${g.activities[i].stat}">${icon(g.activities[i].icon, 20)}+${v}</span>` : '')).join('')}</div>`
    }
    </div>
    <button data-do="train" class="primary" ${issue ? 'disabled' : ''}>${g.isMatch(state) ? '훈련 후 대회 출전' : '일주일 진행'} ${icon('play', 26)}</button>`
}
function render() {
  renderHeader()
  profile()
  schedule()
}
let canClose = true
function show(title, content, dismissible = true) {
  canClose = dismissible
  popup.innerHTML = `<div class="dialog-head"><h2 id="title">${title}</h2>
    ${dismissible ? '<button data-do="close" aria-label="닫기">×</button>' : ''}</div>
    <div class="content">${content}</div>`
  if (!popup.open) popup.showModal()
  popup.scrollTop = 0
  popup.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
}
function edit(day) {
  show(
    `${icon('calendar', 26)} ${days[day]}요일 일정 선택`,
    g.activities
      .map(
        (
          a,
          i,
        ) => `<button class="option ${state.plan[day] === i ? 'selected' : ''}" data-do="set" data-day="${day}" data-n="${i}">
      ${art(i, 50)}<span><b>${a.name}</b> <small>${effect(i)}</small><br>${a.tip}</span>
      <strong class="delta">${icon('heart', 16)}${signed(g.cost(state, i))}</strong></button>`,
      )
      .join(''),
  )
}
function showTour() {
  show(
    `${art(5)} 대회 일정`,
    `<p>4주마다 주말에 3홀 대회가 열려요. 시즌 마지막 대회에서 3위 안에 들면 프로 투어에 진출합니다.</p>` +
      g.tour
        .map(
          (t, i) => `<div class="option ${i === g.tourIndex(state) ? 'selected' : ''}">
      ${art(5, 46)}<span><b>${t.name}</b><br>${i + 4}월 4주차 · ${t.course}<br>첫 홀은 ${g.activities[t.focus].stat} · 우승 ${money(t.prize)}</span>
      <strong>${state.results[i] ? state.results[i].rank + '위' : i === g.tourIndex(state) ? '다음' : '예정'}</strong></div>`,
        )
        .join('') +
      back(),
  )
}
function shop() {
  show(
    `${icon('shop', 28)} 상점`,
    `<p>이번 시즌 내내 적용돼요.<br><b>${money(state.money)} 보유</b></p>` +
      g.gear
        .map((item, i) => {
          const have = state.owned.includes(i)
          return `<button class="option" data-do="buy" data-n="${i}" ${have || item.price > state.money ? 'disabled' : ''}>
        ${art(i, 48)}<span><b>${item.name}</b><br>${i === 4 ? '휴식 시 체력 회복 +10' : g.activities[i].name + ' 훈련 효과 +1'}</span>
        <strong>${have ? '보유 중' : money(item.price)}</strong></button>`
        })
        .join('') +
      back(),
  )
}
function records() {
  const rows = state.weeks.map(
    (w, i) => `<div class="record"><b>${g.date(i + 1)}</b>
    <div>${w.plan.map((n) => art(n, 28)).join('')}</div>
    <small>${
      w.gains
        .map((n, j) => (n ? g.activities[j].stat + ' +' + n : ''))
        .filter(Boolean)
        .join(' · ') || '휴식'
    }<br>
    체력 ${w.before} → ${w.energy}${w.event ? ' · ' + w.event : ''}</small></div>`,
  )
  show(
    `${icon('records')} 기록실`,
    `<p>훈련 ${rows.length}주 · 대회 ${state.results.length}회 · 누적 상금 ${money(state.results.reduce((n, r) => n + r.prize, 0))}</p>` +
      (state.results.length ? results() : '') +
      (rows.reverse().join('') || '<p>일주일을 진행하면 이곳에 훈련 기록이 쌓여요.</p>') +
      back(),
  )
}
function settings() {
  show(
    `${icon('settings')} 설정`,
    `<p>12주 동안 훈련하고 프로 투어에 도전하세요.</p>
    <p>요일별 카드를 눌러 훈련을 바꿀 수 있어요. 훈련이 어려우면 추천 편성을 눌러 보세요. 다음 주에는 체력이 ${g.recovery(creating ? { player: draft } : state)} 회복됩니다.</p>
    <p>진행 상황은 이 브라우저에 자동 저장됩니다.</p>
    ${
      reducedMotion.matches
        ? '<p>기기의 동작 줄이기가 켜져 있어요. 스윙은 ‘스윙 보기’를 누를 때만 재생됩니다.</p>'
        : `<button class="secondary full" data-do="autoSwing" aria-pressed="${autoSwing}">대회 스윙 자동 재생 · ${autoSwing ? '켜짐' : '꺼짐'}</button>`
    }
    ${$('install').hidden ? '' : '<button class="secondary full" data-do="install">홈 화면에 추가</button>'}
    ${actions.update ? '<button class="secondary full" data-do="update">최신 버전 불러오기</button>' : ''}
    ${
      creating
        ? ''
        : `<button class="secondary full" data-do="player">${state.player ? '선수 정보' : '기록 유지하고 선수 등록'}</button>
    <button class="secondary full" data-do="restart">새 선수로 다시 시작</button>`
    }${back()}`,
  )
}
function summary() {
  const w = state.weeks.at(-1)
  show(
    `${icon('star', 28)} ${g.date(state.week)} 훈련 완료`,
    `<div class="recap">${w.plan.map((i) => art(i, 54)).join('')}</div>
    ${w.gains
      .map((gain, i) =>
        gain
          ? `<div class="row">${icon(g.activities[i].icon)} ${g.activities[i].stat}
      <b>${state.stats[i] - gain} → ${state.stats[i]}</b><strong>+${gain}</strong></div>`
          : '',
      )
      .join('')}
    <div class="row">${icon('heart')} 체력 <b>${w.before} → ${w.energy}</b></div>
    <p>${g.isMatch(state) ? '이제 ' + g.tour[g.tourIndex(state)].name + '에 출전합니다!' : `다음 주를 시작할 때 체력이 ${g.recovery(state)} 회복됩니다.`}</p>` +
      next(g.isMatch(state) ? '대회 출전' : g.events[state.week] ? '특별 이벤트' : '다음 주로'),
    false,
  )
}
function choice() {
  const [title, desc, ...options] = g.events[state.week]
  show(
    `${icon('star')} ${title}`,
    `<p>${desc}</p>` +
      options
        .map(
          ([label, i, n], j) =>
            `<button class="option" data-do="choice" data-n="${j}">${i === 5 ? icon('coin', 38) : art(i, 46)}
      <span><b>${label}</b><br>${i === 5 ? money(n) : (i === 4 ? '체력' : g.activities[i].stat) + ' +' + n}</span></button>`,
        )
        .join(''),
    false,
  )
}
function round() {
  const id = g.holeId(state),
    hole = g.holes[id],
    a = g.activities[id]
  const last = state.round.at(-1)
  const field = g.fields[g.tourIndex(state)]
  show(
    `${art(5)} ${g.tour[g.tourIndex(state)].name}`,
    `<div class="hole course-${id}"><b>HOLE ${state.round.length + 1}/3 · PAR ${hole.par}</b><span>${hole.name}</span></div>
    <div class="row">${last != null ? '직전 홀 ' + ['버디!', '파', '보기'][last + 1] : '1라운드'}<b>합계 ${score(state.round.reduce((a, b) => a + b, 0))}</b></div>
    <div class="leaders">클럽하우스 선두 ${g.rivals[0]} ${score(field[0])} · 3위 기준 ${score(field[2])}</div>
    <p>${hole.desc}</p>
    ${state.player?.personality < 2 ? `<div class="trait-bonus">${icon(traits.personality.icons[state.player.personality], 20)} ${g.personalities[state.player.personality].name} · ${g.personalities[state.player.personality].tip} 적용</div>` : ''}
    <div class="row">${icon(a.icon)} ${a.stat} ${state.stats[id]} <b>지구력 ${state.stats[3]} · 체력 ${state.energy}</b></div>` +
      ['안전하게 공략', '과감하게 공략']
        .map((label, i) => {
          const [birdie, par, bogey] = g.odds(state, i)
          return `<button class="option" data-do="shot" data-n="${i}">${art(i ? 0 : 2, 44)}<span><b>${label}</b><br>버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</span></button>`
        })
        .join(''),
    false,
  )
}
// Practice never writes a save. Tournament results are committed before the first frame.
let stopSwing
function playSwing(id, result, aggressive = true) {
  const practice = result == null
  const player = g.normalizePlayer(creating ? draft : state.player)
  if (typeof Swing === 'undefined' || !window.Path2D) {
    if (!practice) return renderCareer()
    return toast('스윙 화면을 불러오지 못했어요. 앱을 다시 열어 주세요.')
  }
  const hole = g.holes[id]
  const title = practice ? player.name + ' · 연습 스윙' : `HOLE ${state.round.length} · ${hole.name}`
  const courses = g.holes
    .map(
      (h, i) => `<button data-do="preview" data-n="${i}" aria-pressed="${i === id}">${h.name}</button>`,
    )
    .join('')
  stopSwing?.()
  popup.classList.add('cinematic')
  show(
    title,
    `
    <div class="film" aria-busy="true">
      <canvas width="960" height="540" id="swing" role="img" aria-label="${hole.name}에서 ${player.name} 선수의 스윙"></canvas>
      <strong id="verdict" role="status"></strong>
    </div>
    ${
      practice
        ? `<div class="reel">${courses}
      <button data-do="replay" data-n="${id}" disabled>${icon('reset', 18)}다시 보기</button></div>`
        : ''
    }`,
    false,
  )
  popup
    .querySelector('.dialog-head')
    .insertAdjacentHTML('beforeend', `<button data-do="skip">${practice ? '닫기' : '건너뛰기'}</button>`)
  popup.querySelector('[data-do=skip]').focus({ preventScroll: true })
  const canvas = $('swing')
  const course = new Image()
  let frame,
    start,
    hit = false,
    shown = false
  stopSwing = () => {
    cancelAnimationFrame(frame)
    course.onload = course.onerror = null
    stopSwing = null
  }
  course.onerror = () => {
    finishSwing()
    toast('코스 그림을 불러오지 못했어요.')
  }
  course.onload = () => {
    canvas.parentElement.setAttribute('aria-busy', 'false')
    const paint = Swing.scene(canvas, course, player, id, result ?? -1, aggressive)
    function tick(now) {
      start ??= now
      const t = (now - start) / 1000
      paint(t)
      if (!hit && t >= Swing.impact - 0.15) {
        hit = true
        if (t < Swing.impact && sound && audio?.state === 'running') swingSound(audio)
      }
      if (!practice && !shown && t >= 2.87) {
        shown = true
        $('verdict').textContent = ['버디! −1', '파', '보기 +1'][result + 1]
      }
      if (t < Swing.duration) frame = requestAnimationFrame(tick)
      else if (practice) popup.querySelector('[data-do=replay]').disabled = false
      else finishSwing()
    }
    frame = requestAnimationFrame(tick)
  }
  course.src = `assets/holes/${id}.webp`
}
function finishSwing() {
  if (!stopSwing) return
  stopSwing()
  popup.classList.remove('cinematic')
  if (creating || state.phase === 'plan') popup.close()
  else renderCareer()
}
function podium() {
  const r = state.results.at(-1)
  const scores = r.field.map((points, i) => ({ points, name: g.rivals[i] }))
  scores.splice(r.rank - 1, 0, { points: r.score, name: playerName(), mine: true })
  show(
    `${art(5)} ${g.tour[g.tourIndex(state)].name} 결과`,
    `<h3>${r.field.includes(r.score) ? '공동 ' : ''}${r.rank}위 · ${score(r.score)}</h3>
    <p>${r.holes.map((v, i) => `${i + 1}H ${['버디', '파', '보기'][v + 1]}`).join(' / ')}</p>
    <div class="row">${icon('coin')} 상금 <b>+${money(r.prize)}</b></div>
    <ol class="standings">${scores
      .map(
        ({ name, points, mine }) => `<li class="${mine ? 'mine' : ''}">
      ${scores.findIndex((row) => row.points === points) + 1}위 ${name} <b>${score(points)}</b></li>`,
      )
      .join('')}</ol>` + next(state.week === 12 ? '시즌 결산' : '다음 주로'),
    false,
  )
}
function results() {
  return state.results
    .map(
      (r, i) =>
        `<div class="row">${art(5, 22)}${g.tour[i].name}<b>${r.rank}위 (${score(r.score)})</b></div>`,
    )
    .join('')
}
function end() {
  const [title, desc] = g.ending(state)
  show(
    `${icon('star')} 시즌 결산`,
    `<h3>${title}</h3><p>${desc}</p>` +
      results() +
      `<p>Lv. ${g.level(state)} ${playerName()} · 누적 상금 ${money(state.results.reduce((a, b) => a + b.prize, 0))}</p>
    <button class="primary" data-do="restart">처음부터 다시 시작</button>`,
    false,
  )
}
function refresh() {
  save()
  renderCareer()
}
function renderCareer() {
  document.body.classList.remove('creating')
  $('creator').hidden = true
  $('career').hidden = false
  render()
  if (state.phase === 'plan') popup.close()
  else ({ summary, choice, round, podium, end })[state.phase]()
}
function resetDialog() {
  show(
    '새 게임',
    `<p>현재 시즌을 지우고 ${draft.name} 선수로 첫 주부터 시작할까요? 이전 기록은 복구할 수 없어요.</p><button class="primary" data-do="reset">새 시즌 시작</button>` +
      back('cancel'),
    state.phase === 'plan',
  )
}
const actions = {
  home: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
  sound: () => {
    sound = !sound
    save()
    renderHeader()
    toast(sound ? '효과음 켜짐' : '효과음 꺼짐')
  },
  talk: () => {
    line++
    speech()
  },
  tour: showTour,
  shop,
  settings,
  records,
  edit,
  close: () => popup.close(),
  auto: () => {
    state.plan = g.recommend(state)
    save()
    schedule()
    toast('추천 일정을 편성했어요!')
  },
  clear: () => {
    state.plan.fill(null)
    save()
    schedule()
  },
  set: (n, d) => {
    state.plan[d] = n
    popup.close()
    save()
    schedule()
    $('schedule').querySelectorAll('.day')[d].focus({ preventScroll: true })
  },
  buy: (n) =>
    show(
      '장비 구입',
      `<p><b>${g.gear[n].name}</b><br>${money(g.gear[n].price)}에 구입할까요?</p>
    <button data-do="confirm" data-n="${n}" class="primary">구입하기</button>` + back('shop'),
    ),
  confirm: (n) => {
    if (g.buy(state, n)) {
      save()
      render()
      shop()
    }
  },
  train: () => {
    if (g.train(state)) refresh()
  },
  proceed: () => {
    g.proceed(state)
    line = 0
    refresh()
  },
  choice: (n) => {
    g.choose(state, n)
    line = 0
    refresh()
  },
  shot: (n) => {
    const hole = g.holeId(state)
    g.play(state, n)
    save()
    if (autoSwing && !reducedMotion.matches) playSwing(hole, state.round.at(-1), Boolean(n))
    else renderCareer()
  },
  preview: (id) => playSwing(id || 0),
  replay: (id) => playSwing(id),
  skip: finishSwing,
  autoSwing: () => {
    autoSwing = !autoSwing
    try {
      localStorage.setItem(swingKey, autoSwing ? 'on' : 'off')
    } catch {
      toast('이 설정은 앱을 닫을 때까지 유지돼요.')
    }
    settings()
    popup.querySelector('[data-do=autoSwing]')?.focus()
  },
  guide: guideDialog,
  player: () => (state.player ? playerDialog() : openCreator('legacy')),
  restart: () => openCreator('replace'),
  abandon: () => {
    creating = null
    renderCareer()
  },
  cancel: () => popup.close(),
  reset: startSeason,
  roll: rollPlayer,
  select: selectOption,
  older: () => stepAge(1),
  younger: () => stepAge(-1),
  begin: requestStart,
}
popup.addEventListener('cancel', (e) => {
  if (!canClose) e.preventDefault()
  if (stopSwing) finishSwing()
})
document.addEventListener('click', (e) => {
  if (e.target === popup && canClose) {
    const r = popup.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      popup.close()
  }
  const b = e.target.closest('button[data-do]')
  if (!b || b.disabled) return
  const { do: action, n, day, field } = b.dataset
  actions[action](Number(n), Number(day), field)
  chime(['train', 'confirm'].includes(action) ? [523, 659, 784, 1047] : [659])
})

// Keep the draft separate from the saved season until the player confirms.
let draft
let customName = false
const genders = ['female', 'male']
const namePool = {
  female: ['한여름', '김다솔', '박초원', '민지우', '이나경', '정해인'],
  male: ['강하준', '최도윤', '장시우', '박태오', '이로운', '김우진'],
}
const traits = {
  gender: { names: ['여성', '남성'], icons: ['female', 'male'] },
  personality: { names: g.personalities.map((p) => p.name), icons: ['bold', 'calm', 'sunny'] },
  body: { names: g.bodies.map((p) => p.name), icons: ['lean', 'balanced', 'strong'] },
}

function guideDialog() {
  show(
    `${icon('records')} 게임 안내`,
    `
    <p>12주 동안 한 선수를 키우세요. 마지막 대회에서 3위 안에 들면 프로 투어에 진출해요.</p>
    <p>성별은 외모에만 영향을 줘요. 나이와 체형에 따라 시작 능력치가 달라져요. 모든 선수의 능력치 합은 175예요.</p>
    ${g.ages.map((a) => `<div class="row">${a.name}<b>${a.tip}</b></div>`).join('')}
    <p>성격은 대회 전략이나 주말 체력 회복에 영향을 줘요. 시즌이 시작되면 선택한 특성이 유지돼요.</p>
    ${back()}`,
  )
}

function playerDialog() {
  const p = state.player
  show(
    `${icon('records')} 선수 정보`,
    `
    <div class="bio"><img width="106" src="${portrait(p)}" alt="" />
      <div><h2>${p.name}</h2>${p.gender === 'male' ? '남성' : '여성'} · ${p.age}세 · Lv. ${g.level(state)}</div>
    </div>
    <div class="row">${icon(traits.personality.icons[p.personality])}
      ${g.personalities[p.personality].name} <b>${g.personalities[p.personality].tip}</b></div>
    <div class="row">${icon(traits.body.icons[p.body])}${g.bodies[p.body].name}
      <b>주말 체력 회복 +${g.recovery(state)}</b></div>
    ${back()}`,
  )
}

function choices(field, label) {
  const { names, icons } = traits[field]
  return `<div class="pick-list ${field}" role="group" aria-label="${label}">${names
    .map(
      (name, i) => `
    <button data-do="select" data-field="${field}" data-n="${i}">
      ${icon(icons[i], field === 'gender' ? 23 : 32)}${name}
    </button>`,
    )
    .join('')}</div>`
}

function openCreator(mode) {
  creating = mode
  draft = g.normalizePlayer({})
  customName = false
  popup.close()
  document.body.classList.add('creating')
  $('career').hidden = true
  $('creator').hidden = false
  renderHeader()
  $('creator').innerHTML = `
    <div class="showcase">
      <div class="portrait">
        <span class="glint"></span><span class="glint"></span><span class="glint"></span>
        <img id="athlete" alt="" />
        <button class="watch" data-do="preview">스윙 보기</button>
      </div>
      <section class="panel scouting" aria-label="능력치 미리보기">
        <div class="identity"><b id="preview-name"></b><span id="preview-age"></span>
          <strong>${mode === 'legacy' ? '현재 능력치' : '초기 능력치'}</strong></div>
        <div id="ratings" aria-live="polite"></div>
      </section>
    </div>
    <section class="panel builder">
      <div class="section-top">
        <h2>${icon('records', 30)} ${mode === 'legacy' ? '선수 등록' : '선수 만들기'}</h2>
        <button class="secondary" data-do="roll">${icon('dice', 22)} 무작위</button>
      </div>
      <div class="basics">
        <label class="name-field">선수 이름
          <span>${icon('pencil', 21)}<input id="golfer-name" aria-label="선수 이름" autocomplete="off"
          maxlength="6" spellcheck="false" placeholder="이름 입력" value="${draft.name}" /></span>
        </label>
        <div class="age-field"><span>나이 <small id="age-bonus"></small></span>
          <span class="age-input">
            <button data-do="younger" aria-label="한 살 줄이기">−</button>
            <select id="golfer-age" aria-label="나이">
              ${Array.from({ length: 43 }, (_, i) => `<option value="${18 + i}">${18 + i}세</option>`).join('')}
            </select>
            <button data-do="older" aria-label="한 살 늘리기">+</button>
          </span>
        </div>
      </div>
      <div class="gender-line">성별 ${choices('gender', '성별')}</div>
      <div class="spec">
        <div class="trait-header">성격 <span id="personality-tip"></span></div>
        ${choices('personality', '성격')}
      </div>
      <div class="spec">
        <div class="trait-header">체형 <span id="body-tip"></span></div>
        ${choices('body', '체형')}
      </div>
      ${mode === 'legacy' ? '<small>이전 기록과 능력치는 그대로 유지돼요. 성격 효과는 지금부터 적용돼요.</small>' : ''}
      <div class="start-buttons">
        ${hasSeason ? '<button class="secondary" data-do="abandon">취소</button>' : ''}
        <button class="primary" data-do="begin">${mode === 'legacy' ? '등록하고 이어하기' : '시즌 시작'} ${icon('play', 26)}</button>
      </div>
    </section>`
  $('golfer-name').addEventListener('input', (e) => {
    e.target.setCustomValidity('')
    customName = true
    draft.name = e.target.value
    $('preview-name').textContent = draft.name.trim() || '새 선수'
  })
  $('golfer-age').addEventListener('change', (e) => {
    draft.age = Number(e.target.value)
    drawPlayer()
  })
  drawPlayer()
  window.scrollTo(0, 0)
}

function drawPlayer() {
  $('golfer-age').value = draft.age
  const ageEffect = g.ages[g.ageTier(draft.age)].tip
  $('age-bonus').textContent = creating === 'legacy' ? '' : ageEffect.split(' · ')[0]
  $('age-bonus').title = creating === 'legacy' ? '' : ageEffect
  $('creator').querySelector('[data-do="younger"]').disabled = draft.age === 18
  $('creator').querySelector('[data-do="older"]').disabled = draft.age === 60
  for (const button of $('creator').querySelectorAll('[data-field]')) {
    const { field, n } = button.dataset
    const selected = field === 'gender' ? genders[n] === draft.gender : draft[field] === Number(n)
    button.setAttribute('aria-pressed', String(selected))
  }
  const src = portrait(draft)
  if ($('athlete').getAttribute('src') !== src) $('athlete').src = src
  $('preview-name').textContent = draft.name.trim() || '새 선수'
  $('preview-age').textContent = draft.age + '세'
  $('personality-tip').textContent = g.personalities[draft.personality].tip
  $('body-tip').textContent = creating === 'legacy' ? '외모만 변경' : g.bodies[draft.body].tip
  const stats = creating === 'legacy' ? state.stats : g.create(draft).stats
  const rows = $('ratings').children
  if (!rows.length) {
    $('ratings').innerHTML = stats
      .map((v, i) => bar(i, g.activities[i].stat, v, g.activities[i].icon))
      .join('')
  } else {
    stats.forEach((value, i) => {
      rows[i].querySelector('i').style.width = value + '%'
      rows[i].querySelector('b').textContent = value
    })
  }
}

function rollPlayer() {
  customName = false
  const random = (n) => Math.floor(Math.random() * n)
  const gender = genders[random(2)]
  draft = {
    name: namePool[gender][random(namePool[gender].length)],
    gender,
    age: 18 + random(43),
    personality: random(3),
    body: random(3),
  }
  $('golfer-name').value = draft.name
  $('golfer-name').setCustomValidity('')
  drawPlayer()
}

function stepAge(by) {
  draft.age = Math.max(18, Math.min(60, draft.age + by))
  drawPlayer()
}

function selectOption(index, day, field) {
  if (field === 'gender') {
    if (!customName && namePool[draft.gender].includes(draft.name)) {
      draft.name = namePool[genders[index]][namePool[draft.gender].indexOf(draft.name)]
      $('golfer-name').value = draft.name
    }
    draft.gender = genders[index]
  } else {
    draft[field] = index
  }
  drawPlayer()
}

function requestStart() {
  const name = $('golfer-name')
  draft.name = name.value.normalize().trim()
  if (!draft.name || g.normalizePlayer(draft).name !== draft.name) {
    name.setCustomValidity('한글, 영문, 숫자, 공백으로 1~6자 이름을 입력하세요.')
    name.reportValidity()
    return
  }
  if (creating === 'replace') resetDialog()
  else startSeason()
}

function startSeason() {
  if (creating === 'legacy') state.player = g.normalizePlayer(draft)
  else state = g.create(draft)
  creating = null
  hasSeason = true
  line = 0
  refresh()
  window.scrollTo(0, 0)
}

if (hasSeason) renderCareer()
else openCreator('new')
