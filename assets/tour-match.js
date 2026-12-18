'use strict'

// The day, player and seed are fixed at entry. A resumed round never consults
// today's weather, the current golfer, wall time or another player's progress.
const TourMatch = (() => {
  const field = (typeof module === 'undefined' ? FieldDuel : require('./field-duel.js')).model
  const putting = typeof module === 'undefined' ? PuttModel : require('./putt-model.js')
  const styles = typeof module === 'undefined' ? PlayStyles : require('./play-styles.js')
  const specialties = [
    { name: '드로', description: '드로의 좌우 오차가 20% 줄어요.' },
    { name: '페이드', description: '페이드의 거리 오차가 20% 줄어요.' },
    { name: '스팅어', description: '스팅어의 런이 4m 짧아져요.' },
  ]
  const cups = [
    { name: '해풍 컵', description: '모든 홀에서 옆바람이 2m/s 더 강해요.' },
    { name: '장마 컵', description: '젖은 잔디에서 런이 25% 짧아져요.' },
    { name: '단풍 컵', description: '티가 뒤로 옮겨져 모든 홀이 7m 길어요.' },
    { name: '설원 컵', description: '모든 홀에 3m/s의 맞바람이 더해져요.' },
  ]
  const dayMs = 86400000
  const pars = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5]
  const reachable = i => i === 7 || i === 17
  const pins = [[0, 0], [-4, 3], [3, -4], [4, 2], [-3, -3], [0, 4]]
  const lies = ['green', 'rough', 'sand', 'water']
  const leadLies = ['fairway', 'rough', 'water']
  const integer = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi))
  const cm = n => Math.round(n * 100) || 0
  const rounded = n => cm(n) / 100
  const metadata = ({ seed, day, daily, specialty }) => ({ seed, day, daily, specialty })
  const same = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' &&
    Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k])))

  // Independent deterministic draws per hole and phase. A hazard or a sunk
  // putt never changes a later draw for a friend taking a different route.
  function draw(seed, index, phase) {
    let n = seed + Math.imul(index * 16 + phase + 1, 0x9e3779b1)
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
    return (n ^ (n >>> 16)) >>> 0
  }
  const dailySeed = day => draw(day, pars.length, 0) || 1

  // day already includes the Korean UTC+9 offset, including at midnight.
  function season(day) {
    const date = new Date(day * dayMs)
    const index = Math.floor(date.getUTCMonth() / 3)
    const first = quarter => Date.UTC(date.getUTCFullYear(), quarter * 3, 1) / dayMs
    return { ...cups[index], index, start: first(index), end: first(index + 1) - 1 }
  }
  function course({ seed, day }, index, route = 0) {
    const layout = (seed + index) % 3
    const h = field.course(3 * (draw(seed, index, 0) % 1e9) + layout)
    // Six pin placements per landscape. Shift the hazards along with the
    // green so that the map and the first contact test always agree.
    const [px, py] = pins[Math.floor(index / 3)]
    const mirror = index % 2 ? -1 : 1
    const shift = ([x, y, w, d]) => [mirror * (x - px), y - py, w, d]
    h.green = shift(h.green)
    h.sand = h.sand.map(shift)
    h.water = shift(h.water)
    h.par = pars[index]
    h.distance += py + draw(seed, index, 13) % 15 - 7 + (h.par === 3 ? 0 : 7)
    const quarter = season(day).index
    if (quarter === 0) h.cross += Math.sign(h.cross) * 2
    if (quarter === 2) h.distance += 7
    if (quarter === 3) h.tail -= 3
    // Distances between fairway targets are public. A longer first shot or
    // layup leaves a shorter club in, but narrows the safe landing corridor.
    h.twoOn = reachable(index)
    if (h.twoOn) {
      // One reachable par five on each nine. Take a long drive and an
      // exposed long iron for an eagle chance, or play three shorter shots.
      const drive = 248 + (seed + index) % 18
      const longIron = 160 + draw(seed, index, 14) % 11 + Math.max(0, py) + (quarter === 2 ? 7 : 0)
      const wood = 183 + (seed + index) % 16
      h.length = drive + longIron
      h.distance = route ? longIron : h.distance - 14
      h.shots = route ? [drive] : [wood, h.length - wood - h.distance]
    } else {
      const drive = 187 + draw(seed, index, 14) % 25
      h.shots = h.par === 3 ? [] : h.par === 4 ? [drive] : [drive + 20, 120 + (seed + index) % 26]
      h.length = h.distance + h.shots.reduce((sum, n) => sum + n, 0)
      if (route && h.shots.length) {
        const gain = 19 + (seed + index) % 9
        h.shots[h.shots.length - 1] += gain
        h.distance -= gain
      }
    }
    h.lead = h.shots.length
    return h
  }
  function risk(player, h, route) {
    if (!h.lead || !player) return 0
    const wind = Math.abs(h.cross) + Math.max(0, -h.tail) / 2
    const exposure = 1.07 + wind / 12 - (player.control + player.nerve) / 280
    const corridor = !route ? 0.025 : h.twoOn ? 0.32 : 0.1
    return Math.max(0.01, exposure * corridor)
  }
  function styleBonus(r, i, route = 0) {
    // Training hole IDs run from power (par 5) to putting (par 3).
    return styles.match(r.style, 5 - pars[i], pars[i] === 3 ? null : Boolean(route))
  }
  function golfer(r, i, route) {
    const effect = styleBonus(r, i, route)
    const p = r.player
    return effect ? { ...p, control: p.control + effect.birdie, nerve: p.nerve + effect.bogey } : p
  }
  function routes(r, i) {
    const h = course(r, i)
    if (!h.lead) return []
    return [0, 1].map(route => ({
      name: (h.par === 4 ? ['우드', '드라이버'] : ['안전한 레이업', h.twoOn ? '투온 도전' : '긴 레이업'])[route],
      description: !route ? '넓은 구간을 골라 러프와 물을 피해요.' :
        h.twoOn ? '긴 티샷 뒤 롱 아이언으로 이글을 노려요. 샷이 더 넓게 퍼져요.' :
        '좁은 구간을 넘겨 짧은 클럽으로 핀을 노려요.',
      distance: course(r, i, route).distance,
      risk: risk(golfer(r, i, route), h, route),
    }))
  }
  function lead(h, lie) {
    return { shots: h.shots, lie, strokes: h.lead + leadLies.indexOf(lie) }
  }
  const bag = (r, i, route = 0) => field.bag(r.player, course(r, i, route))
  function plan(r, i, setup) {
    const h = course(r, i, setup.route)
    const player = golfer(r, i, setup.route)
    const swing = r.rules === 2 ? field.shortSwing(player, h) : 100
    const target = field.plan(player, h, setup, swing)
    target.swing = swing
    const run = target.roll
    if (reachable(i) && setup.route) {
      target.sigmaX *= 1.35
      target.sigmaY *= 1.25
      target.tail *= 1.5
    }
    if (season(r.day).index === 1) target.roll *= 0.75
    if (setup.shape === r.specialty) {
      if (setup.shape === 0) target.sigmaX *= 0.8
      if (setup.shape === 1) target.sigmaY *= 0.8
      if (setup.shape === 2) target.roll -= 4
    }
    // A shorter run changes the finishing point without adding free carry.
    target.distance += target.roll - run
    target.y += target.roll - run
    return target
  }
  // Integrate recovery and delegated putting over the forecast's sample
  // points. A constant set of alternative draws keeps aim comparisons stable
  // without letting the forecast see this match's actual execution error.
  function remaining(player, result, sample) {
    const r = { player, seed: sample + 1 }
    const hole = recover(r, 0, result)
    return finish(r, 0, hole, null, execute(r, 0, hole, null)).strokes - 1
  }
  function forecast(r, i, setup) {
    const h = course(r, i, setup.route)
    const player = golfer(r, i, setup.route)
    const stats = field.forecast(player, h, plan(r, i, setup), remaining)
    // Of the misses on the long shots, four in five cost a recovery shot,
    // one in five costs a water penalty and a replacement shot.
    stats.strokes += h.lead + 1.2 * risk(player, h, setup.route)
    return stats
  }

  function validMeta(r) {
    return r && integer(r.seed, 1, 0xffffffff) && integer(r.day, 1, 1e6) &&
      typeof r.daily === 'boolean' && (!r.daily || r.seed === dailySeed(r.day)) && integer(r.specialty, 0, 2)
  }
  function validPlayer(p) {
    return p && [p.power, p.control, p.touch, p.nerve].every(n => integer(n, 0, 180)) &&
      Array.isArray(p.ranks) && p.ranks.length === 3 && [...p.ranks].every(n => integer(n, 0, 4)) &&
      Object.keys(p).length === 5
  }
  function validRules(r) {
    // Existing rounds and common-player cards keep their original full
    // swings. Personal cards already carry the actual path and execution.
    if (r.rules === undefined) return r.style === undefined
    const style = r.style
    return !r.daily && r.rules === 2 && (style === null || (style &&
      integer(style.index, 0, 4) && integer(style.rank, 1, 5) && Object.keys(style).length === 2))
  }
  // A friend can play an older course. Freeze their form on the day they
  // actually join while keeping the host's conditions for all 18 holes.
  function create(s, seed, day, daily, specialty, joined = day) {
    const meta = { seed, day, daily, specialty }
    if (!validMeta(meta) || !integer(joined, day, 1e6) || (!daily && (!Array.isArray(s?.stats) || s.stats.length !== 4 ||
      ![...s.stats].every(n => integer(n, 0, 100))))) return null
    if (daily) return { ...meta, player: { ...field.standard, ranks: [...field.standard.ranks] }, holes: [] }
    const log = s.journey?.training
    const chosen = styles.chosen(log)
    const style = chosen && { index: chosen.index, rank: chosen.rank }
    // Keep the base profile neutral until the player chooses a route.
    const base = style ? { ...s, journey: { ...s.journey, training: { ...log, style: null } } } : s
    const player = field.profile(base, joined)
    return validPlayer(player) ? { ...meta, rules: 2, style, player, holes: [] } : null
  }

  function validSetup(s, i) {
    return s && integer(s.club, 4, 10) && integer(s.shape, 0, 2) && integer(s.aim, -18, 18) &&
      (s.route === undefined || integer(s.route, 0, pars[i] === 3 ? 0 : 1))
  }
  // Store the same centimetres that the opponent sees. Never transmit the
  // golfer, private skill levels or a self-reported rank / gross score.
  function landing(h, x, y, startX, startY, curve, lie) {
    return { x, y, startX, startY, curve, lie, miss: rounded(Math.hypot(x, y)),
      carry: rounded(h.distance + startY), run: rounded(y - startY) }
  }
  function surface(r, i, result, distance) {
    const before = result.lie === 'green' ? 1 : result.lie === 'water' ? 3 : 2
    const slope = putting.green(1 + draw(r.seed, i, 2) % 12, distance)
    return { before, green: { ...slope, distance } }
  }
  function recover(r, i, result) {
    let distance = rounded(result.miss)
    if (result.lie !== 'green') {
      // Automatic pitch from rough, bunker or a drop after one water penalty.
      // The harder the lie and the longer the escape, the longer the first putt.
      const difficulty = { rough: 1.7, sand: 3.1, water: 4.3 }[result.lie]
      const error = (1.34 - r.player.touch / 240 - r.player.nerve / 600)
      distance = Math.min(15, rounded((difficulty + distance * 0.07) * error *
        2 * draw(r.seed, i, 3) / 2 ** 32))
    }
    if (distance < 0.04) distance = 0
    return surface(r, i, result, distance)
  }
  function tee(r, i, setup) {
    if (!validSetup(setup, i) || !bag(r, i, setup.route).includes(setup.club)) return null
    const { club, shape, aim, route = 0 } = setup
    const h = course(r, i, route)
    const player = golfer(r, i, route)
    const hazard = risk(player, h, route)
    const fate = draw(r.seed, i, 15) / 2 ** 32
    const first = lead(h, fate < hazard / 5 ? 'water' : fate < hazard ? 'rough' : 'fairway')
    const target = plan(r, i, setup)
    const shot = field.play(h, target, draw(r.seed, i, 1))
    const result = landing(h, rounded(shot.x), rounded(shot.y), rounded(shot.startX),
      rounded(shot.startY), rounded(target.curve), shot.lie)
    const { before, green } = recover({ player, seed: r.seed }, i, result)
    return { setup: { club, shape, aim, route }, par: h.par, lead: first, result, before: first.strokes + before, green }
  }
  function validChoice({ distance }, choice) {
    if (choice === null) return true
    return distance > 0 && typeof choice?.aim === 'number' && integer(choice.aim * 2, -4, 4) &&
      Number.isFinite(choice.power) && Math.abs(choice.power - rounded(choice.power)) < 1e-8 &&
      integer(cm(choice.power), Math.max(4, cm(distance) - 150), cm(distance) + 150)
  }
  function execute(r, i, hole, choice) {
    const g = hole.green
    if (!g.distance) return null
    const player = golfer(r, i, hole.setup?.route)
    const error = phase => (draw(r.seed, i, phase) - draw(r.seed, i, phase + 1)) / 2 ** 32
    const skill = 1.39 - player.touch * 0.005 - player.nerve * 0.002
    const line = choice?.aim ?? -g.drift * 0.8 + error(4) * 0.27
    const pace = choice?.power ?? g.distance + g.grade + 0.16 + error(6) * 0.12
    return {
      aim: rounded(clamp(line + skill * g.distance * 0.33 * error(8), -2, 2)),
      power: rounded(Math.max(0.04, pace + skill * g.distance * 0.23 * error(10))),
    }
  }
  const stroke = (g, e) => e ? putting.play(g, e.aim, e.power, 0) : null
  function roll(r, i) {
    const hole = r.holes[i]
    return stroke(hole.green, hole.execution)
  }
  function finish(r, i, hole, choice, execution) {
    const putt = choice && { aim: choice.aim, power: rounded(choice.power) }
    const first = stroke(hole.green, execution)
    const miss = first ? rounded(first.miss) : 0
    // A missed lag leaves a return putt. Short tap-ins are conceded, never
    // a random three-putt after a lip-out. Cap at three to keep play moving.
    let putts = 0
    if (first) {
      putts = first.holed ? 1 : 2
      if (miss > 0.3 && draw(r.seed, i, 12) / 2 ** 32 > 1 / (1 + (miss / 2.35) ** 2)) putts++
    }
    return { ...hole, putt, execution, miss, putts, strokes: hole.before + putts }
  }
  const done = r => Array.isArray(r?.holes) && r.holes.length === pars.length &&
    [...r.holes].every((h, i) => integer(h?.strokes, pars[i] - (reachable(i) ? 3 : 2), pars[i] + 5))
  function valid(r) {
    if (!validMeta(r) || !validRules(r) || !validPlayer(r.player) || (r.daily && !same(field.standard, r.player)) ||
      !Array.isArray(r.holes) || r.holes.length > pars.length) return false
    for (let i = 0; i < r.holes.length; i++) {
      const h = r.holes[i]
      const shot = tee(r, i, h?.setup)
      if (!shot) return false
      if (i === r.holes.length - 1 && same(shot, h)) return true
      if (!validChoice(shot.green, h.putt)) return false
      if (!same(finish(r, i, shot, h.putt, execute(r, i, shot, h.putt)), h)) return false
    }
    return true
  }
  function hit(r, setup) {
    if (!valid(r) || r.holes.length >= pars.length || r.holes.some(h => !h.strokes)) return null
    const hole = tee(r, r.holes.length, setup)
    return hole && { ...r, holes: [...r.holes, hole] }
  }
  function putt(r, choice) {
    if (!valid(r)) return null
    const i = r.holes.length - 1, h = r.holes[i]
    if (!h || h.strokes || !validChoice(h.green, choice)) return null
    const completed = finish(r, i, h, choice, execute(r, i, h, choice))
    return { ...r, holes: [...r.holes.slice(0, i), completed] }
  }

  function pack(card) {
    if (!validMeta(card) || !done(card)) return null
    return card.holes.map(({ setup, putt, result: s, green, execution, lead }) => {
      const row = [setup.club, setup.shape, setup.aim, putt ? putt.aim * 2 : null, putt ? cm(putt.power) : 0, setup.route]
      // A common-player round can be reproduced entirely from its choices.
      if (!card.daily) row.push(cm(s.x), cm(s.y), cm(s.startX), cm(s.startY), cm(s.curve),
        lies.indexOf(s.lie), cm(green.distance), execution ? cm(execution.aim) : 0,
        execution ? cm(execution.power) : 0, leadLies.indexOf(lead.lie))
      return row
    })
  }
  function plausible(h, s) {
    if (s.carry < 0 || s.run < 0 || s.run > 25 || Math.abs(s.curve) > 25 ||
      Math.abs(s.x - s.startX) > 0.02 + 3 * s.run) return false
    // Recheck the public segment with FieldDuel's first-contact rule. Allow
    // 2 cm at an edge for rounding the two endpoints to whole centimetres.
    function oval([x, y, w, d], lie) {
      const margin = s.lie === lie ? 0.02 : -0.02
      return [x, y, w + margin, d + margin]
    }
    const layout = { ...h, green: oval(h.green, 'green'), water: oval(h.water, 'water'),
      sand: h.sand.map(b => oval(b, 'sand')) }
    const slope = s.run ? (s.x - s.startX) / s.run : 0
    const target = { x: s.x, y: s.y, roll: s.run, curve: slope - s.x, distance: 1,
      sigmaX: 1, sigmaY: 1 }
    return field.land(layout, target, 0, 0).lie === s.lie
  }

  // A personal card discloses the actual ball path, not the golfer's profile.
  // Check physical consistency and derive scores locally. This does not make
  // client-generated shots authoritative for prizes or ranked competition.
  function personalHole(r, i, row, setup, choice) {
    const [x, y, sx, sy, curve, lie, distance, aim, power, firstLie] = row.slice(6)
    if (!integer(lie, 0, 3) || ![x, y, sx, sy].every(n => integer(n, -25000, 25000)) ||
      !integer(distance, 0, 3000) || (distance && distance < 4)) return null
    const h = course(r, i, setup.route)
    if (!integer(firstLie, 0, h.lead ? 2 : 0)) return null
    const first = lead(h, leadLies[firstLie])
    const result = landing(h, x / 100, y / 100, sx / 100, sy / 100, curve / 100, lies[lie])
    if (!plausible(h, result)) return null
    if (result.lie === 'green' ? distance !== (result.miss < 0.04 ? 0 : cm(result.miss)) : distance > 1500)
      return null
    const { before, green } = surface(r, i, result, distance / 100)
    const hole = { setup, par: h.par, lead: first, result, before: first.strokes + before, green }
    if (!validChoice(hole.green, choice) || !integer(aim, -200, 200) ||
      (distance ? !integer(power, 4, Math.ceil(distance * 1.32 + 150)) : power || aim)) return null
    const execution = distance ? { aim: aim / 100, power: power / 100 } : null
    return finish(r, i, hole, choice, execution)
  }
  function unpack(meta, packed) {
    if (!validMeta(meta) || !Array.isArray(packed) || packed.length !== pars.length) return null
    const r = { ...metadata(meta), holes: [] }
    if (r.daily) r.player = field.standard
    for (let i = 0; i < pars.length; i++) {
      const row = packed[i]
      if (!Array.isArray(row) || row.length !== (r.daily ? 6 : 16) ||
        ![...row].every((n, k) => Number.isInteger(n) || (k === 3 && n === null))) return null
      const [club, shape, aim, line, power, route] = row
      const setup = { club, shape, aim, route }
      if (!validSetup(setup, i) || (line === null && power !== 0)) return null
      const choice = line === null ? null : { aim: line / 2, power: power / 100 }
      if (r.daily) {
        const shot = tee(r, i, setup)
        if (!shot || !validChoice(shot.green, choice)) return null
        r.holes.push(finish(r, i, shot, choice, execute(r, i, shot, choice)))
      } else {
        const h = personalHole(r, i, row, setup, choice)
        if (!h) return null
        r.holes.push(h)
      }
    }
    return { ...metadata(meta), holes: r.holes }
  }
  const card = r => valid(r) && done(r) ? unpack(r, pack(r)) : null
  const gross = r => r.holes.reduce((sum, h) => sum + h.strokes, 0)
  const pin = r => r.holes.reduce((sum, h) => sum + cm(h.result.miss), 0)
  const compare = (a, b) => gross(a) - gross(b) || pin(a) - pin(b)

  return { length: pars.length, par: pars.reduce((a, b) => a + b), routes,
    create, dailySeed, season, specialties, course, bag, styleBonus, plan, forecast, hit, putt,
    roll, done, valid, card, pack, unpack, gross, pin, compare }
})()

if (typeof module !== 'undefined') module.exports = TourMatch
