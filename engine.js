// All state transitions are synchronous. A save can resume between any two choices.
const Golf = (() => {
  const activities = [
    {
      name: '드라이버',
      stat: '파워',
      icon: 'power',
      energy: -15,
      tip: '티샷 비거리를 늘려 긴 홀에서 유리해요.',
    },
    {
      name: '아이언',
      stat: '정확도',
      icon: 'aim',
      energy: -10,
      tip: '아이언 샷을 연습해 좁은 페어웨이를 공략해요.',
    },
    {
      name: '퍼팅',
      stat: '퍼팅',
      icon: 'putt',
      energy: -8,
      tip: '그린의 경사를 읽고 결정적인 한 타를 줄여요.',
    },
    {
      name: '체력 훈련',
      stat: '지구력',
      icon: 'fitness',
      energy: -12,
      tip: '모든 홀에서 집중력을 유지하는 데 도움이 돼요.',
    },
    { name: '휴식', energy: 35, tip: '시원한 음료와 함께 쉬어요. 체력이 낮으면 대회에서 불리해요.' },
  ]
  const gear = [
    { name: '카본 드라이버', price: 900 },
    { name: '포지드 아이언', price: 800 },
    { name: '정밀 퍼터', price: 750 },
    { name: '트레이닝 세트', price: 600 },
    { name: '비타민 주스', price: 500 },
  ]
  const tour = [
    { name: '제주 루키 오픈', course: '오름 힐스', focus: 1, prize: 1200 },
    { name: '블루웨이브 컵', course: '남해 링크스', focus: 0, prize: 2000 },
    { name: '그린스타 챔피언십', course: '송림 밸리', focus: 2, prize: 3200 },
  ]
  // Rivals finish before the player's group. Ties share the better position.
  const rivals = ['강유리', '이채원', '윤지아', '정다은', '신예린', '송은재', '김가빈']
  const fields = [
    [-1, 0, 0, 1, 1, 2, 3],
    [-2, -1, 0, 0, 1, 1, 2],
    [-2, -2, -1, -1, 0, 0, 1],
  ]
  const holes = [
    {
      par: 5,
      name: '바닷길',
      desc: '해안선을 따라 펼쳐진 긴 홀. 멀리 보내면 두 타 만에 그린에 오를 수 있어요.',
    },
    {
      par: 4,
      name: '솔바람',
      desc: '소나무 숲 사이로 페어웨이가 좁아져요. 정확한 세컨드 샷이 관건이에요.',
    },
    {
      par: 3,
      name: '달빛 언덕',
      desc: '그린 중앙에 높은 턱이 있어요. 까다로운 내리막 퍼트에 집중하세요.',
    },
  ]
  const events = {
    2: [
      '해 질 녘의 필드 레슨',
      '연습 라운드를 마치니 다리가 묵직해요. 마침 레슨 프로가 그린에서 한 시간 더 봐줄 수 있대요.',
      ['사우나에서 피로 풀기', 4, 20],
      ['프로와 내리막 퍼트 연습', 2, 4],
    ],
    5: [
      '아쉬웠던 마지막 티샷',
      '첫 대회 마지막 홀에서 평소보다 두 클럽이나 짧게 나갔어요. 다음 대회까지 뭘 보완할까요?',
      ['체중 이동으로 비거리 늘리기', 0, 5],
      ['카트 대신 걸어서 라운드', 3, 5],
    ],
    7: [
      '시타회와 새벽 티타임',
      '단골 골프숍에서 신제품 시타회 진행을 부탁했어요. 하필 대회 코스를 미리 돌아볼 수 있는 날이에요.',
      ['시타회 진행비 받기', 5, 500],
      ['대회장 잔디에서 아이언 점검', 1, 4],
    ],
    10: [
      '깃대 뒤의 내리막',
      '챔피언십 마지막 홀은 핀을 조금만 넘겨도 내리막 퍼트가 남아요. 남은 연습 시간은 30분뿐이에요.',
      ['긴 퍼트의 거리감 익히기', 2, 5],
      ['핀 앞에 딱 세우는 샷 연습', 1, 5],
    ],
  }
  const clamp = (n) => Math.max(0, Math.min(100, n))
  const tourIndex = (s) => Math.floor((s.week - 1) / 4)
  const isMatch = (s) => s.week % 4 === 0
  const cost = (s, i) => activities[i].energy + (i === 4 && s.owned.includes(i) ? 10 : 0)
  const gain = (s, i) => (i === 4 ? 0 : 3 + Number(s.owned.includes(i)))
  const level = (s) => 1 + Math.floor((s.stats.reduce((a, b) => a + b) - 175) / 20)
  const specialties = ['장타', '핀 공략', '퍼팅 감각', '뒷심']
  const mastery = (value) => (value >= 85 ? 3 : value >= 70 ? 2 : value >= 55 ? 1 : 0)

  const personalities = [
    { name: '승부사', tip: '공격 시 버디 확률 +5%p' },
    { name: '침착형', tip: '안전 공략 시 보기 확률 -5%p' },
    { name: '긍정형', tip: '매주 체력 회복 +5' },
  ]
  const ages = [
    { name: '18~24세', tip: '지구력 +4 · 퍼팅 -4' },
    { name: '25~34세', tip: '정확도 +4 · 지구력 -4' },
    { name: '35~54세', tip: '퍼팅 +4 · 정확도 -4' },
    { name: '55~80세', tip: '퍼팅 +4 · 정확도 -4' },
  ]
  const bodies = [
    { name: '슬림형', tip: '정확도 +5 · 파워 -5' },
    { name: '균형형', tip: '기본 능력치 유지' },
    { name: '근력형', tip: '파워 +5 · 정확도 -5' },
  ]
  const ageTier = (age) => (age < 25 ? 0 : age < 35 ? 1 : age < 55 ? 2 : 3)
  const validLook = (look) => Number.isInteger(look) && look >= 0 && look <= 3
  // Saves and replays made before the slider keep their original portrait.
  const lookOf = (player) => (validLook(player.look) ? player.look : ageTier(player.age))
  const recovery = (s) => (s.player?.personality === 2 ? 20 : 15)

  function normalizePlayer(player) {
    const { name, gender, age, personality, body, look } = player ?? {}
    const cleanName =
      typeof name === 'string'
        ? name
            .normalize()
            .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 ]/g, '')
            .trim()
            .slice(0, 6)
            .trimEnd()
        : ''
    const years = typeof age === 'string' && age.trim() ? Number(age) : age
    return {
      name: cleanName || '한여름',
      gender: gender === 'male' ? 'male' : 'female',
      age: Number.isFinite(years) ? Math.max(18, Math.min(80, Math.trunc(years))) : 22,
      personality: [0, 1, 2].includes(personality) ? personality : 0,
      body: [0, 1, 2].includes(body) ? body : 1,
      ...(validLook(look) && { look }),
    }
  }

  function create(player) {
    // Saves without a custom player retain their original stats and no personality bonus.
    const profile = player == null ? null : normalizePlayer(player)
    const stats = [45, 50, 42, 38]
    if (profile) {
      // Move points between stats so every golfer starts at level 1 with 175 points.
      const [boost, trade] = [
        [3, 2],
        [1, 3],
        [2, 1],
        [2, 1],
      ][ageTier(profile.age)]
      stats[boost] += 4
      stats[trade] -= 4
      const power = (profile.body - 1) * 5
      stats[0] += power
      stats[1] -= power
    }
    return {
      ...(profile && { player: profile }),
      week: 1,
      stats,
      energy: 80,
      money: 1200,
      owned: [],
      plan: [0, 1, 2, 3, 4],
      phase: 'plan',
      weeks: [],
      results: [],
      round: [],
    }
  }

  const makeLife = typeof module === 'undefined' ? createLife : require('./assets/life.js')
  const training = typeof module === 'undefined' ? Training : require('./assets/training.js')
  const life = makeLife({ activities, cost, gain, clamp, events, isMatch, training })
  const makeSignature =
    typeof module === 'undefined' ? createSignature : require('./assets/signature.js')
  const signature = makeSignature(life)
  const preview = life.preview
  const train = life.train

  function recommend(s, focus = null) {
    const first = tour[tourIndex(s)].focus
    const plan = [first, (first + 1) % 3, (first + 2) % 3, 3, 4]
    if (Number.isInteger(focus) && focus >= 0 && focus < 4) {
      const others = plan.slice(0, 4).filter((i) => i !== focus)
      others.sort((a, b) => s.stats[a] - s.stats[b])
      plan.splice(0, 4, focus, focus, others[0], others[1])
    }
    const start = life.start(s)
    if (start) {
      const finished = s.plan.slice(0, start)
      // A balanced week still covers skills already practised. A new focus starts today.
      if (!Number.isInteger(focus) || focus < 0 || focus > 3) {
        for (const id of finished) {
          const i = plan.indexOf(id)
          if (i >= 0) plan.splice(i, 1)
        }
      }
      plan.splice(0, 5, ...finished, ...plan.slice(0, Math.max(0, 5 - start)))
    }
    const minEnergy = isMatch(s) ? 80 : 55
    for (let n = start; n < 5; n++) {
      const p = preview({ ...s, plan })
      if (p.energy >= minEnergy || p.short != null) break
      const last = plan.findLastIndex((i, day) => day >= start && i !== 4)
      if (last < 0) break
      plan.splice(last, 1)
      const beforeSession = p.tired != null && p.slot < life.calendar(s)[p.tired].training
      plan.splice(Math.max(start, Math.min(last, (p.tired ?? last) - Number(beforeSession))), 0, 4)
    }
    return plan
  }

  const lessons = typeof module === 'undefined' ? RangeLessons : require('./assets/range-lessons.js')
  function answerLesson(s, day, pick, now) {
    if (
      s.phase !== 'plan' ||
      !Number.isSafeInteger(now) ||
      now < 0 ||
      life.koreaDay(now) !== day ||
      s.lesson?.day >= day ||
      ![0, 1].includes(pick)
    )
      return false
    const q = lessons[day % lessons.length]
    const visits = (s.lesson?.visits || 0) + 1
    const prize = (q.answer === pick ? 60 : 30) + (visits % 7 === 0 ? 200 : 0)
    s.money += prize
    s.lesson = { day, pick, visits, prize }
    return s.lesson
  }

  function awardPractice(s, holed) {
    if (s.phase !== 'plan' || s.practice?.[s.week]) return false
    const result = { holed: Boolean(holed), prize: holed ? 200 : 100 }
    s.practice ??= {}
    s.practice[s.week] = result
    s.money += result.prize
    return result
  }

  function buy(s, i) {
    if (s.phase !== 'plan' || !gear[i] || s.owned.includes(i) || gear[i].price > s.money) return false
    s.money -= gear[i].price
    s.owned.push(i)
    return true
  }
  function advance(s) {
    if (s.week === 12) {
      s.phase = 'end'
      return
    }
    s.week++
    s.energy = clamp(s.energy + recovery(s))
    s.phase = 'plan'
    life.nextWeek(s)
    s.plan = recommend(s)
  }
  function proceed(s, now = Date.now()) {
    if (s.phase === 'summary') {
      if (events[s.week]) s.phase = 'choice'
      else if (isMatch(s)) {
        // Keep the displayed odds valid even when resuming a round after midnight.
        s.roundDay = life.koreaDay(now)
        s.phase = 'round'
      } else advance(s)
    } else if (s.phase === 'podium') {
      s.round = []
      delete s.roundDay
      advance(s)
    }
  }
  function choose(s, pick) {
    if (s.phase !== 'choice' || ![0, 1].includes(pick)) return
    const [label, i, n] = events[s.week][pick + 2]
    if (i === 4) s.energy = clamp(s.energy + n)
    else if (i === 5) s.money += n
    else s.stats[i] = clamp(s.stats[i] + n)
    s.weeks.at(-1).event = label
    advance(s)
  }

  // Start each three-hole tournament with its signature hole.
  const holeId = (s, n = s.round.length) => (tour[tourIndex(s)].focus + n) % 3
  function odds(s, aggressive) {
    if (aggressive === 2) return signature.odds(s, holeId(s), odds(s, false), odds(s, true))
    return holeOdds(s, holeId(s), aggressive, 50 + tourIndex(s) * 9, s.roundDay)
  }
  // Use the same golfer, conditioning, and personality rules on invitational holes.
  function holeOdds(s, id, aggressive, difficulty, day = life.koreaDay(Date.now())) {
    const technique = s.stats[id]
    const skill = technique * 0.7 + s.stats[3] * 0.15 + s.energy * 0.15
    const edge = Math.round(skill - difficulty) + life.edge(s)
    let birdie = Math.min(85, Math.max(3, (aggressive ? 49 : 25) + edge))
    // Keep room for all three mastery ranks and the aggressive personality bonus.
    const maxBogey = 100 - birdie - 6 - (aggressive ? 5 : 0)
    let bogey = Math.min(maxBogey, Math.max(3, (aggressive ? 34 : 12) - Math.round(edge * 0.7)))
    birdie += 2 * mastery(technique)
    bogey -= mastery(s.stats[3])
    if (aggressive && s.player?.personality === 0) birdie += 5
    if (!aggressive && s.player?.personality === 1) bogey = Math.max(0, bogey - 5)
    const form = training.bonus(s, id, aggressive, day)
    bogey = Math.max(0, bogey - form.bogey)
    birdie = Math.min(97, 100 - bogey, birdie + form.birdie)
    return [birdie, 100 - birdie - bogey, bogey]
  }
  // Only new friendlies use these odds. Start from skill, before the tour's
  // 97% ceiling collapses distinct golfers and course conditions into one row.
  function friendlyOdds(s, id, aggressive, difficulty, day) {
    const technique = s.stats[id]
    const skill = technique * 0.7 + s.stats[3] * 0.15 + s.energy * 0.15
    const edge = (skill - 50) / 20 + life.edge(s) / 2
    const form = training.bonus(s, id, aggressive, day)
    const attack = aggressive && s.player?.personality === 0
    const steady = !aggressive && s.player?.personality === 1

    // Each route has its own baseline. A difficult forced carry increases
    // the bogey risk more steeply than playing the conservative route.
    const risk = difficulty - (aggressive ? 55 : 51)
    const line = (aggressive ? 9 : 4) - risk
    const danger = (aggressive ? 34 : 22) + (aggressive && risk > 0 ? 3.5 : 1) * risk
    const birdie = Math.min(45, Math.max(2, Math.round(line + edge)) +
      2 * mastery(technique) + form.birdie + (attack ? 5 : 0))
    // Keep room for the once-per-round +4 / −2 focus choice on every hole.
    const bogey = Math.min(95 - birdie, Math.max(6, Math.round(danger - edge) -
      mastery(s.stats[3]) - form.bogey - (steady ? 5 : 0)))
    return [birdie, 100 - birdie - bogey, bogey]
  }
  function play(s, aggressive, random = Math.random) {
    if (s.phase !== 'round') return
    const chances = odds(s, aggressive)
    if (!chances) return
    const [birdie, par] = chances
    const roll = random() * 100
    const result = roll < birdie ? -1 : roll < birdie + par ? 0 : 1
    if (aggressive === 2) signature.spend(s, holeId(s), result)
    s.round.push(result)
    if (s.round.length < 3) return
    const index = tourIndex(s)
    const score = s.round.reduce((a, b) => a + b)
    const field = fields[index]
    const rank = 1 + field.filter((n) => n < score).length
    const prize = Math.round(tour[index].prize * [1, 0.7, 0.5, 0.35, 0.25, 0.2, 0.15, 0.1][rank - 1])
    s.results.push({ holes: [...s.round], score, rank, prize, field })
    s.money += prize
    s.phase = 'podium'
  }
  function ending(s) {
    if (s.results.every((r) => r.rank === 1))
      return ['트리플 크라운', '세 대회를 모두 제패했어요! 해외 투어 초청장까지 도착했어요.']
    if (s.results[2].rank <= 3)
      return ['프로 투어 데뷔', '챔피언십에서 시상대에 올라 프로 투어 출전권을 얻었어요!']
    if (s.results.some((r) => r.rank <= 3))
      return ['떠오르는 유망주', '시상대에 오른 모습을 보고 첫 후원사가 찾아왔어요.']
    return [
      '다시, 첫 티샷',
      '세 대회를 완주하며 한 뼘 자랐어요. 내년에는 꼭 시상대에 오르자고 약속했어요.',
    ]
  }
  return {
    personalities,
    ages,
    bodies,
    normalizePlayer,
    ageTier,
    lookOf,
    recovery,
    specialties,
    mastery,
    awardPractice,
    answerLesson,
    activities,
    life,
    signature,
    gear,
    tour,
    rivals,
    fields,
    holes,
    events,
    tourIndex,
    isMatch,
    cost,
    gain,
    level,
    create,
    preview,
    recommend,
    buy,
    train,
    proceed,
    choose,
    holeId,
    holeOdds,
    friendlyOdds,
    odds,
    play,
    ending,
  }
})()
if (typeof module !== 'undefined') module.exports = Golf
