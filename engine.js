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
      '연습 후의 초대',
      '친구가 연습이 끝나면 같이 바다를 보러 가자고 해요. 오늘은 어떻게 할까요?',
      ['친구와 산책하기', 4, 20],
      ['남아서 퍼팅 대결', 2, 4],
    ],
    5: [
      '선배의 비밀 노트',
      '투어 선배가 딱 한 가지를 알려 준대요. 어떤 걸 배울까요?',
      ['장타를 치는 요령', 0, 5],
      ['꾸준한 체력 관리', 3, 5],
    ],
    7: [
      '동네 골프장의 부탁',
      '주말에 어린이 골프 교실을 도와줄 수 있냐는 연락이 왔어요.',
      ['보조 코치로 참가', 5, 500],
      ['개인 레슨 받기', 1, 4],
    ],
    10: [
      '마지막 점검',
      '챔피언십 코스를 미리 둘러볼 기회예요. 어디부터 볼까요?',
      ['그린 경사 살피기', 2, 5],
      ['티샷 위치 정하기', 1, 5],
    ],
  }
  const clamp = (n) => Math.max(0, Math.min(100, n))
  const date = (week) => `${4 + Math.floor((week - 1) / 4)}월 ${((week - 1) % 4) + 1}주차`
  const tourIndex = (s) => Math.floor((s.week - 1) / 4)
  const isMatch = (s) => s.week % 4 === 0
  const cost = (s, i) => activities[i].energy + (i === 4 && s.owned.includes(i) ? 10 : 0)
  const gain = (s, i) => (i === 4 ? 0 : 3 + Number(s.owned.includes(i)))
  const level = (s) => 1 + Math.floor((s.stats.reduce((a, b) => a + b) - 175) / 20)

  const personalities = [
    { name: '승부사', tip: '공격 시 버디 확률 +5%p' },
    { name: '침착형', tip: '안전 공략 시 보기 확률 -5%p' },
    { name: '긍정형', tip: '매주 체력 회복 +5' },
  ]
  const ages = [
    { name: '18~24세', tip: '지구력 +4 · 퍼팅 -4' },
    { name: '25~34세', tip: '정확도 +4 · 지구력 -4' },
    { name: '35~60세', tip: '퍼팅 +4 · 정확도 -4' },
  ]
  const bodies = [
    { name: '슬림형', tip: '정확도 +5 · 파워 -5' },
    { name: '균형형', tip: '기본 능력치 유지' },
    { name: '근력형', tip: '파워 +5 · 정확도 -5' },
  ]
  const ageTier = (age) => (age < 25 ? 0 : age < 35 ? 1 : 2)
  const recovery = (s) => (s.player?.personality === 2 ? 20 : 15)

  function normalizePlayer(player) {
    const { name, gender, age, personality, body } = player ?? {}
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
      age: Number.isFinite(years) ? Math.max(18, Math.min(60, Math.trunc(years))) : 22,
      personality: [0, 1, 2].includes(personality) ? personality : 0,
      body: [0, 1, 2].includes(body) ? body : 1,
    }
  }

  function create(player) {
    // Preserve the original season and its odds for saves without a custom player.
    const profile = player == null ? null : normalizePlayer(player)
    const stats = [45, 50, 42, 38]
    if (profile) {
      // Move points between stats so every golfer starts at level 1 with 175 points.
      const [boost, trade] = [
        [3, 2],
        [1, 3],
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

  // Rest is capped on the day it occurs. A later break cannot pay for an earlier workout.
  function preview(s) {
    const stats = [...s.stats]
    let energy = s.energy
    for (const [day, i] of s.plan.entries()) {
      if (i === null) return { missing: day }
      if (energy + cost(s, i) < 0) return { tired: day }
      energy = clamp(energy + cost(s, i))
      if (i < 4) stats[i] = clamp(stats[i] + gain(s, i))
    }
    return { energy, stats, gains: stats.map((v, i) => v - s.stats[i]) }
  }

  function recommend(s) {
    const focus = tour[tourIndex(s)].focus
    const plan = [focus, (focus + 1) % 3, (focus + 2) % 3, 3, 4]
    const minEnergy = isMatch(s) ? 80 : 55
    while (plan.some((i) => i !== 4)) {
      const p = preview({ ...s, plan })
      if (p.energy >= minEnergy) break
      plan[p.tired ?? plan.findLastIndex((i) => i !== 4)] = 4
    }
    return plan
  }

  function buy(s, i) {
    if (s.phase !== 'plan' || !gear[i] || s.owned.includes(i) || gear[i].price > s.money) return false
    s.money -= gear[i].price
    s.owned.push(i)
    return true
  }
  function train(s) {
    const p = preview(s)
    if (s.phase !== 'plan' || !p.stats) return false
    s.weeks.push({ plan: [...s.plan], gains: p.gains, before: s.energy, energy: p.energy })
    s.stats = p.stats
    s.energy = p.energy
    s.phase = 'summary'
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
    s.plan = recommend(s)
  }
  function proceed(s) {
    if (s.phase === 'summary') {
      if (events[s.week]) s.phase = 'choice'
      else if (isMatch(s)) s.phase = 'round'
      else advance(s)
    } else if (s.phase === 'podium') {
      s.round = []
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
    const skill = s.stats[holeId(s)] * 0.7 + s.stats[3] * 0.15 + s.energy * 0.15
    const edge = Math.round(skill - (50 + tourIndex(s) * 9))
    let birdie = Math.min(85, Math.max(3, (aggressive ? 49 : 25) + edge))
    let bogey = Math.min(100 - birdie, Math.max(3, (aggressive ? 34 : 12) - Math.round(edge * 0.7)))
    if (aggressive && s.player?.personality === 0) birdie += Math.min(5, 100 - birdie - bogey)
    if (!aggressive && s.player?.personality === 1) bogey = Math.max(0, bogey - 5)
    return [birdie, 100 - birdie - bogey, bogey]
  }
  function play(s, aggressive, random = Math.random) {
    if (s.phase !== 'round') return
    const [birdie, par] = odds(s, aggressive)
    const roll = random() * 100
    s.round.push(roll < birdie ? -1 : roll < birdie + par ? 0 : 1)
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
    recovery,
    activities,
    gear,
    tour,
    rivals,
    fields,
    holes,
    events,
    date,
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
    odds,
    play,
    ending,
  }
})()
if (typeof module !== 'undefined') module.exports = Golf
