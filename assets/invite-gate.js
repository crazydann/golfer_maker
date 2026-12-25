'use strict'

// A link is a preview. A friend request always needs a separate tap.
const InviteGate = (() => {
  const ua = navigator.userAgent
  const apple = /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const android = /Android/i.test(ua)
  const inApp = () => /KAKAOTALK|Instagram|FBAN|FBAV|FB_IAB|NAVER\(inapp|Line\/|; wv\)/i.test(ua)
  const browser = apple ? 'Safari' : android ? 'Chrome' : '휴대폰 브라우저'
  const standalone = matchMedia('(display-mode: standalone)')
  const reminder = 'golfer-maker-install-snooze'
  const pendingFriend = () => /^#club=(\d{8})$/.exec(location.hash)?.[1] || null
  const base = location.origin + location.pathname
  let installed = standalone.matches || navigator.standalone === true
  let prompted, previewed
  // A match preview consumes its fragment. Retain the original invitation
  // only in this tab so the recipient can still move to Safari or Chrome.
  let original = location.hash
  window.addEventListener('hashchange', () => {
    original = location.hash
    prompted = previewed = null
  })

  function consumeFriend() {
    if (pendingFriend()) history.replaceState(history.state, '', location.pathname + location.search)
    prompted = previewed = null
    original = ''
  }
  async function receiveFriend() {
    const number = pendingFriend()
    if (!number || creating || state.phase !== 'plan' || previewed === number) return
    if (prompted !== number) inviteOpened()
    if (!MemberView.profile()) {
      if (prompted === number) return
      prompted = number
      return MemberView.open()
    }
    // Closing an offline or failed preview must not reopen it in a loop.
    // Keeping the fragment lets a reload or a freshly pasted link retry.
    previewed = number
    await SocialView.friendInvite(number)
  }
  function fromLink(text) {
    const [url, number, extra] = text.trim().split('#club=')
    if (extra !== undefined || !/^\d{8}$/.test(number)) return false
    const site = 'https://crazydann.github.io/golfer_maker/'
    if (url && url !== base && url !== site && url !== site + 'index.html') return false
    original = '#club=' + number
    history.replaceState(history.state, '', location.pathname + location.search + original)
    prompted = previewed = null
    receiveFriend()
    return true
  }

  function guide(fragment = original) {
    if (!inApp()) return ''
    const invite = /^#club=\d{8}$/.test(fragment) || /^#match=(?:v2-)?[0-9a-f]{32}$/.test(fragment) ||
      (fragment.startsWith('#tour=') && TourBook.decode(fragment)) ||
      (fragment.startsWith('#friends=') && FriendlyLink.parse(fragment))
    return `<section class="gate-help">
      <b>${browser}에서 열기</b>
      <small>메뉴(···)에서 ‘외부 브라우저로 열기’를 누르세요. 보이지 않으면 링크를 복사해 ${browser} 주소창에 붙여 넣으세요.</small>
      <button data-do="gateCopy" data-field="${invite ? fragment : ''}">${invite ? '초대 링크' : '게임 주소'} 복사</button>
      <input type="text" readonly hidden aria-label="복사할 주소">
      <small role="status"></small>
    </section>`
  }
  async function copy(_, __, fragment) {
    const area = (popup.open ? popup : $('creator')).querySelector('.gate-help')
    if (!area) return
    const field = area.querySelector('input')
    const status = area.querySelector('[role=status]')
    const url = base + (fragment || '')
    const outcome = shareOutcome()
    try {
      await navigator.clipboard.writeText(url)
      outcome('success')
      status.textContent = `복사했어요. ${browser} 주소창에 붙여 넣으세요.`
    } catch (error) {
      outcome(error.name)
      field.hidden = false
      field.value = url
      field.focus()
      field.select()
      field.setSelectionRange(0, url.length)
      status.textContent = '선택된 주소를 길게 눌러 복사하세요.'
    }
  }
  function banner() {
    const hash = location.hash
    const number = pendingFriend()
    const match = OnlineBook.token(hash)
    const host = FriendlyLink.parse(hash)?.[0]
    if (!number && !match && !host) return ''
    const title = number ? '친구 초대장이 도착했어요' : host ? host.name + '의 3홀 대결' : '친구와 함께하는 3홀 대결'
    const subtitle = number ? '로그인하고 선수를 만들면 친구의 프로필을 확인할 수 있어요.'
      : '선수를 만들면 대결이 열려요. 설치 없이 바로 칠 수 있어요.'
    return `<aside class="friend-welcome invitation-card">
      <div class="gate-title">
        ${host ? FriendlyView.face(host) : icon(number ? 'pair' : 'pinFlag', 28)}
        <div><small>${number ? '회원 번호 ' + number : '친선 라운드 · 파 12'}</small><b>${title}</b></div>
      </div>
      <small>${subtitle}</small>
      ${guide(hash)}
      <details><summary>홈 화면 앱에 내 선수가 있나요?</summary>
        <small>받은 주소를 복사하고 홈 화면 앱에서 ‘친구 대결 → 초대·결과 링크 입력’에 붙여 넣으세요.</small>
      </details>
    </aside>`
  }

  // An invitation never interrupts play with an automatic install prompt.
  function afterMatch() {
    if (installed || location.protocol === 'file:') return ''
    try {
      if (Number(localStorage.getItem(reminder)) > Date.now()) return ''
    } catch {}
    return `<aside class="gate-install" aria-label="홈 화면에 추가 안내">
      <div><img src="assets/app/icon-192.png" alt="" width="38" height="38">
        <b>다음 라운드도 한 번에</b></div>
      <small>홈 화면에 골퍼 메이커를 두고 내 선수를 만나세요.</small>
      <button class="secondary full" data-do="install">${icon('home', 20)}홈 화면에 추가</button>
      <button data-do="gateLater">다음에 할게요</button>
    </aside>`
  }
  function later() {
    try { localStorage.setItem(reminder, String(Date.now() + 7 * 86400000)) } catch {}
    popup.querySelector('.gate-install')?.remove()
  }
  function markInstalled() {
    installed = true
    document.querySelectorAll('.gate-install, .preferences [data-do=install]').forEach(el => el.remove())
    if (popup.open && popup.querySelector('.gate-install-info')) popup.close()
  }
  function installHelp() {
    const instructions = apple
      ? ['Safari에서 공유 버튼을 누르세요.', '‘홈 화면에 추가’를 선택하세요. 보이지 않으면 ‘동작 편집’을 확인하세요.', '‘웹 앱으로 열기’가 보이면 켜고 ‘추가’를 누르세요.']
      : android
        ? ['Chrome에서 오른쪽 위 ⋮ 메뉴를 누르세요.', '‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요.', '‘설치’ 또는 ‘추가’를 누르세요.']
        : ['휴대폰 브라우저에서 골퍼 메이커를 여세요.', 'iPhone은 Safari 공유 메뉴에서, Android는 Chrome ⋮ 메뉴에서 ‘홈 화면에 추가’를 선택하세요.']
    const tip = MemberView.profile()
      ? '홈 화면 앱에서 내 선수가 보이지 않으면 같은 계정으로 로그인하세요.'
      : '기기에 따라 앱과 브라우저의 저장 공간이 달라요. 손님으로 플레이 중이라면 기존 기록은 이 브라우저에 남아요.'
    const content = `${guide('')}<ol class="install-steps">${instructions.map(step => '<li>' + step + '</li>').join('')}</ol>
      <small>${tip}</small>`
    const offer = popup.open && popup.querySelector('.gate-install')
    if (offer) {
      // Keep the result and its share button available after reading the guide.
      offer.innerHTML = `<b>홈 화면에 추가</b>${content}<button class="secondary full" data-do="gateLater">확인</button>`
      offer.scrollIntoView({ block: 'nearest' })
    } else show('홈 화면에 추가', `<div class="gate-install-info">${content}
        <button class="secondary full" data-do="close">확인</button></div>`)
    // Only the instructions are an impression. The post-match offer and
    // the browser's native prompt do not expose these steps.
    if (!(usage.deliveryReady() || usage.counting?.())) return
    const steps = popup.querySelector('.install-steps')
    const current = sameAudience()
    observeMilestone(steps, steps, () => usage.record('install_prompt_viewed'),
      () => popup.open && !$('consent-center')?.open && current() && (usage.deliveryReady() || usage.counting?.()))
  }

  return {
    pendingFriend, consumeFriend, fromLink, receiveFriend, banner, guide, inApp,
    markInstalled, installHelp, afterMatch,
    actions: { gateCopy: copy, gateLater: later },
  }
})()
