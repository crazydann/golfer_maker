'use strict'
const $ = (id) => document.getElementById(id)
const g = Golf
const usage = GolfPortfolio.start()
usage.bindConsentCloud?.(() => MemberView.api())
if (usage.configured) window.GolfGuestEntry.install(usage, window)
const playerName = () => state.player?.name || '한여름'
function portrait(player) {
  if (!player) return 'assets/players/0-1.webp'
  return `assets/players/${g.lookOf(player)}-${player.body + (player.gender === 'male' ? 3 : 0)}.webp`
}
let graduates = []
let hasSeason = false
let restoredSeason = false
let creating = null
const guestSeason = 'golfer-maker-season-1'
let saveKey = guestSeason
let savedSnapshot
let seasonDirty = false
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const fontKey = 'golfer-maker-large-text'
const swingKey = 'golfer-maker-swing'
let autoSwing = true
let offlineStatus = '이 환경에서는 오프라인 저장을 사용할 수 없어요.'
const popup = $('popup')
const art = (i, size = 32) =>
  `<img class="art" width="${size}" height="${size}" alt="" src="assets/item-${i}.webp">`
const money = (n) => n.toLocaleString('ko-KR') + ' G'
const score = (n) => (n === 0 ? 'E' : (n > 0 ? '+' : '') + n)
const signed = (n) => (n > 0 ? '+' : '') + n
const next = (label) =>
  `<button class="primary" data-do="proceed">${label} ${icon('arrow')}</button>`
const back = (action = menuTrail.length ? 'menuBack' : 'close') =>
  `<button class="secondary full" data-do="${action}">돌아가기</button>`
const soundKey = 'golfer-maker-sound'
const mixKey = 'golfer-maker-mix'
const musicLevels = [0.09, 0.18, 0.3]
const soundLevels = [0.32, 0.65, 1]
let state = g.create(),
  volume = 1,
  effectsEnabled = true,
  musicVolume = 1,
  sound = true,
  line = 0,
  timer
try {
  document.documentElement.classList.toggle('large', localStorage.getItem(fontKey) === 'on')
  autoSwing = localStorage.getItem(swingKey) !== 'off'
  restoreMix(localStorage.getItem(mixKey))
} catch {
  $('save-status').textContent = '저장한 게임을 불러올 수 없어요.'
}
function readSeason() {
  try {
    savedSnapshot = localStorage.getItem(saveKey)
    const saved = JSON.parse(savedSnapshot)
    if (savedSnapshot !== null) {
      if (!CloudSeason.playable(saved?.game)) throw Error('invalid season')
      if (Array.isArray(saved.graduates))
        graduates = saved.graduates.map((s) => ({
          ...s,
          player: s.player ? g.normalizePlayer(s.player) : null,
        }))
      state = saved.game
      if (state.player) state.player = g.normalizePlayer(state.player)
      sound = saved.sound !== false
      hasSeason = true
      restoredSeason = true
    }
    restoreSound(localStorage.getItem(soundKey))
    mix()
  } catch {
    $('save-status').textContent = '저장한 게임을 불러올 수 없어요.'
  }
}
// Another tab or a resumed home-screen app may have confirmed the same activity.
// Check against the entire saved season so a stale editor cannot undo a later claim.
function staleSeason() {
  try {
    const owner = MemberView.localOwner()
    if (owner && localStorage.getItem(CloudSeason.journal(owner)) !== null) return true
    return savedSnapshot !== undefined && localStorage.getItem(saveKey) !== savedSnapshot
  } catch {
    return false
  }
}
function resumeSeason() {
  if (!document.hidden && !creating && !popup.open && staleSeason()) location.reload()
}
document.addEventListener('visibilitychange', resumeSeason)
window.addEventListener('pageshow', resumeSeason)
window.addEventListener('storage', (e) => {
  if (e.key === saveKey) resumeSeason()
})
function reportSeasonFailure() {
  usage.record('season_save_failed')
}
function save(candidate = state) {
  if (creating) return
  if (staleSeason()) return location.reload()
  let game, snapshot
  try {
    game = PlayerStats.checkpoint(candidate, savedSnapshot)
    snapshot = JSON.stringify({ game, sound, graduates })
    localStorage.setItem(saveKey, snapshot)
  } catch {
    seasonDirty = true
    $('save-status').textContent = candidate === state
      ? '자동 저장을 사용할 수 없어요. 새로고침하면 진행 상황을 잃습니다.'
      : '기기에 저장할 수 없어 변경을 취소했어요. 저장 공간을 확인해 주세요.'
    reportSeasonFailure()
    return false
  }
  const changed = snapshot !== savedSnapshot
  if (game !== state) Object.assign(state, game)
  savedSnapshot = snapshot
  seasonDirty = false
  $('save-status').textContent = ''
  MemberView.changed()
  return changed
}

// Keep the original result, claim or purchase on screen until the write commits.
// Only the branches changed by an action are copied. Timers and view owners
// retain the same season object, including during a retry from the putting screen.
function trainingDraft() {
  return { ...state, journey: { ...state.journey, training: structuredClone(state.journey?.training) } }
}
function commitAction(draft, selector) {
  if (save(draft)) return true
  const button = popup.querySelector(selector)
  if (button && seasonDirty) {
    button.textContent = '저장 실패 · 다시 시도'
    button.setAttribute('aria-live', 'assertive')
    DailyActions.paint(popup)
  }
  return false
}

// Compare only this action's local milestones. Restoring a save, rerendering
// or reopening a completed lesson never replays a previously earned reward.
function activityMilestones(now = Date.now()) {
  const tasks = Club.tasks(state)
  const paid = state.introPaid
  const lastDay = state.journey?.training?.days?.at(-1)
  const today = Training.day(now)
  const lost = Training.skills.map((_, i) => Training.form(state, i, today).lost)
  const styles = PlayStyles.list(state.journey?.training, today)
  return () => {
    if (Club.tasks(state).some((done, i) => done && !tasks[i])) usage.record('intro_mission_completed')
    if (state.introPaid && !paid) usage.record('intro_reward_claimed')
    if (state.journey?.training?.days?.at(-1) !== lastDay) usage.record('practice_day_credited')
    if (lost.some((n, i) => n > Training.form(state, i, today).lost)) usage.record('form_restored')
    const updated = PlayStyles.list(state.journey?.training, today)
    if (updated.some((style, i) => style.count > styles[i].count)) usage.record('field_practice_credited')
    if (updated.some((style, i) => style.rank > styles[i].rank)) usage.record('play_style_advanced')
  }
}
function saveSchedule() {
  if (!save()) return false
  usage.record('schedule_changed')
  return true
}
function practiceStarted(retry = false) {
  if (retry) usage.record('practice_retried')
  else usage.record('practice_started')
}
// Record the type of a completed adjustment, never its coordinates or value.
// Near-pin, retakes and duels keep their existing property-free signal.
function shotControl(control, method, tour) {
  const stage = tour ? ($('tp-read') ? 'tour_putt' : 'tour_approach') : ($('putt-hit') ? 'putt' : 'approach')
  return { shot_stage: stage, control_type: control, gesture_type: method }
}
function shotSetupChanged(control, method, tour, reversed) {
  const setup = control ? shotControl(control, method, tour) : undefined
  if (setup && typeof reversed === 'boolean') setup.adjustment_reversed = reversed
  if (tour) usage.record('tour_setup_changed', setup)
  else usage.record('shot_setup_changed', setup)
}
function shotSetupCancelled(control, method, tour) {
  usage.record('shot_setup_cancelled', shotControl(control, method, tour))
}
function shotPlayed() {
  usage.record('shot_played')
}
function shotResultViewed() {
  if (!document.hidden) usage.record('shot_result_viewed')
}
function matchFormat(me) {
  return me.standard ? 'standard' : me.allowance !== undefined ? 'handicap'
    : me.playoff !== undefined ? 'tactical' : 'stroke'
}
function matchHolePlayed(mode, me) {
  const match = {
    mode,
    strategy: me.picks.at(-1) === 1 ? 'bold' : 'safe',
    use_focus: me.focus === me.scores.length - 1,
    match_format: matchFormat(me), match_rules: me.rules === 2 ? 'course' : 'legacy',
  }
  usage.record('match_hole_played', match)
}
// Do not assign the result of an asynchronous action to a later account.
function sameAudience() {
  const member = MemberView.profile()?.uid
  const detailed = usage.consent()
  const counting = usage.counting?.()
  return () => (detailed || (counting && usage.counting?.())) &&
    detailed === usage.consent() && member === MemberView.profile()?.uid
}
function shareOutcome() {
  const current = sameAudience()
  return (status) => {
    if (!current()) return
    if (status === 'success') usage.record('share_finished')
    else if (status === 'AbortError') usage.record('share_cancelled')
    else usage.record('share_failed')
  }
}
function inviteOpened() {
  usage.record('invite_opened')
}
function matchInviteViewed() {
  if (!document.hidden) usage.record('match_invite_viewed')
}

// Multiple milestones may share a result screen. Refreshing a score table
// must not suppress an offer impression or report the same result twice.
const seenMilestones = new WeakSet()
const visibleMilestones = new Map()
// Removing an overlay or returning to the tab need not change the target's
// intersection ratio. Recheck only milestones previously obscured in view.
const coveredMilestones = new Set()
const coverChanges = new MutationObserver(refreshMilestones)
function refreshMilestones() {
  if (document.hidden) return
  for (const item of coveredMilestones) {
    const { element, observer } = item
    if (!element.isConnected) {
      forgetMilestone(item.key)
      continue
    }
    observer.unobserve(element)
    observer.observe(element)
  }
}
function forgetMilestone(key) {
  const item = visibleMilestones.get(key)
  if (!item) return
  item.observer.disconnect()
  visibleMilestones.delete(key)
  if (coveredMilestones.delete(item) && !coveredMilestones.size) coverChanges.disconnect()
}
for (const type of ['visibilitychange', 'scrollend', 'transitionend', 'animationend', 'resize', 'consentchange', 'online'])
  window.addEventListener(type, refreshMilestones, true)
function stopMilestones() {
  for (const key of visibleMilestones.keys()) forgetMilestone(key)
}
function observeMilestone(element, key, report, active = () => popup.open) {
  forgetMilestone(key)
  if (!element || !key || seenMilestones.has(key) || !window.IntersectionObserver) return
  const observer = new IntersectionObserver(entries => {
    if (visibleMilestones.get(key) !== item) return
    if (!element.isConnected) return forgetMilestone(key)
    const entry = entries.at(-1)
    if (!entry?.isIntersecting || entry.intersectionRatio < .5) {
      if (coveredMilestones.delete(item) && !coveredMilestones.size) coverChanges.disconnect()
      return
    }
    if (document.hidden || !active() || (usage.configured && !usage.deliveryReady() && !usage.counting?.()) ||
        !GolfViews.visible(window, entry)) {
      if (!coveredMilestones.size) coverChanges.observe(document.body, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open', 'inert', 'class', 'style'],
      })
      coveredMilestones.add(item)
      return
    }
    forgetMilestone(key)
    seenMilestones.add(key)
    report()
  }, { threshold: 0.5 })
  const item = { observer, element, key }
  visibleMilestones.set(key, item)
  observer.observe(element)
}
function watchLeaderboard(mode, players, me) {
  // The parent survives a live score refresh. The verdict itself only
  // exists on a saved pair of completed cards, outside invite previews.
  observeMilestone(popup.querySelector('.turn-verdict'),
    $(mode === 'online' ? 'online-room' : 'friend-board'), () => usage.record('match_turn_viewed'))
  observeMilestone(popup.querySelector('.friend-table .friend-standing:nth-child(2)'),
    $('friendly'), () => {
      usage.record('leaderboard_viewed')
      if (!me || players?.length !== 2 || !players.every(p => p.scores.length === 3)) return
      const rows = Friendly.rank(players)
      if (!rows.some(row => row.seat.id === me.id)) return
      const result = {
        mode, result_band: rows[1].place === 1 ? 'tie' : rows[0].seat.id === me.id ? 'win' : 'loss',
        match_format: matchFormat(me), match_rules: me.rules === 2 ? 'course' : 'legacy',
      }
      usage.record('match_result_viewed', result)
    })
}

function nextSeasonStarted() {
  usage.record('next_season_started')
}
function golferOptionChanged() {
  usage.record('golfer_option_changed')
}
function swingViewed() {
  if (!document.hidden) usage.record('swing_viewed')
}
function swingPlaybackChanged() {
  usage.record('swing_playback_changed')
}

// A drag fires many input events. Record only the final control change,
// without reading the selected value or collecting the player's name.
document.addEventListener('change', ({ target }) => {
  if (target.id === 'golfer-look') golferOptionChanged()
  else if (target.matches('#swing-time, .studio input[type=range]')) swingPlaybackChanged()
  else if (target.matches('#near-aim, #retake-range')) shotSetupChanged()
})

// Keep sound independent of a season, even before a player is registered.
// A previous install can still have a v12 service worker during its first load.
const mixer = typeof CourseAudio === 'undefined' ? null : CourseAudio
function restoreSound(preference) {
  if (!/^[01]:[012]$/.test(preference)) return
  sound = preference[0] === '1'
  volume = Number(preference[2])
}
function restoreMix(preference) {
  if (!/^[01]:(-1|[012])$/.test(preference)) return
  effectsEnabled = preference[0] === '1'
  musicVolume = Number(preference.slice(2))
}
function mix() {
  mixer?.setLevel(sound && effectsEnabled ? soundLevels[volume] : 0)
  mixer?.setMusic?.(sound && musicVolume >= 0 ? musicLevels[musicVolume] : 0)
}
function soundAllowed() {
  return sound && !document.hidden && !$('consent-center')?.open && !(popup.open && $('membership'))
}
function playCue(name) {
  if (effectsEnabled && soundAllowed()) mixer?.cue(name)
}
function swingSound(lead, club) {
  if (effectsEnabled && soundAllowed() && mixer) return mixer.impact(lead, club)
  return () => {}
}
function musicScene() {
  if (!soundAllowed() || musicVolume < 0) return null
  if (!popup.open) return 'clubhouse'
  if (popup.querySelector('#tp-read, .tp-green, #putt-hit')) return 'green'
  if (popup.querySelector('#tour-board, #friend-board, #online-room .online-summary[data-status=finished]')) return 'podium'
  if (currentSwing?.match || popup.querySelector(
    '#online-room, #field-duel, #friendly[data-replay-game], #relay, #invite, #club-round, #tour-play[data-friendly]',
  )) return 'match'
  if (popup.querySelector('#swing, #tour-play')) return 'fairway'
  if (popup.querySelector('#training, .retake, .field, #near-hit, #shot-hit')) return 'practice'
  if (!creating && (state.phase === 'podium' || state.phase === 'end')) return 'podium'
  return state.phase === 'round' ? 'fairway' : 'clubhouse'
}
let audioStarted = false
let musicFrame
function syncScore() {
  if (!audioStarted || musicFrame || document.hidden) return
  musicFrame = requestAnimationFrame(() => {
    musicFrame = null
    mixer?.scene?.(musicScene())
  })
}
function unlockSound() {
  if (!soundAllowed()) return
  audioStarted = true
  mixer?.unlock()
  syncScore()
}
function pauseAudio() {
  cancelAnimationFrame(musicFrame)
  musicFrame = null
  mixer?.stop()
}
function changeSound(channel, index) {
  if (!Number.isInteger(index) || index < -1 || index > 2) return
  const previous = channel === 'master' ? Number(sound) : channel === 'music' ? musicVolume : effectsEnabled ? volume : -1
  if (channel === 'master') sound = !!index
  else if (channel === 'music') musicVolume = index
  else {
    effectsEnabled = index >= 0
    if (effectsEnabled) volume = index
  }
  mix()
  if (index !== previous) {
    const setting = channel === 'master' ? (sound ? 'on' : 'off') : ['off', 'low', 'medium', 'high'][index + 1]
    try {
      if (channel !== 'music') localStorage.setItem(soundKey, Number(sound) + ':' + volume)
      if (channel !== 'master') localStorage.setItem(mixKey, Number(effectsEnabled) + ':' + musicVolume)
      usage.record('audio_preferences_changed', { audio_channel: channel, audio_level: setting })
    } catch {
      usage.record('audio_preferences_failed')
      toast('이 기기에 음량을 저장하지 못했어요.')
    }
    if (channel === 'master') save()
  }
  if (sound) {
    unlockSound()
    if (channel !== 'music') playCue('preview')
  }
}
document.addEventListener('click', e => {
  if (e.isTrusted) unlockSound()
}, true)
// The same dialog hosts menus, asynchronous round updates and the putting green.
const musicObserver = new MutationObserver((records) => {
  // Ignore score counters, animated text and aiming controls within a scene.
  if (records.some(({ target }) => target === popup || target === document.body || target.id === 'online-summary'))
    syncScore()
})
musicObserver.observe(popup, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
musicObserver.observe(document.body, { childList: true }) // consent dialog added/removed
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAudio()
  else if (audioStarted) unlockSound()
})
window.addEventListener('pagehide', pauseAudio)
window.addEventListener('pageshow', () => {
  if (audioStarted) unlockSound()
})
window.addEventListener('storage', (e) => {
  if (e.key === soundKey) restoreSound(e.newValue)
  else if (e.key === mixKey) restoreMix(e.newValue)
  else return
  mix()
  syncScore()
  if (popup.open && popup.querySelector('[data-do=sound]')) settings()
})
function toast(msg) {
  clearTimeout(timer)
  $('toast').textContent = msg
  $('toast').classList.add('show')
  timer = setTimeout(() => $('toast').classList.remove('show'), 1800)
}
function speech(primary = DailyActions.read(state, Date.now()).primary) {
  const i = g.tour[g.tourIndex(state)].focus
  const why = ['비거리가 관건이에요.', '페어웨이가 좁아요.', '퍼트가 까다로워요.'][i]
  const condition = state.life?.late
    ? '어제 모임이 늦게 끝났어요.'
    : state.life?.video
      ? '영상으로 본 스윙을 해 볼까요?'
      : state.life?.fatigue >= 35
        ? '몸이 무거워요. 균형 운동 어때요?'
        : state.life?.focus < 40
          ? '쉬면서 집중을 되찾고 싶어요.'
          : ''
  const tip =
    !state.introPaid && primary !== 'training' && primary !== 'repairSlot' && state.phase === 'plan'
      ? !state.near
        ? '니어핀부터 쳐 볼까요?'
        : !state.checkin
          ? '일정을 확인해 볼까요?'
          : !state.lesson
            ? '오늘의 한 수를 풀어 봐요.'
            : ''
      : ''
  const shot = g.signature.profile(state)
  const intent =
    shot &&
    [
      '이번엔 ‘<span data-amp-block>' + shot.title + '</span>’ 한 번 믿어 볼게요!',
      '파' + g.holes[shot.hole].par + '에서 ' + shot.name + '로 가죠.',
      shot.name + ' 연습한 만큼 자신 있어요!',
    ][state.player?.personality ?? 0]
  const lines = [
    tip ||
      condition ||
      intent ||
      (g.isMatch(state) ? '대회 전엔 체력을 아껴 두죠!' : `첫 홀은 ${why}`),
    state.energy < 60 ? '체력이 낮아요. 쉬어 갈까요?' : '오늘은 어떤 샷을 연습할까요?',
    `다음 주에 체력을 ${g.recovery(state)} 회복할 수 있어요.`,
    state.practice?.[state.week]
      ? '퍼팅 그린에서 한 번 더 연습할까요?'
      : '이번 주 퍼팅에 도전해 볼까요?',
  ]
  return lines[line % lines.length] + icon('down', 16)
}
// Keep a single set of accessible controls. On phones the menu occupies its own
// row outside the scrolling content, including when the browser bars resize.
const mobileLayout = matchMedia('(max-width: 900px)')
function placeMenu() {
  const nav = $('nav')
  if (mobileLayout.matches) $('game-scroll').after(nav)
  else $('tools').before(nav)
}
mobileLayout.addEventListener('change', placeMenu)
placeMenu()

function scrollToStart(smooth = false) {
  const view = mobileLayout.matches && !creating ? $('game-scroll') : window
  view.scrollTo({ top: 0, behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto' })
}

function renderHeader() {
  const menu = `<button data-do="settings" aria-label="메뉴 및 설정">${icon('menu', 23)}</button>`
  if (creating) {
    $('nav').innerHTML = ''
    $('tools').innerHTML =
      `<button class="guide" data-do="guide" aria-label="게임 안내">${icon('info', 21)}<span>게임 안내</span></button>${menu}`
    return
  }
  $('nav').innerHTML = [
    ['home', '홈', 'home'],
    ['schedule', '일정', 'calendar'],
    ['putt', '퍼팅', 'pinFlag'],
    ['shop', '상점', 'shop'],
    ['records', '기록실', 'records'],
  ]
    .map(([id, label, img]) =>
      `<button data-do="${id}"><span>${icon(img)}</span>${label}</button>`,
    )
    .join('')
  $('tools').innerHTML =
    `<button class="balance" data-do="shop" aria-label="보유 금액 ${money(state.money)}, 상점 열기">${money(state.money)}</button>${menu}`
}

const swingButton = `<button class="watch" data-do="preview">${icon('play', 16)}스윙 보기</button>`
function bar(i, label, value, glyph) {
  return `<div class="stat type${i}"><span>${icon(glyph, 19)}${label}</span><b>${value}</b>
    <div class="bar"><i style="width:${value}%"></i></div></div>`
}
function ratings(stats) {
  return stats
    .map((n, i) => `<span><span>${g.activities[i].stat}</span> <b>${n}</b></span>`)
    .join('')
}
function nextSpecialty() {
  const skills = state.stats.map((v, i) => ({
    name: g.specialties[i],
    stat: g.activities[i].stat,
    left: [55, 70, 85][g.mastery(v)] - v,
  }))
  const next = skills.filter((skill) => skill.left > 0).sort((a, b) => a.left - b.left)[0]
  return next ? `‘${next.name}’까지 ${next.stat} ${next.left}점` : '특기 12단계 모두 달성'
}
function profile(day) {
  const date = g.life.dateInfo(day)
  const worn = Club.worn(state)
  return `<section id="profile" aria-label="선수 정보">
    <div class="identity">
      <button class="person" data-do="player" aria-label="선수 정보 ${playerName()}">
        ${worn === null ? '' : Clubhouse.marker(worn, 24)}
        <b class="player-label">${playerName()}</b>
        <span>${state.player ? 'Lv. ' + g.level(state) : '선수 등록'}</span>${icon('chevron', 16)}
      </button>
      <span><time datetime="${date.iso}">${date.md} <i></i> ${date.weekday}요일</time></span>
    </div>
    <button class="ratings" data-do="growth">
      ${state.stats.map((n, i) => `<span class="rating">
        <span>${g.activities[i].stat}</span><b>${n}</b>
        <i aria-hidden="true" style="--value:${n}%"></i>
      </span>`).join('')}
      <span class="next-trait"><span>${nextSpecialty()}</span>
        <span class="growth-link">성장 보기 ${icon('chevron', 15)}</span>
      </span>
    </button>
  </section>`
}

const effect = (i) =>
  i === 4 ? '체력 +' + g.cost(state, i) : g.activities[i].stat + ' +' + g.gain(state, i)
const focusNames = ['파워', '정확도', '퍼팅', '지구력']
function activePlan() {
  const same = (plan) => plan.every((v, i) => state.plan[i] === v)
  if (same(g.recommend(state)) || [0, 1, 2, 3, 4].every((i) => state.plan.includes(i))) return -1
  return [0, 1, 2, 3].find((i) => same(g.recommend(state, i)))
}
function forecast(p, selected) {
  if (!p.stats) return Routine.warning(p)
  const focus = selected >= 0 ? selected : g.tour[g.tourIndex(state)].focus
  const id = focus === 3 ? g.tour[g.tourIndex(state)].focus : focus
  const hole = g.holes[id]
  // Use exactly the same probability calculation as a round on this course.
  const skill = { ...state, round: Array((id - g.tour[g.tourIndex(state)].focus + 3) % 3).fill(0) }
  const risk = focus === 3
  const prob = (s) => g.odds(s, !risk)[risk ? 2 : 0]
  return `<div class="forecast-top"><span>${icon('heart', 19)}체력 <b>${state.energy} → ${p.energy}</b></span>
    <span class="gains">${p.gains.map((v, i) => (v ? `<span class="type${i}" title="${focusNames[i]} +${v}" aria-label="${focusNames[i]} +${v}">${icon(g.activities[i].icon, 18)}+${v}</span>` : '')).join('')}</span>
    </div>
    <div class="odds-line"><span>집중 ${p.life.focus} · 피로 ${p.life.fatigue}</span><b>생활 수지 ${signed(p.money - state.money)} G</b></div>
    <div class="odds-line"><span>파${hole.par} · ${risk ? '안전 공략 시 보기' : '과감한 공략 시 버디'}</span>
      <b>${prob(skill)}% → ${prob({ ...skill, ...p })}%</b>
    </div>`
}
function schedule(now = Date.now()) {
  const home = Routine.isToday()
  document.body.classList.toggle('planning', !home)
  for (const button of $('nav').querySelectorAll('button')) {
    if (button.dataset.do === (home ? 'home' : 'schedule'))
      button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  if (state.phase !== 'plan') {
    $('schedule').replaceChildren()
    return
  }
  const pending = DailyActions.read(state, now)
  const checkin = Checkin.panel(now, pending)
  if (home) {
    $('schedule').innerHTML = checkin
    GolferDirectory.paintOffer()
  } else {
    planView(now)
    $('schedule').querySelector('.schedule-tabs').insertAdjacentHTML('afterend', checkin)
    $('schedule').insertAdjacentHTML(
      'beforeend',
      `<div class="plan-links">
      <button data-do="growth">${Clubhouse.playerPin()}특기와 성장</button>
      <button data-do="tour">${icon('trophy', 20)}대회 일정</button></div>`,
    )
  }
  DailyActions.paint(document, pending)
  Checkin.update()
}
function planView(now) {
  if (Routine.isDaily()) {
    $('schedule').innerHTML = Routine.daily(now)
    return
  }
  const start = g.life.start(state)
  const done = start >= 5
  const p = g.preview(state)
  const selected = activePlan()
  const index = g.tourIndex(state),
    tournament = g.tour[index]
  const left = (index + 1) * 4 - state.week
  const practice = state.practice?.[state.week]
  $('schedule').innerHTML =
    Routine.tabs() +
    `
    <div class="section-top"><h2>${start ? '남은 일정' : '이번 주'}</h2><span class="date">${icon('calendar', 19)}${g.life.dateInfo(g.life.koreaDay(now)).md} <small>${state.week} / 12주</small></span></div>
    <button class="upcoming" data-do="tour">${art(5, 50)}
      <span><small>${left ? left + '주 후 개막' : '이번 주 개막'} · 첫 홀은 ${focusNames[tournament.focus]} 중심</small>
      ${tournament.name}</span>${icon('chevron', 20)}</button>
    <section><div class="trait-header">훈련 방향<button data-do="clear" ${done ? 'disabled' : ''}>${icon('reset', 17)}비우기</button></div>
      <div class="focus" role="group" aria-label="훈련 방향 선택">
        ${['균형', ...focusNames].map((n, i) => `<button data-do="auto" ${done ? 'disabled' : ''} data-n="${i - 1}" aria-pressed="${selected === i - 1}">${n}</button>`).join('')}
      </div>
    </section>
    <div class="cards">${state.plan
      .map(
        (i, d) => `
      <button data-do="edit" ${d < start ? 'disabled' : ''} data-n="${d}" class="day type${i} ${p.tired === d ? 'warning' : ''}">
        <b>${Routine.dayStamp(d, now)}${d < start ? icon('check', 14) : ''}</b>
        ${
          i === null
            ? `${icon('plus', 34)}<strong>선택</strong>`
            : `${art(i, 72)}
        <strong>${i === 3 ? '체력' : g.activities[i].name}</strong>
        <span class="delta">${icon('heart', 15)}${signed(g.cost(state, i))}</span>`
        }
      </button>`,
      )
      .join('')}</div>
    <div class="forecast ${p.stats ? '' : 'problem'}" role="status">${forecast(p, selected)}</div>
    <button class="practice" data-do="practice"><span>${icon('flag', 22)}퍼팅 연습장</span>
      <strong>${practice ? '다시 연습' : '주 1회 최대 200 G'} ${icon('chevron', 20)}</strong></button>`
}
function render() {
  renderHeader()
  schedule()
}
// Only rebuild read-only parent menus. Never replay a gameplay action on Back.
const menuTrail = []
const parentMenus = [
  ['#player-stats', 'playerStats'],
  ['#training', 'training'],
  ['#today-tasks', 'todayTasks'],
  ['.record-menu', 'records'],
  ['.growth-heading', 'growth'],
  ['.bio', 'player'],
  ['.preferences', 'settings'],
  ['.pin-grid', 'markers'],
]
const childMenus = new Set([
  'playerStats',
  'trainStyles',
  'growth', 'training', 'invite', 'friends', 'near', 'lesson', 'coach', 'signature', 'putt',
  'journey', 'shotBook', 'markers', 'album', 'records', 'player', 'guide', 'tour',
])
function rememberMenu(button, action) {
  if (!popup.open || !popup.contains(button) || !childMenus.has(action) ||
      creating || state.phase !== 'plan') return
  const parent = parentMenus.find(([selector]) => popup.querySelector(selector))
  if (!parent || (action === 'player' && !state.player)) return
  const prior = menuTrail.findIndex((entry) => entry.menu === action)
  if (prior >= 0) {
    menuTrail.length = prior
    return
  }
  const skill = popup.querySelector('.training-plan')?.dataset.index
  menuTrail.push({ menu: parent[1], title: $('title').textContent.trim(), action, top: popup.scrollTop, skill })
}
function menuBack() {
  const prior = menuTrail.pop()
  if (!prior || state.phase !== 'plan') return popup.close()
  if (prior.menu === 'training') actions.training(Number(prior.skill))
  else actions[prior.menu]()
  const button = popup.querySelector(`button[data-do="${prior.action}"]`)
  button?.focus({ preventScroll: true })
  popup.scrollTop = prior.top
}
let canClose = true
popup.addEventListener('close', () => {
  if (!popup.open) {
    ClubJobs.detach()
    TourView.exit()
    stopMilestones()
    menuTrail.length = 0
    SwingStudio.stop()
    GolferDirectory.paintOffer()
  }
})
function show(title, content, dismissible = true, up = '') {
  stopMilestones()
  OnlineSync.leave()
  SwingStudio.stop()
  canClose = dismissible
  if (!popup.open) menuTrail.length = 0
  const parent = dismissible && menuTrail.at(-1)
  const previous = parent
    ? `<button data-do="menuBack" aria-label="${parent.title} 화면으로 돌아가기">${icon('left', 23)}</button>`
    : ''
  popup.innerHTML = `<div class="dialog-head">${up || previous}<h2 id="title">${title}</h2>
    ${dismissible ? '<button data-do="close" aria-label="닫기">×</button>' : ''}</div>
    <div class="content">${content}</div>`
  if (!creating && state.phase === 'plan') DailyActions.paint(popup)
  if (!popup.open) popup.showModal()
  popup.scrollTop = 0
  popup.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
}
function edit(day) {
  if (day < g.life.start(state)) return
  show(
    `${icon('calendar', 26)} ${Routine.dayName(day)} 훈련 선택`,
    Routine.moveOptions(day) +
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
    `<p>4주 훈련을 마칠 때마다 3홀 대회가 열려요. 시즌 마지막 대회에서 3위 안에 들면 프로 투어에 진출합니다.</p>` +
      g.tour
        .map(
          (t, i) => `<div class="option ${i === g.tourIndex(state) ? 'selected' : ''}">
      ${art(5, 46)}<span><b>${t.name}</b><br>시즌 ${(i + 1) * 4}주차 · ${t.course}<br>첫 홀은 ${g.activities[t.focus].stat} · 우승 ${money(t.prize)}</span>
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
      `<button class="option" data-do="clubStore">${icon('shop', 26)}<span><b>프로숍 · 용품 25종</b><br>오늘의 골프 전용</span>${icon('chevron', 18)}</button>` +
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
  const current = state.life ? g.life.history(state.life) : []
  const rows = state.weeks.map(
    (w, i) => `<div class="record"><b>${i + 1}주차</b>
    <div>${w.plan.map((n) => art(n, 28)).join('')}</div>
    <small>${
      w.gains
        .map((n, j) => (n ? g.activities[j].stat + ' +' + n : ''))
        .filter(Boolean)
        .join(' · ') || '휴식'
    }<br>
    체력 ${w.before} → ${w.energy}${w.event ? ' · ' + w.event : ''}</small>${Routine.details(w.days, i + 1)}</div>`,
  )
  const day = g.life.koreaDay(Date.now())
  const shot = g.signature.profile(state)
  const tiles = [
    ['growth', icon('trend', 24), '특기와 성장', nextSpecialty()],
    ['friends', icon('pair', 24), '대결 라운지', FriendlyView.teaser()],
    ['shotBook', icon('wind', 24), '나의 샷 노트', shot ? shot.title + ' Lv.' + shot.level : '첫 주특기 기록하기'],
    ['markers', Clubhouse.playerPin(), '볼 마커 컬렉션', Club.owned(state).length + ' / ' + Club.markers.length + '개 수집'],
  ]
  if (graduates.length) tiles.push(['album', icon('trophy', 24), '완주 선수 보관함', graduates.length + '시즌'])
  const menu = tiles.map(([action, graphic, title, detail]) =>
    `<button data-do="${action}">${graphic}<span><b>${title}</b><small>${detail}</small></span>${icon('chevron', 18)}</button>`
  ).join('')
  show(
    `${icon('records')} 기록실`,
    `<div class="season-overview">
      <small>시즌 ${Journey.season(state)} · ${state.week}주차</small>
      <h3>${playerName()} <span>Lv.${g.level(state)}</span></h3>
      <div><span>훈련 <b>${rows.length}주</b></span><span>대회 <b>${state.results.length}회</b></span>
        <span>상금 <b>${money(state.results.reduce((n, r) => n + r.prize, 0))}</b></span></div>
    </div>
    <div class="record-menu">${menu}</div>
    ${InviteView.link(day)}
    ${GolfStory.link(state)}
    <h3 class="record-heading">시즌 기록</h3>` +
      (state.results.length ? results() : '') +
      (current.length
        ? `<h3>${state.week}주차 · 진행 중</h3>${Routine.details(current)}`
        : '') +
      (rows.reverse().join('') ||
        (current.length ? '' : '<p>활동을 확인하면 이곳에 기록이 쌓여요.</p>')) +
      back(),
  )
}
function saveToggle(key, enabled, setting, warning) {
  const option = enabled ? 'on' : 'off'
  try {
    localStorage.setItem(key, option)
  } catch {
    usage.record('setting_save_failed')
    return toast(warning)
  }
  usage.record('setting_changed', { setting_id: setting, option_id: option })
}

function settings() {
  const levels = ['끔', '작게', '보통', '크게']
  show(
    `${icon('settings')} 설정`,
    `<div class="preferences">
    ${MemberView.link()}
    <button class="secondary full" data-do="sound" aria-pressed="${sound}">${icon(sound ? 'sound' : 'muted')}전체 소리 · ${sound ? '켜짐' : '꺼짐'}</button>
    ${sound ? `<div class="sound-panel">
      <h3>배경음악</h3>
      <div class="sound-levels" role="group" aria-label="배경음악 크기">
        ${levels.map((label, i) =>
          `<button data-do="musicVolume" data-n="${i - 1}" aria-pressed="${musicVolume === i - 1}">${label}</button>`,
        ).join('')}
      </div>
      <h3>효과음</h3>
      <div class="sound-levels" role="group" aria-label="효과음 크기">
        ${levels.map((label, i) =>
          `<button data-do="volume" data-n="${i - 1}" aria-pressed="${(effectsEnabled ? volume : -1) === i - 1}">${label}</button>`,
        ).join('')}
      </div>
    </div>` : ''}
    ${creating ? '' : `<button class="secondary full" data-do="tour">${icon('trophy', 21)} 대회 일정</button>`}
    <p>매주 체력이 ${g.recovery(creating ? { player: draft } : state)} 회복됩니다. 진행 상황은 이 브라우저에 자동 저장됩니다.</p>
    <button class="secondary full" data-do="guide">${icon('info', 20)} 게임 안내</button>
    <div class="offline" role="status">${icon('info', 20)}<span id="offline-status">${offlineStatus}</span></div>
    <button class="secondary full" data-do="textSize" aria-pressed="${document.documentElement.classList.contains('large')}">${icon('text')}큰 글씨 · ${document.documentElement.classList.contains('large') ? '켜짐' : '꺼짐'}</button>
    ${
      reducedMotion.matches
        ? '<p>기기의 동작 줄이기가 켜져 있어요. 스윙은 ‘스윙 보기’를 누를 때만 재생됩니다.</p>'
        : `<button class="secondary full" data-do="autoSwing" aria-pressed="${autoSwing}">${icon('play', 21)}대회 스윙 자동 재생 · ${autoSwing ? '켜짐' : '꺼짐'}</button>`
    }
    ${$('install').hidden ? '' : `<button class="secondary full" data-do="install">${icon('home', 21)}홈 화면에 추가</button>`}
    ${actions.update ? `<button class="secondary full" data-do="update">${icon('reset', 21)}최신 버전 불러오기</button>` : ''}
    ${
      creating
        ? ''
        : `<button class="secondary full" data-do="player">${icon('golf', 21)}${state.player ? '선수 정보' : '기록 유지하고 선수 등록'}</button>
    <button class="secondary full" data-do="restart">${icon('plus', 21)}새 선수로 다시 시작</button>`
    }</div>${back()}`,
  )
}
function specialtyEffect(i, n) {
  return i === 3 ? `모든 홀 보기 −${n}%p` : `파${g.holes[i].par} 버디 +${n * 2}%p`
}
function growth() {
  const current = state.phase === 'plan' && state.life ? g.life.history(state.life) : []
  const total = [...state.weeks, ...current].reduce(
    (sum, row) => sum + row.gains.reduce((a, b) => a + b, 0),
    Number(state.phase === 'plan' && state.coaching?.week === state.week),
  )
  const awards = state.stats.reduce((n, v) => n + g.mastery(v), 0)
  show(
    `${icon('medal')} 특기와 성장`,
    `
    ${PlayerStats.link()}
    <div class="growth-heading"><div>Lv. ${g.level(state)} · ${playerName()}<b>생활과 훈련으로 +${total}점</b></div><span>특기 ${awards} / 12</span></div>
    ${TrainingView.link(Date.now())}
    <button class="secondary full" data-do="studio">${icon('play', 18)} ${Journey.improved(state) ? '첫날과 스윙 비교' : '훈련 후 스윙 미리 보기'}</button>
    <p>능력치가 55, 70, 85에 도달할 때마다 특기가 한 단계씩 오릅니다. 대회 확률에 바로 반영돼요.</p>
    ${state.stats
      .map((v, i) => {
        const rank = g.mastery(v),
          remaining = [55, 70, 85][rank] - v
        return `<div class="skill-row type${i}">
       <div class="skill-title">${icon(g.activities[i].icon, 22)}${g.specialties[i]} <span>${rank ? rank + '단계' : '준비 중'}</span><b>${focusNames[i]} ${v}</b></div>
       <div class="bar"><i style="width:${v}%"></i></div>
       <div class="progress-info"><span>${rank ? '' : '획득 시 '}${specialtyEffect(i, rank || 1)}</span><b>${rank < 3 ? remaining + '점 더 필요' : '최고 단계'}</b></div>
      </div>`
      })
      .join('')}
    <button class="secondary full" data-do="shotBook">${icon('wind')}나의 샷 노트 ${icon('chevron', 18)}</button>
    <button class="secondary full" data-do="records">주간 기록 보기 ${icon('chevron', 18)}</button>${back()}`,
  )
  if (!document.hidden) usage.record('growth_reviewed')
}

function summary() {
  const w = state.weeks.at(-1)
  const before = state.stats.map((v, i) => v - w.gains[i])
  const level = g.level(state)
  const levelUp = level > g.level({ stats: before })
  const awards = state.stats
    .map((v, i) => {
      const rank = g.mastery(v)
      if (rank === g.mastery(before[i])) return ''
      return `<div class="award">${icon('medal', 30)}<span>${g.specialties[i]} ${rank}단계 달성<small>${specialtyEffect(i, rank)}</small></span></div>`
    })
    .join('')
  show(
    `${icon('check')} ${state.week}주차 훈련 완료`,
    `
    <div class="week-result">
      <img width="104" height="104" src="${portrait(state.player)}" alt="">
      <div><span>${playerName()} · Lv. ${level}${levelUp ? ' 달성!' : ''}</span>
        <b>능력치 +${w.gains.reduce((a, b) => a + b, 0)}</b></div>
    </div>
    ${Journey.interest(state)?.id === 'swing' && Journey.improved(state) ? '<button class="secondary full" data-do="filmYear" data-n="-1">첫날과 스윙 비교</button>' : ''}
    ${awards}
    ${ShotBook.trainingNote(state)}
    ${w.coaching != null ? `<p>원포인트 레슨 · ${focusNames[w.coaching]} +1 포함</p>` : ''}
    ${w.gains.map((v, i) => (v ? `<div class="row gain type${i}">${icon(g.activities[i].icon, 23)}${focusNames[i]}<b>${before[i]} → ${state.stats[i]}</b><strong>+${v}</strong></div>` : '')).join('')}
    <div class="row">${icon('heart')}체력 <b>${w.before} → ${w.energy}</b></div>
    ${Routine.weekResult(w.days)}
    <p>${g.isMatch(state) ? '이번 주 대회는 ' + g.tour[g.tourIndex(state)].name + '입니다.' : `다음 주 시작 체력은 ${Math.min(100, state.energy + g.recovery(state))}입니다.${g.events[state.week] ? ' 이벤트 선택에 따라 달라질 수 있어요.' : ''}`}</p>` +
      next(g.isMatch(state) ? '대회 출전' : g.events[state.week] ? '주간 이벤트' : '다음 주로'),
    false,
  )
}
function choice() {
  const [title, desc, ...options] = g.events[state.week]
  show(
    `${icon('star')} ${title}`,
    `<img class="event-art" alt="" src="assets/events/${state.week}.webp"><p>${desc}</p>` +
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
    ${OddsView.applied(id, state.roundDay)}
    ${state.life ? `<div class="life-note">집중 ${state.life.focus} · 피로 ${state.life.fatigue} · 경기력 ${signed(g.life.edge(state))}</div>` : ''}
    ${[id, 3].map((i) => (g.mastery(state.stats[i]) ? `<div class="trait-bonus">${icon('medal', 21)}${g.specialties[i]} · ${specialtyEffect(i, g.mastery(state.stats[i]))} 적용</div>` : '')).join('')}
    ${state.player?.personality < 2 ? `<div class="trait-bonus">${icon(traits.personality.icons[state.player.personality], 20)} ${g.personalities[state.player.personality].name} · ${g.personalities[state.player.personality].tip} 적용</div>` : ''}
    <div class="row">${icon(a.icon)} ${a.stat} ${state.stats[id]} <b>지구력 ${state.stats[3]} · 체력 ${state.energy}</b></div>` +
      ['안전하게 공략', '과감하게 공략']
        .map((label, i) => {
          const [birdie, par, bogey] = g.odds(state, i)
          return `<button class="option" data-do="shot" data-n="${i}">${art(i ? 0 : 2, 44)}<span><b>${label}</b><br>버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</span></button>`
        })
        .join('') +
      ShotBook.tournament(),
    false,
  )
}
// Practice never writes a save. Tournament results are committed before the first frame.
let currentSwing
function replayHighlight(week, albumIndex) {
  const golfer = albumIndex === -1 ? state : graduates[albumIndex]
  const entry = golfer?.signature?.rounds.find((r) => r.week === week)
  replayMemory(entry)
}
function replayMemory(entry) {
  if (!entry?.stats) return
  if (!popup.open) return playSwing(entry.hole, entry.score, true, entry.id, { entry })
  // Restore the same album page, expanded cards and scroll position on exit.
  const children = [...popup.children]
  const scroll = popup.scrollTop,
    focus = document.activeElement,
    dismissible = canClose
  playSwing(entry.hole, entry.score, true, entry.id, {
    entry,
    restore() {
      popup.replaceChildren(...children)
      canClose = dismissible
      popup.scrollTop = scroll
      focus?.focus({ preventScroll: true })
    },
  })
}
function playSwing(id, result, aggressive = true, stroke, highlight) {
  const memory = highlight?.entry
  const review = result == null || Boolean(memory)
  const player = g.normalizePlayer(highlight?.friend ?? (memory ? memory.player : creating ? draft : state.player))
  if (typeof Swing === 'undefined' || !window.Path2D) {
    if (highlight?.restore && !review) return highlight.restore()
    if (!review) return renderCareer()
    return toast('스윙 화면을 불러오지 못했어요. 앱을 다시 열어 주세요.')
  }
  const hole = g.holes[id]
  // An unregistered legacy golfer keeps the season's trained stats even
  // while trying a new appearance. Other drafts start with their own stats.
  const initial = g.create(player)
  const season = highlight?.friend || memory || (creating && creating !== 'legacy' ? initial : state)
  const current = SwingMotion.form(player, season)
  const shape =
    !memory && review && (!creating || creating === 'legacy') ? state.signature?.active : stroke
  const shapeName = g.signature.types.find((t) => t.id === shape)?.name
  const skills = [0, 1, 3]
  const compare = !memory && review && skills.some((i) => current.stats[i] !== initial.stats[i])
  const basic = compare && SwingMotion.form(player, { ...season, stats: initial.stats })
  let showBasic = compare && !!currentSwing?.basic
  const title = memory?.near
    ? `<img class="swing-portrait" src="${portrait(player)}" alt=""><span>${player.name} · ${memory.favorite ? '간직한 샷' : '베스트 샷'}<small>${player.age}세 · ${Math.abs(memory.near.error) <= 0.1 ? '홀인원' : Clubhouse.metres(Math.abs(memory.near.error))}</small></span>`
    : memory
      ? `<img class="swing-portrait" src="${portrait(player)}" alt=""><span>${player.name} · ${shapeName} Lv. ${memory.level}<small>${g.tour[g.tourIndex(memory)].name} · ${memory.index + 1}H</small></span>`
      : review
        ? `<img class="swing-portrait" src="${portrait(player)}" alt=""><span>${player.name} · ${shapeName || '연습'} 스윙<small>${player.age}세 · ${g.personalities[player.personality].name} · ${g.bodies[player.body].name}</small></span>`
        : `HOLE ${highlight?.number ?? state.round.length} · ${hole.name}${shapeName ? ' · ' + shapeName : ''}`
  const courses = memory?.near
    ? `<span class="highlight-hole">${memory.trip ? Journey.courses[id].name : hole.name} · ${memory.near.distance} m</span>`
    : memory
      ? `<span class="highlight-hole">${hole.name} · ${['버디', '파', '보기'][result + 1]}</span>`
      : g.holes
          .map(
            (h, i) =>
              `<button data-do="preview" data-n="${i}" aria-pressed="${i === id}">${h.name}</button>`,
          )
          .join('')
  const moments = [
    ['어드레스', 0],
    ['백스윙 톱', Swing.top],
    ['임팩트', Swing.impact],
    ['피니시', Swing.finish],
  ]
  const vertical = matchMedia('(max-width: 640px) and (orientation: portrait)')
  const height = () => (review && !memory?.near && vertical.matches ? 800 : 540)
  let rate = review && currentSwing ? currentSwing.rate : 1
  currentSwing?.stop()
  popup.classList.add('cinematic')
  show(
    title,
    `
    <div class="film" aria-busy="true">
      <canvas width="960" height="${height()}" id="swing" role="img" aria-label="${memory?.trip ? Journey.courses[id].name : hole.name}에서 ${player.name} 선수의 스윙"></canvas>
      <strong id="verdict" role="status"></strong>
    </div>
    ${
      review
        ? `<div class="swing-readout">
        <div id="swing-stats" aria-live="polite"></div>
        ${compare ? '<button disabled id="swing-compare"></button>' : ''}
      </div>
      <div class="transport">
        <button id="swing-play" aria-label="일시 정지" data-playing disabled>${icon('play', 20)}</button>
        <input type="range" id="swing-time" aria-label="스윙 재생 위치" min="0" max="${Swing.duration}" step="0.01" value="0" disabled>
        <button id="swing-slow" aria-label="느리게 재생, 0.4배속" aria-pressed="${rate < 1}" disabled>${rate < 1 ? '0.4배속' : '느리게'}</button>
      </div>
      <div class="moments" role="group" aria-label="원하는 자세에서 멈추기">
        ${moments.map(([name]) => `<button disabled>${name}</button>`).join('')}
      </div>
      <div class="reel">${courses}
        <button data-do="replay" aria-label="다시 보기" disabled>${icon('reset', 18)}<span>다시 보기</span></button>
      </div>`
        : ''
    }`,
    false,
  )
  popup
    .querySelector('.dialog-head')
    .insertAdjacentHTML(
      'beforeend',
      `<button data-do="skip">${review ? '닫기' : '건너뛰기'}</button>`,
    )
  popup.querySelector('[data-do=skip]').focus({ preventScroll: true })
  const canvas = $('swing')
  const course = new Image()
  const play = $('swing-play'),
    seek = $('swing-time'),
    slow = $('swing-slow')
  const stops = popup.querySelectorAll('.moments button')
  const toggle = $('swing-compare')
  function loadSwing() {
    const form = showBasic ? basic : current
    paint = Swing.scene(canvas, course, player, id, {
      form,
      score: result,
      aggressive,
      shape,
      near: memory?.near,
    })
    if (!review) return
    $('swing-stats').innerHTML =
      `<span class="sr-only">${showBasic ? '기본' : '현재'} 능력치</span>` +
      skills.map((i) => `<span>${g.activities[i].stat} <b>${form.stats[i]}</b></span>`).join('')
    if (toggle) {
      toggle.textContent = showBasic ? '현재 보기' : '기본 보기'
      toggle.setAttribute(
        'aria-label',
        showBasic ? '현재 능력치로 보기' : '같은 선수의 기본 능력치로 보기',
      )
      toggle.closest('.swing-readout').classList.toggle('baseline', showBasic)
    }
  }
  let frame,
    last,
    paint,
    silence,
    step = -1,
    at = 0,
    endTime = Swing.duration,
    shown = false
  function draw(t) {
    at = t
    paint(t)
    if (!review) {
      if (!shown && t >= Swing.landing) {
        shown = true
        // Give the score its full reading time, even on a slow first frame.
        endTime = t + 0.9
        $('verdict').textContent = ['버디! −1', '파', '보기 +1'][result + 1]
      }
      return
    }
    seek.value = t
    seek.style.setProperty('--at', (100 * t) / Swing.duration + '%')
    const active = moments.findLastIndex(([, time]) => t >= time)
    if (active !== step) {
      stops[step]?.removeAttribute('aria-current')
      step = active
      stops[step].setAttribute('aria-current', 'step')
    }
    seek.setAttribute('aria-valuetext', `${moments[step][0]} · ${t.toFixed(2)}초`)
  }
  function resize() {
    canvas.height = height()
    if (paint) draw(at)
  }
  function tick(now) {
    // Accumulate scene time at the selected rate, but schedule audio in real seconds.
    const t = Math.min(endTime, at + ((now - (last ?? now)) * rate) / 1000)
    last = now
    const lead = (Swing.impact - t) / rate
    if (!silence && at < Swing.impact && lead <= 0.15 && lead > -0.06 && sound)
      silence = swingSound(lead, memory?.near || hole.par === 3 ? 'iron' : 'driver')
    if (at < paint.contact && t >= paint.contact && t < paint.contact + 0.12) playCue('grass')
    if (t > at) draw(t)
    if (at < endTime) frame = requestAnimationFrame(tick)
    else if (review) run(false)
    else finishSwing()
  }
  function run(playing) {
    cancelAnimationFrame(frame)
    silence?.()
    silence = null
    last = null
    if (playing) frame = requestAnimationFrame(tick)
    if (!review) return
    play.toggleAttribute('data-playing', playing)
    play.setAttribute('aria-label', playing ? '일시 정지' : '재생')
  }
  currentSwing = {
    match: !!highlight?.number,
    restore: highlight?.restore,
    get rate() {
      return rate
    },
    get basic() {
      return showBasic
    },
    replay() {
      draw(0)
      run(true)
    },
    stop() {
      run(false)
      vertical.removeEventListener('change', resize)
      course.onload = course.onerror = null
      currentSwing = null
    },
  }
  course.onerror = () => {
    finishSwing()
    toast('코스 그림을 불러오지 못했어요.')
  }
  course.onload = () => {
    loadSwing()
    // Load the first pose before starting the clock, even on a cold renderer.
    draw(0)
    canvas.parentElement.setAttribute('aria-busy', 'false')
    swingViewed()
    if (review) {
      for (const control of popup.querySelectorAll(':disabled')) control.disabled = false
      if (toggle)
        toggle.onclick = () => {
          showBasic = !showBasic
          swingPlaybackChanged()
          loadSwing()
          // Compare exactly the same position when paused, otherwise replay.
          if (play.hasAttribute('data-playing') || at >= Swing.duration) currentSwing.replay()
          else draw(at)
        }
      play.onclick = () => {
        swingPlaybackChanged()
        if (at >= Swing.duration) draw(0)
        run(!play.hasAttribute('data-playing'))
      }
      slow.onclick = () => {
        swingPlaybackChanged()
        rate = rate === 1 ? 0.4 : 1
        slow.setAttribute('aria-pressed', rate < 1)
        slow.textContent = rate < 1 ? '0.4배속' : '느리게'
        if (play.hasAttribute('data-playing')) run(true)
      }
      function pauseAt(time) {
        run(false)
        draw(time)
      }
      seek.onpointerdown = () => run(false)
      seek.oninput = () => pauseAt(seek.valueAsNumber)
      stops.forEach((button, i) => {
        button.onclick = () => {
          swingPlaybackChanged()
          pauseAt(moments[i][1])
        }
      })
    }
    run(true)
  }
  if (review) vertical.addEventListener('change', resize)
  course.src = memory?.trip ? `assets/escape-${id}.svg` : `assets/holes/${id}.webp`
}
function finishSwing() {
  if (!currentSwing) return
  const restore = currentSwing.restore
  currentSwing.stop()
  popup.classList.remove('cinematic')
  if (restore) return restore()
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
    ${GolfStory.cheers(state)}
    ${ShotBook.result(state)}
    <ol class="standings">${scores
      .map(
        ({ name, points, mine }) => `<li class="${mine ? 'mine' : ''}">
      ${scores.findIndex((row) => row.points === points) + 1}위 ${name} <b>${score(points)}</b></li>`,
      )
      .join('')}</ol>` + next(state.week === 12 ? '시즌 결산' : '다음 주로'),
    false,
  )
}
function results(s = state) {
  return s.results
    .map(
      (r, i) =>
        `<div class="row">${art(5, 22)}${g.tour[i].name}<b>${r.rank}위 (${score(r.score)})</b></div>`,
    )
    .join('')
}
// Archive only completed golfers when the player confirms the next season.
// The final card and the replacement game share one storage write.
function seasonCard(s) {
  const name = s.player?.name || '한여름'
  const [title, desc] = g.ending(s)
  const prizes = s.results.reduce((sum, r) => sum + r.prize, 0)
  return `<div class="season-card">
    <div class="finale"><img src="${portrait(s.player)}" alt="">
      <div>${art(5, 50)}<b>${name} · Lv. ${g.level(s)}</b>
        ${s.player ? `${s.player.age}세 · ${traits.personality.names[s.player.personality]} · ${traits.body.names[s.player.body]}` : ''}
      </div>
    </div>
    <h3>${title}</h3><p>${desc}</p>
    <div class="final-skills">${s.stats.map((n, i) => bar(i, focusNames[i], n, g.activities[i].icon)).join('')}</div>
    ${GolfStory.season(s)}
    ${ShotBook.season(s)}
    ${results(s)}
    <p>시즌 누적 상금 <b>${money(prizes)}</b></p>
  </div>`
}
function album() {
  const complete = state.phase === 'end'
  show(
    `${icon('trophy')}완주 선수 보관함`,
    `
    <p>이 기기에서 끝까지 키운 골퍼의 시즌 기록입니다.</p>
    ${graduates
      .map(
        (s, i) => `<details ${i === 0 ? 'open' : ''}>
      <summary class="archived-golfer">${graduates.length - i}번째 시즌 · ${s.player?.name || '한여름'} · Lv. ${g.level(s)}</summary>
      ${seasonCard(s)}</details>`,
      )
      .join('')}
    ${back(complete ? 'conclude' : 'records')}`,
    !complete,
  )
}
function end() {
  show(
    `${icon('star')} 시즌 결산`,
    seasonCard(state) +
      (graduates.length
        ? `<button class="secondary full" data-do="album">이전 시즌 보기</button>`
        : '') +
      `${state.player ? '<button class="primary" data-do="yearOffer">이 선수로 다음 시즌 이어가기 ' + icon('arrow', 22) + '</button>' : ''}
      <button class="secondary full" data-do="restart">다음 선수 만들기</button>`,
    false,
  )
}
function refresh() {
  const changed = save()
  renderCareer()
  return changed
}
function renderCareer() {
  document.body.classList.remove('creating')
  $('creator').hidden = true
  $('career').hidden = false
  render()
  if (state.phase === 'plan') {
    popup.close()
    FriendlyView.receive()
  } else ({ summary, choice, round, podium, end })[state.phase]()
}
function resetDialog() {
  show(
    '새 게임',
    `<p data-amp-block>${state.phase === 'end' ? `${playerName()} 선수의 능력치와 대회 성적은 이 기기의 기록실에 보관됩니다. ${draft.name} 선수로 새 시즌을 시작할까요?` : `진행 중인 시즌을 지우고 ${draft.name} 선수로 시작할까요? 이번 시즌의 기록은 복구할 수 없어요.`}</p><button class="primary" data-do="reset">새 시즌 시작</button>` +
      back('cancel'),
    state.phase === 'plan',
  )
}
function archiveSeason() {
  const { player, stats, results, owned, journey, near } = state
  graduates.unshift({
    player,
    stats,
    results,
    owned,
    journey,
    near,
    returnShot: ReturnShot.archive(state),
    signature: g.signature.archive(state),
  })
}
function yearOffer() {
  if (state.phase !== 'end' || !state.player) return
  const age = state.player.age
  const nextAge = Math.min(age + 1, 80)
  const words =
    nextAge === age
      ? '80세부터는 나이를 유지해요.'
      : age < 65 && nextAge >= 65
        ? '이제 균형 운동의 정확도 보너스가 커져요.'
        : nextAge >= 40
          ? '강훈련이 이어지는 날엔 균형 운동으로 피로를 관리하세요.'
          : '다음 시즌에도 같은 동반자와 함께해요.'
  show(
    '다음 시즌',
    `
    <div class="bio"><span class="bio-face"><img width="108" src="${portrait(state.player)}" alt=""></span>
      <div><h2>${playerName()}</h2>${nextAge}세 · ${Journey.season(state) + 1}번째 시즌</div></div>
    ${state.player.look == null ? lookControl('year-look', '다음 시즌부터 유지돼요') : ''}
    <p>${words}</p>
    <p>이번 시즌을 보관하고 새 12주를 시작해요. 능력치, 장비, 잔액, 주특기와 개인 기록은 이어져요.</p>
    <p class="life-hint">대회 순위와 훈련 일정은 새로 시작해요. 다음 활동은 원래 확인 시각에 열려요.</p>
    <button class="primary" data-do="newYear">같은 선수로 시작</button>` + back('conclude'),
    false,
  )
  if (state.player.look == null)
    bindLook('year-look', { ...state.player }, popup.querySelector('.bio img'))
}
function newYear() {
  const next = Journey.nextYear(state)
  if (!next) return
  if ($('year-look')) next.player.look = $('year-look').valueAsNumber
  archiveSeason()
  state = next
  Routine.reset(true)
  line = 0
  if (refresh()) nextSeasonStarted()
  scrollToStart()
}
const actions = {
  clubJobs: () => ClubJobs.open('work'),
  clubStore: () => ClubJobs.open('store'),
  ...GolfStory.actions,
  ...InviteView.actions,
  ...FriendlyView.actions,
  ...Relay.actions,
  ...FieldDuel.actions,
  ...TourView.actions,
  ...TourPlay.actions,
  ...TourReview.actions,
  ...OnlineView.actions,
  ...MemberView.actions,
  ...SocialView.actions,
  ...Arena.actions,
  ...Ghost.actions,
  ...GolferDirectory.actions,
  ...Lounge.actions,
  ...PlayerStats.actions,
  ...InviteGate.actions,
  ...Induction.actions,
  ...TrainingView.actions,
  yearOffer,
  newYear,
  ...ShotBook.actions,
  ...Routine.actions,
  ...Checkin.actions,
  ...Clubhouse.actions,
  home: () => {
    Routine.actions.todayTab()
    scrollToStart(true)
  },
  schedule: () => {
    Routine.actions.dayTab()
    scrollToStart()
  },
  sound: () => {
    changeSound('master', Number(!sound))
    settings()
    popup.querySelector('[data-do=sound]').focus()
  },
  volume: (n) => {
    changeSound('effects', n)
    settings()
    popup.querySelector('[data-do=volume][aria-pressed=true]').focus()
  },
  musicVolume: (n) => {
    changeSound('music', n)
    settings()
    popup.querySelector('[data-do=musicVolume][aria-pressed=true]').focus()
  },
  talk: () => {
    line++
    $('speech').innerHTML = speech()
  },
  tour: showTour,
  shop,
  settings,
  records,
  edit,
  close: closePopup,
  menuBack,
  growth,
  album,
  conclude: end,
  textSize: () => {
    const large = document.documentElement.classList.toggle('large')
    saveToggle(fontKey, large, 'large_text', '글자 크기는 이번 실행에만 적용됩니다.')
    settings()
    popup.querySelector('[data-do=textSize]').focus()
  },
  practice: () => actions.putt(),
  putt: () => {
    if (typeof Putting === 'undefined')
      return toast('인터넷에 연결한 뒤 최신 버전을 다시 불러와 주세요.')
    Putting.open({
      player: g.normalizePlayer(state.player),
      stats: state.stats,
      week: state.week,
      previous: state.practice?.[state.week],
      resolve: (holed) => {
        const unlocked = holed && !Club.owned(state).includes(3)
        const reward = g.awardPractice(state, holed)
        if (unlocked && !reward) state.puttHoled = true
        const now = Date.now()
        const milestones = activityMilestones(now)
        const practised = Training.practice(state, now, 'putt')
        if (reward || unlocked || practised) {
          if (save()) milestones()
          render()
        }
        return { reward, unlocked }
      },
    })
  },
  auto: (n) => {
    state.plan = g.recommend(state, n)
    saveSchedule()
    schedule()
    $('schedule').querySelector(`.focus [data-n="${n}"]`)?.focus({ preventScroll: true })
    if (
      n >= 0 &&
      state.plan.slice(g.life.start(state)).filter((i) => i === n).length <
        Math.min(2, 5 - g.life.start(state))
    )
      toast('체력 회복을 위해 휴식을 더 넣었어요.')
  },
  clear: () => {
    state.plan.fill(null, g.life.start(state))
    saveSchedule()
    schedule()
  },
  set: (n, d) => {
    if (d < g.life.start(state)) return
    state.plan[d] = n
    const preview = $('player-stats')
    popup.close()
    if (saveSchedule() && preview) toast(g.activities[n].name + ' 일정을 저장했어요. 해당 시간에 확인해 주세요.')
    schedule()
    $('schedule').querySelectorAll('.day')[d]?.focus({ preventScroll: true })
  },
  buy: (n) => {
    show(
      '장비 구입',
      `<p><b>${g.gear[n].name}</b><br>${money(g.gear[n].price)}에 구입할까요?</p>
    <button data-do="confirm" data-n="${n}" class="primary">구입하기</button>` + back('shop'),
    )
    if (!document.hidden) usage.record('shop_offer_viewed')
  },
  confirm: (n) => {
    const draft = { ...state, owned: [...state.owned] }
    if (g.buy(draft, n) && commitAction(draft, '[data-do=confirm]')) {
      usage.record('gear_purchased')
      render()
      shop()
    }
  },
  proceed: () => {
    Routine.reset()
    g.proceed(state)
    line = 0
    if (refresh()) {
      if (state.phase === 'round') usage.record('tournament_entered')
      if (state.phase === 'end') usage.record('season_completed')
    }
  },
  choice: (n) => {
    g.choose(state, n)
    line = 0
    if (refresh()) usage.record('story_decision_applied')
  },
  shot: (n) => {
    if (state.phase !== 'round' || !g.odds(state, n)) return
    const hole = g.holeId(state)
    const shape = n === 2 ? state.signature.active : undefined
    g.play(state, n)
    if (save()) {
      if (n === 2) usage.record('signature_used')
      usage.record('hole_completed')
      if (state.phase === 'podium') usage.record('tournament_completed')
    }
    if (autoSwing && !reducedMotion.matches) playSwing(hole, state.round.at(-1), Boolean(n), shape)
    else {
      swingSound(0, g.holes[hole].par === 3 ? 'iron' : 'driver')
      renderCareer()
    }
  },
  highlight: replayHighlight,
  bestShot: (n, day) => {
    const s = day >= 0 ? graduates[day] : state
    if (s) replayMemory(n === -1 ? s.journey?.pin : Journey.card(s, n)?.clip)
  },
  preview: (id) => playSwing(id || 0),
  replay: () => currentSwing?.replay(),
  skip: finishSwing,
  autoSwing: () => {
    autoSwing = !autoSwing
    saveToggle(swingKey, autoSwing, 'auto_swing', '이 설정은 앱을 닫을 때까지 유지돼요.')
    settings()
    popup.querySelector('[data-do=autoSwing]')?.focus()
  },
  guide: guideDialog,
  player: () => (state.player ? playerDialog() : openCreator('legacy')),
  saveLook: () => {
    if (!state.player || state.player.look != null || !$('saved-look')) return
    state.player.look = $('saved-look').valueAsNumber
    save()
    render()
    playerDialog()
  },
  restart: () => openCreator('replace'),
  abandon: () => {
    if (creating) usage.record('golfer_creation_cancelled')
    creating = null
    renderCareer()
  },
  cancel: () => popup.close(),
  reset: () => startSeason(),
  roll: rollPlayer,
  select: selectOption,
  older: () => stepAge(1),
  younger: () => stepAge(-1),
  begin: requestStart,
  trialShot: () => {
    if (!canTryShot() || !validPlayerName()) return
    Clubhouse.trial(g.create(draft), startSeason)
  },
  customizePlayer: () => {
    if (!creating) return
    popup.close()
    const heading = $('creator-title')
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({ block: 'start', behavior: reducedMotion.matches ? 'instant' : 'smooth' })
  },
}
function closePopup() {
  MemberView.dismissSignup()
  popup.close()
}
popup.addEventListener('cancel', (e) => {
  if (!canClose) e.preventDefault()
  else MemberView.dismissSignup()
  if (currentSwing) finishSwing()
})
// Read the red dot before any handler runs. A field button's own handler
// can redraw it, or disable it, before the click reaches the document.
document.addEventListener(
  'click',
  (e) => {
    const b = e.target.closest?.('button[data-do], button[data-task]')
    if (e.isTrusted && b && !b.disabled && b.querySelector('i.bang')) {
      const control = GolfPortfolio.describe(b)
      if (control) usage.record('opportunity_selected', control)
    }
  },
  true,
)
document.addEventListener('click', (e) => {
  if (e.target === popup && canClose) {
    const r = popup.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closePopup()
  }
  const b = e.target.closest('button[data-do], button[data-task]')
  if (!b || b.disabled || !b.dataset.do) return
  if (staleSeason()) return location.reload()
  const { do: action, n, day, field } = b.dataset
  if (['training', 'friends', 'records', 'growth', 'shop', 'album', 'clubhouse', 'tour'].includes(action)) playCue('wood')
  rememberMenu(b, action)
  actions[action](Number(n), Number(day), field)
})

// Keep the draft separate from the saved season until the player confirms.
let draft
let draftGoal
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
  const topic = (glyph, title, content) =>
    `<details><summary>${icon(glyph, 21)}${title}${icon('down', 17)}</summary>${content}</details>`
  show(
    `${icon('records')} 게임 안내`,
    `<div class="guide-goal">
      <small>시즌 목표 · 12주</small>
      <h3>프로 투어에 도전하세요</h3>
      <p>마지막 대회에서 3위 안에 들면 진출해요.</p>
    </div>
    <section class="game-guide">
      ${topic('pinFlag', '무엇부터 해 볼까요?', `
        <p>홈의 큰 버튼이 지금 추천하는 활동이에요. ‘오늘 할 일’을 열면 다른 활동도 고를 수 있어요. 작은 빨간 점을 따라가 보세요.</p>
        <p>니어핀 한 번, 일정 확인 한 번, 오늘의 한 수 한 문제를 마치면 단풍 마커와 100 G를 받아요. 순서는 자유예요.</p>
        <p>‘나의 골프’에서 좋아하는 활동을 고르면 일정 사이에 먼저 추천해요.</p>`)}
      ${topic('calendar', '하루 일정과 확인 시간', `
        <p>‘일정 → 하루 일정’에서 날짜와 시간을 눌러 수면과 아침·낮·저녁 활동을 고르세요. ‘하루 예상’에서 능력치와 체력 변화를 볼 수 있어요.</p>
        <p>첫 활동은 바로 시작해요. 다음 활동은 한국 시간 오전 6시, 낮 12시, 오후 6시에 열려요. 직접 확인한 활동만 진행돼요.</p>
        <p>‘주간 훈련’에서 한 주의 첫 5일 동안 훈련할 날과 쉴 날을 미리 정하세요. ‘생활 관리’에서 나이별 회복 규칙과 주간 목표를 보고 남은 날을 자동으로 채울 수 있어요.</p>`)}
      ${topic('activity', '훈련과 감각 회복', `
        <p>각 종목을 Lv.50까지 키울 수 있어요. 개인 훈련에서 ‘1년 성장 목표와 훈련 규칙’을 열면 승급에 필요한 날짜가 나와요. 같은 선수로 다음 시즌을 시작해도 이어져요.</p>
        <p>니어핀, 퍼팅, 샷 기록, 오늘의 한 수나 원포인트 레슨, 하루 한 홀로 실전 경험을 쌓으세요. 관련 종목이 Lv.5가 되면 ‘플레이 스타일’에서 나만의 강점을 고를 수 있어요.</p>
        <p>‘개인 훈련’에서 여러 종목을 동시에 시작할 수 있어요. 훈련 중인 종목은 빨간 점이 꺼지고, 훈련이 끝나면 다시 켜져요. 종목별로 완료를 확인하면 실전에 반영돼요. 앱을 닫아도 훈련은 계속돼요.</p>
        <p>최근 7일 중 3일, 5일 연습하면 버디 확률이 오르고 다음 훈련 시간이 줄어요. 대회에서 ‘훈련 효과’를 펼쳐 공략별 차이를 보세요.</p>
        <p>한 종목을 7일, 14일 쉬면 실전 감각이 한 단계씩 떨어져요. 배운 레벨은 유지돼요. 1분 복습이나 관련 일정 한 번으로 회복할 수 있어요.</p>
        <p>능력치가 55, 70, 85에 도달하면 특기가 올라요. 홈에서 ‘성장 보기’를 눌러 다음 목표를 확인하세요.</p>`)}
      ${topic('trophy', '친구와 3홀 대결하기', `
        <p>홈에서 ‘대결 라운지’를 열고 먼저 3홀을 치세요. 초대 링크를 친구에게 보내면 각자 키운 선수로 같은 코스에서 겨룰 수 있어요.</p>
        <p>친구가 경기를 마치면 결과 링크를 받아 열고 내 순위표에 추가하세요. 단체 채팅방에서는 최신 순위표 링크를 다시 공유하면 최대 4명이 같은 결과를 볼 수 있어요.</p>
        <p>홈 화면에 설치한 앱에서 플레이 중이라면 ‘대결 라운지 → 초대·결과 링크 입력’에 받은 링크를 붙여 넣으세요.</p>`)}
      ${topic('pair', '하루 한 홀과 원포인트 레슨', `
        <p>‘하루 한 홀’에서 가상 동반자 서진과 9홀을 돌아보세요. 비긴 홀의 깃발은 다음 홀로 넘어가요. 며칠 쉬어도 기록은 그대로예요.</p>
        <p>‘오늘의 한 수’를 푼 뒤 원포인트 레슨을 받아 보세요. 게임 속 한 주에 한 번, 고른 장면에서 직접 치면 파워·정확도·퍼팅 중 하나가 1 올라요. 다음 일정의 시간과 체력은 그대로예요.</p>`)}
      ${topic('wind', '필드 연습과 내 주특기', `
        <p>홈에서 ‘필드 연습’이나 주특기 이름을 누르세요. 화면 아래에서 클럽과 구질을 고르고 잔디를 좌우로 밀어 조준해요. 손을 떼면 조준이 유지되고 샷 버튼을 눌러야 공이 출발해요.</p>
        <p>핀 15 m 이내에서 퍼팅을 이어갈 수 있어요. 눈금을 밀어 평지 기준 세기를 정하고, 거리 버튼으로 10 cm씩 조절하세요. 별도의 ‘퍼팅 연습’에서는 매주 첫 퍼트에 100 G, 홀인하면 200 G를 받아요.</p>
        <p>핀 3 m 이내에 붙이면 하루 한 번 기록할 수 있어요. ‘기록실 → 나의 샷 노트’에서 샷에 이름을 짓고 주특기를 바꿔 보세요. 관련 훈련까지 마치면 샷 레벨이 올라요. 대회마다 세 홀 중 한 곳에서 쓸 수 있어요.</p>`)}
      ${topic('golf', '선수 만들기와 스윙 변화', `
        <p>처음 고른 외모는 시즌이 바뀌어도 그대로예요. 실제 나이와 체형에 따라 시작 능력치가 달라져요. 모든 선수의 능력치 합은 175예요.</p>
        ${g.ages.map((a) => `<div class="row">${a.name}<b>${a.tip}</b></div>`).join('')}
        <p>성격에 따라 스윙 준비 동작과 퍼팅 템포가 달라져요. 대회 전략이나 주간 체력 회복에도 영향을 줘요. 시즌이 시작되면 선택한 특성이 유지돼요.</p>
        <p>파워가 오르면 백스윙이 커지고, 정확도가 오르면 공이 덜 휘어요. 지구력이 높으면 피니시가 더 안정적이에요. 능력치가 달라지면 홈의 ‘스윙 보기’에서 멈춘 뒤 ‘기본 보기’와 ‘현재 보기’를 비교하세요.</p>`)}
    </section>${back()}`,
  )
}

const lookLabels = ['20세', '30세', '45세', '65세']
function lookControl(id, hint) {
  return `<div class="look-control">
    <div><label for="${id}">외모 나이</label><small id="${id}-hint">${hint}</small></div>
    <div class="look-scale">
      <input type="range" id="${id}" min="0" max="${lookLabels.length - 1}" step="1" aria-describedby="${id}-hint">
      ${lookLabels.map((label) => `<button type="button">${label}</button>`).join('')}
    </div>
  </div>`
}

// Only update the draft and portrait while dragging. The ratings and age stay put.
function bindLook(id, player, image) {
  const slider = $(id)
  const labels = slider.parentElement.querySelectorAll('button')
  function select(look) {
    player.look = look
    slider.value = look
    slider.setAttribute('aria-valuetext', lookLabels[look])
    slider.parentElement.style.setProperty('--fill', (look * 100) / slider.max + '%')
    labels.forEach((button, i) => button.setAttribute('aria-pressed', String(i === look)))
    image.src = portrait(player)
    if (id === 'golfer-look') $('draft-portrait').src = portrait(player)
  }
  slider.oninput = () => select(slider.valueAsNumber)
  labels.forEach((button, i) => (button.onclick = () => {
    if (id === 'golfer-look' && player.look !== i) golferOptionChanged()
    select(i)
  }))
  select(g.lookOf(player))
}

function playerDialog() {
  const p = state.player
  show(
    `${icon('records')} 선수 정보`,
    `
    <div class="bio"><span class="bio-face"><img width="106" src="${portrait(p)}" alt="" /></span>
      <div><h2>${p.name}</h2>${p.gender === 'male' ? '남성' : '여성'} · ${p.age}세 · Lv. ${g.level(state)}</div>
    </div>
    ${
      p.look == null
        ? lookControl('saved-look', '한 번만 정할 수 있어요') +
          '<button class="primary" data-do="saveLook">이 모습으로 저장</button>'
        : ''
    }
    <div class="row">${icon(traits.personality.icons[p.personality])}
      ${g.personalities[p.personality].name} <b>${g.personalities[p.personality].tip}</b></div>
    <div class="row">${icon(traits.body.icons[p.body])}${g.bodies[p.body].name}
      <b>주간 체력 회복 +${g.recovery(state)}</b></div>
    ${Induction.report(state)}
    ${PlayerStats.link()}
    ${MemberView.link()}
    ${GolfStory.link(state)}
    <button class="secondary full" data-do="growth">${icon('medal')}특기와 성장 보기</button>${back()}`,
  )
  if (p.look == null) bindLook('saved-look', { ...p }, popup.querySelector('.bio img'))
}

function choices(field, label) {
  const { names, icons } = traits[field]
  return `<div class="pick-list ${field}" role="group" aria-label="${label}">${names
    .map(
      (name, i) => `
    <button data-do="select" data-field="${field}" data-n="${i}">
      ${icon(icons[i], 22)}${name}
    </button>`,
    )
    .join('')}</div>`
}

// The first render usually precedes participation. Measure the current,
// uncovered draft once, without queueing anything from before the grant.
function creatorViewed() {
  if (!creating || document.hidden || document.querySelector('dialog[open]')) return
  const view = $('creator').firstElementChild
  if (!view || $('creator').hidden || seenMilestones.has(view) || !usage.deliveryReady()) return
  seenMilestones.add(view)
  usage.record('creator_viewed')
}
// A fresh participation decision is saved while its dialog is still open.
// Wait for close before offering signup or counting the uncovered creator.
document.addEventListener('close', event => {
  if (event.target.id === 'consent-center') MemberView.offerSignup()
}, true)
window.addEventListener('consentchange', creatorViewed)
window.addEventListener('online', creatorViewed)
document.addEventListener('visibilitychange', creatorViewed)
document.addEventListener('close', creatorViewed, true)

function canTryShot() {
  return creating === 'new' && !hasSeason && savedSnapshot == null
}

function openCreator(mode) {
  if (mode === 'replace' && Arena.beforeRestart()) return
  Induction.reset()
  const welcome = FriendlyView.welcome()
  const invited = mode === 'new' && Boolean(welcome)
  const start = `<div class="start-buttons">
    ${hasSeason ? '<button class="secondary" data-do="abandon">취소</button>' : ''}
    <button class="primary" data-do="begin">${mode === 'legacy' ? '등록하고 이어하기' : invited ? '이 선수로 초대 확인' : '이 선수로 시작'} ${icon('arrow', 23)}</button>
  </div>`
  const look = lookControl('golfer-look', '시즌이 바뀌어도 유지돼요')
  draftGoal = null
  creating = mode
  draft = g.normalizePlayer({
    age: 45,
    look: 2,
    ...(mode !== 'legacy' && { gender: 'male', name: namePool.male[0] }),
  })
  customName = false
  popup.close()
  document.body.classList.remove('planning')
  document.body.classList.add('creating')
  $('career').hidden = true
  $('creator').hidden = false
  renderHeader()
  $('creator').innerHTML = `
    <div class="showcase">
      <div class="cover">
        <img id="athlete" alt="" />
      </div>
      <section class="scouting" aria-label="능력치 미리보기">
        <div class="identity"><b class="player-label" id="preview-name"></b><span id="preview-age"></span>
          ${swingButton}</div>
        <div id="ratings" class="ratings" aria-live="polite"></div>
      </section>
    </div>
    <section class="panel builder">
      ${welcome}
      ${canTryShot() && !invited ? Clubhouse.tryPlayer() : ''}
      ${canTryShot() ? MemberView.guestParticipation() : ''}
      ${invited ? MemberView.creator() : ''}
      <div class="section-top">
        <span class="draft-preview" aria-hidden="true"><img id="draft-portrait" alt=""></span>
        <h2 id="creator-title" tabindex="-1">${mode === 'legacy' ? '선수 등록' : '나의 골퍼 만들기'}</h2>
        <button class="shuffle" data-do="roll">${icon('dice', 20)} 무작위</button>
      </div>
      ${invited ? '' : look}
      <div class="basics">
        <label class="name-field">선수 이름
          <span>${icon('pencil', 21)}<input id="golfer-name" aria-label="선수 이름" autocomplete="off"
          maxlength="6" spellcheck="false" placeholder="이름 입력" value="${draft.name}" /></span>
        </label>
        <div class="age-field"><span>선수 나이 <small id="age-bonus"></small></span>
          <span class="age-input">
            <button data-do="younger" aria-label="한 살 줄이기">${icon('minus', 19)}</button>
            <span class="age-select">
              <select id="golfer-age" aria-label="선수 나이" aria-describedby="age-hint">
                ${Array.from({ length: 63 }, (_, i) => `<option value="${18 + i}">${18 + i}세</option>`).join('')}
              </select>
              ${icon('down', 18)}
            </span>
            <button data-do="older" aria-label="한 살 늘리기">${icon('plus', 19)}</button>
          </span>
          <label id="age-hint" for="golfer-age">나이를 눌러 목록에서 선택</label>
        </div>
      </div>
      <div class="gender-line">성별 ${choices('gender', '성별')}</div>
      ${invited ? start + look : ''}
      <details class="customize"><summary>성격과 체형 <span id="selected-traits"></span>${icon('down', 18)}</summary>
      <div class="spec">
        <div class="trait-header">성격 <span id="personality-tip"></span></div>
        ${choices('personality', '성격')}
      </div>
      <div class="spec">
        <div class="trait-header">체형 <span id="body-tip"></span></div>
        ${choices('body', '체형')}
      </div>
      </details>
      ${mode !== 'legacy' ? Induction.buttons() :
        '<small>이전 기록과 능력치는 그대로 유지돼요. 성격 효과는 지금부터 적용돼요.</small>'}
      ${invited ? '' : start}
      ${mode === 'new' && !invited ? MemberView.creator() : ''}
    </section>`
  bindLook('golfer-look', draft, $('athlete'))
  $('golfer-name').addEventListener('input', (e) => {
    e.target.setCustomValidity('')
    customName = true
    draft.name = e.target.value
    $('preview-name').textContent = draft.name.trim() || '새 선수'
  })
  $('golfer-age').addEventListener('change', (e) => {
    golferOptionChanged()
    draft.age = Number(e.target.value)
    drawPlayer()
  })
  Induction.prefill(MemberView.profile()?.nickname)
  drawPlayer()
  scrollToStart()
  requestAnimationFrame(creatorViewed)
}

function drawPlayer() {
  $('golfer-age').value = draft.age
  $('athlete').alt = '골퍼 미리보기'
  const ageEffect = g.ages[g.ageTier(draft.age)].tip
  $('age-bonus').textContent = creating === 'legacy' ? '' : ageEffect.split(' · ')[0]
  $('age-bonus').title = creating === 'legacy' ? '' : ageEffect
  $('creator').querySelector('[data-do="younger"]').disabled = draft.age === 18
  $('creator').querySelector('[data-do="older"]').disabled = draft.age === 80
  for (const button of $('creator').querySelectorAll('[data-do=select]')) {
    const { field, n } = button.dataset
    const selected = field === 'gender' ? genders[n] === draft.gender : draft[field] === Number(n)
    button.setAttribute('aria-pressed', String(selected))
  }
  const src = portrait(draft)
  if ($('athlete').getAttribute('src') !== src) {
    $('athlete').src = src
    $('draft-portrait').src = src
  }
  $('preview-name').textContent = draft.name.trim() || '새 선수'
  $('preview-age').textContent = draft.age + '세'
  $('selected-traits').textContent =
    g.personalities[draft.personality].name + ' · ' + g.bodies[draft.body].name
  $('personality-tip').textContent = g.personalities[draft.personality].tip
  $('body-tip').textContent = creating === 'legacy' ? '외모만 변경' : g.bodies[draft.body].tip
  const stats = creating === 'legacy' ? state.stats : g.create(draft).stats
  $('ratings').innerHTML = ratings(stats)
}

function rollPlayer() {
  golferOptionChanged()
  customName = false
  const random = (n) => Math.floor(Math.random() * n)
  const gender = genders[random(2)]
  Object.assign(draft, {
    name: namePool[gender][random(namePool[gender].length)],
    gender,
    age: 18 + random(63),
    personality: random(3),
    body: random(3),
  })
  $('golfer-name').value = draft.name
  $('golfer-name').setCustomValidity('')
  drawPlayer()
}

function stepAge(by) {
  const age = Math.max(18, Math.min(80, draft.age + by))
  if (age !== draft.age) golferOptionChanged()
  draft.age = age
  drawPlayer()
}

function selectOption(index, day, field) {
  if (draft[field] !== (field === 'gender' ? genders[index] : index)) golferOptionChanged()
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

function validPlayerName() {
  const name = $('golfer-name')
  draft.name = name.value.normalize().trim()
  if (!draft.name || g.normalizePlayer(draft).name !== draft.name) {
    name.setCustomValidity('한글, 영문, 숫자, 공백으로 1~6자 이름을 입력하세요.')
    name.reportValidity()
    return false
  }
  return true
}

function requestStart() {
  if (!validPlayerName()) return
  if (creating === 'replace') resetDialog()
  else startSeason()
}

function startSeason(firstShot) {
  if (firstShot && (!canTryShot() || staleSeason())) return location.reload()
  if (creating === 'replace' && (staleSeason() || Arena.unsettled())) return location.reload()
  const nextYear = state.phase === 'end' && creating === 'replace'
  const newGolfer = creating !== 'legacy'
  let shotMilestones
  Routine.reset(true)
  if (creating === 'legacy') {
    state.player = g.normalizePlayer(draft)
    // Registering a profile never reapplies its age and body stat trades.
    const journey = (state.journey ??= {})
    journey.first = { player: { ...state.player }, stats: g.create().stats }
  } else {
    if (state.phase === 'end') archiveSeason()
    const lesson = state.lesson
    state = g.create(firstShot?.player ?? draft)
    PlayerStats.begin(state)
    if (draftGoal) Journey.choose(state, draftGoal)
    Induction.apply(state)
    if (lesson) state.lesson = lesson
    if (firstShot) {
      // Only an explicit start saves the trial. Use the original shot clock,
      // including when Korean midnight has passed on the result screen.
      const { target, now, position } = firstShot
      shotMilestones = activityMilestones(now)
      const receipt = Club.hit(state, target.day, position, now)
      Training.practice(state, now, 'near')
      Journey.remember(state, target, receipt)
      Club.collect(state)
    }
  }
  creating = null
  if (newGolfer) restoredSeason = false
  hasSeason = true
  line = 0
  const saved = save()
  if (saved && newGolfer) usage.record('golfer_created')
  if (saved) shotMilestones?.()
  renderCareer()
  if (saved && nextYear) nextSeasonStarted()
  scrollToStart()
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) GolferDirectory.paintOffer()
})
if (!MemberView.pauseIfUnavailable()) MemberView.prepare(() => {
  readSeason()
  if (hasSeason) renderCareer()
  else openCreator('new')
  FriendlyView.listen()
  MemberView.listen()
  MemberView.offerSignup()
  document.addEventListener('visibilitychange', MemberView.offerSignup)
  window.addEventListener('pageshow', MemberView.offerSignup)
})
