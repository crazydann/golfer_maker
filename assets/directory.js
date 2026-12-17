'use strict'

// The directory is an opt-in set of snapshots. Sort, filter and page locally,
// so searching does not disclose a query or incur one read per keystroke.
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
    const level = Math.abs(me.level - p.level)
    if (!me.rounds) return level
    return p.rounds ? Math.abs(me.average - p.average) + level / 2 : 8 + level
  }
  function select(roster, me, mode, sort, query) {
    const keyword = normalize(query)
    return roster.filter(p => p.uid !== me.uid && (mode !== 'ghost' || p.ghost) &&
      (mode !== 'quick' || p.accepts !== false) && normalize(p.nickname).includes(keyword))
      .sort((a, b) => (sort === 'skill' ? gap(a, me) - gap(b, me) : 0) ||
        b.updatedAt - a.updatedAt || a.nickname.localeCompare(b.nickname, 'ko'))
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
  let book, saving = false
  const current = () => !!book?.uid && book.uid === account() && popup.open
  const roster = () => select(book.profiles.filter(p => !SocialView.blocked(p.uid)), book.me,
    book.mode, book.sort, book.query)
  const chosen = () => current() && $('golf-profile') && roster().find(p => p.uid === book.focus)
  const visible = (el, uid) => popup.open && el.isConnected && uid === account()
  const retry = `<button class="secondary" data-do="golfRetry">다시 불러오기</button>`

  async function load(mode = 'all', target) {
    const uid = account()
    book = null
    const title = heading(mode)
    if (!uid) return show(title, `<section class="arena" id="golf-directory">
      <div class="ar-cover"><small>대결 라운지 · 18홀</small><h3>다음 라운드의 상대를 만나세요</h3>
      <p>로그인하면 공개한 회원들의 닉네임과 실력을 보고, 친구가 되기 전에도 대결을 신청할 수 있어요.</p></div>
      <button class="primary" data-do="member">가입 · 로그인</button>
      <button class="secondary" data-do="tourHub">가입 없이 무료 18홀 치기</button></section>`, true, home())
    show(title, `<section class="arena" id="golf-directory" data-mode="${mode}">
      <p role="status">공개된 골퍼 카드를 불러오고 있어요…</p></section>`, true, home())
    const screen = $('golf-directory')
    try {
      if (!navigator.onLine) throw Error('offline')
      // A slow history sync must not hold up the nickname list. Until a
      // confirmed refresh, never let an incomplete snapshot overwrite a card.
      const refreshed = Arena.refresh()
      const [profiles, ready] = await Promise.all([
        api().then(server => server.directory(uid)), SocialView.waitForList(),
      ])
      const fresh = await Promise.race([refreshed, new Promise(resolve => setTimeout(() => resolve(false), 800))])
      if (!visible(screen, uid)) return
      if (!ready) throw Error('unavailable')
      const me = { ...Arena.personal(), uid }
      book = { uid, me, fresh, profiles: profiles.map(p => ({ ...p, ghost: Ghost.card(p.ghost) })),
        self: profiles.find(p => p.uid === uid), mode, sort: 'skill', query:'', limit:pageSize, top:0 }
      const loaded = book
      if (!fresh) refreshed.then(ok => {
        if (!ok || book !== loaded || !current()) return
        book.me = { ...Arena.personal(), uid }
        book.fresh = true
        if ($('golf-publication') && !saving) {
          const input = $('golf-share-ghost')
          const checked = !input.disabled && input.checked
          publish(true)
          $('golf-share-ghost').checked = checked && !$('golf-share-ghost').disabled
        }
      })
      const list = roster()
      if (target === 'publish') publish(true)
      else if (target && list.some(p => p.uid === target)) profile(target, true)
      else if (mode === 'quick' && list.length) profile(list[0].uid, true)
      else browse(target ? '지금은 이 골퍼의 공개 카드를 볼 수 없어요.' : '')
      usage.record('golfer_directory_loaded')
    } catch {
      if (!visible(screen, uid)) return
      screen.innerHTML = `<p role="status">골퍼 목록에 연결하지 못했어요. 연결 상태를 확인하거나 잠시 후 다시 시도해 주세요.</p>
        ${retry}<button class="secondary" data-do="arenaHub">온라인 18홀 보기</button>`
      usage.record('golfer_directory_failed')
    }
  }
  function row(p) {
    const label = SocialView.connection(p.uid) === 'accepted' ? '내 친구' : p.accepts === false ? '초대 끔' : ''
    return `<button class="gd-row" data-do="golfPlayer" data-field="${esc(p.uid)}" data-amp-block>
      ${badge(p)}<span class="gd-id"><b>${esc(p.nickname)}</b> <small>Lv.${p.level}</small>
        <span>${p.rounds ? '평균 ' : ''}${average(p)}${label ? ' · ' + label : ''}</span></span>
      <span class="gd-side">${form(p)}<small>${activity(p)}</small>${p.ghost ? '<em>기록 대결</em>' : ''}</span>
      ${icon('chevron', 16)}</button>`
  }
  function results() {
    if (!current() || !$('golf-results')) return
    const rows = roster()
    const searching = !!normalize(book.query)
    const ghost = book.mode === 'ghost'
    $('golf-clear').hidden = !book.query
    $('golf-count').textContent = (searching ? '검색 결과 ' : '공개 골퍼 ') + rows.length + '명'
    $('golf-results').innerHTML = rows.length ? rows.slice(0, book.limit).map(row).join('') +
      (rows.length > book.limit ? `<button class="secondary" data-do="golfMore">더 보기 · ${book.limit} / ${rows.length} ${icon('down', 17)}</button>` : '') :
      `<div class="gd-empty"><h3>${searching ? '일치하는 골퍼가 없어요' : ghost ? '공개된 18홀 기록이 없어요' :
        book.mode === 'quick' ? '지금 추천할 상대가 없어요' : '아직 다른 공개 골퍼가 없어요'}</h3>
      <p>${searching ? '닉네임의 일부만 입력해 보세요.' : '온라인 18홀에서 공개 경기를 열고 상대를 기다릴 수도 있어요.'}</p>
      ${searching ? '' : '<button class="secondary" data-do="arenaHub">온라인 18홀 보기</button>'}</div>`
  }
  function browse(notice = '') {
    if (!current()) return
    const {mode, self, sort} = book
    show(heading(mode), `<section id="golf-directory" class="arena gd" data-mode="${mode}">
      ${notice ? `<p role="status">${notice}</p>` : ''}
      <div class="gd-head"><div><h3 id="golf-count" data-amp-block aria-live="polite"></h3><small>${mode === 'ghost' ? '완주 기록을 공유한 회원' : '카드를 공개한 회원만 보여요'}</small></div>
        <button data-do="golfPublish">${self ? '공개 설정' : '내 카드 공개'}${icon('chevron', 15)}</button></div>
      <div class="gd-search" data-amp-block><input id="golf-query" type="search" maxlength="32" aria-label="닉네임 검색"
        autocomplete="off" enterkeyhint="search" placeholder="닉네임 검색" data-private>
        <button id="golf-clear" data-do="golfClear" aria-label="검색어 지우기" hidden>×</button></div>
      <div class="gd-switch">${[['skill','실력 비슷한 순'],['recent','최근 활동순']].map(([id, label]) =>
        `<button data-do="golfSort" data-field="${id}" aria-pressed="${sort === id}">${label}</button>`).join('')}</div>
      <div id="golf-results" data-amp-block></div>
      <p>같은 실력대는 18홀 평균 타수와 레벨로 찾아요. 최근 1대1 결과는 왼쪽이 최신이에요.</p>
      ${mode === 'all' ? '' : '<button class="secondary" data-do="golfBrowse">전체 골퍼 보기</button>'}
    </section>`, true, mode === 'ghost' ? back('ghostHub','기록 대결로 돌아가기') : home())
    const input = $('golf-query')
    input.value = book.query
    let timer, pending = false
    function report() {
      clearTimeout(timer)
      if (pending && input.isConnected && current() && normalize(input.value)) usage.record('golfer_search_applied')
      pending = false
    }
    input.oninput = e => {
      book.query = input.value
      book.limit = pageSize
      results()
      clearTimeout(timer)
      pending = true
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
    if ($('golf-results')) book.top = popup.scrollTop
    book.focus = uid
    const {me, mode} = book
    const relation = SocialView.connection(uid)
    const quick = mode === 'quick'
    const rows = [['레벨', a => 'Lv.' + a.level], ['18홀 평균', average], ['연습 드라이버', a => a.distance + 'm'],
      ['1대1 전적', record], ['최근 5경기', a => form(a) || '—']]
    const pending = Arena.rival(uid).pending
    const invite = `<button class="primary" data-do="golfInvite" ${!pending && p.accepts === false ? 'disabled' : ''}>
      ${pending ? '진행 중인 대결 확인' : p.accepts === false ? '지금은 초대를 받지 않아요' : '1대1 대결 신청 · 18홀'}${icon('arrow', 18)}</button>`
    const ghost = p.ghost ? `<button class="${mode === 'ghost' ? 'primary' : 'secondary'}" data-do="golfPlayGhost">기록 대결 · 바로 치기 ${icon('flag', 18)}</button>` : ''
    show(quick ? '빠른 대결' : '실력 비교', `<section class="arena gd" id="golf-profile">
      <div class="gd-person" data-amp-block>${badge(p)}<div><small>${quick ? '나와 실력이 비슷한 골퍼' : activity(p)}</small>
      <h3>${esc(p.nickname)} · Lv.${p.level}</h3></div></div>
      <table data-amp-block aria-label="나와 상대의 게임 기록 비교"><thead><tr><th>게임 기록</th><th>나</th><th>상대</th></tr></thead>
        <tbody>${rows.map(([label, format]) => `<tr><th scope="row">${label}</th><td>${format(me)}</td><td>${format(p)}</td></tr>`).join('')}</tbody></table>
      ${!book.fresh ? '<p role="status">내 온라인 전적 일부가 아직 반영되지 않았어요.</p>' : ''}
      <small>상대가 카드를 저장한 시점의 기록이에요. 평균은 내 골퍼로 완주한 최근 10경기까지 반영해요.</small>
      ${mode === 'ghost' ? ghost + invite : invite + ghost}
      ${quick && list.length > 1 ? '<button class="secondary" data-do="golfNext">다른 상대 추천</button>' : ''}
      <button class="secondary" data-do="golfAdd" data-amp-block>${relation === 'accepted' ? '친구 정보' : relation ? '친구 신청 확인' : '친구 추가 · 프로필 보기'}</button>
      <p>1대1 대결은 참가 조건을 보고 확정할 때 3 G가 들어요. 두 사람 모두 48시간 안에 완주하면 결과가 열려요.${p.ghost ? ' 기록 대결은 무료예요.' : ''}</p>
    </section>`, true, back('golfBack','골퍼 목록으로 돌아가기'))
    const el = $('golf-profile')
    observeMilestone(el.querySelector('table'), el, () => usage.record('golfer_comparison_viewed'))
    if (quick) usage.record('golfer_quick_suggested')
  }

  function publish(loaded = false) {
    if (!current() || (!loaded && !$('golf-results'))) return load('all', 'publish')
    const {me, self, fresh} = book
    const card = me.ghost || Ghost.card(self?.ghost)
    show('내 카드 공개 설정', `<section class="arena gd" id="golf-publication">
      <div class="ar-cover" data-amp-block><small>${self ? '공개 중 · 새로 저장할 기록' : '비공개 · 미리 보기'}</small>
      <h3>${esc(MemberView.profile().nickname)} · Lv.${me.level}</h3>
      <p>${average(me)} · 드라이버 ${me.distance}m · ${record(me)}</p></div>
      <p>전체 골퍼에 공개하면 친구가 아닌 회원도 나를 찾고 대결을 신청할 수 있어요. 초대 수신은 내 멤버십에서 바꿀 수 있어요.</p>
      <p>차단한 사람을 포함한 모든 회원이 닉네임, 계정 ID, 게임 기록 요약, 최근 활동 시각과 초대 수신 여부를 조회할 수 있어요. 기록은 직접 저장할 때 갱신돼요.</p>
      <label class="gd-check" data-amp-block><input type="checkbox" id="golf-share-ghost"
        ${card ? self?.ghost ? 'checked' : '' : 'disabled'}><span>기록 대결 허용 (선택)
        <small>${card ? `${card.scores.reduce((a,b) => a+b)}타 · 18홀 코스와 홀별 타수를 함께 공개해요.` :
        '내 골퍼로 18홀을 완주하면 기록을 공유할 수 있어요.'}</small></span></label>
      <small>비공개로 바꾸면 목록에서 사라져요. 이미 시작한 대결에는 기록이 남아요.</small>
      ${fresh ? '<button class="primary" data-do="golfSave">' + (self ? '공개 카드 갱신' : '내 카드 공개하기') + '</button>' :
        '<p role="status">전적을 갱신하지 못했어요. 다시 불러온 뒤 공개해 주세요.</p>' + retry}
      ${self ? '<button class="secondary" data-do="golfHide">비공개로 전환</button>' : ''}
      <p id="golf-status" role="status"></p>
    </section>`, true, back('golfBack', '골퍼 목록으로 돌아가기'))
  }

  async function saveCard(hide) {
    const el = $('golf-publication')
    if (!el || !current() || saving || (!hide && !book.fresh)) return
    const {uid, me, self} = book
    const ghost = $('golf-share-ghost').checked ? me.ghost || Ghost.card(self?.ghost) : null
    saving = true
    const controls = el.querySelectorAll('button, input:not(:disabled)')
    controls.forEach(el => { el.disabled = true })
    $('golf-status').textContent = '공개 설정을 저장하고 있어요…'
    try {
      await (await api()).publishGolfer(uid, hide ? null : {...me, ghost})
      if (account() !== uid) return
      if (hide) usage.record('golfer_profile_hidden')
      else usage.record('golfer_profile_published')
      if (!visible(el, uid)) return
      book.self = hide ? null : {...me, ghost}
      browse(hide ? '내 카드를 비공개로 바꿨어요.' : '내 카드를 공개했어요.')
    } catch {
      if (account() === uid) usage.record('golfer_publish_failed')
      if (!visible(el, uid)) return
      $('golf-status').textContent = '저장하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.'
      controls.forEach(el => { el.disabled = false })
    } finally { saving = false }
  }

  function relationsChanged() {
    if (!current()) return
    if ($('golf-results')) results()
    if ($('golf-profile') && SocialView.blocked(book.focus)) browse('지금은 이 골퍼를 찾을 수 없어요.')
  }

  return { select, relationsChanged, actions: {
    golfBrowse: () => load(), golfGhosts: () => load('ghost'), golfQuick: () => load('quick'),
    golfRetry: () => load($('golf-directory')?.dataset.mode, $('golf-publication') ? 'publish' : null),
    golfBack: () => browse(), golfPublish: () => publish(), golfSave: () => saveCard(false), golfHide: () => saveCard(true),
    golfPlayer: (_, __, uid) => profile(uid),
    golfMore: () => { book.limit += pageSize; results() },
    golfClear: () => { $('golf-query').value = book.query = ''; book.limit = pageSize; results() },
    golfSort: (_, __, sort) => {
      if (sort === book.sort || !['recent', 'skill'].includes(sort)) return
      book.sort = sort
      book.limit = pageSize
      document.querySelectorAll('#golf-directory [data-do=golfSort]').forEach(el =>
        el.setAttribute('aria-pressed', String(el.dataset.field === sort)))
      results()
      usage.record('golfer_sort_changed')
    },
    golfNext: () => {
      const list = roster()
      if (!list.length) return browse()
      profile(list[(list.findIndex(p => p.uid === book.focus) + 1) % list.length].uid)
    },
    golfInvite: () => { const p = chosen(); if (p) Arena.direct(p) },
    golfAdd: () => { const p = chosen(); if (p) SocialView.visit(p.uid) },
    golfPlayGhost: () => { const p = chosen(); if (p?.ghost) Ghost.open(p) },
  } }
})()
if (typeof module !== 'undefined') module.exports = GolferDirectory
