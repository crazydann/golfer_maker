'use strict'

const MemberView = (() => {
  const session = 'gm-session', legacyRevision = 'gm-season-sync'
  let revision, owner = null, unwatch, locked = false
  let service, user, member, syncing, task, timeout, conflict, lastData, rev = 0
  let note = '', connected = false, busy = false, enrolling = false
  const prefers = () => {
    try { return localStorage.getItem(session) } catch { return null }
  }
  const logoutButton = () => prefers() ? '<button class="member-sub" data-do="memberLogout">골퍼 메이커에서 로그아웃</button>' : ''
  const retryButton = '<button class="secondary full" data-do="memberRetry">다시 연결</button>'

  // A persisted session is a hint, never authorization to render a save.
  // Keep the screen private until Firebase restores the same local identity.
  function hideAndReload() {
    locked = true
    document.documentElement.style.display = 'none'
    usage.reset()
    location.reload()
  }
  function checkSession() {
    if (owner && (prefers() !== owner || !service.sameAccount(owner))) hideAndReload()
  }
  const restoreKeys = uid => ({
    season: guestSeason + '-' + uid, book: OnlineSync.memberKey(uid), revision: legacyRevision + '-' + uid,
  })
  function commit(key, before, after) {
    if (localStorage.getItem(key) !== before) throw Error('conflict')
    if (after === null) localStorage.removeItem(key)
    else localStorage.setItem(key, after)
    if (localStorage.getItem(key) !== after) throw Error('storage')
  }
  function selectStorage(uid, restoring, adoptGuest = false) {
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw Error('identity')
    const keys = restoreKeys(uid)
    const destination = keys.season
    revision = keys.revision
    let marker = localStorage.getItem(session)
    const pending = marker?.startsWith('{') ? JSON.parse(marker) : null
    if (pending && (pending.uid !== uid || (pending.source !== null && !JSON.parse(pending.source)?.game)))
      throw Error('identity')
    if (!restoring && marker !== null) throw Error('conflict')
    // The book loads before Firebase. Recover this owner's interrupted
    // replacement before readSeason or any sync listeners can see half of it.
    if (service?.sameAccount(uid) && CloudSeason.recover(localStorage, uid, keys)) OnlineSync.reloadMember(uid)
    // Old releases kept the open member season and link matches in the
    // guest slots. v53 could write a scoped revision before removing these.
    const scoped = localStorage.getItem(revision), base = localStorage.getItem(legacyRevision)
    if (scoped !== null && JSON.parse(scoped)?.uid !== uid) throw Error('identity')
    if (base !== null && (JSON.parse(base)?.uid !== uid || pending || !restoring)) throw Error('identity')
    // A session without a revision can also be a login interrupted before
    // enrollment. It cannot establish ownership of the guest's season.
    const legacy = base !== null
    const local = localStorage.getItem(guestSeason)
    const saved = localStorage.getItem(destination)
    if (!restoring && savedSnapshot !== local) throw Error('conflict')
    const move = legacy ? scoped === null || saved !== null : !restoring && adoptGuest && saved === null
    const source = pending ? pending.source : move ? local : null
    if (source !== null && ((saved !== null && saved !== source) || (local !== null && local !== source)))
      throw Error('conflict')
    // Until the final session write, remember the exact choice and its
    // original snapshot. Never infer a new guest transfer from a missing key.
    if (!restoring) {
      marker = JSON.stringify({ uid, source })
      commit(session, null, marker)
    }
    if (source !== null && saved === null) commit(destination, null, source)
    OnlineSync.migrateSeats(uid)
    // v53 moved the link book before writing the scoped revision. A new
    // guest may already own a different link book by the time we resume.
    FriendlyView.useAccount(uid, legacy && scoped === null)
    if (source !== null && local !== null) {
      if (localStorage.getItem(destination) !== source) throw Error('conflict')
      commit(guestSeason, source, null)
    }
    if (scoped === null) commit(revision, null, base || JSON.stringify({ uid, rev: 0 }))
    if (base !== null) commit(legacyRevision, base, null)
    if (service?.sameAccount(uid)) {
      OnlineSync.useAccount(uid)
      if (marker !== uid) commit(session, marker, uid)
      saveKey = destination
    }
  }
  function watch(uid) {
    owner = uid
    unwatch?.()
    unwatch = service.watchAccount?.(uid, hideAndReload)
  }
  function lockStorage() {
    locked = true
    show('내 멤버십', '<section id="membership"><p role="alert">기록을 보호하기 위해 화면을 잠갔어요. 연결과 기기 저장 공간을 확인하고 다시 시도해 주세요.</p>' + retryButton + '</section>', false)
  }
  async function prepare(start) {
    const id = prefers()
    if (!id) {
      try {
        // A v53 interrupted upgrade may already have signed out.
        const base = localStorage.getItem(legacyRevision)
        if (base !== null) selectStorage(JSON.parse(base).uid, true)
        OnlineSync.recoverGuest()
      } catch { return lockStorage() }
      FriendlyView.useAccount(null)
      return start()
    }
    const signingOut = id.startsWith('!')
    $('save-status').textContent = signingOut ? '로그아웃하고 있어요…' : '기기에서 로그인 상태를 확인하고 있어요…'
    try {
      const uid = id.startsWith('{') ? JSON.parse(id).uid : signingOut ? id.slice(1) : id
      service = await import('./members-api.js')
      const current = await service.localAccount()
      if (prefers() !== id) return hideAndReload()
      if (signingOut || current !== uid) {
        if (signingOut && current === uid) await service.logout()
        // Never fall back to displaying an older member's unscoped records.
        if (!signingOut) selectStorage(uid, true)
        if (prefers() === id) commit(session, id, null)
        return hideAndReload()
      }
      if (!service.sameAccount(uid)) return hideAndReload()
      selectStorage(uid, true)
      watch(uid)
      $('save-status').textContent = ''
    } catch { return lockStorage() }
    start()
  }
  const localFailure = '기기에 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.'
  const message = error => error?.message === 'storage' ? localFailure :
    service?.errorText(error) || '온라인 연결을 확인한 뒤 다시 시도해 주세요.'
  const panel = (body, title = '내 멤버십') => show(title, `<section id="membership">${body}</section>`)
  const onScreen = () => !locked && popup.open && $('membership') && !popup.querySelector('[data-do=confirmLogout]')
  const showNote = text => {
    note = text
    if ($('sync-state')) $('sync-state').textContent = text
  }
  const label = () => member ? member.nickname + ' · 내 멤버십' : '회원 가입 · 내 골퍼 불러오기'
  const legal = (signup = false) => `<div class="member-legal amp-private">
    ${signup ? '<span>가입 후에는 회원으로 시범 서비스 참여를 확인해 주세요.</span>' : ''}
    ${window.ConsentCenter?.links() || '<a href="vendor/amplitude/privacy.html#terms" target="_blank" rel="noopener">이용약관</a> <a href="vendor/amplitude/privacy.html#privacy" target="_blank" rel="noopener">개인정보 처리방침</a>'}
  </div>`
  const usageLink = (style) => usage.available() && window.ConsentCenter
    ? `<button class="${style} amp-private" data-do="usageInfo" aria-haspopup="dialog">시범 서비스 참여 설정
      <b>${usage.consent() ? '켜짐' : '꺼짐'}</b></button>`
    : ''
  const guestParticipation = () => usage.canOfferGuestParticipation?.()
    ? `<button type="button" class="guest-participation amp-private" data-do="usageInfo" aria-haspopup="dialog">
        <span>선택</span><span>가입 없이 행동 분석과 화면 녹화에 참여</span>${icon('chevron', 16)}
      </button>`
    : ''
  const link = () => `<button class="secondary full" data-do="member"${member ? ' data-amp-block' : ''}>${icon('golf', 20)}${label()}</button>
    ${usageLink('secondary full')}
    ${window.ConsentCenter?.totalsSetting?.(usage) || ''}
    ${legal()}`
  const creator = () => `<div id="member-intro"><button data-do="member"${member ? ' data-amp-block' : ''}>${icon('golf', 19)}
    <span>${member ? member.nickname + ' · 내 멤버십' : '가입 · 로그인 · 골퍼 불러오기'}</span>${icon('chevron', 16)}</button>
    ${member ? '' : InviteGate.pendingFriend() ? '<small>골퍼를 먼저 만들고 로그인해도 돼요.</small>' :
      '<small>가입 없이 시작 가능 · 회원은 골퍼 백업과 친구 초대, 전용 배지까지</small>'}</div>`
  function paint() {
    if ($('member-intro')) $('member-intro').outerHTML = creator()
    if (member && creating === 'new') Induction.prefill(member.nickname)
    if (!creating && state.phase === 'plan') schedule()
  }
  function stage(text) {
    panel(`<p role="status">${text}</p>${logoutButton()}`)
  }
  // Before golf enrollment, a login session may exist without a golfer.
  // Never run the registered player's save-and-logout flow in that case.
  function canSwitch(verifying = false) {
    return !!user && !member && !prefers() && !syncing && !conflict && !connected &&
      (verifying || !OnlineSync.seats(user))
  }
  function switchButton(verifying = false) {
    if (!user || member || prefers()) return ''
    return canSwitch(verifying)
      ? `<button class="member-sub" data-do="memberSwitch">${verifying ? '로그아웃 · 다른 계정으로 로그인' : '다른 계정으로 로그인'}</button>`
      : '<small>진행 중인 온라인 대결과 점수 전송을 마치면 계정을 바꿀 수 있어요.</small>'
  }
  // Logging in to an existing account replaces this browser's anonymous user.
  // Its unfinished online matches cannot follow, so the guest decides first.
  const guestSeats = uid => OnlineSync.seats(uid) > 0
  const seatsNote = uid => `게스트로 진행 중인 온라인 경기 ${OnlineSync.seats(uid)}개는 이 기기에서 더 이어갈 수 없어요. ` +
    '남은 홀과 보내지 못한 점수는 친구 경기에 반영되지 않아요.'
  function seatsWarned() { usage.record('guest_match_warning_viewed') }
  function seatsLeft() { usage.record('guest_match_login_continued') }
  function leaveSeats(uid, season) {
    panel(`<div id="guest-seats" role="alert"><h3>게스트 경기를 두고 로그인할까요?</h3>
        <p>이미 가입한 계정이에요. 로그인하면 ${seatsNote(uid)}</p></div>
      <small>경기를 마치고 점수를 보낸 뒤 로그인하면 친구 경기에 빈자리가 남지 않아요.</small>
      <button class="primary" data-do="memberKeepGuest">게스트로 경기 계속하기</button>
      <button class="member-sub" data-do="memberLeaveGuest">경기를 두고 로그인</button>`)
    // The Google window may still cover this tab when its answer arrives.
    const warning = $('guest-seats')
    warning.season = season
    observeMilestone(warning, warning, seatsWarned)
  }
  async function leaveGuest() {
    if (busy || !service || !$('guest-seats')) return
    busy = true
    try {
      const season = $('guest-seats').season
      seatsLeft()
      stage('기존 계정으로 로그인하고 있어요…')
      user = await authenticate(() => service.continueLogin())
      await fetchAccount({ season, login: true })
    } catch (err) { if (onScreen()) problem(err) }
    finally { busy = false }
  }
  function keepGuest() {
    if (busy) return
    service?.cancelLogin()
    usage.record('guest_match_login_cancelled')
    popup.close()
  }
  function problem(err) {
    const setup = service?.setupIssue?.(err)
    panel(`<p role="alert">${message(err)}</p>
      ${setup ? '<small>이 기기에서 계속 키우고 친구와 링크로 대결할 수 있어요.</small>' :
        retryButton}
      ${!user && !member && service ? '<button class="member-sub" data-do="member">다른 로그인 방법</button>' : ''}
      <button class="${setup ? 'primary' : 'member-sub'}" data-do="close">이 기기에서 계속하기</button>
      ${switchButton()}${logoutButton()}`)
  }

  function snapshot() {
    if (seasonDirty) throw Error('storage')
    if (staleSeason()) throw Error('conflict')
    return CloudSeason.pack(localStorage.getItem(saveKey), OnlineSync.checkedRooms(member.uid), member.uid)
  }
  const savedNote = data => data ? '계정에 저장됨' : '골퍼를 만들면 계정에 저장돼요.'
  function baseline(version, data) {
    if (staleSeason()) throw Error('conflict')
    const next = JSON.stringify({ uid: member.uid, rev: version })
    if (localStorage.getItem(revision) !== next) localStorage.setItem(revision, next)
    rev = version
    lastData = data
    conflict = null
    connected = true
    if (seasonDirty) showNote(localFailure)
    else if (snapshot() !== data) changed()
    else showNote(savedNote(data))
  }
  function changed() {
    if (!member || !connected || conflict) return
    if (seasonDirty) return showNote(localFailure)
    showNote('기기에 저장됨 · 계정에 동기화 중…')
    clearTimeout(timeout)
    timeout = setTimeout(flush, 1200)
  }
  async function upload(data, expected) {
    const uid = member.uid
    const current = () => member?.uid === uid && prefers() === uid && service.sameAccount(uid)
    if (!current()) throw Error('identity')
    showNote('계정에 저장하는 중…')
    const audience = sameAudience()
    usage.record('cloud_save_started')
    const next = await service.writeSave(data, expected).catch(error => {
      if (current() && audience()) usage.record('cloud_save_failed')
      throw error
    })
    if (!current()) return
    if (audience()) usage.record('cloud_save_finished')
    // Even an explicit conflict resolution can outlive its dialog. Compare
    // the latest local save before showing success or scheduling another write.
    baseline(next, data)
  }
  function flush() {
    clearTimeout(timeout)
    timeout = null
    if (syncing) return syncing
    if (!connected || conflict || !member) return
    if (seasonDirty) return showNote(localFailure)
    if (!navigator.onLine) return showNote('기기에 저장됨 · 인터넷 연결 후 동기화')
    syncing = (async () => {
      try {
        const data = snapshot()
        if (!data || lastData === data) return showNote(savedNote(data))
        await upload(data, rev)
      } catch (e) {
        if (e.message === 'conflict') {
          connected = false
          conflict = true
          if (!creating && !popup.open) toast('다른 기기에 기록이 있어요. 설정에서 내 멤버십을 확인하세요.')
        }
        showNote(message(e))
      }
    })().finally(() => { syncing = null })
    return syncing
  }
  function loadCloud(cloud) {
    if (staleSeason()) return location.reload()
    const uid = member.uid
    if (uid !== prefers() || !service.sameAccount(uid)) throw Error('identity')
    const { game, graduates, rooms } = CloudSeason.parse(cloud.data, uid)
    if (OnlineSync.hasReservation()) throw Error('conflict')
    OnlineSync.checkedRooms(uid)
    const season = JSON.stringify({ game, graduates, sound })
    try {
      CloudSeason.replace(localStorage, uid, restoreKeys(uid), {
        season, book: JSON.stringify(rooms), revision: JSON.stringify({ uid, rev: cloud.rev }),
      })
    } catch {
      reportSeasonFailure()
      // If rollback itself failed, retry it behind the startup lock.
      if (localStorage.getItem(CloudSeason.journal(uid)) !== null) return hideAndReload()
      throw Error('storage')
    }
    locked = true
    connected = false
    OnlineSync.reloadMember(uid)
    usage.record('restore_finished')
    location.reload()
  }
  function choose(remote) {
    connected = false
    const info = player => player ? `${g.normalizePlayer(player.player).name} · ${player.week}주차 · Lv.${g.level(player)}` : '아직 없음'
    const other = remote && CloudSeason.parse(remote.data, member.uid)
    conflict = { remote, local: snapshot() }
    panel(`<h3>어느 골퍼를 이어갈까요?</h3>
      <p>선택한 기록으로 기기와 계정을 맞춥니다. 두 골퍼의 시즌과 온라인 대결 기록은 합쳐지지 않아요.</p>
      <div class="member-choice"><small>이 기기</small><b>${info(state)}</b>
      <button class="secondary full" data-do="memberKeep">이 기록을 계정에 저장</button></div>
      ${other ? `<div class="member-choice"><small>계정에 저장된 기록</small><b>${info(other.game)}</b>
      <button class="primary" data-do="memberRestore">이 기록으로 기기 교체</button></div>` : ''}
      <button class="member-sub" data-do="close">나중에 결정 · 동기화 보류</button>
      ${logoutButton()}`)
  }
  async function resolve(useCloud) {
    if (busy || syncing || !conflict?.local) return
    busy = true
    try {
      const { remote, local } = conflict
      if (staleSeason()) return hideAndReload()
      if (snapshot() !== local) return choose(await service.readSave())
      if (useCloud) return loadCloud(remote)
      if (remote) localStorage.setItem('gm-previous-' + member.uid, remote.data)
      syncing = upload(local, remote?.rev || 0).finally(() => { syncing = null })
      stage('계정에 저장하는 중…')
      await syncing
      if (onScreen()) card()
    } catch (e) { if (onScreen()) problem(e) }
    finally { busy = false }
  }

  function authFinished(outcome) { usage.record('auth_finished', { outcome }) }
  // A new member can dismiss the card before the participation receipt
  // arrives. Count signup separately from the actual card impression.
  let pendingSignup
  function clearSignup() { pendingSignup = null }
  function confirmSignup(event) {
    if (!pendingSignup) return
    const { uid, started } = pendingSignup
    const elapsed = Date.now() - started
    if (locked || member?.uid !== uid || prefers() !== uid || !service.sameAccount(uid) ||
        elapsed < 0 || elapsed >= 1800000 || usage.isGuest()) return clearSignup()
    if (!usage.consent()) {
      if (event?.type === 'consentchange' && !usage.choice()?.companionOnly) clearSignup()
      return
    }
    if (document.hidden || !usage.deliveryReady()) return
    clearSignup()
    usage.record('signup_completed')
  }
  // Login success here means an explicit sign-in has opened an existing,
  // participating membership. It is never a delayed guest conversion.
  function confirmLogin(profile) {
    const grant = usage.choice()
    if (!grant || grant.guest || grant.pending || !grant.time || !navigator.onLine) return
    let timeoutId
    function stop() {
      if (timeoutId) clearTimeout(timeoutId)
      window.removeEventListener('consentchange', confirmed)
      window.removeEventListener('offline', stop)
      window.removeEventListener('pagehide', stop)
    }
    function confirmed() {
      stop()
      if (locked || profile !== member || !usage.deliveryReady() || usage.isGuest() ||
          usage.choice()?.time !== grant.time) return
      authFinished('succeeded')
    }
    if (usage.deliveryReady()) return confirmed()
    timeoutId = setTimeout(stop, 60000)
    window.addEventListener('consentchange', confirmed)
    window.addEventListener('offline', stop)
    window.addEventListener('pagehide', stop)
  }
  function activeGuest() {
    const time = usage.isGuest() && usage.consent() && usage.choice()?.time
    return () => time && usage.isGuest() && usage.consent() && usage.choice()?.time === time
  }
  function activeMember() {
    const uid = member?.uid
    const time = uid && !usage.isGuest() && usage.deliveryReady() && usage.choice()?.time
    return () => time && !locked && member?.uid === uid && usage.deliveryReady() &&
      !usage.isGuest() && usage.choice()?.time === time
  }
  async function authenticate(request) {
    const current = activeGuest()
    try { return await request() }
    catch (error) {
      // The seat warning is a choice within the same pending sign-in.
      // Never turn a subsequent profile, consent or backup error into an auth failure.
      if (error?.message !== 'guest-seats' && current()) {
        const cancelled = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(error?.code)
        authFinished(cancelled ? 'cancelled' : 'failed')
      }
      throw error
    }
  }
  function seasonChoice(signup = false) {
    if (owner || !hasSeason || !savedSnapshot) return ''
    return `<label class="gd-check" data-amp-block><input id="member-season" type="checkbox" autocomplete="off">
      <span>연결 (선택)
        <small>연결하면 훈련 기록도 이어져요. ${signup ? '선택하지 않으면 새 골퍼로 시작해요.' : '지금은 이 기기에만 저장돼 있어요.'}</small>
      </span></label>`
  }
  function previewSeason(requested) {
    if (!hasSeason || owner) return
    const choice = $('member-season')
    if (!choice) return
    choice.nextElementSibling.prepend('‘' + playerName() + '’ ')
    choice.season = savedSnapshot
    choice.checked = requested === savedSnapshot
  }
  function requestedSeason() {
    const choice = $('member-season')
    return choice?.checked ? choice.season : null
  }
  function startLogin(intent) {
    const season = requestedSeason()
    if (season) usage.record('guest_season_link_requested')
    usage.record('auth_started', { intent })
    return season
  }
  // Guide only an active trial guest. Keep the hint independent of account
  // records and of the 24-hour participation receipt, including on upgrade.
  const guideKey = 'gm.signup-guide.v1'
  let guideSeen = false
  function offerSignup() {
    if (guideSeen || document.hidden || !navigator.onLine || locked || busy || owner || user ||
        task || member || prefers() || document.querySelector('dialog[open]') ||
        (creating ? creating !== 'new' : state.phase !== 'plan' || $('career').hidden) ||
        (location.hash && location.hash !== '#home') ||
        document.activeElement?.matches('input, textarea, select, [contenteditable]')) return
    const view = usage.choice()
    if (!view?.guest || view.here !== 'golf' || view.pending || !usage.consent()) return
    try {
      if (localStorage.getItem(guideKey) === '1') { guideSeen = true; return }
    } catch { return }
    const external = InviteGate.inApp()
    const carry = hasSeason && savedSnapshot
    show('무료 가입 안내', `<section id="signup-guide" class="${external ? 'external' : ''}">
      <div class="signup-cover">
        <small>GOLFER MAKER &nbsp; / &nbsp; MEMBERS</small>
        <h3>내 골퍼로 18홀 대결</h3>
        <p>골퍼를 계정에 저장하고, 다른 골퍼에게 대결을 신청하세요.</p>
      </div>
      <ol>
        <li><b>Google 또는 이메일로 인증</b>
          ${external ? '<small>지금은 앱 안에서 보고 있어요. Safari나 Chrome에서 가입해 주세요.</small>' :
            carry ? '<small>키우던 골퍼를 이어가려면 ‘연결’을 선택하세요.</small>' : ''}</li>
        <li><b>닉네임 정하기</b><small>전체 골퍼에 닉네임을 공개할지는 직접 선택해요.</small></li>
        <li><b>회원으로 시범 서비스 참여 확인</b></li>
      </ol>
      <button class="primary" data-do="memberGuideStart">${external ? '외부 브라우저로 여는 방법' : '무료 가입 · 로그인'} ${icon('arrow', 20)}</button>
      <button class="member-sub" data-do="memberGuideLater">게스트로 계속하기</button>
    </section>`)
    guideSeen = true
    try { localStorage.setItem(guideKey, '1') } catch { /* Once for this page. */ }
    usage.record('signup_guide_viewed')
  }
  function dismissSignup() {
    if (popup.open && $('signup-guide')) usage.record('signup_guide_dismissed')
  }
  function startSignup() {
    if (!popup.open || !$('signup-guide')) return
    usage.record('signup_guide_started')
    // In-app browsers need the copy instructions even if Firebase can't load.
    if (InviteGate.inApp()) return signedOut()
    return open()
  }
  function signedOut() {
    if (!document.hidden) usage.record('auth_screen_viewed')
    panel(`<div class="member-cover"><h3>어디서든 내 골퍼로</h3>
      <p>친구를 초대해 함께 완주하고 회원 배지를 모으세요.</p></div>
      ${InviteGate.inApp() ? InviteGate.guide() : `${seasonChoice()}<div class="member-methods">
        <button class="member-google" data-do="memberLogin">Google로 계속하기</button>
        <button class="secondary full" data-do="emailJoin">이메일로 가입하기</button>
      </div><button class="member-sub" data-do="memberEmail">기존 이메일로 로그인</button>`}
      <button class="member-sub" data-do="close">가입 없이 계속하기</button>
      <small>${InviteGate.inApp() ? '외부 브라우저에서는 참여를 다시 확인해요. 이곳에 저장한 게스트 기록은 자동으로 옮겨지지 않아요.' :
        '기존 회원은 가입할 때 사용한 방법을 선택하세요. 이 기기에 회원 기록이 있으면 그 기록을 먼저 열어요.'}</small>
      ${legal(true)}`)
    previewSeason()
  }

  function emailForm(mode) {
    if (busy || !service) return
    const create = mode === 'join', reset = mode === 'reset'
    const previous = $('auth-email')?.value || ''
    const requested = requestedSeason()
    const title = create ? '이메일로 가입하기' : reset ? '비밀번호 재설정' : '이메일 로그인'
    panel(`<h3>${title}</h3>
      ${create ? '<small>메일 인증 후 닉네임을 정해요. 친구에게 이메일은 보이지 않아요.</small>'
        : reset ? '<small>가입한 이메일로 비밀번호를 바꿀 수 있는 링크를 보내요.</small>' : ''}
      ${reset ? '' : seasonChoice(create)}
      <form id="member-credentials" method="post">
        <label for="auth-email">이메일</label>
        <input id="auth-email" type="email" required autocomplete="username" autocapitalize="none" spellcheck="false"
          placeholder="name@example.com" enterkeyhint="${reset ? 'send' : 'next'}">
        ${reset ? '' : `<label for="auth-password">비밀번호</label>
          <div class="member-secret">
            <input id="auth-password" type="password" required autocomplete="${create ? 'new-password' : 'current-password'}"
              ${create ? 'minlength="8" placeholder="8자 이상"' : ''} enterkeyhint="done">
            <button type="button" aria-controls="auth-password" aria-pressed="false" id="auth-reveal">보기</button>
          </div>`}
        <small id="auth-notice" role="alert"></small>
        ${create ? legal(true) : ''}
        <button type="submit" class="primary" data-do="emailSubmit">${create ? '가입하고 인증 메일 받기' : reset ? '재설정 메일 받기' : '로그인'}</button>
      </form>
      ${create || reset ? '<button class="member-sub" data-do="memberEmail">로그인으로 돌아가기</button>' :
        `<button class="secondary full" data-do="emailJoin">이메일로 가입하기</button>
        <button class="member-sub" data-do="emailReset">비밀번호 재설정</button>
        <button class="member-sub" data-do="member">다른 로그인 방법</button>`}`)
    previewSeason(requested)
    const form = $('member-credentials'), email = $('auth-email'), password = $('auth-password')
    const submit = form.querySelector('[type=submit]')
    let label = submit.textContent, warned = false, left = false
    email.value = previous
    if (password) $('auth-reveal').onclick = function () {
      const reveal = password.type === 'password'
      password.type = reveal ? 'text' : 'password'
      this.setAttribute('aria-pressed', String(reveal))
      this.textContent = reveal ? '숨기기' : '보기'
    }
    form.onsubmit = async event => {
      event.preventDefault()
      if (busy || !form.isConnected) return
      if (staleSeason()) return location.reload()
      // Joining links the guest and keeps every seat. Logging in replaces it.
      const guest = !create && !reset && service.guest()
      if (guest && !warned && guestSeats(guest)) {
        warned = true
        // As in the Google choice, keeping the match is the main action.
        label = submit.textContent = '경기를 두고 로그인'
        submit.className = 'secondary full'
        $('auth-notice').textContent = '기존 계정으로 로그인하면 ' + seatsNote(guest)
        submit.insertAdjacentHTML('beforebegin',
          '<button type="button" class="primary" data-do="memberKeepGuest">게스트로 경기 계속하기</button>')
        seatsWarned()
        return
      }
      if (warned && !left) {
        left = true
        seatsLeft()
      }
      busy = true
      const controls = $('membership').querySelectorAll('input,button')
      controls.forEach(control => { control.disabled = true })
      $('auth-notice').textContent = ''
      submit.setAttribute('aria-busy', 'true')
      submit.textContent = reset ? '메일 보내는 중…' : create ? '가입하는 중…' : '로그인 중…'
      try {
        if (reset) {
          const current = activeGuest()
          let outcome = 'failed'
          try {
            await service.resetPassword(email.value.trim())
            outcome = 'succeeded'
          } finally {
            if (current()) usage.record('password_reset_requested', { outcome })
          }
          if (onScreen() && form.isConnected) panel(`<h3 id="reset-sent">메일함을 확인해 주세요</h3>
            <p>가입된 주소라면 재설정 링크가 도착해요. 스팸함도 확인해 주세요.</p>
            <button class="primary" data-do="memberEmail">이메일 로그인</button>`)
          return
        }
        const season = startLogin(create ? 'email_signup' : 'email_login')
        user = await authenticate(() => service.emailLogin(email.value.trim(), password.value, create))
        if (onScreen()) stage(create ? '인증 메일을 보내고 있어요…' : '골퍼를 확인하고 있어요…')
        await fetchAccount({ send: create, season, login: !create })
      } catch (error) {
        if (!onScreen()) return
        if (!form.isConnected) return problem(error)
        controls.forEach(control => { control.disabled = false })
        submit.removeAttribute('aria-busy')
        submit.textContent = label
        $('auth-notice').textContent = message(error)
      } finally {
        if (password) password.value = ''
        busy = false
      }
    }
  }

  function verification(address, warning = '', season = null) {
    panel(`<div id="email-verification" data-amp-block>
        <h3>이메일을 인증해 주세요</h3>
        <strong id="verify-address"></strong>
        <p>메일 속 링크를 누른 뒤 이 화면으로 돌아와 아래 버튼을 눌러 주세요.</p>
        <small>메일이 보이지 않으면 스팸함을 확인하세요.</small>
      </div>
      <small id="auth-notice" role="status"></small>
      <button class="primary" data-do="emailVerify">인증 완료 · 계속하기</button>
      <button class="secondary full" data-do="emailResend">인증 메일 다시 받기</button>
      ${switchButton(true)}
      <button class="member-sub" data-do="close">나중에 인증하기</button>`)
    // Keep the player's choice only for this attempt. An email retry can
    // reuse the panel, but a reload or account switch cannot reuse the choice.
    if (season) $('email-verification').linkRequest = { uid: user, season }
    const hint = part => (part?.length > 1 ? [...part][0] : '') + '•••'
    const [name, domain] = address.split('@')
    $('verify-address').textContent = hint(name) + '@' + hint(domain)
    $('auth-notice').textContent = warning
  }
  async function verify(resend) {
    const panel = $('email-verification')
    if (busy || !panel) return
    const notice = $('auth-notice')
    const controls = $('membership').querySelectorAll('button')
    controls.forEach(control => { control.disabled = true })
    busy = true
    notice.textContent = resend ? '메일을 보내고 있어요…' : '인증을 확인하고 있어요…'
    try {
      if (resend) {
        await service.sendVerification()
        notice.textContent = '인증 메일을 다시 보냈어요.'
      } else {
        user = await service.checkVerification()
        const request = panel.linkRequest
        const keep = panel.isConnected && request?.uid === user && request?.season === savedSnapshot
        await fetchAccount({ season: keep ? request.season : null })
      }
    } catch (error) { notice.textContent = message(error) }
    finally {
      controls.forEach(control => { control.disabled = false })
      busy = false
    }
  }
  // These private honors follow the same retained scorecards as the club.
  // No badge is written into an account, shared link or gameplay state.
  function honor(uid, compact = false) {
    if (!uid || uid !== member?.uid) return ''
    const groups = ClubCup.groups(OnlineSync.rooms().filter(room => room.uid === uid))
    const most = Math.max(0, ...groups.map(group => group.rounds.length))
    const now = Date.now()
    const champion = groups.some(group => ClubCup.season(group, now).archive.some(month =>
      month.champions.some(winner => winner.id === uid)))
    const [symbol, title, goal] = champion
      ? ['trophy', '월례회 챔피언', '지난 월례회에서 1위를 차지했어요. 공동 1위도 포함해요.']
      : most >= 3 ? ['medal', '클럽 레귤러', '다음 목표는 월례회 1위예요. 매달 말에 결정돼요.']
      : most ? ['pair', '라운드 파트너', `같은 멤버로 3경기를 완주하면 클럽 레귤러 · ${most}/3`]
      : ['flag', '첫 티오프', '온라인 3홀을 다 함께 마치면 라운드 파트너가 돼요.']
    return `<aside class="member-honor" data-tier="${symbol}">
      <span>${icon(symbol, compact ? 18 : 23)}</span>
      <div><strong>${title}</strong>${compact ? '' : `<small>${goal}</small>`}</div>
    </aside>`
  }

  // Saving and updating invitations replace the DOM (and sometimes the
  // profile object) without leaving the same membership card.
  const cardVisits = new WeakMap()
  function card(created = false) {
    const p = member
    if (!p) return
    const previous = popup.open && cardVisits.get($('member-card'))
    const visit = previous?.uid === p.uid ? previous : { uid: p.uid, created }
    const friends = InviteGate.pendingFriend() ? '받은 친구 초대 보기' : '내 친구 · 초대하기'
    const player = state.player || (creating && draft)
    panel(`<div id="member-card">
        <small>GOLFER MAKER &nbsp; / &nbsp; MEMBER</small>
        <div>${player ? `<img src="${portrait(player)}" alt="">` : ''}
        <span><b>${p.nickname}</b><small>${hasSeason ? playerName() + ' · Lv.' + g.level(state) : '첫 시즌 준비 중'}</small></span></div>
        <span>GM &nbsp; ${p.number.slice(0,4)} ${p.number.slice(4)}</span>
        ${honor(p.uid)}</div>
      ${created ? '<strong class="member-welcome">가입 완료 · 환영합니다!</strong>' : ''}
      <p id="sync-state" role="status">${seasonDirty ? localFailure : note}</p>
      ${creating ? '<button class="primary" data-do="close">골퍼 만들기</button>' :
        `<button class="primary" data-do="social" data-task="${SocialView.pending() ? 'friends' : 'none'}">${friends} ${icon('pair',21)}</button>`}
      <small>배지는 보관 중인 온라인 경기로 정해져요. 나에게만 보이며 능력치에는 영향이 없어요.</small>
      <button class="member-line" data-do="memberBackup">지금 저장하기 ${icon('chevron',18)}</button>
      ${p.changes ? '' : '<button class="member-line" data-do="memberRename">닉네임 변경 <small>1회 가능</small></button>'}
      <button class="member-line" data-do="memberToggle" aria-pressed="${p.accepts}">친구 신청과 대결 초대 <b>${p.accepts ? '받기' : '받지 않기'}</b></button>
      ${usageLink('member-line')}
      ${logoutButton()}`)
    // The shared observer rechecks covered cards on consent and visibility
    // changes. Keeping its key across redraws also prevents double counting.
    const element = $('member-card')
    cardVisits.set(element, visit)
    if (!usage.isGuest() && !$('consent-center')?.open && window.ConsentCenter?.pending(usage)) usageInfo()
    observeMilestone(element, visit, () => {
      usage.record('member_card_viewed')
      if (visit.created) usage.record('membership_activated')
    }, () => !locked && popup.open && member === p && !$('consent-center')?.open &&
      navigator.onLine && usage.consent() && !usage.isGuest() && usage.deliveryReady())
  }

  function usageInfo() {
    if (usage.available()) window.ConsentCenter?.open(usage)
  }
  // This path must work without the consent script or any browser storage.
  // A retry restores the normal sign-in and consent checks from the beginning.
  function pauseIfUnavailable() {
    const issue = usage.participationIssue()
    if (!issue) return false
    if ($('participation-recovery')?.open) return true
    usage.reset()
    const dialog = document.createElement('dialog')
    dialog.id = 'participation-recovery'
    dialog.className = 'amp-private'
    dialog.setAttribute('aria-labelledby', 'participation-title')
    dialog.setAttribute('aria-describedby', 'participation-help')
    const hint = issue === 'storage'
      ? '이 브라우저에서 사이트 데이터 저장을 허용한 뒤 다시 시도해 주세요.'
      : '참여 설정 화면을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'
    dialog.innerHTML = `<div class="dialog-head"><h2 id="participation-title">참여 설정을 확인할 수 없어요</h2></div>
      <div class="content">
        <p id="participation-help">${hint} 그동안 게임과 분석 전송은 멈춰 있어요.</p>
        <button type="button" class="primary" id="participation-retry">다시 시도</button>
        <div class="member-legal"><a id="participation-exit" href="vendor/amplitude/privacy.html#rights" rel="noreferrer">게임 나가기 · 개인정보 관리와 문의</a></div>
      </div>`
    dialog.oncancel = event => event.preventDefault()
    dialog.querySelector('#participation-retry').onclick = () => location.reload()
    document.body.append(dialog)
    dialog.showModal()
    return true
  }
  // Keep the shared Firebase sign-in for a later email check or nickname
  // attempt. Outside enrollment a player without a golf account is a guest.
  // The previous guest grant was cleared on login and must not be restored.
  const isGuest = () => !owner && !member && (!user || !onScreen())
  function requireParticipation() {
    if (pauseIfUnavailable()) return true
    if (locked || usage.isGuest() || usage.consent() || !window.ConsentCenter?.pending(usage)) return false
    // The shared client defers notices behind open dialogs. A withdrawal
    // must also pause a training or match dialog without discarding it.
    if (!document.hidden && !$('consent-center')?.open) usageInfo()
    return true
  }
  function guardAction(event) {
    if (event.target.closest?.('#consent-center, #participation-recovery')) return
    // Firebase may have restored this device's identity while the member
    // profile is still unreachable. Keep account recovery available, but
    // don't mistake the absence of an analytics identity for permission.
    if (!requireParticipation()) {
      if (!owner || member || !usage.configured) return
      if (event.target.closest?.('#membership, [data-do=member], [data-do=settings], [data-do=close]')) return
      if (prefers() === owner && service.sameAccount(owner) && usage.localParticipation(owner)) return
      if (event.type === 'click') {
        panel('<p role="alert">온라인에서 회원 참여 동의를 확인한 뒤 계속할 수 있어요.</p>' + retryButton + logoutButton())
      }
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function paintUsage() {
    for (const offer of document.querySelectorAll('.guest-participation')) {
      offer.hidden = !usage.canOfferGuestParticipation?.()
    }
    for (const status of document.querySelectorAll('[data-do="usageInfo"] b')) {
      status.textContent = usage.consent() ? '켜짐' : '꺼짐'
    }
  }

  async function reconcile(interactive, created) {
    // The first upload already checks for a pre-existing save transactionally.
    // A returning account must still read the server before choosing a golfer.
    const cloud = created ? null : await service.readSave()
    if (cloud) CloudSeason.parse(cloud.data, member.uid)
    if (staleSeason()) return location.reload()
    if (seasonDirty && interactive && !creating) save()
    const local = snapshot()
    const base = JSON.parse(localStorage.getItem(revision) || 'null')
    const action = CloudSeason.decision(local, cloud, base, member.uid)
    if (action === 'restore') return loadCloud(cloud)
    if (action === 'choose') {
      connected = false
      conflict = true
      if (interactive && onScreen()) choose(cloud)
      else {
        showNote('두 기기의 기록을 확인해 주세요.')
        if (!creating && !popup.open) toast('설정에서 이어갈 골퍼를 선택해 주세요.')
      }
      return
    }
    baseline(cloud?.rev ?? 0, cloud?.data ?? null)
    if (action === 'upload') {
      const upload = flush()
      if (!created) await upload
    }
    if (interactive && onScreen()) {
      if (!created && !creating && InviteGate.pendingFriend()) InviteGate.receiveFriend()
      else card(created)
    }
  }
  // A new account may start with an empty season.
  // Continue only the fresh signup flow in this tab, never a save upload or publication.
  const welcomeKey = 'gm-welcome'
  function resumeWelcome(uid) {
    try {
      const pending = JSON.parse(sessionStorage.getItem(welcomeKey))
      sessionStorage.removeItem(welcomeKey)
      if (pending?.uid === uid && Number.isSafeInteger(pending.at) && Date.now() >= pending.at &&
          Date.now() - pending.at < 120000) return pending.at
    } catch {}
  }
  async function activate(profile, interactive, { created = false, listNickname = false, season = null, login = false, restoredMember }) {
    if (locked || profile.uid !== user || !service.sameAccount(user) ||
        prefers() !== owner || staleSeason()) return hideAndReload()
    if (!member || member.uid !== profile.uid) usage.clearGuest({ restoredMember })
    if (!owner) {
      try {
        // Login alone never moves a device's guest season. The preview
        // applies only to the exact save and this authentication attempt.
        selectStorage(user, false, !!season && season === savedSnapshot)
        watch(user)
        if (savedSnapshot !== localStorage.getItem(saveKey)) {
          if (created) {
            locked = true
            member = profile
            show('가입 완료', '<section id="membership"><p role="status">기기 기록은 따로 두고 내 계정을 열고 있어요…</p></section>', false)
            await GolferDirectory.activate(profile.uid, true, listNickname)
            try { sessionStorage.setItem(welcomeKey, JSON.stringify({ uid: profile.uid, at: Date.now() })) } catch {}
          }
          return hideAndReload()
        }
      } catch {
        if (prefers() !== owner) return hideAndReload()
        return lockStorage()
      }
    }
    member = profile
    connected = false
    const welcome = resumeWelcome(profile.uid)
    if (created || welcome) pendingSignup = { uid: profile.uid, started: welcome || Date.now() }
    usage.activate()
    confirmSignup()
    if (login) confirmLogin(profile)
    requireParticipation()
    // Do not attribute enrollment to a guest or replay after a later opt-in.
    if (created && profile.uid === user && usage.consent()) usage.record('membership_created')
    paint()
    SocialView.start()
    // Registration and the optional listing are separate operations. Never
    // hold up the membership card or cloud restoration for a directory write.
    GolferDirectory.activate(profile.uid, created, listNickname)
    await reconcile(interactive, created)
    if (locked) return
    if (welcome) {
      // Opening a new modal above the mandatory notice would make its
      // controls inert. Recheck the signed-in owner after the notice closes.
      const showWelcome = () => {
        if (locked || popup.open || conflict || member !== profile ||
            prefers() !== profile.uid || !service.sameAccount(profile.uid)) return
        if (usage.configured && !usage.consent()) return
        card(true)
      }
      const notice = $('consent-center')
      if (notice?.open) notice.addEventListener('close', showWelcome, { once: true })
      else showWelcome()
    }
    OnlineSync.refresh(true)
    if (connected && !creating) Arena.refresh(null, true)
  }
  async function fetchAccount({ send = false, season = null, login = false, restoredMember } = {}) {
    if (user && !member) {
      usage.clearGuest({ restoredMember })
      paintUsage()
      // Authentication may finish after the player dismissed the form.
      if (!onScreen()) requireParticipation()
    }
    const pending = service.pendingEmail?.()
    if (pending) {
      let warning = ''
      if (send) {
        try { await service.sendVerification() }
        catch (error) { warning = message(error) }
      }
      if (onScreen()) verification(pending, warning, season)
      return
    }
    const profile = await service.getProfile(user)
    if (!profile) {
      if (onScreen()) editor(false, season)
      return
    }
    await activate(profile, !!onScreen(), { season, login, restoredMember })
  }
  function initialize() {
    if (task) return task
    const current = member ? activeMember() : activeGuest()
    task = (async () => {
      await OnlineSync.setup
      if (!OnlineSync.configured()) {
        if (onScreen()) panel(`<div id="member-pending"><h3>온라인 멤버십 준비 중</h3>
          <p>지금은 기기에 저장하며 플레이할 수 있어요. 친구 대결에서 3홀을 치고 링크로 결과를 주고받으세요.</p></div>
          <button class="primary" data-do="close">계속하기</button>`)
        return
      }
      service = await import('./members-api.js')
      user = await service.ready()
      if (owner && owner !== user) return hideAndReload()
      if (user) await fetchAccount({ restoredMember: owner === user && prefers() === user ? user : undefined })
      else if (onScreen()) signedOut()
    })().catch(e => {
      if (onScreen()) {
        problem(e)
        if (current()) usage.record('operation_failed')
      } else showNote(message(e))
    }).finally(() => { task = null })
    return task
  }
  function open() {
    if (syncing && conflict) return stage('계정에 저장하는 중…')
    if (member && connected && !conflict) return card()
    if (enrolling) return stage('회원번호를 발급하고 있어요…')
    stage('회원 정보를 확인하고 있어요…')
    return initialize()
  }
  async function login() {
    if (busy || !service) return
    busy = true
    const season = startLogin('google')
    try {
      const handshake = authenticate(() => service.login(guestSeats))
      stage('Google 로그인을 기다리고 있어요…')
      user = await handshake
      await fetchAccount({ season, login: true })
    } catch (err) {
      if (err.message !== 'guest-seats') { if (onScreen()) problem(err) }
      else if (onScreen()) leaveSeats(service.guest(), season)
      else service.cancelLogin()
    }
    finally { busy = false }
  }

  async function switchAccount() {
    const verifying = !!$('email-verification')
    if (busy || task || !canSwitch(verifying) || (!verifying && staleSeason())) return
    if (verifying && guestSeats(user) && !window.confirm(
      `진행 중인 온라인 경기 ${OnlineSync.seats(user)}개를 이 기기에 따로 보관하고 로그아웃할까요?\n` +
      '남은 홀과 미전송 점수를 이어가려면 이 기기에서 같은 계정으로 로그인하고 이메일 인증과 가입을 마쳐야 해요.'
    )) return
    busy = true
    try {
      // A linked email may still own its old anonymous seats. Separate them
      // before ending Auth, without registering a golfer or moving the season.
      if (verifying) {
        if (!service.sameAccount(user)) return hideAndReload()
        OnlineSync.migrateSeats(user)
      }
      OnlineSync.useAccount(null)
      stage('로그아웃하고 있어요…')
      await service.logout()
      user = null
      paintUsage()
      if (onScreen()) signedOut()
    } catch (error) {
      if (!onScreen()) return
      if (verifying && user) {
        if (!service.sameAccount(user)) return hideAndReload()
        const address = service.pendingEmail()
        if (address) return verification(address, '로그아웃하지 못했어요. ' + message(error))
      }
      problem(error)
    }
    finally { busy = false }
  }

  function editor(rename, requested = null) {
    panel(`<h3>${rename ? '새 닉네임 정하기' : '골퍼 메이커 가입'}</h3>
      <p>${rename ? '한 번만 바꿀 수 있어요. 선수 이름은 유지돼요.' : '다른 골퍼와 경기할 닉네임을 정해 주세요. 선수 이름과 달라도 돼요.'}</p>
      <label for="member-name">한글·영문·숫자 2~8자</label>
      <input id="member-name" autocomplete="off" maxlength="8" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      <small id="member-error" role="alert" hidden></small>
      <small id="member-check" role="status"></small>
      <div id="member-suggestions"></div>
      ${rename ? '' : `${seasonChoice(true)}
        <label class="gd-check" data-amp-block><input type="checkbox" id="member-listing">
        <span>전체 골퍼에 닉네임 공개 (선택)
          <small>친구가 아닌 회원도 나를 찾고 대결을 신청할 수 있어요. 실력과 기록은 비공개예요.</small>
          <small>${GolferDirectory.disclosure}</small>
        </span></label>
        <small>선택하지 않으면 전체 골퍼에 자동 대결명으로 표시돼요. 상대가 신청한 경기를 수락하면 서로 회원 닉네임을 확인할 수 있어요. 초대는 내 멤버십에서 끌 수 있어요.</small>
        ${legal(true)}`}
      <button class="primary" data-do="memberRegister" disabled>${rename ? '이 이름으로 변경' : '회원 가입하기'}</button>
      ${rename ? '' : `<button class="member-sub" data-do="close">나중에 가입하기</button>
        ${switchButton()}`}`)
    const input = $('member-name')
    const submit = popup.querySelector('[data-do=memberRegister]')
    if (!rename) previewSeason(requested)
    const name = () => input.value.normalize().trim()
    const label = submit.textContent
    let debounce, checkVersion = 0
    const error = (e, value) => {
      if (!input.isConnected || value !== name()) return
      $('member-error').textContent = message(e)
      $('member-error').hidden = false
      $('member-check').textContent = ''
      submit.disabled = e.message === 'taken' || !service.validName(value)
      if (e.message === 'taken') {
        const base = value.slice(0, 5)
        for (const n of [72, 81, 99]) {
          const option = document.createElement('button')
          option.textContent = base + n
          option.onclick = () => { input.value = option.textContent; check() }
          $('member-suggestions').append(option)
        }
      }
    }
    function check() {
      clearTimeout(debounce)
      const version = ++checkVersion
      const value = name()
      $('member-error').hidden = true
      $('member-check').textContent = ''
      $('member-suggestions').replaceChildren()
      submit.disabled = true
      if (value.length < 2) return
      if (!service.validName(value)) return error(Error('nickname'), value)
      // The live hint is optional. Registration itself checks availability
      // atomically, even if the player presses the button right away.
      submit.disabled = rename
      $('member-check').textContent = '닉네임 확인 중…'
      debounce = setTimeout(async () => {
        if (!input.isConnected || version !== checkVersion) return
        try {
          if (rename && value === member.nickname) {
            if (input.isConnected && name() === value) $('member-check').textContent = '현재 닉네임이에요.'
            return
          }
          const sameKey = rename && value.toLowerCase() === member.key
          if (!sameKey) {
            const current = activeMember()
            let outcome = 'failed'
            try {
              if (!await service.nicknameAvailable(value)) throw Error('taken')
              outcome = 'succeeded'
            } finally {
              if (current() && onScreen() && input.isConnected && version === checkVersion && name() === value)
                usage.record('nickname_checked', { outcome })
            }
          }
          if (version !== checkVersion || !input.isConnected || name() !== value) return
          $('member-check').textContent = '사용할 수 있는 닉네임이에요.'
          submit.disabled = false
        } catch (e) { if (version === checkVersion) error(e, value) }
      }, 350)
    }
    input.addEventListener('input', check)
    input.addEventListener('keydown', e => {
      if (!rename && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit.click()
    })
    if (!rename && hasSeason && requestedSeason()) { input.value = playerName().replaceAll(' ', ''); check() }
    submit.onclick = async () => {
      if (submit.disabled || busy) return
      const value = name()
      clearTimeout(debounce)
      checkVersion++
      const link = $('member-season')
      const season = requestedSeason()
      if (link) link.disabled = true
      const listing = $('member-listing')
      const listNickname = !!listing?.checked
      if (listing) listing.disabled = true
      busy = input.disabled = submit.disabled = true
      enrolling = !rename
      submit.setAttribute('aria-busy', 'true')
      submit.textContent = rename ? '닉네임 변경 중…' : '회원번호 발급 중…'
      $('member-check').textContent = rename ? '' : '닉네임과 회원번호를 확인하고 있어요.'
      $('member-error').hidden = true
      const options = popup.querySelectorAll('#membership .member-sub')
      options.forEach(button => { button.disabled = true })
      try {
        if (rename) {
          const current = activeMember()
          const previous = member.nickname
          try {
            member = await service.rename(value)
          } catch (error) {
            if (current()) usage.record('nickname_change_failed')
            throw error
          }
          if (previous !== member.nickname && current()) usage.record('nickname_changed')
          paint()
          if (onScreen()) card()
        } else {
          const { profile, created } = await service.register(value)
          await activate(profile, true, { created, listNickname, season: created ? season : null })
        }
      } catch (e) {
        input.disabled = false
        if (listing) listing.disabled = false
        if (link) link.disabled = false
        submit.removeAttribute('aria-busy')
        submit.textContent = label
        options.forEach(button => { button.disabled = false })
        if ((member || !input.isConnected) && onScreen()) problem(e)
        else error(e, value)
      } finally { busy = enrolling = false }
    }
  }

  function logout() {
    if (!owner || locked || prefers() !== owner) return hideAndReload()
    // A Firebase sign-out can outlive this tab. Persist the lock before
    // leaving, and finish sign-out on launch without rendering the season.
    try { localStorage.setItem(session, '!' + owner) }
    catch {
      return panel('<p role="alert">로그아웃하지 못했어요. 기기 저장 공간을 확인하고 다시 시도해 주세요.</p>' + logoutButton())
    }
    clearTimeout(timeout)
    connected = false
    SocialView.stop()
    hideAndReload()
  }
  function listen() {
    window.addEventListener('consentchange', confirmSignup)
    window.addEventListener('offline', clearSignup)
    window.addEventListener('pagehide', clearSignup)
    document.addEventListener('visibilitychange', confirmSignup)
    window.addEventListener('consentchange', requireParticipation)
    window.addEventListener('pageshow', requireParticipation)
    document.addEventListener('visibilitychange', requireParticipation)
    // A tap can reach the page before the storage event from another tab.
    for (const type of ['pointerdown', 'keydown', 'click', 'submit']) window.addEventListener(type, guardAction, true)
    window.addEventListener('consentchange', paintUsage)
    window.addEventListener('online', paintUsage)
    document.addEventListener('visibilitychange', paintUsage)
    window.addEventListener('consentchange', GolferDirectory.paintOffer)
    window.addEventListener('pageshow', checkSession)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession() })
    if (prefers()) initialize()
    else usage.activate()
    popup.addEventListener('close', () => {
      if (!popup.open && $('auth-password')) $('auth-password').value = ''
      if (!popup.open) {
        paintUsage()
        requireParticipation()
      }
    })
    window.addEventListener('storage', event => {
      paintUsage()
      if (event.key === session || event.key === null) {
        usage.clearGuest()
        hideAndReload()
      }
    })
    window.addEventListener('online', () => {
      if (prefers() && !connected && !syncing) initialize()
      else flush()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush()
      else if (connected && !popup.open && !creating) Arena.refresh(null, true)
    })
  }
  return {
    // Check the optimistic revision before publishing an entry to other members.
    async syncArena(owner) {
      try {
        if (syncing) await syncing
        await flush()
        return member?.uid === owner && connected && !conflict && prefers() === owner && snapshot() === lastData
      } catch { return false }
    },
    updating: () => !!(busy || task || syncing || timeout || conflict),
    profile: () => member, api: () => service, localOwner: () => owner, isGuest,
    creator, guestParticipation, changed, open, link, listen, honor, prepare, pauseIfUnavailable,
    offerSignup, dismissSignup,
    actions: {
      memberGuideStart: startSignup, memberGuideLater: () => { dismissSignup(); popup.close() },
      usageInfo,
      member: open, memberLogin: login,
      memberEmail: () => emailForm('login'), emailJoin: () => emailForm('join'),
      emailReset: () => emailForm('reset'), emailSubmit: () => {},
      emailResend: () => verify(true), emailVerify: () => verify(false),
      memberRetry: () => locked ? location.reload() : open(), memberSwitch: switchAccount,
      memberLeaveGuest: leaveGuest, memberKeepGuest: keepGuest,
      memberRename: () => editor(true), memberRegister: () => {},
      memberKeep: () => resolve(false), memberRestore: () => resolve(true),
      memberToggle: async () => {
        if (busy) return
        busy = true
        const current = activeMember()
        try {
          member = await service.setInvites(!member.accepts)
          if (current()) usage.record('invitation_preference_saved')
          if (onScreen()) card()
        } catch (err) {
          if (current()) usage.record('invitation_preference_failed')
          if (onScreen()) problem(err)
        }
        finally { busy = false }
      },
      memberBackup: async () => {
        if (seasonDirty && !creating) save()
        if (seasonDirty) return showNote(localFailure)
        if (conflict || !connected) return open()
        if (syncing) await syncing
        await flush()
        if (onScreen()) card()
      },
      memberLogout: () => {
        usage.record('logout_requested')
        flush() // Best effort only. An unavailable server must never block locking this device.
        panel(`<h3>로그아웃할까요?</h3><p>계정에 아직 저장되지 않은 기록은 이 기기에서 같은 계정으로 로그인해야 이어갈 수 있어요.</p>
          <button class="primary" data-do="confirmLogout">기록을 잠그고 로그아웃</button>
          <button class="member-sub" data-do="member">돌아가기</button>`)
      },
      confirmLogout: logout,
    },
  }
})()
