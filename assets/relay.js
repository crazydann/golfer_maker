'use strict'

const Relay = (() => {
  // Relay links are public friendly-game cards, not authenticated results.
  // v1 carries a course seed, format and up to six (specialty, decision) pairs.
  // Every recipient reconstructs the lie, distance and score from the choices.
  const names = ['장타', '핀 공략', '퍼팅 감각', '뒷심']
  const specialty = stats => stats.indexOf(Math.max(...stats))
  const length = mode => mode === 1 ? 6 : 3
  const done = card => card.picks.length === length(card.mode)
  const same = (a, b) => a.seed === b.seed && a.mode === b.mode
  function valid({ seed, mode, picks }) {
    return Number.isInteger(seed) && seed >= 1 && seed <= 0xffffffff &&
      Number.isInteger(mode) && mode >= 0 && mode <= 5 &&
      typeof picks === 'string' && picks.length <= length(mode) && !/[^0-7]/.test(picks) &&
      (mode < 2 || [...picks].every(n => Math.floor(n / 2) === mode - 2))
  }
  function encode(card) {
    if (!valid(card)) throw Error('Invalid relay')
    const text = `1.${card.seed.toString(36)}.${card.mode}.${card.picks}`
    let check = 17
    for (const char of text) check = (31 * check + char.charCodeAt(0)) & 65535
    return `#relay=${text}.${check.toString(36)}`
  }
  function decode(hash) {
    if (typeof hash !== 'string' || hash.length > 32) return null
    const match = /^#relay=1\.([a-z0-9]{1,7})\.([0-5])\.([0-7]{0,6})\.[a-z0-9]{1,4}$/.exec(hash)
    if (!match) return null
    const card = { seed: parseInt(match[1], 36), mode: +match[2], picks: match[3] }
    return valid(card) && encode(card) === hash ? card : null
  }
  function play(card, pick, skill) {
    if (!valid(card) || done(card) || ![0, 1].includes(pick) || !Number.isInteger(skill) || !names[skill]) return null
    const specialty = card.mode >= 2 ? card.mode - 2 : skill
    return { ...card, picks: card.picks + (2 * specialty + pick) }
  }

  // Repeatable execution for every recipient. Risk trades carry for rough,
  // proximity for a bunker, then birdie chance for the length of a return putt.
  function hole(seed, picks, secondTeam = false) {
    const roll = n => {
      // Both teams see the same wind and length. Execution is independent.
      let x = seed ^ Math.imul(n + 1 + (secondTeam && n >= 2 ? 7 : 0), 0x9e3779b1)
      x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
      x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
      return ((x ^ (x >>> 16)) >>> 0) % 100
    }
    const wind = roll(0) % 7 - 3
    const total = 366 + roll(1) % 43
    const drive = (bold, skill) => {
      const carry = (bold ? 240 : 207) + 4 * wind + (skill === 0 ? 12 : 0)
      const risk = (bold ? 34 : 9) + 2 * Math.abs(wind) - (skill === 1 ? 6 : 0)
      return { carry, risk }
    }
    const shots = []
    const view = { total, wind, shots, drive }
    if (!picks.length) return view
    const skill = i => Math.floor(picks[i] / 2)
    const bold = i => picks[i] % 2
    const tee = drive(bold(0), skill(0))
    const rough = roll(2) < tee.risk
    const remaining = total - tee.carry - (roll(3) % 17 - 8) + (rough ? 15 : 0)
    shots.push(`${rough ? '러프' : '페어웨이'} · ${remaining}m 남음`)
    const approach = (attack, type) => {
      const difficulty = Math.round((remaining - 110) / 6) + (rough ? 15 : 0)
      const risk = Math.max(2, (attack ? 19 : 2) + difficulty - (type === 1 || rough && type === 3 ? 9 : 0))
      const distance = (attack ? 2.8 : 5.6) + difficulty / 13 - (type === 1 ? 0.9 : 0)
      return { risk, distance }
    }
    Object.assign(view, { rough, remaining, approach })
    if (picks.length < 2) return view
    const aim = approach(bold(1), skill(1))
    const sand = roll(4) < aim.risk
    const metres = Math.max(0.6, (sand ? 3.8 : aim.distance) + (roll(5) - 47) / 30)
    shots.push(`${sand ? '벙커 탈출 +1타' : '그린 적중'} · ${metres.toFixed(1)}m 퍼트`)
    const putt = (attack, type) => {
      const nerve = type === 2 || sand && type === 3
      const make = Math.min(89, Math.round(86 / (1 + (metres / 2.6) ** 1.65)) + (attack ? 12 : 0) + (nerve ? 8 : 0))
      const miss = Math.min(100 - make, Math.max(1, Math.round(metres * (attack ? 2.3 : .75)) - (nerve ? 3 : 0)))
      return { make, miss }
    }
    Object.assign(view, { sand, metres, putt })
    if (picks.length < 3) return view
    const stroke = putt(bold(2), skill(2))
    const count = roll(6) < stroke.make ? 1 : roll(6) >= 100 - stroke.miss ? 3 : 2
    const score = 2 + Number(sand) + count
    shots.push(['한 번에 홀인', '두 번에 마무리', '세 번에 마무리'][count - 1])
    return { ...view, score }
  }

  // A stale or divergent branch must never replace a newer local shot.
  function compare(local, next) {
    if (!local) return 'new'
    if (!same(local, next)) return 'conflict'
    if (local.picks.startsWith(next.picks)) return 'local'
    return next.picks.startsWith(local.picks) ? 'new' : 'conflict'
  }
  const published = 'https://crazydann.github.io/golfer_maker/'
  const base = () => location.protocol === 'file:' ? published : location.origin + location.pathname
  const label = card => ['한 팀 이어치기', '2 대 2 포섬'][card.mode] || `${names[card.mode - 2]} 골퍼 대여`
  const score = n => `${['버디', '파', '보기', '더블보기'][n - 3]} · ${n}타`
  const steps = ['티샷', '어프로치', '퍼트']
  const next = card => done(card) ? '홀아웃' :
    (card.mode === 1 ? (card.picks.length < 3 ? 'A팀 ' : 'B팀 ') : '') + steps[card.picks.length % 3]
  const exit = '<button class="relay-exit" data-do="relay">이어치기 목록</button>'
  const panel = (title, body) => show(title, `<section id="relay">${body}</section>`)
  const problem = message => panel('친구와 이어치기', `<p role="alert">${message}</p>${exit}`)

  // A handoff is a snapshot. Don't suggest that a friend received a message or
  // that a reply will sync automatically. Link holders can keep playing locally.
  let active, snapshot
  function read() {
    const owner = MemberView.profile()?.uid
    const session = localStorage.getItem('gm-session')
    if (session && owner !== session) throw Error('Account switching')
    const key = `gm-relay-1-${owner ? 'member-' + owner : 'guest'}`
    const raw = localStorage.getItem(key)
    const rows = raw === null ? [] : JSON.parse(raw)
    if (!Array.isArray(rows) || rows.length > 12) throw Error('Invalid relay book')
    const cards = rows.map(([hash, status]) => {
      const card = decode(hash)
      if (!card || ![0, 1, 2].includes(status)) throw Error('Invalid relay entry')
      return { ...card, status }
    })
    return { key, raw, cards }
  }
  const ready = card => !done(card) && card.status !== 2
  function pending() {
    try { return read().cards.some(ready) } catch { return false }
  }
  function load() {
    try {
      snapshot = read()
      return true
    } catch {
      problem('로그인 상태와 브라우저 저장 공간을 확인하고 다시 열어 주세요.')
      return false
    }
  }
  // 0 = decision, 1 = review before passing, 2 = link shared or copied.
  function save(card, status) {
    try {
      const current = read()
      if (current.key !== snapshot.key || current.raw !== snapshot.raw) throw Error('Stale relay')
      const records = [{ ...card, status }, ...current.cards.filter(c => !same(c, card))].slice(0, 12)
      const raw = JSON.stringify(records.map(c => [encode(c), c.status]))
      localStorage.setItem(current.key, raw)
      snapshot = { key: current.key, raw, cards: records }
      active = records[0]
    } catch {
      usage.record('relay_save_failed')
      problem('저장하지 못했어요. 다른 창이나 계정에서 기록을 변경했는지 확인한 뒤 다시 열어 주세요.')
      return false
    }
    schedule()
    return true
  }

  function open() {
    if (!load()) return
    const recent = snapshot.cards.map((card, i) => ({ card, i }))
      .sort((a, b) => Number(ready(b.card)) - Number(ready(a.card)))
      .map(({ card, i }) => `
      <button class="relay-option" data-do="relayResume" data-n="${i}" data-task="${ready(card) ? 'friends' : 'none'}">
        <b>${label(card)} · ${next(card)}</b>
        <small data-private>${hole(card.seed, '').total}m · ${done(card) ? '결과 보기' :
          card.status === 2 ? '공유·복사 완료 · 답장 링크로 갱신' : card.status === 1 ? '공 넘기기 또는 계속' : '내 차례'}</small>
      </button>`)
    panel('친구와 이어치기', `
      <div class="relay-hero"><small>FOURSOMES &nbsp; / &nbsp; PAR 4</small>
        <strong>한 공으로, 한 팀으로</strong>
        <span>티샷 뒤 링크를 보내세요. 친구가 공을 올리고 답장을 보내면 내가 퍼트해요.</span>
      </div>
      ${recent[0] || ''}
      <button class="primary" data-do="relayNew" data-n="0">함께 한 홀 시작하기 ${icon('arrow', 20)}</button>
      <button class="secondary" data-do="relayPaste">받은 링크 붙여넣기</button>
      <button class="relay-option" data-do="relayNew" data-n="1"><b>2 대 2 포섬</b>
        <small>A팀이 마치면 B팀이 같은 바람에서 도전해요. 두 명씩 번갈아 치고, 동타면 니어핀 승부예요.</small></button>
      <div class="relay-loan">
        <b>친구에게 내 골퍼 빌려주기</b>
        <p>링크를 받은 누구나 내 골퍼의 <em>${names[specialty(state.stats)]}</em> 특기만 적용한 대여 선수로 한 홀을 칠 수 있어요. 이름과 능력치는 빠지고 내 선수는 그대로예요.</p>
        <button class="secondary full" data-do="relayNew" data-n="2">특기 공유에 동의하고 링크 만들기</button>
      </div>
      ${recent.length > 1 ? `<b>지난 카드</b>${recent.slice(1).join('')}` : ''}
      <small>이 기기에 최근 12개 카드가 남아요. 링크에는 코스와 특기, 공략이 담겨요. 자동 동기화 없이 즐기는 친선 경기예요.</small>
      <button class="relay-exit" data-do="friends" data-task="none">친구 대결로</button>`)
    if (!document.hidden) usage.record('relay_lobby_viewed')
  }
  function create(mode) {
    if (![0, 1, 2].includes(mode)) return
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1
    const loan = mode === 2
    const card = { seed, mode: loan ? 2 + specialty(state.stats) : mode, picks: '' }
    if (snapshot.cards.some(c => same(c, card)) || !save(card, Number(loan))) return
    if (loan) usage.record('relay_loan_created')
    else usage.record('relay_started')
    resume(0)
  }

  function team(card, offset) {
    return hole(card.seed, card.picks.slice(offset, offset + 3), offset === 3)
  }
  function verdict(a, b) {
    const difference = a.score - b.score
    // Missing the green cannot win a nearest-the-pin tie against a green hit.
    const near = (a.sand !== b.sand ? Number(a.sand) - Number(b.sand) :
      Number(a.metres.toFixed(1)) - Number(b.metres.toFixed(1)))
    if (!difference && !near) return '두 팀 동점'
    const winner = (difference || near) < 0 ? 'A팀' : 'B팀'
    return winner + (difference ? ' 승리' : a.sand && b.sand ? ' 벙커 세이브 승' : ' 니어핀 승')
  }
  function recap(card) {
    const second = card.mode === 1 && card.picks.length >= 3
    const a = team(card, 0)
    const b = second && team(card, 3)
    const row = (h, side) => `
      ${side ? `<b>${side}팀${h.score ? ' · ' + score(h.score) : ''}</b>` : ''}
      ${h.shots.map((text, i) => `<div class="relay-row"><span>${steps[i]}</span><b>${text}</b></div>`).join('')}`
    const wind = a.wind === 0 ? '무풍' : `${a.wind > 0 ? '뒷' : '맞'}바람 ${Math.abs(a.wind)}m/s`
    return `<div class="relay-hero">
      <small>PAR 4 &nbsp; / &nbsp; ${a.total}m &nbsp; / &nbsp; ${wind}</small>
      <strong data-private>${done(card) ? (second ? verdict(a, b) : score(a.score)) : next(card)}</strong>
      <div class="relay-line" aria-hidden="true">${[0, 1, 2].map(i => `<i class="${i < (b || a).shots.length ? 'played' : ''}"></i>`).join('')}</div>
    </div>
    ${a.shots.length ? `<div class="relay-summary" data-private>${row(a, card.mode === 1 ? 'A' : '')}${b && b.shots.length ? row(b, 'B') : ''}</div>` : ''}`
  }
  function choose() {
    if (done(active)) return review()
    const i = active.picks.length % 3
    const h = team(active, active.picks.length - i)
    const skill = active.mode >= 2 ? active.mode - 2 : specialty(state.stats)
    const hint = [
      '우드로 페어웨이를 지킬까요? 멀리 보내면 다음 샷이 짧아져요.',
      '그린 중앙에 올리면 긴 퍼트를 남겨도 벙커를 피하기 쉬워요.',
      '강하게 치면 한 번에 넣을 기회도, 세 번 칠 위험도 커져요.',
    ][i]
    const option = pick => {
      const [title, detail] = (() => {
        if (!i) {
          const { carry, risk } = h.drive(pick, skill)
          return [pick ? '드라이버로 넘기기' : '우드로 지키기', `예상 ${carry}m · 러프 ${risk}%`]
        }
        if (i === 1) {
          const { distance, risk } = h.approach(pick, skill)
          return [pick ? '핀 바로 공략' : '그린 중앙', `목표 ${distance.toFixed(1)}m 이내 · 벙커 ${risk}%`]
        }
        const { make, miss } = h.putt(pick, skill)
        return [pick ? '홀 뒤를 보고 강하게' : '살짝 붙이기', `1퍼트 ${make}% · 3퍼트 ${miss}%`]
      })()
      return `<button class="relay-option" data-do="relayPlay" data-task="${ready(active) ? 'friends' : 'none'}" data-n="${pick}" data-day="${active.picks.length}">
        <b>${title}</b><small>${detail}</small></button>`
    }
    panel(label(active), `${recap(active)}
      <p>${hint}</p>
      ${active.mode === 1 && i === 0 ? '<small>동타면 그린 적중이 우선이고, 다음은 첫 퍼트가 짧은 팀이 이겨요.</small>' : ''}
      <small data-private>${active.mode >= 2 ? '대여 골퍼' : '내 골퍼'} · ${names[skill]} 특기 적용</small>
      ${option(0)}${option(1)}
      <small>${i === 1 ? '벙커에 빠지면 한 타를 더 써서 자동으로 탈출해요.' : i === 2 ? '홀에 들어갈 때까지 남은 퍼트는 자동 진행돼요.' : '티샷 후 링크를 보내거나 혼자서 끝까지 칠 수 있어요.'}</small>${exit}`)
  }
  function shot(pick, step) {
    if (step !== active.picks.length) return
    const card = play(active, pick, specialty(state.stats))
    if (!card || !save(card, 1)) return
    usage.record('relay_shot_saved')
    if (done(card)) usage.record('relay_completed')
    review()
    // The handoff card is instant. Play just the stroke that was saved here.
    if (step % 3 === 2) {
      const result = team(card, step - 2)
      playCue(result.score === 3 + Number(result.sand) ? 'cup' : 'putt')
    } else swingSound(0, step % 3 ? 'iron' : 'driver')
  }
  function review() {
    const offer = active.mode >= 2 && !active.picks.length
    const last = done(active)
    const title = offer ? '대여 링크 준비 완료' : last ? '결과 공유하기' :
      active.mode === 1 && active.picks.length === 3 ? 'B팀에게 넘기기' : '다음 샷 넘기기'
    const caption = offer ? '친구가 이 특기로 한 홀을 플레이해요.' :
      last ? '함께 친 친구에게 최종 카드를 보내세요.' : `이 링크로 친구가 ${next(active)}부터 이어 칠 수 있어요. 새 링크로 답장을 받아야 결과가 보여요.`
    const task = ready(active) ? 'friends' : 'none'
    panel(label(active), `${recap(active)}
      <b>${title}</b><p>${caption}</p>
      ${navigator.share ? `<button class="primary" data-do="relayShare" data-task="${task}">링크 공유하기</button>` : ''}
      <button class="${navigator.share ? 'secondary' : 'primary'}" data-do="relayCopy" data-task="${navigator.share ? 'none' : task}">링크 복사하기</button>
      <div class="amp-private"><input id="relay-url" aria-label="이어치기 링크" readonly hidden value="${base()}${encode(active)}">
        <span id="relay-note" role="status"></span></div>
      <small>링크에는 특기와 공략이 담겨요. 이름이나 능력치는 포함하지 않아요.</small>
      ${last ? '' : `<button class="secondary" data-do="relayNext">직접 ${next(active)} 치기</button>`}${exit}`)
  }
  function resume(index) {
    active = snapshot.cards[index]
    if (active) active.status || done(active) ? review() : choose()
  }
  async function send(copy) {
    const field = $('relay-url')
    const outcome = shareOutcome()
    try {
      if (copy) await navigator.clipboard.writeText(field.value)
      else await navigator.share({ title: '골퍼 메이커 · 친구와 이어치기', url: field.value })
      outcome('success')
    } catch (error) {
      outcome(error.name)
      if (field.isConnected && error.name !== 'AbortError') {
        field.hidden = false
        field.select()
        $('relay-note').textContent = '링크를 길게 눌러 직접 복사해 주세요.'
      }
      return
    }
    if (field.isConnected && popup.open && (done(active) || active.status === 2 || save(active, 2))) {
      const primary = $('relay').querySelector('.primary')
      primary.dataset.task = 'none'
      DailyActions.mark(primary, false)
      $('relay-note').textContent = copy ? '링크를 복사했어요. 친구에게 붙여넣으세요.' : '공유 화면에서 돌아왔어요.'
    }
  }
  function paste() {
    panel('이어치기 링크 입력', `
      <label for="relay-input">친구가 보낸 이어치기 링크</label>
      <textarea rows="3" class="amp-private" id="relay-input" maxlength="256" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
      <button class="primary" data-do="relayRead">카드 확인하기</button>${exit}`)
  }
  function fromLink(link) {
    const value = link.trim()
    const url = [published + 'index.html', base(), published].find(start => value.startsWith(start))
    const hash = url ? value.slice(url.length) : value
    if (!hash.startsWith('#relay=')) return false
    preview(hash)
    return true
  }
  function readLink() {
    if (!fromLink($('relay-input').value)) preview('')
  }
  function preview(hash) {
    const card = decode(hash)
    if (!card) {
      usage.record('relay_link_rejected')
      return panel('이어치기 링크', `<p role="alert">링크가 올바르지 않아요. 친구에게 전체 링크를 다시 받아 주세요.</p>
        <button class="primary" data-do="relayPaste">다시 입력</button>${exit}`)
    }
    // A signed-in golfer may arrive before Firebase restores the session.
    // Never write to the guest shelf or silently drop a valid incoming card.
    let restoring
    try { restoring = localStorage.getItem('gm-session') && !MemberView.profile() } catch {}
    if (restoring) {
      panel('친구와 이어치기', '<p id="relay-loading" role="status">로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.</p>')
      const loading = $('relay-loading')
      function retry(count) {
        if (!popup.open || !loading.isConnected) return
        if (MemberView.profile()) return preview(hash)
        if (count < 60) return setTimeout(() => retry(count + 1), 250)
        paste()
        $('relay-input').value = base() + hash
        $('relay-input').before('로그인 상태를 확인할 수 없어요. 연결 후 다시 확인해 주세요.')
      }
      retry(0)
      return
    }
    // A restoration retry enters preview again. Count only the resolved link.
    inviteOpened()
    if (!load()) return
    const index = snapshot.cards.findIndex(c => same(c, card))
    const change = compare(snapshot.cards[index], card)
    if (change === 'conflict') return problem('같은 홀에서 서로 다른 샷을 쳤어요. 이 기기에 먼저 저장된 기록을 유지해요.')
    if (change === 'local') return panel('저장한 카드가 있어요', `
      <p>이 링크와 같거나 더 진행한 카드예요.</p>
      <button class="primary" data-do="relayResume" data-n="${index}">내 카드 열기</button>${exit}`)
    active = card
    panel(label(card), `${recap(card)}
      <p>${done(card) ? '친구가 보낸 최종 결과예요.' :
        card.mode >= 2 ? `친구가 빌려준 ${names[card.mode - 2]} 특기로 한 홀에 도전해요.` :
          '친구가 공을 넘겼어요. 다음 샷을 친 후 새 링크를 돌려주세요.'}</p>
      <button class="primary" data-do="relayAccept">${done(card) ? '결과 저장' : '카드 저장하고 이어치기'}</button>
      <button class="secondary" data-do="relayDecline">받지 않기</button>`)
  }
  function accept() {
    if (!save(active, 0)) return
    usage.record('relay_link_accepted')
    resume(0)
  }
  function decline() {
    usage.record('relay_link_declined')
    open()
  }
  function receive() {
    if (creating || popup.open || state.phase !== 'plan' || !location.hash.startsWith('#relay=')) return
    const hash = location.hash
    history.replaceState(history.state, '', location.pathname + location.search)
    preview(hash)
  }
  return {
    open, pending, receive, fromLink, encode, decode, compare, play, hole, verdict,
    actions: {
      relay: open, relayNew: create, relayPlay: shot, relayNext: choose, relayResume: resume,
      relayShare: () => send(false), relayCopy: () => send(true), relayRead: readLink,
      relayPaste: paste, relayAccept: accept, relayDecline: decline,
    },
  }
})()

if (typeof module !== 'undefined') module.exports = Relay
