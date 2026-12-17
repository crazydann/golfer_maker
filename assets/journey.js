'use strict'

// Optional interests only select which scene to feature. Every achievement
// belongs to this golfer, including ones earned before choosing an interest.
const Journey = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const club = typeof module === 'undefined' ? Club : require('./club.js')
  const paths = [
    {
      id: 'record',
      title: '내 기록을 깨는 날',
      short: '나의 기록',
      icon: 'flag',
      detail: '핀 옆에 붙인 한 타부터 노보기 대회까지',
    },
    {
      id: 'swing',
      title: '내 스윙이 마음에 드는 날',
      short: '스윙의 변화',
      icon: 'golf',
      detail: '첫날과 지금, 같은 자세에서 나란히 보기',
    },
    {
      id: 'team',
      title: '친구가 나를 같은 편으로 찾는 날',
      short: '우리 팀',
      icon: 'pair',
      detail: '서진과 두 공을 핀에 바짝 붙이는 팀 도전',
    },
    {
      id: 'return',
      title: '그때 그 샷을 해내는 날',
      short: '그날의 한 타',
      icon: 'reset',
      detail: '첫 홀 슬라이스부터 마지막 홀 퍼트까지',
    },
    {
      id: 'trip',
      title: '꿈꾸던 코스로 떠나는 날',
      short: '골프 여행',
      icon: 'map',
      detail: '제주에서 출발해 후지산과 스코틀랜드로',
    },
  ]
  const courses = [
    {
      name: '제주',
      place: '제주 · 오름',
      stamp: 'JEJU',
      time: '06:10',
      title: '안개가 걷히기 전에',
      days: 0,
      text: '첫 팀이 떠나기 전, 커피를 내려놓고 잔디에 섰어요. 현무암 담장 너머로 한라산이 고개를 내밀어요.',
      end: '클럽하우스로 돌아오니 아까 주문한 전복죽에서 김이 올라요.',
      distance: 105,
      center: 0.42,
      pin: [715, 350],
      friend: 5,
      goal: 10,
    },
    {
      name: '후지산',
      place: '일본 · 후지산',
      stamp: 'FUJI',
      time: '15:20',
      title: '단풍이 비친 호수 너머',
      days: 1,
      text: '온천에 가기 전 마지막 홀. 수면에 비친 깃발을 보다가, 눈 덮인 산을 향해 천천히 빈 스윙을 해 봐요.',
      end: '가방을 내려놓고 노천탕에 앉았어요. 호수 위로 단풍잎이 하나둘 떨어집니다.',
      distance: 125,
      center: 0.61,
      pin: [715, 350],
      friend: 4,
      goal: 7,
    },
    {
      name: '스코틀랜드',
      place: '스코틀랜드 · 링크스',
      stamp: 'SCOTLAND',
      time: '19:45',
      title: '해가 지지 않는 링크스',
      days: 7,
      text: '짭짤한 바닷바람에 깃발이 펄럭여요. 여름 저녁의 긴 햇살 속에서 등대 아래 마지막 그린을 바라봅니다.',
      end: '해안 길을 걸어 내려오며 스코어카드 한쪽에 오늘의 바람과 파도 소리를 적었어요.',
      distance: 150,
      center: 0.54,
      pin: [715, 350],
      friend: 3,
      goal: 5,
    },
  ]
  const path = (id) => paths.find((p) => p.id === id)
  const interest = (s) => path(s.journey?.focus)
  const season = (s) => s.journey?.season || 1
  const days = (s) =>
    (season(s) - 1) * 84 +
    (s.weeks?.length || 0) * 7 +
    (s.phase === 'plan' ? game.life.today(s) : 0)
  const card = (s, i) => s.journey?.cards?.[i]
  const goal = (i, duo) => (duo ? courses[i].goal - courses[i].friend : 3)
  const cleared = (s, i, duo) => (duo ? card(s, i)?.team <= goal(i, true) : !!card(s, i))
  const unlocked = (s, i) => Number.isInteger(i) && courses[i] && days(s) >= courses[i].days
  const next = (s, duo) => courses.findIndex((c, i) => unlocked(s, i) && !cleared(s, i, duo))
  const choose = (s, id) => {
    if (s.phase !== 'plan' || !(path(id) || id === 'auto')) return false
    const story = (s.journey ??= {})
    story.focus = id
    return true
  }

  // The destination has its own tee and scorecard. It never consumes a
  // check-in, changes the daily best, or pays a tee-shot reward.
  function tee(s, i, duo) {
    if (!unlocked(s, i) || s.phase !== 'plan') return null
    const { distance, center, pin } = courses[i]
    const width = (0.15 + 0.0016 * s.stats[1]) * Math.sqrt(120 / distance)
    return {
      distance,
      center,
      width,
      hole: i,
      pin,
      duo,
      limit: goal(i, duo),
      partner: duo ? courses[i].friend : undefined,
    }
  }
  // Save the physical inputs for one highlight per green. Playback never
  // advances the calendar or recomputes the result with a stronger player.
  function clip(s, target, error, trip = false) {
    const { distance, hole, limit, pin } = target
    return {
      player: game.normalizePlayer(s.player),
      week: s.week,
      stats: s.stats.slice(),
      energy: s.energy,
      life: { focus: s.life?.focus ?? 60, fatigue: s.life?.fatigue ?? 10 },
      hole,
      trip,
      near: {
        distance,
        error,
        ...(trip && { limit, pin: pin.slice() }),
        ...(target.partner && { partner: target.partner }),
      },
    }
  }
  function remember(s, target, receipt) {
    if (s.phase !== 'plan' || Math.abs(receipt.error) !== receipt.record) return
    const story = (s.journey ??= {})
    if (!story.pin || receipt.record < Math.abs(story.pin.near.error))
      story.pin = clip(s, target, receipt.error)
  }

  // Personal picks are independent of automatic records. Freeze this attempt
  // before the player decides to keep it, even if it missed the green.
  const favoriteLimit = 5
  const favorites = (s) => s.journey?.favorites ?? []
  function snapshot(s, target, receipt, trip = false) {
    if (s.phase !== 'plan' || !target || !Number.isFinite(receipt?.error)) return null
    if (trip) {
      const last = card(s, target.hole)?.last
      if (last?.error !== receipt.error || last.duo !== target.duo) return null
    } else if (!s.near || target.day !== s.near.day) return null
    return {
      ...clip(s, target, receipt.error, trip),
      season: season(s),
      weekday: game.life.today(s),
      recordedOn: trip ? game.life.koreaDay(Date.now()) : target.day,
    }
  }
  // Compare the complete, fixed-shape replay data. An identical retry should
  // not occupy a second slot, but a changed swing or partner is another shot.
  function favoriteIndex(s, shot) {
    if (!shot) return -1
    // A date label does not make an otherwise identical replay a new shot.
    const key = ({ recordedOn, ...replay }) => JSON.stringify(replay)
    const match = key(shot)
    return favorites(s).findIndex((entry) => key(entry) === match)
  }
  function addFavorite(s, shot) {
    if (
      s.phase !== 'plan' ||
      !shot?.stats ||
      !Number.isFinite(shot.near?.error) ||
      favorites(s).length >= favoriteLimit ||
      favoriteIndex(s, shot) !== -1
    )
      return false
    const story = (s.journey ??= {})
    const list = (story.favorites ??= [])
    list.unshift(structuredClone(shot))
    return true
  }
  function removeFavorite(s, i) {
    if (s.phase !== 'plan' || !Number.isInteger(i) || !favorites(s)[i]) return false
    favorites(s).splice(i, 1)
    return true
  }

  function play(s, i, duo, position) {
    const target = tee(s, i, duo)
    if (!target || !Number.isFinite(position) || position < 0 || position > 1) return false
    const error = club.errorAt(target, position)
    const miss = Math.abs(error)
    const story = (s.journey ??= {})
    const cards = (story.cards ??= {})
    const entry = (cards[i] ??= { tries: 0 })
    const old = duo ? entry.team : entry.solo
    const best = Math.min(old ?? Infinity, miss)
    entry[duo ? 'team' : 'solo'] = best
    entry.tries++
    entry.last = { duo, error }
    // Keep the shot that earned this postcard, even after changing seasons.
    if (miss < (entry.best ?? Infinity)) {
      entry.best = miss
      entry.clip = clip(s, target, error, true)
      entry.week = s.week
      entry.season = season(s)
      if (s.player) entry.age = s.player.age
    }
    return {
      error,
      best,
      old,
      won: miss <= target.limit,
      firstWin: miss <= target.limit && !(old <= target.limit),
    }
  }

  const skills = [0, 1, 3]
  const origin = (s) =>
    s.journey?.first || {
      player: game.normalizePlayer(s.player),
      stats: game.create(s.player).stats,
    }
  const improved = (s) => skills.some((i) => s.stats[i] !== origin(s).stats[i])
  function comparison(s) {
    const first = origin(s)
    const player = game.normalizePlayer(s.player)
    // Same conditions on both sides isolate long-term progression. Actual shots
    // on the course still include the golfer's current energy and fatigue.
    const sample = (p, stats, label) => ({
      player: { ...p },
      stats: stats.slice(),
      week: s.week || 12,
      label,
      energy: 80,
      life: { focus: 60, fatigue: 10 },
    })
    const after = sample(player, s.stats, s.phase === 'end' || !s.phase ? '시즌 끝' : '지금')
    if (improved(s) || first.player.age !== player.age)
      return {
        before: sample(
          first.player,
          first.stats,
          season(s) > 1 ? first.player.age + '세 첫날' : '첫날',
        ),
        after,
      }
    const example = s.stats.map((n) => Math.min(100, n + 20))
    return {
      before: { ...after, label: '현재' },
      after: { ...sample(player, example, '훈련 예시'), forecast: true },
    }
  }

  // No invented 18-hole scores. Milestones use real three-hole rounds, shots
  // and training, and stay earned when a different path is pinned.
  function feats(s) {
    const now = {
      pin: s.near?.record,
      birdie: s.results.some((r) => r.holes?.includes(-1)),
      clean: s.results.some((r) => r.holes?.length === 3 && r.holes.every((v) => v <= 0)),
    }
    const past = s.journey?.past
    return { ...now, birdie: !!(past?.birdie || now.birdie), clean: !!(past?.clean || now.clean) }
  }
  function list(s, id, retry) {
    const one = (title, done, note) => ({ title, done: !!done, note })
    const nearBest = (best) => (best <= 0.1 ? '홀인원' : best.toFixed(1) + ' m')
    if (id === 'trip' || id === 'team')
      return courses.map((c, i) => {
        const duo = id === 'team',
          entry = card(s, i)
        const best = duo ? entry?.team : entry?.best
        const left = c.days - days(s)
        return one(
          duo ? c.name + '에서 함께 성공' : c.name + ' 티오프',
          cleared(s, i, duo),
          left > 0
            ? '게임 속 ' + left + '일 뒤'
            : best != null
              ? '최고 ' + nearBest(best)
              : duo
                ? '내 몫 ' + goal(i, true) + ' m 이내'
                : '초대 도착',
        )
      })
    if (id === 'return')
      return [
        one(
          '그날의 한 타 다시 치기',
          retry?.totalAttempts || retry?.attempts || retry?.cleared,
          retry?.title || '세 장면 중 하나',
        ),
        one('한 장면에서 목표 달성', retry?.cleared, '첫 성공'),
        one('세 장면 모두 성공', retry?.cleared === 3, (retry?.cleared || 0) + ' / 3'),
      ]
    if (id === 'swing') {
      const base = origin(s).stats
      const net = skills.reduce((n, i) => n + s.stats[i] - base[i], 0)
      return [
        one('첫 스윙 훈련', net > 0, '파워·정확도·지구력 중 하나 향상'),
        one(
          '파워와 정확도 모두 55',
          Math.min(s.stats[0], s.stats[1]) >= 55,
          s.stats[0] + ' · ' + s.stats[1],
        ),
        one(
          '세 가지 능력 모두 70',
          skills.every((i) => s.stats[i] >= 70),
          '파워·정확도·지구력',
        ),
      ]
    }
    const f = feats(s)
    return [
      one(
        '니어핀 3 m 안에 붙이기',
        f.pin <= 3,
        f.pin != null ? '최고 ' + nearBest(f.pin) : '오늘의 니어핀',
      ),
      one('대회 첫 버디', f.birdie, '대회에서 한 홀이라도 버디'),
      one('보기 없이 대회 마치기', f.clean, '한 대회 3홀 모두 파 이상'),
    ]
  }
  function nextYear(s) {
    if (s.phase !== 'end' || !s.player) return null
    const year = game.create({
      ...s.player,
      look: game.lookOf(s.player),
      age: Math.min(80, s.player.age + 1),
    })
    year.stats = s.stats.slice()
    year.money = s.money
    year.owned = s.owned.slice()
    // Keep the clock and daily claims; restarting a year is not a new day.
    for (const key of ['introPaid', 'near', 'lesson', 'checkin', 'marker', 'returnShot', 'clubJobs', 'statHistory']) {
      if (s[key] != null) year[key] = structuredClone(s[key])
    }
    if (s.signature) {
      year.signature = structuredClone(game.signature.archive(s))
      year.signature.rounds = []
      for (const entry of Object.values(year.signature.book)) {
        entry.carried = entry.sessions
        delete entry.sessions
      }
    }
    const story = s.journey || {}
    year.journey = {
      ...structuredClone(story),
      season: season(s) + 1,
      first: structuredClone(origin(s)),
      past: { birdie: feats(s).birdie, clean: feats(s).clean },
      pins: club.owned(s),
    }
    year.plan = game.recommend(year)
    return year
  }
  return {
    paths,
    courses,
    path,
    interest,
    season,
    days,
    card,
    goal,
    cleared,
    unlocked,
    next,
    choose,
    tee,
    play,
    remember,
    favoriteLimit,
    favorites,
    snapshot,
    favoriteIndex,
    addFavorite,
    removeFavorite,
    origin,
    improved,
    comparison,
    list,
    nextYear,
  }
})()
if (typeof module !== 'undefined') module.exports = Journey
