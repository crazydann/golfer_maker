'use strict'
;(() => {
  let host
  try {
    if (parent !== window) host = parent.ClubJobs?.connect(window)
  } catch {
    /* The game only runs inside this season's dialog. */
  }
  if (!host) {
    document.body.innerHTML = '<a class="gold" href="../../" target="_top">골퍼 메이커에서 열기</a>'
    return
  }
  if (
    !['picker', 'wedge', 'cafe', 'driveJob', 'puttJob', 'holeJob'].every(
      (key) => typeof window[key] === 'function',
    )
  )
    return
  document.documentElement.classList.toggle('large', host.large)
  document.documentElement.style.setProperty('--player', 'url("' + host.player + '")')
  const $ = (s) => document.querySelector(s)
  const mark = {
    flag: '<path d="M5 20V3m0 1c5-4 8 4 15 0v9c-7 4-10-4-15 0M2 21h10"/><circle cx="18" cy="19" r="2"/>',
    coin: '<circle cx="12" cy="12" r="10" fill="#f3ce80" stroke="#ffe5a7"/><circle cx="12" cy="12" r="7.4" stroke="#ab792f" stroke-width=".8"/><path d="M15 9a4 4 0 1 0 0 6v-3h-2.7" stroke="#865f29" stroke-width="1.9"/>',
    muted: '<path d="M3 9h4l5-5v16l-5-5H3zM16 10l5 5m0-5-5 5"/>',
    sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    arrow: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
    work: '<path d="M3 10h18v10H3zM1 10l11-7 11 7M8 20v-6h8v6M1 21h22"/>',
    fit: '<path d="m5 7 2 14h10l2-14H5m4 4 1 7m5-7-1 7M9 7V2H5m9 5V1h5"/>',
    log: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M3 7h4m-4 5h4m-4 5h4M10 8h6m-6 4h4"/>',
    check: '<path d="m4 12 5 5 11-11"/>',
    repeat: '<path d="M3 12a9 9 0 1 1 2 6M3 6v6h6"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  }
  function icon(k, s = 22) {
    return `<svg width="${s}" height="${s}" class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${mark[k]}</svg>`
  }
  const jobs = ['볼 수거 카트', '웨지 클리닝', '그늘집 주문'],
    tips = ['공이 많은 세 곳을 이어요', '클럽에 묻은 흙을 닦아요', '주문표대로 한 상을 차려요']
  const { clubs, stats, unit, goods, traits, perks, effect } = ClubGear
  const clubNames = ['카본 드라이버', '포지드 아이언', '블레이드 퍼터'],
    materials = ['실버', '코퍼', '블랙 골드']
  const conditions = ['같은 스윙으로 쳤을 때', '130m에서 그린을 노릴 때', '5m 퍼트를 할 때']
  const prices = [10, 20, 30, 40, 60, 80, 110, 140, 180, 230]
  const catalogTabs = ['전체', '소품', '클럽', '의류', '필드', '보유']
  const skins = ['클래식', '오션', '로즈']
  mark.store = '<path d="M4 8h16l1 13H3L4 8zm4 1V6a4 4 0 1 1 8 0v3"/>'
  let group = 0,
    idx = 0,
    swatch = 0,
    listTop = 0
  function emptyKit() {
    return goods.map(() => ({ lv: 0, active: false, style: 0, colors: 1 }))
  }
  const bonus = () => ClubGear.bonus(st.gear)
  const driveControl = () => 1 - bonus()[1] * 0.006
  function product(i, style = st.gear[i].style) {
    return `<div aria-hidden="true" class="product look${style}" style="--c:${(i % 5) * 25}%;--r:${Math.floor(i / 5) * 25}%"></div>`
  }
  const otherHat = (j) => (j === 3 ? 15 : j === 15 ? 3 : -1)
  const priceFor = (g) => (g.lv >= 11 ? Infinity : prices[g.lv - 1])
  function catalog(keep = false) {
    frame('store', '프로숍', keep)
    const points = bonus(),
      count = st.gear.filter((g) => g.lv).length
    const list = goods
      .map((g, j) => j)
      .filter((j) =>
        group === 5 ? st.gear[j].lv : group === 0 || (group === 1 ? j < 10 : Math.floor(j / 5) === group),
      )
    view.innerHTML = `<div class="pages shop ${keep ? '' : 'enter'}">
 <div class="line"><h1>프로숍</h1><small class="muted">보유 ${count} / 25개</small></div>
 <p class="note">오늘의 골프 전용 용품 · 보유 코인은 홈과 공유해요.</p>
 <details class="effects panel">
 <summary data-analytics-id="effects"><span class="portrait"></span><span><b>내 골퍼 · ${st.gear.filter((p) => p.active).length}개 장착</b><small>${points.some(Boolean) ? '장착 효과와 능력치 확인' : '용품을 사면 바로 장착돼요'}</small></span>${icon('next', 18)}</summary>
 ${points.map((n, t) => `<div class="line"><span>${traits[t]} +${n}</span><small>${perks[t]} ${n ? effect(t, n) : ''}</small></div>`).join('')}
 <p class="note">기본 클럽 성능에 더해져요. 모자와 선바이저는 한 번에 하나만 착용해요.</p>
 </details>
 <div class="categories" aria-label="용품 분류">${catalogTabs.map((s, i) => `<button aria-pressed="${i === group}" data-do="category" data-i="${i}">${s}</button>`).join('')}</div>
 <div class="cards">${list
   .map((j) => {
     const [name, price, t] = goods[j],
       g = st.gear[j]
     return `<button class="goods panel" data-do="item" data-i="${j}">${product(j)}
  <span><b>${name}</b><small>${traits[t]} +${g.lv ? g.lv + 1 : 2}</small><em>${g.lv ? (g.active ? '장착 중' : '보유') + ' · +' + (g.lv - 1) : icon('coin', 16) + ' ' + amount(price)}</em></span></button>`
   })
   .join(
     '',
   )}</div>${list.length ? '' : '<p class="empty">아직 구매한 용품이 없어요. 전체 탭에서 첫 장비를 골라보세요.</p>'}
 <p class="foot">성능은 10회까지 강화 · 디자인 3종</p>
 </div>`
  }
  function trackBar(lv) {
    return `<div class="track" aria-label="10번 중 ${lv - 1}번 강화">${prices.map((c, j) => `<i class="${j < lv - 1 ? 'filled' : ''}"></i>`).join('')}</div>`
  }
  function priceList(lv) {
    return `<details class="rates"><summary data-analytics-id="rates">전체 강화 비용 · 최대 10회</summary><div>${prices.map((price, j) => `<span class="${lv > j + 1 ? 'past' : lv === j + 1 ? 'now' : ''}">+${j + 1}<b>${amount(price)}</b></span>`).join('')}</div><p>10회 합계 900 G · 실패 없이 강화돼요.</p></details>`
  }
  function showItem(stay = false) {
    const g = st.gear[idx],
      [name, base, t, why] = goods[idx],
      price = g.lv ? priceFor(g) : base
    const alt = otherHat(idx),
      swap = alt >= 0 && st.gear[alt].active
    const pts = g.lv ? g.lv + 1 : 0,
      max = g.lv === 11
    const owned = Boolean(g.colors & (1 << swatch))
    const designPrice = swatch * 10
    frame('item', name, stay)
    view.innerHTML = `<div class="pages item ${stay ? '' : 'enter'}">
 <div class="itemHero panel">
 ${product(idx, swatch)}
 <div><div class="eyebrow">PRO SHOP</div><h1>${name}</h1>
 <p>${g.lv ? (g.active ? '장착 중' : '보유 중') + ' · 강화 +' + (g.lv - 1) : '구매 시 바로 장착'}</p>
 <b>${skins[swatch]} 에디션</b></div></div>
 <div class="designs">${skins.map((s, k) => `<button aria-pressed="${k === swatch}" data-do="preview" data-i="${k}"><i></i>${s}</button>`).join('')}</div>
 ${!g.lv ? `<p class="note center">클래식 기본 제공 · 오션 10 G / 로즈 20 G</p>` : owned && swatch === g.style ? `<p class="note center">${skins[g.style]} 적용 중 · 디자인은 성능에 영향이 없어요</p>` : `<button class="quiet skin-cta" data-do="skin" ${owned || st.g >= designPrice ? '' : 'disabled'}>${owned ? '무료로 적용' : st.g >= designPrice ? amount(designPrice) + '로 디자인 구매' : '디자인 구매까지 ' + amount(designPrice - st.g)}</button>`}
 <div class="power panel">
 <div class="line"><h2>${traits[t]} ${g.lv ? '+' + pts : '+2'}</h2><b>${!g.lv ? '기본' : max ? '최고 단계' : '+ ' + (g.lv - 1) + ' / 10회'}</b></div>
 ${trackBar(g.lv || 1)}
 <p>${why}</p>
 <div class="effect-title">${perks[t]}</div>
 <div class="line"><b>${effect(t, pts || 2)} ${g.lv && !max ? `${icon('arrow', 19)} ${effect(t, pts + 1)}` : ''}</b><strong>${max ? '완료' : amount(price)}</strong></div>
 </div>
 ${swap && !g.active ? `<p class="note center">장착하면 ${goods[alt][0]}은 보관돼요.</p>` : ''}
 ${max ? '' : st.g >= price ? `<button class="gold" data-do="purchase">${amount(price)}로 ${g.lv ? '성능 강화 +' + g.lv : '구매하고 장착'}</button>` : `<button class="gold" data-do="${source()}">${amount(price - st.g)} 부족 · ${available() ? '코인 모으기' : '오늘 보상 완료'} ${icon('next', 18)}</button>`}
 <div class="actions"><button data-do="store" class="quiet">프로숍 목록</button>${g.lv ? `<button class="quiet" data-do="equip">${g.active ? '장착 해제' : '다시 장착'}</button>` : ''}</div>
 ${priceList(g.lv || 1)}
 </div>`
  }
  function wear() {
    const g = st.gear[idx],
      alt = otherHat(idx)
    if (!g.lv) return
    g.active = !g.active
    if (g.active && alt >= 0) st.gear[alt].active = false
  }
  function shopAction(action, n) {
    if (action === 'store') {
      const fromItem = current === 'item'
      catalog()
      if (fromItem) window.scrollTo(0, listTop)
      return
    }
    if (current === 'store' && action === 'category') {
      group = n
      catalog(true)
      window.scrollTo(0, 0)
      return
    }
    if (current === 'store' && action === 'item') {
      listTop = window.scrollY
      idx = n
      swatch = st.gear[idx].style
      showItem()
      return
    }
    if (current !== 'item') return
    const g = st.gear[idx],
      [name, base, t] = goods[idx]
    if (action === 'preview') {
      swatch = n
      showItem(true)
      return
    }
    if (action === 'equip') {
      wear()
      if (!save()) return
      record(g.active ? 'gear_equipped' : 'gear_unequipped')
      showItem(true)
      return
    }
    if (action !== 'purchase' && action !== 'skin') return
    const design = action === 'skin'
    if (design && !g.lv) return
    const price = design ? (g.colors & (1 << swatch) ? 0 : swatch * 10) : g.lv ? priceFor(g) : base
    if (!Number.isFinite(price) || st.g < price) return
    if (design && !price) {
      g.style = swatch
      if (!save()) return
      record('skin_applied')
      showItem(true)
      return
    }
    const step = design ? '디자인 구매' : g.lv ? '성능 강화' : '구매 및 장착'
    const token = epoch
    confirmAction(
      name + ' ' + step,
      `${design ? skins[swatch] + ' 디자인' : g.lv ? traits[t] + ' +' + (g.lv + 1) + ' → +' + (g.lv + 2) : traits[t] + ' +2 · 클래식'} · 결제 후 ${amount(st.g - price)} 남아요.`,
      amount(price) + ' 사용',
      () => {
        if (!refresh() || token !== epoch || price > st.g) return
        const logType = design ? 5 : g.lv ? 4 : 3
        st.g -= price
        if (design) {
          g.colors |= 1 << swatch
          g.style = swatch
        } else {
          g.lv++
          if (g.lv === 1) wear()
          swatch = g.style
        }
        st.ledger.unshift([logType, idx, price, design ? swatch : g.lv - 1])
        st.ledger.length = Math.min(12, st.ledger.length)
        if (!save()) return
        record(design ? 'skin_bought' : logType === 4 ? 'gear_upgraded' : 'gear_bought')
        sound('upgrade')
        showItem()
        toast(design ? skins[swatch] + ' 디자인 적용' : name + ' · ' + traits[t] + ' +' + (g.lv + 1))
      },
    )
  }

  mark.golf = mark.flag
  mark.advice = '<path d="M2 6h20v4a2 2 0 1 0 0 4v4H2v-4a2 2 0 1 0 0-4zM15 6v3m0 6v3M8 10v4m-2-2h4"/>'
  const tabs = ['work', 'golf', 'fit', 'store', 'log'],
    labels = ['아르바이트', '오늘의 골프', '피팅룸', '프로숍', '수첩']
  const view = $('#view'),
    bar = $('#bar'),
    nav = $('#nav'),
    dlg = $('#confirm')
  jobs.push('드라이버 훈련', '퍼팅 연습', '18번 홀 공략')
  tips.push('바람을 읽고 두 번의 티샷', '경사에 맞춰 버디 퍼트', '파 4 마지막 아이언 샷')
  const { pay, workLimit } = ClubGear
  const tipLimit = 2
  const equipment = [null, null, null, 0, 2, 1]
  const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10)
  const dayStart = () => ({ date: today(), earned: 0, done: [false, false, false], spent: 0 })
  const fresh = () => ({
    g: host.balance,
    total: 0,
    gear: emptyKit(),
    levels: [1, 1, 1],
    finish: [0, 0, 0],
    counts: jobs.map(() => 0),
    best: jobs.map(() => 0),
    selected: 0,
    last: 0,
    sound: host.sound,
    ledger: [],
    tickets: 1,
    day: dayStart(),
    unlocked: [0, 0],
  })
  const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
    Number.isSafeInteger(n) && n >= min && n <= max
  function loadGame() {
    if (!host.data) return fresh()
    try {
      const item = { ...host.data, g: host.balance, sound: host.sound }
      if (
        valid(item.g) &&
        valid(item.total) &&
        valid(item.selected, 0, 2) &&
        valid(item.last, 0, 5) &&
        /^\d{4}-\d{2}-\d{2}$/.test(item.day.date) &&
        valid(item.tickets) &&
        valid(item.day.spent, 0, tipLimit) &&
        valid(item.day.earned, 0, workLimit) &&
        item.day.earned % pay === 0 &&
        item.day.done.length === 3 &&
        item.day.done.every((x) => typeof x === 'boolean') &&
        item.unlocked.length === 2 &&
        item.unlocked.every((n) => valid(n)) &&
        Array.isArray(item.ledger) &&
        item.ledger.every(
          (a) =>
            Array.isArray(a) &&
            valid(a[0], 0, 5) &&
            valid(a[1], 0, a[0] > 2 ? 24 : a[0] === 1 ? 2 : 5) &&
            valid(a[2]) &&
            valid(a[3]) &&
            valid(a[4] || 0, 0, 2),
        ) &&
        item.gear.length === goods.length &&
        item.gear.every(
          (o) =>
            valid(o.lv, 0, 11) &&
            typeof o.active === 'boolean' &&
            valid(o.style, 0, 2) &&
            valid(o.colors, 1, 7) &&
            o.colors & (1 << o.style),
        ) &&
        clubs.every(
          (_, i) =>
            valid(item.levels[i], 1, 11) && valid(item.finish[i], 0, Math.min(2, item.levels[i] - 1)),
        ) &&
        jobs.every((_, i) => valid(item.counts[i]) && valid(item.best[i], 0, 100))
      )
        return item
    } catch {
      /* Preserve the existing save on validation failure. */
    }
    return null
  }
  let st = loadGame(),
    current = '',
    drillStep = 0,
    epoch = 0,
    dispose = null,
    timer,
    ac,
    activeAdvice = null
  if (!st) return
  let committed = structuredClone(st)
  function save() {
    if (JSON.stringify(committed) === JSON.stringify(st)) return true
    if (host.commit(st)) {
      committed = structuredClone(st)
      return true
    }
    st = structuredClone(committed)
    record('save_failed')
    home()
    toast('저장할 수 없어 변경을 취소했어요. 저장 공간을 확인해 주세요.')
    return false
  }
  function rollover() {
    if (st.day.date >= today()) return false
    st.day = dayStart()
    return true
  }
  function refresh(redrawTabs = true) {
    if (!host.current()) return false
    if (rollover()) {
      if (current === 'play') {
        if (activeAdvice) activeAdvice()
      } else if (redrawTabs && tabs.includes(current)) {
        redraw()
        return false
      }
    }
    return true
  }
  function redraw() {
    if (current === 'fit') fitting()
    else if (current === 'golf') golf()
    else if (current === 'log') notebook()
    else if (current === 'store' || current === 'item') catalog()
    else home()
  }
  const stamps = () => st.day.done.filter(Boolean).length
  const potential = (i) => (i < 3 ? st.day.earned < workLimit : !st.day.done[i - 3])
  const available = () => ClubGear.available(st.day)
  const source = () => (potential(0) ? 'work' : stamps() < 3 ? 'golf' : 'work')
  const repeatLabel = (i) => (potential(i) ? '한 판 더 · +10 G' : '한 판 더 · 자유 플레이')
  function settle(i, score) {
    rollover()
    let g = 0,
      earnedTips = 0
    if (potential(i)) {
      g = pay
      if (i < 3) st.day.earned += g
      else {
        st.day.done[i - 3] = true
        if (i === 3) earnedTips++
        if (stamps() === 3) earnedTips++
      }
    }
    const isBest = score > st.best[i]
    st.counts[i]++
    st.g += g
    st.total += g
    st.tickets += earnedTips
    if (isBest) st.best[i] = score
    st.ledger.unshift([0, i, g, score, earnedTips])
    st.ledger.length = Math.min(12, st.ledger.length)
    if (!save()) return null
    record('job_' + i + (g ? '_paid' : '_free'))
    if (earnedTips) record('caddie_earned')
    return { g, earnedTips, isBest }
  }
  function advisor(root, text, i, round, token) {
    const unlocked = () => st.unlocked[i - 4] === round
    const locked = () => st.day.spent >= tipLimit || !st.tickets
    function paint() {
      if (token !== epoch) return
      root.setAttribute('aria-live', 'polite')
      if (unlocked()) {
        root.innerHTML = `<div>${icon('advice', 21)}<span>${text}</span></div>`
        return
      }
      const caption =
        st.day.spent >= tipLimit
          ? '오늘 조언 2회 모두 사용'
          : !st.tickets
            ? '조언권 없음 · 오늘의 골프에서 획득'
            : `캐디 조언 보기 · 1장　<small>보유 ${st.tickets}장</small>`
      root.innerHTML = `<button data-analytics-id="advice" ${locked() ? 'disabled' : ''}>${icon('advice', 20)} ${caption}</button>`
      root.querySelector('button').onclick = () => {
        if (!refresh() || unlocked() || locked() || token !== epoch) return
        record('caddie_requested')
        confirmAction(
          '캐디 조언권 1장을 쓸까요?',
          `오늘 ${tipLimit - st.day.spent}회 더 사용할 수 있어요. 이 샷의 조언은 다시 봐도 차감되지 않아요.`,
          '1장 사용',
          () => {
            if (!refresh() || unlocked() || locked() || token !== epoch) return
            st.unlocked[i - 4] = round
            st.tickets--
            st.day.spent++
            st.ledger.unshift([2, i, 0, 0])
            st.ledger.length = Math.min(12, st.ledger.length)
            if (!save()) return
            record('caddie_used')
            sound('good')
            paint()
          },
        )
      }
    }
    activeAdvice = paint
    paint()
  }

  // Only reviewed button names cross the host's analytics adapter. The
  // transient slot distinguishes visible copies of a button after a redraw.
  function controlName(el) {
    if (el.dataset.do) return 'tap_' + el.dataset.do
    if (el.id === 'accept' || el.id === 'cancel') return 'tap_' + el.id
    if (el.hasAttribute('data-cf-add')) return 'cafe_add'
    if (el.hasAttribute('data-cf-remove')) return 'cafe_remove'
    if (el.hasAttribute('data-cf-submit')) return 'cafe_serve'
    if (el.hasAttribute('data-hj-club')) return 'hole_club'
    if (el.hasAttribute('data-hj-aim')) return 'hole_aim'
    if (el.hasAttribute('data-hj-hit')) return 'hole_shot'
    if (el.hasAttribute('data-delta')) return el.closest('.pj-line') ? 'putt_line' : 'putt_length'
    const id = el.dataset.analyticsId
    if (id === 'drive-go') return el.dataset.stage
    if (id === 'advice') return 'caddie_requested'
    if (id === 'effects' || id === 'rates') return 'tap_' + id
    if (id === 'picker-stop') {
      if (el.matches('[aria-pressed=true]')) return 'picker_remove'
      return el.closest('.pk-route') ? 'picker_swap' : 'picker_add'
    }
    return id?.replace('-', '_')
  }
  function observeControls() {
    if (!window.IntersectionObserver || !host.controlViewed) return
    let area, scope, scheduled, lastReady, step
    const pending = new Map(), seen = new Set(), stepSeen = new Set()
    const currentScope = () => dlg.open ? dlg : document
    // The list, fitting details and drill controls change within an area.
    // Keep the surrounding navigation and category tabs deduplicated.
    const currentStep = () => current === 'store' ? group : current === 'fit' ? st.selected
      : current === 'play' ? drillStep : null
    const regions = { store: '.cards', fit: '.case,.upgrade + button,.rates', play: '#game' }
    const observer = new IntersectionObserver(entries => {
      if (document.hidden || area !== current || scope !== currentScope() || step !== currentStep()) return
      for (const entry of entries) {
        const el = entry.target, item = pending.get(el)
        if (!item || !el.isConnected || !entry.isIntersecting || entry.intersectionRatio < .5 ||
            item.action !== controlName(el) || el.closest('[hidden],[inert],form,[data-private]')) continue
        const r = entry.intersectionRect
        if (!r.width || !r.height || el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) continue
        const x = r.x + r.width / 2, y = r.y + r.height / 2
        const hit = document.elementFromPoint(x, y)
        if (!hit || !(el.contains(hit) || (el.disabled && hit.contains(el)))) continue
        if (host.controlViewed(item.action, x, y)) {
          item.history.add(item.key)
          pending.delete(el)
          observer.unobserve(el)
        }
      }
    }, { threshold: [.5] })
    function sync() {
      scheduled = false
      observer.disconnect()
      pending.clear()
      lastReady = host.viewReady()
      if (!lastReady || document.hidden) {
        seen.clear()
        stepSeen.clear()
        return
      }
      if (area !== current || scope !== currentScope()) {
        seen.clear()
        stepSeen.clear()
      } else if (step !== currentStep()) stepSeen.clear()
      step = currentStep()
      area = current
      scope = currentScope()
      const slots = new Map()
      for (const el of scope.querySelectorAll('button,summary,input[type=range]')) {
        if (el.closest('[hidden],[inert],form,[data-private]')) continue
        const action = controlName(el)
        if (!action) continue
        const index = slots.get(action) || 0
        slots.set(action, index + 1)
        const key = action + '/' + index
        const history = regions[area] && el.closest(regions[area]) ? stepSeen : seen
        if (history.has(key)) continue
        pending.set(el, { action, key, history })
        observer.observe(el)
      }
    }
    function schedule() {
      if (!scheduled) scheduled = requestAnimationFrame(sync)
    }
    new MutationObserver(changes => {
      if (changes.some(c => c.type === 'attributes' ||
          [...c.addedNodes, ...c.removedNodes].some(node => node.nodeType === 1))) schedule()
    }).observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['open', 'hidden', 'aria-pressed', 'data-analytics-id', 'data-stage'] })
    for (const type of ['animationend', 'transitionend', 'scrollend', 'visibilitychange', 'resize'])
      window.addEventListener(type, schedule, true)
    schedule()
    return () => { if (lastReady !== host.viewReady()) schedule() }
  }
  function record(action) {
    host.record(action)
  }
  const rate = (l) => prices[l - 1] ?? Infinity
  const cost = () => rate(st.levels[st.selected])
  const need = () => (level() >= 11 ? 0 : Math.max(0, cost() - st.g))
  const turns = () => Math.ceil(need() / pay)
  const level = () => st.levels[st.selected]
  const amount = (n) => n.toLocaleString('ko-KR') + ' G'
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  function sound(k) {
    if (!st.sound) return
    try {
      const AudioC = window.AudioContext || window.webkitAudioContext
      if (!AudioC) return
      if (!ac) ac = new AudioC()
      if (ac.state === 'suspended') ac.resume().catch(() => {})
      let now = ac.currentTime
      if (k === 'wash') {
        let a = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.14), ac.sampleRate),
          d = a.getChannelData(0)
        for (let i = 0; i < d.length; i++)
          d[i] = (Math.random() - 0.5) * Math.sin((i / d.length) * Math.PI) * 0.14
        let o = ac.createBufferSource(),
          f = ac.createBiquadFilter()
        o.buffer = a
        f.type = 'bandpass'
        f.frequency.value = 2050
        o.connect(f).connect(ac.destination)
        o.start()
        return
      }
      const seq = {
        tap: [392],
        tick: [660],
        clink: [880, 1320],
        good: [494, 659],
        coin: [988, 1319, 1976],
        oops: [294, 247],
        upgrade: [392, 494, 587, 784, 1175],
      }[k] || [440]
      seq.forEach((hz, i) => {
        const time = now + i * (k === 'upgrade' ? 0.085 : 0.05),
          dur = seq.length === 1 ? 0.1 : 0.32
        const o = ac.createOscillator(),
          g = ac.createGain()
        o.frequency.value = hz
        o.type = 'sine'
        g.gain.setValueAtTime(0.00001, time)
        g.gain.exponentialRampToValueAtTime((0.062 * host.volume) / (1 + i * 0.22), time + 0.007)
        g.gain.exponentialRampToValueAtTime(0.00001, time + dur)
        o.connect(g).connect(ac.destination)
        o.start(time)
        o.stop(time + dur + 0.02)
      })
    } catch (e) {}
  }
  function toast(t) {
    const el = $('#toast')
    el.textContent = t
    el.classList.add('show')
    clearTimeout(timer)
    timer = setTimeout(() => el.classList.remove('show'), 2400)
  }
  function confirmAction(title, body, yes, fn) {
    $('#dialog-title').textContent = title
    $('#dialog-text').textContent = body
    $('#accept').textContent = yes
    $('#accept').onclick = () => {
      record('tap_accept')
      dlg.close()
      fn()
    }
    $('#cancel').onclick = () => {
      record('tap_cancel')
      dlg.close()
    }
    dlg.setAttribute('aria-labelledby', 'dialog-title')
    dlg.setAttribute('aria-describedby', 'dialog-text')
    dlg.showModal()
  }
  function picture(i, f = st.finish[i]) {
    return `<span aria-hidden="true" class="club-art"><i style="--x:${i * 50}%;--y:${f * 50}%"></i></span>`
  }
  function photo(i) {
    return `<span aria-hidden="true" class="scene"><i style="--x:${i * 50}%;--ty:${[-61, -47, -65][i]}%"></i></span>`
  }
  function frame(id, title = '', stay = false) {
    rollover()
    activeAdvice = null
    ++epoch
    if (dispose) dispose()
    dispose = null
    const previous = current
    current = id
    let tab = tabs.indexOf(id)
    const top =
      tab >= 0
        ? `<button data-do="exit" aria-label="홈으로 돌아가기">${icon('left')}</button><b>클럽하우스</b>`
        : `<button data-do="back" aria-label="뒤로">${icon('left')}</button><b>${title}</b>`
    bar.innerHTML = `${top}<span id="balance" aria-label="보유 코인 ${st.g}G">${icon('coin', 20)}${amount(st.g)}</span><button data-do="sound" aria-label="효과음" aria-pressed="${st.sound}">${icon(st.sound ? 'sound' : 'muted', 21)}</button>`
    nav.hidden = tab < 0
    nav.innerHTML =
      tab < 0
        ? ''
        : tabs
            .map(
              (name, i) =>
                `<button data-do="${name}" ${tab === i ? 'aria-current="page"' : ''}>${icon(name)}${labels[i]}${i === 2 && tab !== 2 && st.levels.some((l) => st.g >= rate(l)) ? '<i aria-label="강화 가능"></i>' : i === 1 && tab !== 1 && stamps() < 3 ? '<i aria-label="활동 보상 남음"></i>' : ''}</button>`,
            )
            .join('')
    view.innerHTML = ''
    if (!stay) {
      clearTimeout(timer)
      $('#toast').classList.remove('show')
      window.scrollTo(0, 0)
      view.focus({ preventScroll: true })
    }
    view.setAttribute('aria-label', title || labels[tab])
    if (previous !== id)
      queueMicrotask(() => {
        if (current === id && view.firstElementChild && !document.hidden && !window.frameElement?.hidden)
          record(id + '_view')
      })
  }
  function goal() {
    const i = st.selected
    return `<button class="goal panel" data-do="fit">${picture(i)}<span class="eyebrow">MY BAG</span><span class="name">${clubs[i]} <small>Lv.${level()}</small></span>
 <span class="next">${level() === 11 ? '<b>+10</b> 최고 단계' : need() ? `Lv.${level() + 1}까지 <b>${amount(need())}</b>` : `<b>Lv.${level() + 1}</b> 업그레이드 가능`}</span>
 <span class="gauge"><i style="width:${level() === 11 ? 100 : Math.min(100, (st.g / cost()) * 100)}%"></i></span>
 <span class="link">피팅룸 ${icon('next', 16)}</span></button>`
  }
  function workCard(i) {
    const club = equipment[i],
      paid = potential(i)
    return `<button class="work ${i >= 3 ? 'coursework' : ''}" data-do="start" data-i="${i}">
 ${i < 3 ? photo(i) : picture(club)}
 <span class="price ${paid ? '' : 'free'}">${paid ? icon('coin', 17) + ' +10 G' + (i === 3 ? ' · 조언권 1장' : '') : icon('check', 16) + ' 자유 플레이'}</span>
 <strong>${jobs[i]}</strong><small>${tips[i]}</small><span class="arrow">${icon('arrow', 17)}</span></button>`
  }
  function home() {
    frame('work')
    view.innerHTML = `<div class="pages enter front">${goal()}
 <div class="heading line"><h1>아르바이트</h1><p>오늘 합산 <b>${st.day.earned} / 30 G</b></p></div>
 <div class="work-list">${[0, 1, 2].map(workCard).join('')}</div>
 <p class="foot">${potential(0) ? '세 일터 합쳐 하루 3판 지급 · 이후 자유 플레이' : '오늘 급여 완료 · 지금부터 기록에 도전해요'}</p>
 <button class="bridge" data-do="golf">${icon('advice', 21)} ${stamps() < 3 ? `오늘의 골프 · ${amount(30 - stamps() * 10)}와 조언권 받기` : '오늘의 골프 · 자유 연습하기'} ${icon('next', 16)}</button>
 </div>`
  }
  function golf() {
    frame('golf')
    view.innerHTML = `<div class="pages enter front">
 <div class="line"><h1>오늘의 골프</h1><p class="note">오늘 <b>${stamps() * 10} / 30 G</b></p></div>
 <div class="coach-card panel">
 <div class="line"><h2>${icon('advice', 24)} 조언권 ${st.tickets}장</h2><span>오늘 ${tipLimit - st.day.spent}회 남음</span></div>
 <p>퍼팅과 18번 홀에서 1장씩 써요.<br>하루 두 번까지, 남은 조언권은 이월돼요.</p>
 <div class="line stamps"><b>${stamps() === 3 ? '세 활동 완료 · 1장 받음' : '세 활동 모두 마치면 조언권 1장 더'}</b><span>${stamps()} / 3</span></div>
 </div>
 <div class="work-list">${[3, 4, 5].map(workCard).join('')}</div>
 <p class="foot">활동별 하루 첫 완료에 지급 · 한국 자정 갱신</p>
 <small class="foot block">프로숍과 피팅룸의 장비 효과는 오늘의 골프에 적용돼요.</small>
 </div>`
  }
  function start(i) {
    st.last = i
    drillStep = 0
    frame('play', jobs[i])
    const token = epoch,
      round = st.counts[i] + 1,
      club = equipment[i]
    view.innerHTML = '<div id="game"></div>'
    dispose = [picker, wedge, cafe, driveJob, puttJob, holeJob][i]($('#game'), {
      round,
      best: st.best[i],
      sound,
      record,
      nextStep() { if (token === epoch) drillStep++ },
      reduced: reduced(),
      control: driveControl(),
      rescue: bonus()[5],
      level: st.levels[club],
      stat: club === null ? 0 : value(club, st.levels[club]),
      advisor: (root, txt) => advisor(root, txt, i, round, token),
      finish: ({ score, title, detail }) => {
        if (token !== epoch || current !== 'play' || !refresh()) return
        if (dlg.open) dlg.close()
        const payout = settle(i, score)
        if (!payout) return
        sound(payout.g ? 'coin' : 'good')
        receipt(i, score, title, detail, payout)
      },
    })
    record('job_' + i + '_start')
  }
  function receipt(i, score, title, detail, { isBest, g, earnedTips }) {
    frame('result', g ? '활동 정산' : '자유 플레이')
    const reason = i < 3 ? '아르바이트 30 G를 모두 받았어요' : '오늘 이 활동의 코인을 이미 받았어요'
    const forward = i >= 3 ? 'golf' : 'work'
    const goFit = level() < 11 && need() === 0
    const retry = `<button class="${goFit ? 'quiet' : 'gold'}" data-do="again">${icon('repeat', 18)} ${repeatLabel(i)}</button>`
    view.innerHTML = `<div class="pages enter">
 <div class="receipt panel">
 <div class="banner">${i < 3 ? photo(i) : picture(equipment[i])}</div>
 <div class="summary"><div class="eyebrow">${i < 3 ? 'SHIFT' : 'GOLF'} ${String(st.counts[i]).padStart(2, '0')}　/　${jobs[i]}</div>
 <h1>${title}</h1><p class="muted">${detail}</p>
 ${g ? `<div class="pay">${icon('coin', 35)} +10 G ${earnedTips ? `<span>${icon('advice', 19)} +${earnedTips}장</span>` : ''}</div>` : `<p class="free-note">${reason}<br>코인 없이 계속 플레이할 수 있어요.</p>`}
 <div class="line"><span>${isBest ? '최고 기록 갱신' : '이번 점수'}</span><b>${score}점</b></div>
 <div class="line"><span>보유 코인</span><b>${amount(st.g)}</b></div></div></div>
 <div class="nextstep">${goFit ? `<b>${clubs[st.selected]} Lv.${level() + 1}</b>으로 올릴 수 있어요` : i < 3 ? `오늘 아르바이트 <b>${st.day.earned} / 30 G</b>` : `캐디 조언권 <b>${st.tickets}장</b> · 오늘 ${tipLimit - st.day.spent}회 남음`}</div>
 ${goFit ? `<button class="gold" data-do="fit">피팅룸에서 업그레이드 ${icon('arrow', 20)}</button>` : ''}
 ${retry}
 ${!goFit ? `<button class="quiet" data-do="fit">피팅룸 · ${level() === 11 ? '다른 클럽 보기' : amount(need()) + ' 남음'}</button>` : ''}
 <div class="line"><button class="textlink" data-do="${forward}">${i < 3 ? '다른 일 찾기' : '다른 활동 보기'}</button><button class="textlink" data-do="${i < 3 ? 'golf' : 'work'}">${i < 3 ? '오늘의 골프' : '아르바이트'} ${icon('next', 15)}</button></div></div>`
  }

  const value = (i, level) => ClubGear.value(i, level, bonus())
  function figures(i, l) {
    const a = value(i, l),
      b = value(i, l + 1)
    let p = 1
    while (a.toFixed(p) === b.toFixed(p) && p < 7) p++
    return [a, b].map((n) => Number(n.toFixed(p)).toString() + unit[i])
  }
  function comparison(i, l) {
    const [a, b] = figures(i, l)
    return `<div class="compare"><div><small>Lv.${l}</small><b>${a}</b></div>${icon('arrow', 25)}<div><small>Lv.${l + 1}</small><b>${b}</b></div></div>`
  }
  function fitting(stay = false) {
    frame('fit', '피팅룸', stay)
    const i = st.selected,
      l = level(),
      f = st.finish[i],
      can = st.g >= cost()
    view.innerHTML = `<div class="pages ${stay ? '' : 'enter'}">
 <div class="line"><h1>피팅룸</h1><small class="muted">오늘의 골프 전용 · ${l - 1} / 10회</small></div>
 <div class="switch">${clubs.map((s, j) => `<button data-do="select" data-i="${j}" aria-pressed="${i === j}">${s}<small>Lv.${st.levels[j]}${st.g >= rate(st.levels[j]) ? '<i aria-label="업그레이드 가능"></i>' : ''}</small></button>`).join('')}</div>
 <div class="case panel">
 ${picture(i)}
 <div class="case-copy"><div class="eyebrow">NO. 0${i + 1}　/　LV. ${l}</div><h2>${clubNames[i]}</h2>
 <p>${materials[f]} 에디션</p>
 <div class="swatches">${materials.map((s, j) => `<button class="finish" aria-label="${s} · Lv.${j + 1}" data-do="finish" data-i="${j}" aria-pressed="${j === f}"><i>${j >= l ? icon('lock', 15) : j === f ? icon('check', 17) : ''}</i></button>`).join('')}</div>
 </div></div>
 <div class="hint">${l < 3 ? `Lv.${l + 1} 달성 시 <b>${materials[l]} 에디션</b>도 열려요` : '세 가지 마감을 자유롭게 바꿀 수 있어요'}</div>
 <div class="upgrade panel">
 <div class="line"><b>${stats[i]}</b><small>${i === 0 ? '멀수록 좋아요' : '작을수록 좋아요'}</small></div>
 ${trackBar(l)}
 ${
   l === 11
     ? `<div class="line cost"><b>${Number(value(i, l).toFixed(2))}${unit[i]}</b><span>+10 최고 단계</span></div></div>
 <button class="gold" data-do="store">프로숍에서 용품 보기 ${icon('arrow', 20)}</button>`
     : `
 ${comparison(i, l)}
 <div class="line cost"><span>업그레이드 비용</span><b>${icon('coin', 18)} ${amount(cost())}</b></div>
 <p class="note">${can ? `구매 후 잔액 ${amount(st.g - cost())} · 즉시 장착` : `${amount(need())} 부족해요 · ${available() >= need() ? '오늘 ' + turns() + '번 더 모으면 돼요' : '최소 ' + Math.ceil((need() - available()) / 60) + '일 후 가능'}`}</p>
 </div>
 <button class="gold" data-do="${can ? 'buy' : source()}">${can ? `${amount(cost())}로 업그레이드` : available() ? (source() === 'work' ? '아르바이트로 코인 모으기' : '오늘의 골프로 코인 모으기') : '자유 플레이로 돌아가기'} ${icon('arrow', 19)}</button>
 `
 }
 ${priceList(l)}
 <button data-do="store" class="textlink" ${l === 11 ? 'hidden' : ''}>프로숍 · 용품 25종 보기 ${icon('next', 15)}</button>
 </div>`
  }
  function buy() {
    if (current !== 'fit' || level() === 11 || need()) return
    const i = st.selected,
      l = level(),
      paid = cost()
    st.g -= paid
    st.levels[i]++
    if (l <= 2) st.finish[i] = l
    st.ledger.unshift([1, i, paid, l + 1])
    st.ledger.length = Math.min(12, st.ledger.length)
    if (!save()) return
    record('club_' + i + '_upgrade')
    sound('upgrade')
    frame('up', '피팅 완료')
    view.innerHTML = `<div class="pages enter">
 <div class="case panel done">${picture(i)}<div class="case-copy">
 <div class="eyebrow">LEVEL UP</div><h1>${clubs[i]} Lv.${l + 1}</h1>
 <p>${materials[st.finish[i]]} 에디션</p>
 <span class="success">${icon('check', 17)} ${l < 3 ? '새 마감 장착' : '성능 업그레이드'}</span></div></div>
 <div class="panel trial"><div class="line"><h2>${stats[i]} 비교</h2><button data-do="trial">${icon('repeat', 17)} 다시 시타</button></div>
 <p class="note">${conditions[i]}의 예시예요</p>
 ${comparison(i, l)}<div id="test-chart"></div></div>
 <div class="nextstep">${l === 10 ? '<b>+10 달성</b> · 모든 강화 완료' : need() ? `다음 레벨까지 <b>${amount(need())}</b> · ${available() >= need() ? turns() + '회 보상' : '내일도 도전'}` : `<b>Lv.${l + 2}</b>으로 올릴 수 있어요`}</div>
 <button class="gold" data-do="${l === 10 ? 'store' : need() ? (potential(st.last) || !available() ? 'again' : source()) : 'fit'}">${l === 10 ? '프로숍에서 용품 보기' : need() ? (potential(st.last) ? jobs[st.last] + ' · +10 G' : !available() ? '자유 플레이 한 판 더' : source() === 'golf' ? '오늘의 골프에서 더 모으기' : '아르바이트로 더 모으기') : '다음 업그레이드'} ${icon('arrow', 20)}</button>
 <div class="actions"><button class="quiet" data-do="work">다른 일 찾기</button><button class="quiet" data-do="fit">피팅룸</button></div>
 </div>`
    trial()
  }
  function trial() {
    const i = st.selected,
      l = level(),
      first = value(i, l - 1),
      last = value(i, l)
    // The graphic zooms into the two landing zones. Figures above give the distances.
    let target =
      i === 1 ? '<path d="M275 58V15l24 8-24 8" fill="#ff896b" stroke="#fff4ce" stroke-width="1.5"/>' : ''
    const x1 = i === 0 ? 177 : 275 - (96 * last) / first
    const x0 = i === 0 ? 126 : 179
    const x = i === 0 ? 235 : x1
    function route(end, old) {
      let y = old ? 70 : 55
      let color = old ? '#e5eadc' : '#ffdb85'
      let line =
        i === 2 ? `M20 88 Q115 77 ${end} ${y}` : `M20 88 Q${end * 0.42} ${old ? -18 : -32} ${end} ${y}`
      return `<path d="${line}" class="trail" style="--delay:${old ? 0 : 0.55}s" stroke="${color}" stroke-width="2.4" fill="none" opacity="${old ? 0.68 : 1}" pathLength="1"/>
  <ellipse cx="${end}" cy="${y + 4}" rx="8" ry="3" fill="#051d1a77"/>
  <circle cx="${end}" cy="${y}" r="5.5" fill="${color}" class="land" style="--delay:${old ? 0.62 : 1.17}s"/>
  <text x="${end + (old ? -6 : 6)}" y="${old ? 90 : y - 11}" fill="${color}" font-size="13" font-weight="700" text-anchor="${old ? 'end' : 'middle'}">Lv.${l - (old ? 1 : 0)}</text>`
    }
    $('#test-chart').innerHTML =
      `<svg role="img" aria-label="이전과 업그레이드 후 시타 예시" viewBox="0 0 320 108">
 <g stroke="#dbefc025" fill="none"><path d="M0 23H320M0 46H320M0 69H320M0 92H320M36 0L0 108M87 0 64 108M135 0 128 108M185 0 192 108M235 0 256 108M286 0 320 108"/></g>
 ${i === 0 ? '<path d="M188 10V98" stroke="#f9efc270" stroke-dasharray="3 5"/>' : '<ellipse cx="275" cy="58" rx="35" ry="23" fill="#bdd98027" stroke="#d7eed066"/><ellipse cx="275" cy="58" rx="9" ry="5" fill="#07241b" stroke="#e4edcb"/>' + target}
 ${route(x0, true)}${route(x, false)}<circle cx="20" cy="88" r="5.5" fill="#fffdf2"/>
 </svg>`
  }
  function notebook() {
    frame('log')
    const sum = (arr) => arr.reduce((a, b) => a + b, 0),
      earnings = st.total
    view.innerHTML = `<div class="pages enter"><h1>활동 수첩</h1>
 <div class="figures panel">${[
   [sum(st.counts) + '판', '활동'],
   [amount(earnings), '누적 획득'],
   [sum(st.levels) - 3 + sum(st.gear.map((o) => Math.max(0, o.lv - 1))) + '회', '업그레이드'],
 ]
   .map(([v, k]) => `<div><b>${v}</b><small>${k}</small></div>`)
   .join('')}</div>
 <div class="daily-note panel"><div class="line"><h2>오늘 활동 보상</h2><b>${60 - available()} / 60 G</b></div>
 <div class="line"><span>아르바이트</span><span>${st.day.earned} / 30 G</span></div><div class="line"><span>오늘의 골프</span><span>${stamps() * 10} / 30 G</span></div>
 <div class="line"><span>조언권 ${st.tickets}장</span><span>오늘 ${st.day.spent} / 2회 사용</span></div>
 <p class="note">한국 시간 자정에 보상과 사용 한도가 갱신돼요. 코인, 조언권, 장비는 그대로 남아요.</p></div>
 <h2>내 최고 기록</h2><div class="rows">
 ${jobs.map((s, i) => `<button data-do="start" data-i="${i}" class="line"><b>${s}</b><small>${st.counts[i]}판</small><span>${st.best[i] ? st.best[i] + '점' : '도전하기'} ${icon('next', 16)}</span></button>`).join('')}</div>

 <h2>최근 내역</h2>
 <div class="rows">${st.ledger.map(([type, i, g, score, bonus]) => `<div class="line"><b>${type >= 3 ? goods[i][0] : type === 1 ? clubs[i] + ' Lv.' + score : jobs[i]}</b><small>${type >= 3 ? ['구매', '강화', '디자인'][type - 3] : type === 2 ? '조언' : type === 1 ? '장착' : score + '점'}</small><span>${type === 2 ? '−1장' : type >= 1 ? '−' + amount(g) : g ? '+' + amount(g) + (bonus ? ' · +' + bonus + '장' : '') : '자유'}</span></div>`).join('') || '<p class="note">아르바이트와 골프 활동 내역이 여기에 기록돼요.</p>'}</div>
 <p class="note">홈과 코인을 함께 사용해요. 피팅과 용품 효과는 오늘의 골프에서 확인하세요.</p></div>`
  }
  dlg.addEventListener('cancel', () => record('tap_cancel'))
  document.addEventListener('click', (e) => {
    if (e.target.closest('.effects summary')) record('tap_effects')
    if (e.target.closest('.rates summary')) record('tap_rates')
    const el = e.target.closest('button[data-do]')
    if (!el || !document.contains(el) || !refresh(el.dataset.do === 'sound')) return
    const action = el.dataset.do,
      n = Number(el.dataset.i)
    if (action !== 'sound' && action !== 'buy') sound('tap')
    record('tap_' + action)
    switch (action) {
      default:
        shopAction(action, n)
        break
      case 'exit':
        host.close()
        break
      case 'sound':
        st.sound = !st.sound
        el.setAttribute('aria-pressed', st.sound)
        el.innerHTML = icon(st.sound ? 'sound' : 'muted', 21)
        if (st.sound) sound('good')
        host.setSound(st.sound)
        break
      case 'start':
        start(n)
        break
      case 'again':
        start(st.last)
        break
      case 'work':
        home()
        break
      case 'golf':
        golf()
        break
      case 'fit':
        fitting()
        break
      case 'log':
        notebook()
        break
      case 'select':
        st.selected = n
        fitting(true)
        break
      case 'finish':
        if (n >= level()) {
          toast(materials[n] + ' 마감은 Lv.' + (n + 1) + '에 열려요')
          return
        }
        st.finish[st.selected] = n
        if (save()) fitting(true)
        break
      case 'trial':
        trial()
        break
      case 'buy':
        buy()
        break
      case 'back':
        if (current === 'play')
          confirmAction(
            '이번 판을 그만둘까요?',
            potential(st.last)
              ? '이번 판은 완료되지 않아 보상을 받지 못해요.'
              : '이번 도전은 기록에 남지 않아요.',
            '그만두기',
            () => {
              record('job_' + st.last + '_exit')
              st.last >= 3 ? golf() : home()
            },
          )
        else if (current === 'up') fitting()
        else if (current === 'item') shopAction('store')
        else if (st.last >= 3) golf()
        else home()
        break
    }
  })

  window.addEventListener('pageshow', refresh)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh()
  })
  setInterval(() => {
    checkExposure?.()
    if (!document.hidden && st.day.date < today()) refresh()
  }, 1000)
  host.tab === 'store' ? catalog() : home()
  host.ready()
  const checkExposure = observeControls()
})()
