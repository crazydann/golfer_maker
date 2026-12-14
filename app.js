'use strict'
const $ = (id) => document.getElementById(id)
const g = Golf
const days = ['월', '화', '수', '목', '금']
const playerName = '한여름'
const saveKey = 'golfer-maker-season-1'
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
  const saved = JSON.parse(localStorage.getItem(saveKey))
  if (saved?.game && saved.game.week >= 1 && saved.game.week <= 12) {
    state = saved.game
    sound = saved.sound
  }
} catch {
  $('save-status').textContent = '저장한 게임을 불러올 수 없어요.'
}
function save() {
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
      osc.type = 'square'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.028, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
      osc.connect(gain).connect(audio.destination)
      osc.start(t)
      osc.stop(t + 0.15)
    })
  } catch {
    sound = false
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
  const lines = [
    opener,
    '일정 카드를 누르면<br>훈련을 바꿀 수 있어요!',
    '주말엔 푹 쉴 거예요.<br>다음 주엔 체력이 15 올라요!',
    '장비를 바꾸면<br>훈련 효과가 커져요!',
  ]
  $('speech').innerHTML = lines[line % lines.length] + '<i></i>'
}
function renderHeader() {
  $('nav').innerHTML = [
    ['home', '육성 홈', icon('home')],
    ['tour', '대회 일정', art(5, 25)],
    ['shop', '상점', icon('shop')],
    ['records', '기록실', icon('records')],
  ]
    .map(([id, label, img]) => `<button data-do="${id}">${img}${label}</button>`)
    .join('')
  $('tools').innerHTML =
    `<button class="balance" data-do="shop">${icon('coin')}${money(state.money)}</button>
    <button data-do="sound" aria-label="효과음 ${sound ? '끄기' : '켜기'}" aria-pressed="${sound}">${icon(sound ? 'sound' : 'muted')}</button>
    <button data-do="settings" aria-label="설정">${icon('settings')}</button>`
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
  $('profile').innerHTML = `<div class="person"><h2>${playerName}</h2>
      <span>Lv. ${g.level(state)}</span><strong>${state.results.some((r) => r.rank <= 3) ? '유망주' : '루키'}</strong></div>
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
    `<p>12주 동안 한여름을 키워 프로 투어에 도전하세요.</p>
    <p>요일별 카드를 눌러 훈련을 바꿀 수 있어요. 훈련이 어려우면 추천 편성을 눌러 보세요. 다음 주에는 체력이 15 회복됩니다.</p>
    <p>진행 상황은 이 브라우저에 자동 저장됩니다.</p>
    ${$('install').hidden ? '' : '<button class="secondary full" data-do="install">홈 화면에 추가</button>'}
    ${actions.update ? '<button class="secondary full" data-do="update">최신 버전 불러오기</button>' : ''}
    <button class="secondary full" data-do="restart">처음부터 다시 시작</button>${back()}`,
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
    <p>${g.isMatch(state) ? '이제 ' + g.tour[g.tourIndex(state)].name + '에 출전합니다!' : '다음 주를 시작할 때 체력이 15 회복됩니다.'}</p>` +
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
    `<div class="hole"><b>HOLE ${state.round.length + 1}/3 · PAR ${hole.par}</b><span>${hole.name}</span></div>
    <div class="row">${last != null ? '직전 홀 ' + ['버디!', '파', '보기'][last + 1] : '1라운드'}<b>합계 ${score(state.round.reduce((a, b) => a + b, 0))}</b></div>
    <div class="leaders">클럽하우스 선두 ${g.rivals[0]} ${score(field[0])} · 3위 기준 ${score(field[2])}</div>
    <p>${hole.desc}</p>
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
function podium() {
  const r = state.results.at(-1)
  const scores = r.field.map((points, i) => ({ points, name: g.rivals[i] }))
  scores.splice(r.rank - 1, 0, { points: r.score, name: playerName })
  show(
    `${art(5)} ${g.tour[g.tourIndex(state)].name} 결과`,
    `<h3>${r.field.includes(r.score) ? '공동 ' : ''}${r.rank}위 · ${score(r.score)}</h3>
    <p>${r.holes.map((v, i) => `${i + 1}H ${['버디', '파', '보기'][v + 1]}`).join(' / ')}</p>
    <div class="row">${icon('coin')} 상금 <b>+${money(r.prize)}</b></div>
    <ol class="standings">${scores
      .map(
        ({ name, points }) => `<li class="${name === playerName ? 'mine' : ''}">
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
      `<p>Lv. ${g.level(state)} ${playerName} · 누적 상금 ${money(state.results.reduce((a, b) => a + b.prize, 0))}</p>
    <button class="primary" data-do="restart">처음부터 다시 시작</button>`,
    false,
  )
}
function refresh() {
  save()
  render()
  if (state.phase === 'plan') popup.close()
  else ({ summary, choice, round, podium, end })[state.phase]()
}
function resetDialog() {
  show(
    '새 게임',
    '<p>지금까지의 훈련과 대회 기록을 모두 지우고 첫 주부터 시작할까요?</p><button class="primary" data-do="reset">새 게임 시작</button>' +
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
    g.play(state, n)
    refresh()
  },
  restart: resetDialog,
  cancel: () => (state.phase === 'end' ? end() : settings()),
  reset: () => {
    state = g.create()
    line = 0
    refresh()
  },
}
popup.addEventListener('cancel', (e) => {
  if (!canClose) e.preventDefault()
})
document.addEventListener('click', (e) => {
  if (e.target === popup && canClose) {
    const r = popup.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      popup.close()
  }
  const b = e.target.closest('button[data-do]')
  if (!b || b.disabled) return
  const { do: action, n, day } = b.dataset
  actions[action](Number(n), Number(day))
  chime(['train', 'shot', 'confirm'].includes(action) ? [523, 659, 784, 1047] : [659])
})
render()
if (state.phase !== 'plan') refresh()
