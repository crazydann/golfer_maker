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
  function selectStorage(uid, restoring) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw Error('identity')
    const keys = restoreKeys(uid)
    const destination = keys.season
    revision = keys.revision
    // The book loads before Firebase. Recover this owner's interrupted
    // replacement before readSeason or any sync listeners can see half of it.
    if (service.sameAccount(uid) && CloudSeason.recover(localStorage, uid, keys)) OnlineSync.reloadMember(uid)
    // Old releases kept the open member season and link matches in the
    // guest slots. Move each once, before allowing access to either profile.
    const legacy = restoring && !localStorage.getItem(revision)
    const base = legacy && localStorage.getItem(legacyRevision)
    if (base && JSON.parse(base).uid !== uid) throw Error('identity')
    const local = localStorage.getItem(guestSeason)
    const saved = localStorage.getItem(destination)
    if (legacy && saved && local && saved !== local) throw Error('conflict')
    if (!restoring && savedSnapshot !== local) throw Error('conflict')
    const move = local && (legacy || !restoring && !saved)
    // Keep the original golfer until all necessary writes have succeeded.
    if (move) localStorage.setItem(destination, local)
    if (legacy) FriendlyView.useAccount(uid, true)
    if (!localStorage.getItem(revision)) {
      localStorage.setItem(revision, base || JSON.stringify({ uid, rev: 0 }))
    }
    if (!restoring) localStorage.setItem(session, uid)
    if (move) localStorage.removeItem(guestSeason)
    if (legacy) localStorage.removeItem(legacyRevision)
    else FriendlyView.useAccount(uid)
    saveKey = destination
  }
  function watch(uid) {
    owner = uid
    unwatch?.()
    unwatch = service.watchAccount?.(uid, hideAndReload)
  }
  async function prepare(start) {
    const id = prefers()
    if (!id) {
      FriendlyView.useAccount(null)
      return start()
    }
    const signingOut = id.startsWith('!')
    const uid = signingOut ? id.slice(1) : id
    $('save-status').textContent = signingOut ? '로그아웃하고 있어요…' : '기기에서 로그인 상태를 확인하고 있어요…'
    try {
      service = await import('./members-api.js')
      const current = await service.localAccount()
      if (prefers() !== id) return hideAndReload()
      if (signingOut || current !== uid) {
        if (signingOut && current === uid) await service.logout()
        // Never fall back to displaying an older member's unscoped records.
        if (!signingOut) selectStorage(uid, true)
        if (prefers() === id) localStorage.removeItem(session)
        return hideAndReload()
      }
      selectStorage(uid, true)
      watch(uid)
      $('save-status').textContent = ''
    } catch {
      locked = true
      show('내 멤버십', '<section id="membership"><p role="alert">기록을 보호하기 위해 화면을 잠갔어요. 연결과 기기 저장 공간을 확인하고 다시 시도해 주세요.</p>' + retryButton + '</section>', false)
      return
    }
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
  const link = () => `<button class="secondary full" data-do="member"${member ? ' data-amp-block' : ''}>${icon('golf', 20)}${label()}</button>
    ${usageLink('secondary full')}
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
  function canSwitch() {
    return !!user && !member && !prefers() && !syncing && !conflict && !connected &&
      !OnlineSync.seats(user)
  }
  function switchButton() {
    if (!user || member || prefers()) return ''
    return canSwitch()
      ? '<button class="member-sub" data-do="memberSwitch">다른 계정으로 로그인</button>'
      : '<small>진행 중인 온라인 대결과 점수 전송을 마치면 계정을 바꿀 수 있어요.</small>'
  }
  // Logging in to an existing account replaces this browser's anonymous user.
  // Its unfinished online matches cannot follow, so the guest decides first.
  const guestSeats = uid => OnlineSync.seats(uid) > 0
  const seatsNote = uid => `게스트로 진행 중인 온라인 경기 ${OnlineSync.seats(uid)}개는 이 기기에서 더 이어갈 수 없어요. ` +
    '남은 홀과 보내지 못한 점수는 친구 경기에 반영되지 않아요.'
  function seatsWarned() { usage.record('guest_match_warning_viewed') }
  function seatsLeft() { usage.record('guest_match_login_continued') }
  function leaveSeats(uid) {
    panel(`<div id="guest-seats" role="alert"><h3>게스트 경기를 두고 로그인할까요?</h3>
        <p>이미 가입한 계정이에요. 로그인하면 ${seatsNote(uid)}</p></div>
      <small>경기를 마치고 점수를 보낸 뒤 로그인하면 친구 경기에 빈자리가 남지 않아요.</small>
      <button class="primary" data-do="memberKeepGuest">게스트로 경기 계속하기</button>
      <button class="member-sub" data-do="memberLeaveGuest">경기를 두고 로그인</button>`)
    // The Google window may still cover this tab when its answer arrives.
    const warning = $('guest-seats')
    observeMilestone(warning, warning, seatsWarned)
  }
  async function leaveGuest() {
    if (busy || !service || !$('guest-seats')) return
    busy = true
    try {
      seatsLeft()
      stage('기존 계정으로 로그인하고 있어요…')
      user = await service.continueLogin()
      await fetchAccount()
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

  function authStarted() { usage.record('auth_started') }
  function signedOut() {
    if (!document.hidden) usage.record('auth_screen_viewed')
    panel(`<div class="member-cover"><small>GOLFER MAKER</small><h3>어디서든 내 골퍼로</h3>
      <p>내 골퍼를 계정에 저장하고 닉네임으로 친구를 초대하세요. 함께 완주하면 회원 카드의 배지가 바뀌어요.</p></div>
      ${legal(true)}
      ${InviteGate.inApp() ? InviteGate.guide() : `<div class="member-methods">
        <button class="member-google" data-do="memberLogin">Google로 계속하기</button>
        <button class="secondary full" data-do="memberEmail">이메일로 계속하기</button>
      </div>`}
      <button class="member-sub" data-do="close">가입 없이 계속하기</button>
      <small>기존 회원은 가입할 때 사용한 방법을 선택하세요.</small>`)
  }

  function emailForm(mode) {
    if (busy || !service) return
    const create = mode === 'join', reset = mode === 'reset'
    const previous = $('auth-email')?.value || ''
    const title = create ? '이메일로 가입하기' : reset ? '비밀번호 재설정' : '이메일 로그인'
    panel(`<h3>${title}</h3>
      ${create ? '<small>메일 인증 후 닉네임을 정해요. 친구에게 이메일은 보이지 않아요.</small>'
        : reset ? '<small>가입한 이메일로 비밀번호를 바꿀 수 있는 링크를 보내요.</small>' : ''}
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
          await service.resetPassword(email.value.trim())
          if (onScreen() && form.isConnected) panel(`<h3 id="reset-sent">메일함을 확인해 주세요</h3>
            <p>가입된 주소라면 재설정 링크가 도착해요. 스팸함도 확인해 주세요.</p>
            <button class="primary" data-do="memberEmail">이메일 로그인</button>`)
          return
        }
        authStarted()
        user = await service.emailLogin(email.value.trim(), password.value, create)
        if (onScreen()) stage(create ? '인증 메일을 보내고 있어요…' : '골퍼를 확인하고 있어요…')
        await fetchAccount(create)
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

  function verification(address, warning = '') {
    panel(`<div id="email-verification">
        <h3>이메일을 인증해 주세요</h3>
        <strong id="verify-address"></strong>
        <p>메일 속 링크를 누른 뒤 이 화면으로 돌아와 아래 버튼을 눌러 주세요.</p>
        <small>메일이 보이지 않으면 스팸함을 확인하세요.</small>
      </div>
      <small id="auth-notice" role="status"></small>
      <button class="primary" data-do="emailVerify">인증 완료 · 계속하기</button>
      <button class="secondary full" data-do="emailResend">인증 메일 다시 받기</button>
      ${switchButton()}
      <button class="member-sub" data-do="close">나중에 인증하기</button>`)
    $('verify-address').textContent = address
    $('auth-notice').textContent = warning
  }
  async function verify(resend) {
    if (busy || !$('email-verification')) return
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
        await fetchAccount()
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

  let checkVisibleCard
  function card(created = false) {
    const p = member
    if (!p) return
    const firstView = !popup.open || !$('member-card')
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
    if (!firstView) return

    // Firestore can confirm consent after the dialog closes. Observe a fresh
    // impression then, only if this same card is still open and visible.
    const element = $('member-card')
    const current = () => element.isConnected && popup.open && member === p &&
      !document.hidden && !$('consent-center')?.open && usage.consent() && !usage.isGuest()
    const watch = () => {
      checkVisibleCard = null
      if (!current() || !navigator.onLine) return
      if (!usage.deliveryReady()) {
        checkVisibleCard = watch
        return
      }
      observeMilestone(element, element, () => {
        if (!current() || !usage.deliveryReady()) return
        usage.record('member_card_viewed')
        if (created) usage.record('membership_activated')
      })
    }
    if (created && window.ConsentCenter?.pending(usage)) {
      usageInfo()
      $('consent-center')?.addEventListener('close', watch, { once: true })
    } else watch()
  }

  function usageInfo() {
    if (usage.available()) window.ConsentCenter?.open(usage)
  }
  // Keep the shared Firebase sign-in for a later email check or nickname
  // attempt. Outside enrollment a player without a golf account is a guest.
  // The previous guest grant was cleared on login and must not be restored.
  const isGuest = () => !owner && !member && (!user || !onScreen())
  function requireParticipation() {
    if (locked || usage.consent() || !window.ConsentCenter?.pending(usage)) return false
    // The shared client defers notices behind open dialogs. A withdrawal
    // must also pause a training or match dialog without discarding it.
    if (!document.hidden && !$('consent-center')?.open) usageInfo()
    return true
  }
  function guardAction(event) {
    if (event.target.closest?.('#consent-center')) return
    // Firebase may have restored this device's identity while the member
    // profile is still unreachable. Keep account recovery available, but
    // don't mistake the absence of an analytics identity for permission.
    if (owner && !member && usage.configured) {
      if (event.target.closest?.('#membership, [data-do=member], [data-do=settings], [data-do=close]')) return
      if (prefers() === owner && service.sameAccount(owner) && usage.localParticipation(owner)) return
      if (event.type === 'click') {
        panel('<p role="alert">온라인에서 회원 참여 동의를 확인한 뒤 계속할 수 있어요.</p>' + retryButton + logoutButton())
      }
    } else if (!requireParticipation()) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function paintUsage() {
    checkVisibleCard?.()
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
  async function activate(profile, interactive, created = false, listNickname = false) {
    if (locked || profile.uid !== user || !service.sameAccount(user) ||
        prefers() !== owner || staleSeason()) return hideAndReload()
    if (!member || member.uid !== profile.uid) usage.clearGuest()
    if (!owner) {
      selectStorage(user, false)
      // A returning member's unsent save wins over the guest slot. That
      // guest's own season is left untouched for when this member signs out.
      if (savedSnapshot !== localStorage.getItem(saveKey)) return hideAndReload()
      watch(user)
    }
    member = profile
    connected = false
    OnlineSync.useAccount(user)
    usage.activate()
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
    OnlineSync.refresh(true)
    if (connected && !creating) Arena.refresh(null, true)
  }
  async function fetchAccount(send = false) {
    if (user && !member) {
      usage.clearGuest()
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
      if (onScreen()) verification(pending, warning)
      return
    }
    const profile = await service.getProfile(user)
    if (!profile) {
      if (onScreen()) editor(false)
      return
    }
    await activate(profile, !!onScreen())
  }
  function initialize() {
    if (task) return task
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
      if (user) await fetchAccount()
      else if (onScreen()) signedOut()
    })().catch(e => {
      if (onScreen()) problem(e)
      else showNote(message(e))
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
    try {
      authStarted()
      const handshake = service.login(guestSeats)
      stage('Google 로그인을 기다리고 있어요…')
      user = await handshake
      await fetchAccount()
    } catch (err) {
      if (err.message !== 'guest-seats') { if (onScreen()) problem(err) }
      else if (onScreen()) leaveSeats(service.guest())
      else service.cancelLogin()
    }
    finally { busy = false }
  }

  async function switchAccount() {
    if (busy || task || !canSwitch() || staleSeason()) return
    busy = true
    try {
      // Reset cached room credentials while keeping the local golfer,
      // invitations and all guest scorecards in this browser.
      OnlineSync.useAccount(null)
      stage('계정을 전환하고 있어요…')
      await service.logout()
      user = null
      paintUsage()
      if (onScreen()) signedOut()
    } catch (error) { if (onScreen()) problem(error) }
    finally { busy = false }
  }

  function editor(rename) {
    panel(`<h3>${rename ? '새 닉네임 정하기' : '골퍼 메이커 가입'}</h3>
      <p>${rename ? '한 번만 바꿀 수 있어요. 선수 이름은 유지돼요.' : '친구에게 보여줄 닉네임을 정해 주세요. 선수 이름과 달라도 돼요.'}</p>
      <label for="member-name">한글·영문·숫자 2~8자</label>
      <input id="member-name" autocomplete="off" maxlength="8" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      <small id="member-error" role="alert" hidden></small>
      <small id="member-check" role="status"></small>
      <div id="member-suggestions"></div>
      ${rename ? '' : `<label class="gd-check" data-amp-block><input type="checkbox" id="member-listing">
        <span>전체 골퍼에 닉네임 공개 (선택)
          <small>친구가 아닌 회원도 나를 찾고 대결을 신청할 수 있어요. 실력과 기록은 비공개예요.</small>
          <small>${GolferDirectory.disclosure}</small>
        </span></label>
        <small>목록에 공개하지 않아도 닉네임과 회원번호로 친구를 찾을 수 있어요. 선수와 훈련 기록은 내 계정에 저장돼요.</small>
        ${legal(true)}`}
      <button class="primary" data-do="memberRegister" disabled>${rename ? '이 이름으로 변경' : '가입하고 골퍼 연결하기'}</button>
      ${rename ? '' : `<button class="member-sub" data-do="close">나중에 가입하기</button>
        ${switchButton()}`}`)
    const input = $('member-name')
    const submit = popup.querySelector('[data-do=memberRegister]')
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
          if (!sameKey && !await service.nicknameAvailable(value)) throw Error('taken')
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
    if (!rename && hasSeason) { input.value = playerName().replaceAll(' ', ''); check() }
    submit.onclick = async () => {
      if (submit.disabled || busy) return
      const value = name()
      clearTimeout(debounce)
      checkVersion++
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
          member = await service.rename(value)
          paint()
          if (onScreen()) card()
        } else {
          const { profile, created } = await service.register(value)
          await activate(profile, true, created, listNickname)
        }
      } catch (e) {
        input.disabled = false
        if (listing) listing.disabled = false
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
    window.addEventListener('consentchange', requireParticipation)
    window.addEventListener('pageshow', requireParticipation)
    document.addEventListener('visibilitychange', requireParticipation)
    // A tap can reach the page before the storage event from another tab.
    for (const type of ['pointerdown', 'keydown', 'click', 'submit']) window.addEventListener(type, guardAction, true)
    window.addEventListener('consentchange', paintUsage)
    window.addEventListener('consentchange', GolferDirectory.paintOffer)
    window.addEventListener('pageshow', checkSession)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession() })
    if (prefers()) initialize()
    else usage.activate()
    popup.addEventListener('close', () => {
      if (!popup.open) checkVisibleCard = null
      if (!popup.open && $('auth-password')) $('auth-password').value = ''
      if (!popup.open) requireParticipation()
    })
    window.addEventListener('storage', event => {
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
    creator, changed, open, link, listen, honor, prepare,
    actions: {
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
        try {
          member = await service.setInvites(!member.accepts)
          if (onScreen()) card()
        } catch (err) { if (onScreen()) problem(err) }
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
        flush() // Best effort only. An unavailable server must never block locking this device.
        panel(`<h3>로그아웃할까요?</h3><p>계정에 아직 저장되지 않은 기록은 이 기기에서 같은 계정으로 로그인해야 이어갈 수 있어요.</p>
          <button class="primary" data-do="confirmLogout">기록을 잠그고 로그아웃</button>
          <button class="member-sub" data-do="member">돌아가기</button>`)
      },
      confirmLogout: logout,
    },
  }
})()
