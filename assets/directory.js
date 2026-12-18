'use strict'

// Browse recent publications by cursor. Fetch the remaining cards on demand
// for a global comparison or a local nickname search. Never send a search term.
const GolferDirectory = (() => {
  const pageSize = 10
  const account = () => MemberView.profile()?.uid
  const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const normalize = s => s.normalize('NFC').trim().toLowerCase()
  const api = () => import('./arena-api.js')
  const back = (action, label) => `<button class="friend-exit" data-do="${action}" data-task="none" aria-label="${label}">${icon('left', 22)}</button>`
  const home = () => back('friends', '대결 라운지로 돌아가기')
  const heading = mode => mode === 'ghost' ? '기록 대결 상대' : mode === 'quick' ? '빠른 대결' : '전체 골퍼'
  const average = p => p.rounds ? p.average + '타' : '첫 라운드 전'
  const record = p => p.wins + p.ties + p.losses ? `${p.wins}승 ${p.ties}무 ${p.losses}패` : '전적 없음'
  // With no comparable 18-hole average, match on player level. Never treat
  // an empty scorecard as a zero-stroke round.
  function gap(p, me) {
    if (p.basic) return Infinity
    const level = Math.abs(me.level - p.level)
    if (!me.rounds) return level
    return p.rounds ? Math.abs(me.average - p.average) + level / 2 : 8 + level
  }
  function select(roster, me, mode, sort, query) {
    const keyword = normalize(query)
    return roster.filter(p => p.uid !== me.uid && (mode !== 'ghost' || p.ghost) &&
      (mode !== 'quick' || p.accepts !== false) && normalize(p.nickname).includes(keyword))
      .sort((a, b) => (sort === 'skill' ? gap(a, me) - gap(b, me) : 0) ||
        b.updatedAt - a.updatedAt || Number(a.accepts === false) - Number(b.accepts === false) ||
        a.nickname.localeCompare(b.nickname, 'ko'))
  }
  function activity(p) {
    const days = ArenaBook.date(Date.now()) - ArenaBook.date(p.updatedAt)
    return days <= 0 ? '오늘 활동' : days === 1 ? '어제 활동' : days < 7 ? days + '일 전 활동' :
      days < 30 ? Math.floor(days / 7) + '주 전 활동' : '한 달 이상 전'
  }
  function form(p) {
    return p.form ? `<span class="gd-form" aria-label="최근 대결, 최신순">${[...p.form].map(c =>
      `<i class="gd-${c}">${({W:'승', D:'무', L:'패'})[c]}</i>`).join('')}</span>` : ''
  }
  const badge = p => `<span class="gd-badge" aria-hidden="true">${esc([...p.nickname][0])}</span>`
  // The member directory is a view, not a publication. Locally merge only
  // the caller's own seats, visible competition rosters and relationships.
  function contacts(uid, online, history, friends) {
    const people = new Map()
    for (const game of online) {
      if (game.uid !== uid || !Object.hasOwn(game.players, uid)) continue
      for (const [id, player] of Object.entries(game.players)) {
        if (id === uid || !player.name || people.get(id)?.updatedAt >= game.updated) continue
        people.set(id, { uid:id, nickname:player.name, updatedAt:game.updated, origin:'short', room:game.token })
      }
    }
    for (const p of history) people.set(p.uid, p)
    for (const p of friends) {
      const earlier = people.get(p.uid)
      if (earlier?.origin === 'open') continue
      people.set(p.uid, { ...p, updatedAt:earlier?.updatedAt || 0 })
    }
    people.delete(uid)
    return people
  }
  function combine(profiles, people) {
    const result = new Map(profiles.map(p => [p.uid, p]))
    for (const p of people.values()) {
      if (!result.has(p.uid)) result.set(p.uid, { ...p, basic:true })
    }
    return [...result.values()]
  }
  let book, saving = false
  const current = () => !!book?.uid && book.uid === account() && popup.open
  function roster() {
    if (!SocialView.relationsReady()) return []
    const profiles = book.mode === 'all' ? combine([...book.profiles, ...book.duels],
      contacts(book.uid, OnlineSync.rooms(), book.history, SocialView.directoryFriends())) : book.profiles
    return select(profiles.filter(p => !SocialView.blocked(p.uid)), book.me, book.mode, book.sort, book.query)
  }
  const chosen = () => current() && $('golf-profile') && roster().find(p => p.uid === book.focus)
  const visible = (el, uid) => popup.open && el.isConnected && uid === account()
  const retry = `<button class="secondary" data-do="golfRetry">다시 불러오기</button>`

  const disclosure = '공개하면 모든 회원이 닉네임, 계정 ID, 갱신 시각과 초대 수신 여부를 조회할 수 있어요.'
  const preference = uid => 'gm-listing-choice-' + uid
  let offer, activation = 0

  function decided(uid) {
    // This local flag only suppresses prompts. The public card in Firestore
    // is authoritative, never create one from a locally remembered choice.
    try { localStorage.setItem(preference(uid), '1') } catch {}
    activation++
    offer = null
    paintOffer()
  }

  async function activate(uid, created, listNickname) {
    if (uid !== account()) return
    const request = ++activation
    offer = null
    paintOffer()
    if (created && !listNickname) {
      decided(uid)
      await registerDuelName(uid)
      return
    }
    // A concurrent signup may have won with a different nickname. Only
    // publish the choice for the registration that actually created it.
    if (created && listNickname) return listMe(uid)
    try {
      const listed = await (await api()).touchDirectory(uid)
      if (request !== activation || uid !== account() || listed !== false) return
      void registerDuelName(uid)
      if (localStorage.getItem(preference(uid))) return
      offer = {uid}
      paintOffer()
    } catch { /* A failed lookup is not a private card. Retry on the next visit. */ }
  }

  // An unlisted account plays under an opaque match name. Joining the
  // roster never republishes a hidden member nickname, stats or past round.
  async function registerDuelName(uid) {
    try {
      const server = await api()
      if (uid === account()) return await server.ensureDuelHandle(uid)
    } catch { /* Retry on the next sign-in or directory visit. */ }
  }

  const reportDuelFailure = () => usage.record('duel_roster_failed')
  async function readDuelNames(uid) {
    const server = await api()
    let filter, result
    do {
      if (uid !== account() || !SocialView.relationsReady()) throw Error('unavailable')
      filter = SocialView.duelFilter()
      result = await server.duelRoster(uid, !!filter)
    } while (filter !== SocialView.duelFilter())
    return {...result, filter}
  }

  function paintOffer() {
    const old = $('golfer-offer')
    if (!offer || offer.uid !== account()) return old?.remove()
    const host = document.querySelector('#schedule .club-details')
    if (!host) return
    if (!old) host.insertAdjacentHTML('afterbegin', `<section id="golfer-offer" aria-label="전체 골퍼 공개 안내">
      <h3>닉네임으로 대결 상대를 만나세요</h3>
      <p>자동 대결명 대신 내 닉네임으로 18홀 대결을 받아 보세요. 실력과 기록은 따로 선택할 수 있어요.</p>
      <small>${disclosure}</small>
      <div><button data-do="golfNotNow">안내 닫기</button>
      <button data-do="golfListMe">닉네임 공개</button></div>
      <p role="status"></p></section>`)
    const el = $('golfer-offer')
    for (const button of el.querySelectorAll('button')) button.disabled = saving
    el.querySelector('[role=status]').textContent = offer.notice || ''
    // A local receipt can unlock the home screen before server confirmation.
    // consentchange repaints this offer, so leave the milestone unseen until
    // delivery is ready and the same prompt is still visible.
    const shown = offer
    const active = () => !popup.open && !$('consent-center')?.open && shown === offer &&
      shown.uid === account() && usage.deliveryReady()
    if (active()) observeMilestone(el, offer, () => usage.record('golfer_listing_offered'), active)
    else $('consent-center')?.addEventListener('close', paintOffer, { once: true })
  }

  async function write(uid, operation, hide = false) {
    try {
      const changed = await operation()
      if (uid !== account()) return
      decided(uid)
      if (hide) usage.record('golfer_profile_hidden')
      else if (changed !== false) usage.record('golfer_profile_published')
      return changed
    } catch (error) {
      if (uid === account()) usage.record('golfer_publish_failed')
      throw error
    }
  }

  async function listMe(uid) {
    if (!uid || saving || uid !== account()) return
    saving = true
    if (offer) offer.notice = '닉네임을 공개하고 있어요…'
    paintOffer()
    try {
      const changed = await write(uid, async () => (await api()).offerListing(uid))
      if (uid !== account()) return
      const message = changed ? '전체 골퍼에 닉네임을 공개했어요.' : '기존 공개 설정을 유지했어요.'
      if ($('member-card')) $('member-card').after(Object.assign(document.createElement('small'), { textContent: message }))
      else if (!popup.open) toast(message)
    } catch {
      if (uid !== account()) return
      offer ??= {uid}
      offer.notice = '공개 여부를 확인하지 못했어요. 연결 후 다시 시도해 주세요.'
      if ($('member-card')) $('member-card').after(Object.assign(document.createElement('small'), { textContent: offer.notice }))
    } finally {
      saving = false
      paintOffer()
    }
  }

  const clean = p => ({ ...p, ghost: Ghost.card(p.ghost) })
  const firstSize = pageSize + 2
  // Skip the owner and blocks in either direction before deciding the list is
  // empty. A card touched while scrolling may move across a page boundary.
  // Only public profiles advance the server's timestamp cursor. Contacts and
  // undated aliases must not displace unread, more recent public profiles.
  const visibleProfiles = list => list.profiles.filter(p =>
    p.uid !== list.uid && !SocialView.blocked(p.uid)).length
  async function fill(list, screen, all = false) {
    const cards = new Map(list.profiles.map(p => [p.uid, p]))
    let count = visibleProfiles(list)
    const server = await api()
    while (list.cursor && (all || count < list.limit) && visible(screen, list.uid)) {
      const next = await server.directoryPage(list.uid, list.cursor, all ? 100 : firstSize)
      if (!visible(screen, list.uid)) return
      for (const p of next.profiles) {
        if (p.uid === list.uid) continue
        if (!cards.has(p.uid) && !SocialView.blocked(p.uid)) count++
        cards.set(p.uid, clean(p))
      }
      list.profiles = [...cards.values()]
      list.cursor = next.cursor
    }
  }

  // A simple browse never asks for the player's entire match archive. Only a
  // confirmed, complete refresh may enable publishing detailed records.
  const comparisonRows = [['레벨', a => 'Lv.' + a.level], ['18홀 평균', average], ['연습 드라이버', a => a.distance + 'm'],
    ['1대1 전적', record], ['최근 5경기', a => form(a) || '—']]
  function refreshHistory(list) {
    if (list.fresh || list.sync) return
    list.sync = Arena.refresh().then(ok => {
      if (!ok || book !== list || !current()) return
      list.me = { ...Arena.personal(), uid: list.uid }
      list.fresh = true
      if ($('golf-publication') && !saving) publish(true)
      else if ($('golf-results') && list.sort === 'skill' && list.approximate) results()
      else if ($('golf-profile') && !chosen()?.basic) {
        const table = $('golf-profile').querySelector('table')
        if (!table) return
        table.querySelectorAll('tbody tr').forEach((tr, i) => {
          tr.cells[1].innerHTML = comparisonRows[i][1](list.me)
        })
        $('golf-profile').querySelector('[role=status]')?.remove()
      }
    }).finally(() => { list.sync = null })
  }

  function reportListFailure() {
    usage.record('golfer_directory_failed')
  }
  async function load(mode = 'all', target) {
    const uid = account()
    book = null
    visits = null
    const title = heading(mode)
    if (!uid) return show(title, `<section class="arena" id="golf-directory">
      <div class="ar-cover"><small>대결 라운지 · 18홀</small><h3>다음 라운드의 상대를 만나세요</h3>
      <p>가입하면 친구가 아닌 골퍼에게도 1대1 대결을 신청할 수 있어요. 상대가 나중에 접속해도 대결함에 초대가 남아요.</p></div>
      <button class="primary" data-do="member">가입 · 로그인</button>
      <button class="secondary" data-do="tourHub">가입 없이 무료 18홀 치기</button></section>`, true, home())
    show(title, `<section class="arena" id="golf-directory" data-mode="${mode}">
      <p role="status">골퍼 명단을 불러오고 있어요…</p></section>`, true, home())
    const screen = $('golf-directory')
    try {
      if (!navigator.onLine) throw Error('offline')
      const paged = mode === 'all' && (!target || target === 'publish')
      const [page, ready, extra] = await Promise.all([
        api().then(async server => paged ? server.directoryPage(uid, null, firstSize) :
          { profiles: await server.directory(uid) }), SocialView.waitForList(),
        mode === 'all' && Promise.allSettled([
          api().then(server => server.directoryHistory(uid, ArenaBook.monday(Date.now()))),
          SocialView.loadDirectoryFriends(),
        ]),
      ])
      if (!visible(screen, uid)) return
      if (!ready || !SocialView.relationsReady()) throw Error('unavailable')
      let duels = [], myDuel, duelFailed = false, filter = ''
      if (mode === 'all') {
        try {
          const result = await readDuelNames(uid)
          duels = result.profiles
          filter = result.filter
          myDuel = result.self
          if (!myDuel && !page.profiles.some(p => p.uid === uid) && visible(screen, uid))
            myDuel = await registerDuelName(uid)
        } catch { duelFailed = true }
        if (!visible(screen, uid)) return
      }
      const next = { uid, duelRequest:0, duels, myDuel, filter, duelFailed, me: { ...Arena.personal(), uid }, fresh: false,
        history: extra?.[0]?.value || [], partial: extra && extra.some(r => r.status === 'rejected'),
        profiles: page.profiles.map(clean), cursor: page.cursor,
        self: page.profiles.find(p => p.uid === uid), mode, sort: paged ? 'recent' : 'skill',
        query:'', limit:pageSize, top:0 }
      if (paged) await fill(next, screen)
      if (!visible(screen, uid)) return
      book = next
      if (book.self) decided(uid)
      if (!paged || target === 'publish') {
        refreshHistory(book)
        await Promise.race([book.sync, new Promise(resolve => setTimeout(resolve, 800))])
        if (book !== next || !visible(screen, uid)) return
      }
      const list = roster()
      if (target === 'publish') publish(true)
      else if (target && list.some(p => p.uid === target)) profile(target, true)
      else if (mode === 'quick' && list.length) profile(list[0].uid, true)
      else browse(target ? '지금은 이 골퍼의 공개 카드를 볼 수 없어요.' : '')
      usage.record('golfer_directory_loaded')
      if (!target && mode === 'all') {
        if (book.partial) usage.record('golfer_history_failed')
        if (book.duelFailed) reportDuelFailure()
        else if (list.some(p => p.duel)) usage.record('duel_roster_listed')
        if (list.some(p => p.origin)) usage.record('golfer_history_listed')
        if (!book.partial && !book.duelFailed && !list.length) usage.record('golfer_directory_empty')
      }
    } catch {
      if (!visible(screen, uid)) return
      screen.innerHTML = `<p role="status">골퍼 목록에 연결하지 못했어요. 연결 상태를 확인하거나 잠시 후 다시 시도해 주세요.</p>
        ${retry}<button class="secondary" data-do="arenaHub">온라인 18홀 보기</button>`
      reportListFailure()
    }
  }
  function row(p) {
    if (p.origin) {
      const [label, action] = {
        short: ['함께 친 3홀 · 선수명', '경기 보기'], round: ['함께 친 18홀', '회원 정보'],
        open: ['공개 18홀 모집 중', '참가 조건'], weekly: ['주간 대회 참가자', '회원 정보'],
        friend: ['내 친구', '친구 정보'], request: ['친구 신청 중', '신청 확인'],
      }[p.origin]
      return `<button class="gd-row" data-do="golfContact" data-field="${esc(p.uid)}" data-amp-block>
        ${badge(p)}<span class="gd-id"><b>${esc(p.nickname)}</b><span>${label}</span></span>
        <span class="gd-side"><small>${action}</small></span>${icon('chevron', 16)}</button>`
    }
    const friend = SocialView.connection(p.uid) === 'accepted'
    const label = friend ? '내 친구' : p.accepts === false ? '초대 끔' : ''
    if (p.basic) return `<button class="gd-row" data-do="golfPlayer" data-field="${esc(p.uid)}" data-amp-block>
      ${badge(p)}<span class="gd-id"><b>${esc(p.nickname)}</b><span>${p.duel ? '대결명' : '실력 비공개'}${friend ? ' · 내 친구' : ''}</span></span>
      <span class="gd-side"><small class="${p.accepts === false ? '' : 'gd-invite'}">${p.accepts === false ? '초대 닫힘' : '1대1 대결'}</small>${p.ghost ? '<em>기록 대결</em>' : ''}</span>
      ${icon('chevron', 16)}</button>`
    return `<button class="gd-row" data-do="golfPlayer" data-field="${esc(p.uid)}" data-amp-block>
      ${badge(p)}<span class="gd-id"><b>${esc(p.nickname)}</b> <small>Lv.${p.level}</small>
        <span>${p.rounds ? '평균 ' : ''}${average(p)}${label ? ' · ' + label : ''}</span></span>
      <span class="gd-side">${form(p)}<small>${activity(p)}</small>${p.ghost ? '<em>기록 대결</em>' : ''}</span>
      ${icon('chevron', 16)}</button>`
  }
  function contact(uid) {
    if (!current() || !$('golf-results')) return
    const p = roster().find(person => person.uid === uid)
    if (!p?.origin) return results()
    if (p.origin === 'short') return OnlineView.room(p.room)
    if (p.origin === 'open') return Arena.openListing(p.room)
    return SocialView.visit(uid)
  }
  async function results() {
    const screen = $('golf-results')
    if (!current() || !screen) return
    const active = book
    const request = active.request = (active.request || 0) + 1
    const all = book.sort === 'skill' || !!normalize(book.query)
    const live = () => book === active && active.request === request && visible(screen, active.uid)
    const more = () => active.cursor && (all || visibleProfiles(active) < active.limit)
    if (more()) {
      const button = screen.querySelector('[data-do=golfMore]')
      if (button && !all) {
        button.disabled = true
        button.textContent = '불러오는 중…'
      } else screen.innerHTML = '<p role="status">공개 골퍼를 더 불러오고 있어요…</p>'
      $('golf-count').textContent = '골퍼 확인 중'
      $('golf-clear').hidden = !active.query
      try {
        while (live() && more()) {
          // Share one in-flight cursor across a burst of input or sort changes.
          active.loading ??= fill(active, screen, all).finally(() => { active.loading = null })
          await active.loading
        }
      } catch {
        if (live()) {
          screen.innerHTML = '<p role="status">나머지 골퍼를 불러오지 못했어요.</p>' + retry
          reportListFailure()
        }
        return
      }
      if (!live()) return
    }
    if (active.sort === 'skill' && active.sync) {
      await Promise.race([active.sync, new Promise(resolve => setTimeout(resolve, 800))])
      if (!live()) return
    }
    active.approximate = active.sort === 'skill' && !active.fresh
    const rows = roster()
    const searching = !!normalize(book.query)
    const ghost = book.mode === 'ghost'
    $('golf-directory').classList.toggle('gd-no-players', !rows.length && !book.query)
    $('golf-clear').hidden = !book.query
    const main = book.mode === 'all'
    const incomplete = book.partial || book.duelFailed || !SocialView.relationsReady()
    $('golf-count').textContent = (searching ? '검색 결과 ' : main ? '다른 골퍼 ' : '공개 골퍼 ') +
      rows.length + (book.cursor || incomplete ? '명 이상' : '명')
    if (main && !rows.length && !searching) $('golf-count').textContent = incomplete ? '일부 명단 확인 필요' : '함께 칠 골퍼 찾기'
    if (main) $('golf-partial').hidden = !incomplete
    $('golf-results').innerHTML = rows.length ? rows.slice(0, book.limit).map(row).join('') +
      (rows.length > book.limit || book.cursor ? `<button class="secondary" data-do="golfMore">더 보기${book.cursor ? '' : ' · ' + book.limit + ' / ' + rows.length} ${icon('down', 17)}</button>` : '') :
      main && incomplete ? '' :
      `<div class="gd-empty"><h3>${searching ? '일치하는 골퍼가 없어요' : ghost ? '공개된 18홀 기록이 없어요' :
        book.mode === 'quick' ? '지금 추천할 상대가 없어요' : '아직 대결할 상대가 없어요'}</h3>
      <p>${searching ? '닉네임의 일부만 입력해 보세요.' : book.mode === 'all' ?
        '다른 골퍼가 등록되면 친구 추가 없이 닉네임이나 대결명을 눌러 신청할 수 있어요.' :
        '온라인 18홀에서 공개 경기를 열고 상대를 기다릴 수도 있어요.'}</p>
      ${searching ? '' : '<button class="secondary" data-do="arenaHub">온라인 18홀 보기</button>'}</div>`
    return true
  }
  // A separate, read-only view for an explicitly authorised operator. The
  // names are never used for search, invites or suggestions, or saved in book.
  async function showOperatorRoster(screen, uid) {
    try {
      const names = await (await api()).operatorNames(uid)
      if (!names || !visible(screen, uid)) return
      screen.insertAdjacentHTML('beforeend', `<details id="golf-operator" data-amp-block>
        <summary>운영자 전용 · 전체 회원${names.length ? ' ' + names.length + '명' : ''}</summary>
        ${names.length ? `<p>본인과 비공개 회원을 포함한 가입 명단이에요. 영문은 소문자로 표시해요. 게스트는 제외돼요.</p>
        <ul>${names.map(name => `<li>${esc(name)}</li>`).join('')}</ul>` :
        '<p>명단을 불러오지 못했어요. 새로고침해 주세요.</p>'}
      </details>`)
    } catch { /* Optional operator access never blocks normal play. */ }
  }
  // This list contains guest participation windows, not accounts. A number
  // belongs to one rendering only. Never offer a challenge or expose a key.
  let visits
  async function loadVisitors(screen, uid, more = false) {
    const panel = screen?.querySelector('#golf-visitors')
    if (!panel || !visible(screen, uid)) return
    if (!more) visits = {panel, cursor:null, total:0}
    const batch = visits
    if (batch?.panel !== panel || batch.loading || (more && !batch.cursor)) return
    batch.loading = true
    const next = panel.querySelector('[data-do=golfVisitsMore]')
    if (next) next.disabled = true
    const live = () => visits === batch && visible(panel, uid)
    try {
      const {entries, cursor, legacy} = await (await api()).visitorPage(uid, batch.cursor, 12)
      if (!live()) return
      const list = $('golf-visit-list')
      batch.cursor = cursor
      if (!more) {
        if (legacy) {
          $('golf-past').textContent = '이전 버전의 분석 기록 · 게스트 ' + legacy.guestCount +
            '개 · 회원 ' + legacy.memberCount + '개 · 유형 미확인 ' + legacy.unknownCount + '개'
        } else if (!entries.length) {
          $('golf-past').textContent = '새 안내에 동의한 게스트의 방문부터 기록해요. 이전 버전의 방문은 아직 집계되지 않았어요.'
        }
        list.hidden = !entries.length || !!roster().length
      }
      const fragment = document.createDocumentFragment()
      for (const entry of entries) {
        const date = new Date(entry.createdAt).toLocaleDateString('ko-KR', {
          timeZone:'Asia/Seoul', year:'numeric', month:'long', day:'numeric',
        })
        const item = document.createElement('li')
        item.textContent = '게스트 방문 ' + String(++batch.total).padStart(2, '0')
        const time = document.createElement('small')
        time.textContent = date
        item.append(time)
        fragment.append(item)
      }
      list.querySelector('ol').append(fragment)
      next.hidden = !cursor
      panel.querySelector('[role=status]').textContent = ''
      const control = panel.querySelector('[data-do=golfVisits]')
      control.disabled = !batch.total
      control.hidden = false
      control.setAttribute('aria-expanded', String(!list.hidden))
      control.querySelector('strong').textContent = '게스트 방문 ' + batch.total + (cursor ? '건 이상' : '건')
      usage.record('visitor_page_loaded')
    } catch {
      if (!live()) return
      panel.querySelector('[role=status]').textContent =
        '게스트 방문 기록을 불러오지 못했어요. 연결이나 방문 명단 설정을 확인해 주세요.'
      usage.record('visitor_page_failed')
    } finally {
      batch.loading = false
      if (next) next.disabled = false
    }
  }
  function toggleVisitors() {
    const list = $('golf-visit-list')
    if (!current() || !list || !visits?.total) return
    list.hidden = !list.hidden
    visits.panel.querySelector('[data-do=golfVisits]').setAttribute('aria-expanded', String(!list.hidden))
  }
  function browse(notice = '') {
    if (!current()) return
    const {mode, self, sort} = book
    show(heading(mode), `<section id="golf-directory" class="arena gd" data-mode="${mode}">
      ${notice ? `<p role="status">${notice}</p>` : ''}
      <div class="gd-head"><div data-amp-block>${mode === 'all' ? `<strong>${esc(MemberView.profile().nickname)} · 나</strong>` : ''}
        <small>${mode === 'ghost' ? '완주 기록을 공유한 회원' : self ? '내 닉네임 공개 중' : book.myDuel ? '내 대결명 · ' + esc(book.myDuel.nickname) : '내 닉네임 비공개'}</small></div>
        <button data-do="golfPublish">${self ? '공개 설정' : '닉네임 공개'}${icon('chevron', 15)}</button></div>
      <div class="gd-head"><h3 id="golf-count" data-amp-block aria-live="polite"></h3>
        ${mode === 'all' ? '<button data-do="golfRefresh">새로고침</button>' : ''}</div>
      ${mode === 'all' ? `<p id="golf-partial" role="status" hidden>${book.duelFailed ? '대결명 목록을 불러오지 못했어요.' : '일부 친구나 경기 명단을 불러오지 못했어요.'} 새로고침해 주세요.</p>` : ''}
      <div class="gd-search" data-amp-block><input id="golf-query" type="search" maxlength="32" aria-label="닉네임 검색"
        autocomplete="off" enterkeyhint="search" placeholder="닉네임 또는 대결명 검색" data-private>
        <button id="golf-clear" data-do="golfClear" aria-label="검색어 지우기" hidden>×</button></div>
      <div class="gd-switch">${[['skill','실력 비슷한 순'],['recent','최근 갱신순']].map(([id, label]) =>
        `<button data-do="golfSort" data-field="${id}" aria-pressed="${sort === id}">${label}</button>`).join('')}</div>
      ${mode === 'all' ? '<p class="gd-match-intro">친구 추가 없이 1대1 신청 · 48시간 안에 각자 18홀</p>' : ''}
      <div id="golf-results" data-amp-block></div>
      ${mode === 'all' ? '<button class="secondary" data-do="golfFind">닉네임 · 회원번호로 친구 찾기</button>' : ''}
      <p class="gd-hint">실력순은 18홀 평균과 레벨이 비슷한 골퍼부터 보여요. 실력을 공개하지 않은 골퍼는 그다음에 표시돼요.</p>
      ${mode === 'all' ? `<section id="golf-visitors" data-amp-block aria-label="방문 기록">
        <button hidden data-do="golfVisits" aria-controls="golf-visit-list" aria-expanded="false">
          <strong>게스트 방문</strong>${icon('chevron',16)}</button>
        <div id="golf-visit-list" hidden>
          <p>새 안내에 동의하면 게임 시작 전에도 표시돼요. 같은 브라우저에서 한 번 참여하면 최대 24시간 동안 한 건으로 세요. 게스트에게는 대결을 신청할 수 없어요.</p>
          <ol></ol><button hidden data-do="golfVisitsMore">방문 기록 더 보기</button>
        </div>
        <p id="golf-past"></p>
        <p role="status">게스트 방문 기록 확인 중…</p>
      </section>` : ''}
      ${mode === 'all' ? '' : '<button class="secondary" data-do="golfBrowse">전체 골퍼 보기</button>'}
    </section>`, true, mode === 'ghost' ? back('ghostHub','기록 대결로 돌아가기') : home())
    const input = $('golf-query')
    if (mode === 'all') {
      showOperatorRoster($('golf-directory'), book.uid)
      loadVisitors($('golf-directory'), book.uid)
    }
    input.value = book.query
    let timer, pending
    async function report() {
      clearTimeout(timer)
      const done = pending
      pending = null
      const value = input.value
      if (done && normalize(value) && await done && input.isConnected && current() &&
          value === input.value) usage.record('golfer_search_applied')
    }
    input.oninput = e => {
      book.query = input.value
      book.limit = pageSize
      pending = results()
      clearTimeout(timer)
      if (!e.isComposing) timer = setTimeout(report, 450)
    }
    input.onchange = report
    input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { report(); input.blur() } }
    results()
    popup.scrollTop = book.top
  }

  function profile(uid, loaded = false) {
    if (!current() || (!loaded && !$('golf-results') && !$('golf-profile'))) return load('all', uid)
    const list = roster()
    const p = list.find(item => item.uid === uid)
    if (!p) return browse('지금은 이 골퍼를 찾을 수 없어요.')
    if (p.origin) return SocialView.visit(uid)
    if ($('golf-results')) book.top = popup.scrollTop
    book.focus = uid
    const {me, mode} = book
    if (!p.basic && !loaded) refreshHistory(book)
    const relation = SocialView.connection(uid)
    const quick = mode === 'quick'
    const pending = Arena.rival(uid).pending
    const invite = `<button class="primary" data-do="golfInvite" ${!pending && p.accepts === false ? 'disabled' : ''}>
      ${pending ? '진행 중인 대결 확인' : p.accepts === false ? '지금은 초대를 받지 않아요' : '1대1 대결 신청 · 18홀'}${icon('arrow', 18)}</button>`
    const ghost = p.ghost ? `<button class="${mode === 'ghost' ? 'primary' : 'secondary'}" data-do="golfPlayGhost">기록 대결 · 바로 치기 ${icon('flag', 18)}</button>` : ''
    show(quick ? '빠른 대결' : p.basic ? '골퍼 카드' : '실력 비교', `<section class="arena gd" id="golf-profile">
      <div class="gd-person" data-amp-block>${badge(p)}<div><small>${p.duel ? '대결명 · 실력 비공개' : p.basic ? '실력 비공개' : quick ? '나와 실력이 비슷한 골퍼' : activity(p)}</small>
      <h3>${esc(p.nickname)}${p.basic ? '' : ' · Lv.' + p.level}</h3></div></div>
      ${p.basic ? '' : `<table data-amp-block aria-label="나와 상대의 게임 기록 비교"><thead><tr><th>게임 기록</th><th>나</th><th>상대</th></tr></thead>
        <tbody>${comparisonRows.map(([label, format]) => `<tr><th scope="row">${label}</th><td>${format(me)}</td><td>${format(p)}</td></tr>`).join('')}</tbody></table>
      ${!book.fresh ? '<p role="status">내 온라인 전적 일부가 아직 반영되지 않았어요.</p>' : ''}
      <small>상대가 카드를 저장한 시점의 기록이에요. 평균은 내 골퍼로 완주한 최근 10경기까지 반영해요.</small>`}
      ${mode === 'ghost' ? ghost + invite : invite + ghost}
      ${quick && list.length > 1 ? '<button class="secondary" data-do="golfNext">다른 상대 추천</button>' : ''}
      ${p.duel ? '<p>신청하면 내 회원 닉네임이 상대에게 보여요. 상대의 회원 닉네임은 수락 후에 확인할 수 있어요.</p>' :
        `<button class="secondary" data-do="golfAdd" data-amp-block>${relation === 'accepted' ? '친구 정보' : relation ? '친구 신청 확인' : '친구 추가 · 프로필 보기'}</button>`}
      <p>1대1 대결은 참가 조건을 보고 확정할 때 3 G가 들어요. 두 사람 모두 48시간 안에 완주하면 결과가 열려요.${p.ghost ? ' 기록 대결은 무료예요.' : ''}</p>
    </section>`, true, back('golfBack','골퍼 목록으로 돌아가기'))
    const el = $('golf-profile')
    if (!p.basic) observeMilestone(el.querySelector('table'), el, () => usage.record('golfer_comparison_viewed'))
    if (quick) usage.record('golfer_quick_suggested')
  }

  function publish(loaded = false) {
    if (!current() || (!loaded && !$('golf-results'))) return load('all', 'publish')
    refreshHistory(book)
    const {me, self, fresh} = book
    const card = fresh && me.ghost || Ghost.card(self?.ghost)
    const detailed = self && !self.basic
    const unavailable = !fresh && (detailed || self?.ghost)
    show('전체 골퍼 공개 설정', `<section class="arena gd" id="golf-publication">
      ${book.conflict ? '<p role="alert">다른 곳에서 공개 설정이 바뀌어 저장하지 않았어요. 최신 설정을 확인한 뒤 다시 선택해 주세요.</p>' : ''}
      <div class="ar-cover" data-amp-block><small>${self ? '닉네임 공개 중' : '비공개 · 미리 보기'}</small>
      <h3>${esc(MemberView.profile().nickname)}</h3>
      <p>친구가 아닌 회원도 나를 찾고 18홀 대결을 신청할 수 있어요.</p></div>
      <p>${disclosure} 차단한 사람은 앱 목록에서만 숨겨져요. 초대 수신은 내 멤버십에서 바꿀 수 있어요.</p>
      <label class="gd-check" data-amp-block><input type="checkbox" id="golf-share-stats"
        ${detailed ? 'checked' : ''} ${fresh ? '' : 'disabled'}><span>실력 비교 허용 (선택)
        <small>${fresh ? `Lv.${me.level} · ${average(me)} · 드라이버 ${me.distance}m · ${record(me)}` : '전적 확인 중'}</small>
        <small>최근 5경기 결과, 경기 수와 최근 활동 시각도 공개해요.</small></span></label>
      <label class="gd-check" data-amp-block><input type="checkbox" id="golf-share-ghost"
        ${self?.ghost ? 'checked' : ''} ${fresh && card ? '' : 'disabled'}><span>기록 대결 허용 (선택)
        <small>${card ? `${card.scores.reduce((a,b) => a+b)}타 · 18홀 코스와 홀별 타수를 공개해요.` :
        '내 골퍼로 18홀을 완주하면 기록을 공유할 수 있어요.'}</small></span></label>
      <small>선택한 기록은 저장할 때 갱신돼요. 닉네임을 숨기면 자동 대결명으로 표시돼요. 진행 중인 대결 기록은 유지돼요.</small>
      ${fresh ? '' : '<p role="status">아직 전적을 확인하지 못했어요. 기록을 바꾸려면 다시 불러와 주세요.</p>' + retry}
      <button class="primary" data-do="golfSave" ${unavailable ? 'disabled' : ''}>${self ? '공개 설정 저장' : '전체 골퍼에 공개하기'}</button>
      ${self ? '<button class="secondary" data-do="golfHide">닉네임 숨기고 대결명 사용</button>' : ''}
      <p id="golf-status" role="status"></p>
    </section>`, true, back('golfBack', '골퍼 목록으로 돌아가기'))
  }

  async function saveCard(hide) {
    const el = $('golf-publication')
    if (!el || !current() || saving) return
    const {uid, me, self, fresh} = book
    const stats = $('golf-share-stats').checked
    const ghost = $('golf-share-ghost').checked ? me.ghost || Ghost.card(self?.ghost) : null
    if (!hide && !fresh && (stats || ghost || self && (!self.basic || self.ghost))) return
    const card = hide ? null : stats ? {...me, ghost} : {basic:true, ghost}
    saving = true
    const controls = el.querySelectorAll('button:enabled, input:enabled')
    controls.forEach(el => { el.disabled = true })
    $('golf-status').textContent = '공개 설정을 저장하고 있어요…'
    try {
      const saved = await write(uid, async () => (await api()).publishGolfer(uid, card, self), hide)
      if (!visible(el, uid)) return
      book.self = card
      book.myDuel = hide && saved?.duel ? saved : null
      book.conflict = false
      browse(hide ? '닉네임과 기록을 숨겼어요.' : '전체 골퍼에 공개 설정을 저장했어요.')
    } catch (error) {
      if (!visible(el, uid)) return
      if (error?.message === 'listing-changed') {
        // Never replay an old set of checked boxes against a newer choice.
        await load('all', 'publish')
        if (current() && uid === account() && $('golf-publication')) {
          book.conflict = true
          publish(true)
        }
        return
      }
      if (!fresh && book.fresh) publish(true)
      $('golf-status').textContent = '저장하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.'
      controls.forEach(el => { el.disabled = false })
    } finally {
      saving = false
      paintOffer()
    }
  }

  async function refreshDuelNames(active) {
    const request = ++active.duelRequest
    const valid = () => book === active && current() && request === active.duelRequest
    const el = $('golf-profile')
    // Do not leave an actionable row on screen after a block.
    active.duels = []
    if (active.focus?.startsWith('@') && el) browse()
    try {
      const result = await readDuelNames(active.uid)
      if (!valid()) return
      active.duels = result.profiles
      active.filter = result.filter
      active.duelFailed = false
    } catch {
      if (!valid()) return
      active.duelFailed = true
      reportDuelFailure()
    }
    if ($('golf-results')) results()
  }
  function relationsChanged() {
    if (!current()) return
    if (book.mode === 'all' && book.filter !== SocialView.duelFilter()) void refreshDuelNames(book)
    if ($('golf-results')) results()
    if ($('golf-profile') && SocialView.blocked(book.focus)) browse('지금은 이 골퍼를 찾을 수 없어요.')
  }

  return { select, contacts, combine, relationsChanged, activate, paintOffer, disclosure, updating: () => saving, actions: {
    golfListMe: () => listMe(offer?.uid),
    golfNotNow: () => { if (!saving && offer && offer.uid === account()) decided(offer.uid) },
    golfBrowse: () => load(), golfGhosts: () => load('ghost'), golfQuick: () => load('quick'),
    golfRetry: () => load($('golf-directory')?.dataset.mode, $('golf-publication') ? 'publish' : null),
    golfBack: () => browse(), golfPublish: () => publish(), golfSave: () => saveCard(false), golfHide: () => saveCard(true),
    golfPlayer: (_, __, uid) => profile(uid),
    golfVisits: toggleVisitors,
    golfVisitsMore: () => loadVisitors($('golf-directory'), account(), true),
    golfContact: (_, __, uid) => contact(uid),
    golfFind: () => SocialView.findGolfer(), golfRefresh: () => load(),
    golfMore: () => { book.limit += pageSize; results() },
    golfClear: () => { $('golf-query').value = book.query = ''; book.limit = pageSize; results() },
    golfSort: async (_, __, sort) => {
      if (sort === book.sort || !['recent', 'skill'].includes(sort)) return
      book.sort = sort
      book.limit = pageSize
      document.querySelectorAll('#golf-directory [data-do=golfSort]').forEach(el =>
        el.setAttribute('aria-pressed', String(el.dataset.field === sort)))
      if (sort === 'skill') refreshHistory(book)
      if (await results()) usage.record('golfer_sort_changed')
    },
    golfNext: () => {
      const list = roster()
      if (!list.length) return browse()
      profile(list[(list.findIndex(p => p.uid === book.focus) + 1) % list.length].uid)
    },
    golfInvite: () => { const p = chosen(); if (p) Arena.direct(p) },
    golfAdd: () => { const p = chosen(); if (p && !p.duel) SocialView.visit(p.uid) },
    golfPlayGhost: () => { const p = chosen(); if (p?.ghost) Ghost.open(p) },
  } }
})()
if (typeof module !== 'undefined') module.exports = GolferDirectory
