'use strict'

// A friendly nine, played over nine visits. Only an explicit choice writes to the save.
const Invite = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const size = 9
  // Par 4, 5, 3 in three different orders. Each card is par 36 and uses all three skills.
  const order = [1, 0, 2, 0, 2, 1, 2, 1, 0]
  const partner = [0, 1, 0, -1, 0, 0, 1, -1, 0]
  // Situation, two lines of play, and difficulty for each line. Later cards rotate
  // the situations without changing the next hole promised to a returning player.
  const situations = [
    [
      ['뒷바람이 불어요. 두 번째 샷으로 그린을 노려볼까요?', '웨지 거리로 끊기', '우드로 투온 노리기', 50, 48],
      ['페어웨이 한가운데로 실개천이 지나가요.', '개울 앞에 멈추기', '개울 너머로 보내기', 51, 57],
      ['바다 쪽으로 휘는 왼쪽 도그레그예요.', '넓은 오른쪽으로', '왼쪽 모서리 넘기기', 50, 56],
      ['맞바람에 공이 떠요. 그린 앞은 모래밭이에요.', '낮게 쳐서 끊기', '한 클럽 길게 투온', 53, 60],
      ['내리막이라 공이 평소보다 많이 굴러요.', '평평한 곳에 끊기', '경사 타고 멀리 보내기', 51, 49],
      ['핀은 그린 맨 앞. 짧으면 물에 빠져요.', '세 번에 중앙으로', '두 번에 핀 뒤까지', 49, 58],
    ],
    [
      ['오른쪽 소나무를 넘기면 그린까지 지름길이에요.', '넓은 왼쪽으로', '소나무 너머로', 49, 55],
      ['바람이 왼쪽으로 밀어요. 핀도 왼쪽 끝에 꽂혔어요.', '그린 오른쪽에 올리기', '바람에 태워 핀 공략', 52, 54],
      ['내리막 끝에서 페어웨이가 좁아져요.', '우드로 짧게 끊기', '드라이버로 좁은 길 공략', 49, 58],
      ['높은 소나무 가지 아래로 그린 입구가 열려 있어요.', '페어웨이로 빼기', '낮게 깔아 그린까지', 54, 61],
      ['비가 그쳐서 그린이 부드러워요. 핀은 벙커 뒤예요.', '벙커 옆으로 돌아가기', '핀까지 바로 넘기기', 51, 48],
      ['그린 뒤가 낭떠러지예요. 핀은 뒤쪽 끝에 있어요.', '그린 중앙에 세우기', '끝까지 길게 붙이기', 50, 59],
    ],
    [
      ['이단 그린 위쪽에 핀이 있어요. 짧으면 다시 내려와요.', '아래 단에 올리기', '한 클럽 길게 위쪽으로', 54, 51],
      ['내리막 파 3. 홀 뒤에서는 빠른 내리막 퍼트가 남아요.', '핀 아래에 남기기', '핀 바로 옆에 세우기', 48, 55],
      ['오른쪽 벙커와 핀 사이에 여유가 거의 없어요.', '넓은 중앙으로', '벙커 왼쪽 틈 노리기', 51, 59],
      ['왼쪽 경사를 맞히면 공이 홀 쪽으로 흘러요.', '오른쪽 평지에 올리기', '왼쪽 둔덕에 붙이기', 52, 49],
      ['앞바람이 강해졌어요. 그린 앞쪽에 물이 보여요.', '한 클럽 길게 중앙으로', '낮은 탄도로 핀 공략', 53, 57],
      ['핀이 그린 입구에 있어요. 긴 퍼트는 옆경사가 심해요.', '그린 안쪽으로 넉넉히', '입구에 떨어뜨리기', 55, 51],
    ],
  ]

  function hole(round, index) {
    const id = order[index]
    const variant = (Math.floor(index / 3) + round * 5) % situations[id].length
    const [text, safe, bold, normal, risk] = situations[id][variant]
    return {
      id,
      number: index + 1,
      ...game.holes[id],
      text,
      choices: [safe, bold],
      difficulty: [normal, risk],
      rival: partner[(index + round * 2) % size],
    }
  }

  // The winner takes one flag per hole, including all unresolved ties.
  // An unresolved tie at the end of the ninth goes to neither player.
  function tally(holes) {
    let mine = 0,
      theirs = 0,
      carry = 0,
      total = 0
    const awards = holes.map(({ score, rival }) => {
      total += score
      carry++
      if (score === rival) return 0
      const flags = carry
      carry = 0
      if (score < rival) mine += flags
      else theirs += flags
      return score < rival ? flags : -flags
    })
    return { mine, theirs, carry, total, awards }
  }

  function available(s, day) {
    return s.phase === 'plan' && !(s.journey?.invite?.holes?.at(-1)?.day >= day)
  }

  function card(s, day) {
    const log = s.journey?.invite
    const completed = log?.completed || 0
    const ready = available(s, day)
    const finished = log?.holes?.length === size
    const holes = ready && finished ? [] : log?.holes || []
    if (!ready && !holes.length) return null
    const round = completed - Number(holes.length === size)
    const index = ready ? holes.length : holes.length - 1
    const current = hole(round, index)
    const next = index === size - 1 ? hole(round + 1, 0) : hole(round, index + 1)
    return {
      ready,
      round,
      holes,
      current,
      next,
      tally: tally(holes),
      previous: ready && finished ? log.holes : log?.previous,
      odds: current.difficulty.map((level, i) => game.holeOdds(s, current.id, i, level, day)),
    }
  }

  function play(s, day, pick, now, random = Math.random) {
    if (
      !Number.isSafeInteger(now) || now < 0 || day !== game.life.koreaDay(now) ||
      !available(s, day) || (pick !== 0 && pick !== 1)
    ) return false
    const { current, odds, holes, round, previous } = card(s, day)
    const [birdie, par] = odds[pick]
    const roll = random() * 100
    const score = roll < birdie ? -1 : roll < birdie + par ? 0 : 1
    const entry = { day, pick, score, rival: current.rival }
    const log = {
      ...s.journey?.invite,
      holes: [...holes, entry],
      completed: round,
      ...(previous && { previous }),
    }
    if (log.holes.length === size) {
      const { mine, theirs, total } = tally(log.holes)
      log.completed++
      log.best = Math.min(log.best ?? total, total)
      log.wins = (log.wins || 0) + Number(mine > theirs)
    }
    const journey = (s.journey ??= {})
    journey.invite = log
    return entry
  }
  return { available, card, play, size, tally, hole }
})()
if (typeof module !== 'undefined') module.exports = Invite
