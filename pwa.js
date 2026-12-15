;(() => {
  if (location.protocol === 'file:') return

  const standalone = matchMedia('(display-mode: standalone)')
  let installPrompt
  let installed = standalone.matches || navigator.standalone === true
  $('install').hidden = installed

  function markInstalled() {
    installed = true
    installPrompt = null
    $('install').hidden = true
    if (popup.open && popup.querySelector('[data-do="install"]')) popup.close()
  }
  window.addEventListener('appinstalled', markInstalled)
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    installPrompt = event
  })

  actions.install = async () => {
    if (installed) return
    if (installPrompt) {
      const prompt = installPrompt
      installPrompt = null
      popup.close()
      try {
        await prompt.prompt()
        if ((await prompt.userChoice).outcome === 'accepted') markInstalled()
        return
      } catch {
        // The browser may have withdrawn the one-time prompt.
      }
    }
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const android = /Android/.test(navigator.userAgent)
    const steps = apple
      ? ['Safari에서 이 페이지를 열고 공유 버튼을 누르세요.', '‘홈 화면에 추가’를 선택하세요. 보이지 않으면 ‘동작 편집’에서 추가하세요.', '‘웹 앱으로 열기’가 보이면 켜고 ‘추가’를 누르세요.']
      : android
        ? ['Chrome에서 이 페이지를 열고 오른쪽 위 ⋮ 메뉴를 누르세요.', '‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요.', '‘설치’ 또는 ‘추가’를 누르세요.']
        : ['휴대폰에서 이 페이지를 열어 주세요.', 'iPhone은 Safari 공유 메뉴에서, Android는 Chrome ⋮ 메뉴에서 ‘홈 화면에 추가’를 누르세요.']
    show('홈 화면에 추가', `
      <ol class="install-steps">${steps.map(text => '<li>' + text + '</li>').join('')}</ol>
      <p>첫 플레이는 홈 화면 아이콘으로 시작하세요. 기기에 따라 브라우저와 앱은 진행 상황을 따로 저장해요.</p>
      <button class="secondary full" data-do="close">확인</button>`)
  }

  actions.update = () => {
    popup.close()
    if ($('save-status').textContent) return toast('저장 상태를 먼저 확인해 주세요.')
    if (!navigator.onLine) return toast('인터넷 연결 후 다시 시도해 주세요.')
    location.reload()
  }

  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  // The old worker may still control this page while the new artwork is downloading.
  function setOfflineStatus(text) {
    offlineStatus = text
    if ($('offline-status')) $('offline-status').textContent = text
  }
  function checkOffline() {
    setOfflineStatus(navigator.onLine ? '오프라인 파일 준비 중…' : '오프라인 파일을 확인하려면 다시 연결해 주세요.')
    navigator.serviceWorker.controller?.postMessage('golfer-maker:check-assets')
  }
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.source !== navigator.serviceWorker.controller || event.data?.type !== 'golfer-maker:assets') return
    // Before this release the worker could confirm only the old set of
    // cached files. Wait for controllerchange before promising offline use.
    if (!(event.data.version >= 23)) return
    setOfflineStatus(event.data.ready ? '오프라인 플레이 준비 완료' : '인터넷에 연결하고 최신 버전을 불러와 주세요.')
  })
  navigator.serviceWorker.addEventListener('controllerchange', checkOffline)
  window.addEventListener('online', checkOffline)
  window.addEventListener('offline', checkOffline)
  checkOffline()
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .catch(() => setOfflineStatus('오프라인 파일을 받지 못했어요. 온라인에서 다시 열어 주세요.'))

  // Home-screen apps can resume an old page rather than navigating. Check the deployed
  // file validators and offer a reload without interrupting a round or a decision.
  async function watchRelease() {
    const worker = await navigator.serviceWorker.ready
    const sources = ['./', 'app.js', 'assets/audio.js', 'engine.js', 'style.css', 'pwa.js', 'icons.js',
      'assets/green.js',
      'assets/field.js',
      'assets/field-player.js',
      'assets/putt-model.js',
      'assets/approach-model.js',
      'assets/approach-scene.js',
      'assets/approach.js',
      'assets/field.css',
      'assets/approach.css',
      'assets/field/lake.webp',
      'assets/field/green.webp',
      'assets/swing-mesh.js',
      'assets/swing-motion.js',
      'assets/swing-head.js',
      'assets/swing-shoes.js',
      'assets/swing-player.js',
      'assets/swing-cpu.js',
      'assets/swing-gpu.js',
      'assets/swing.js', 'assets/putt.js', 'assets/putt.css',
      'assets/life.js', 'assets/routine.js', 'assets/routine.css', 'assets/range-lessons.js', 'assets/checkin.js', 'assets/daily-actions.js',
      'assets/signature.js',
      'assets/shot-book.js',
      'assets/shot-book.css',
      'assets/studio.js',
      'assets/return-shot.js',
      'assets/journey.js',
      'assets/friendly.js',
      'assets/friendly-link.js',
      'assets/friendly-book.js',
      'assets/friendly-view.js',
      'assets/online-book.js',
      'assets/online-sync.js',
      'assets/online-view.js',
      'assets/firebase-config.js',
      'assets/firebase-transport.js',
      'assets/firebase-sdk.js',
      'assets/friendly.css',
      'assets/home.css', 'assets/odds.css', 'assets/odds-view.js',
      'assets/invite.js', 'assets/invite-view.js', 'assets/invite.css', 'assets/markers/6.svg',
      'assets/training.js', 'assets/training-view.js', 'assets/training.css',
      'assets/golf-story.js',
      'assets/studio.css',
      'assets/return-shot.css',
      'assets/golf-story.css',
      'assets/escape-0.svg',
      'assets/escape-1.svg',
      'assets/escape-2.svg',
      'assets/club.js', 'assets/clubhouse.js', 'assets/club.css']
    const stamp = r => r?.headers.get('etag') || r?.headers.get('last-modified')
    const versions = await Promise.all(sources.map(async path => stamp(await caches.match(path))))
    let checking = false
    let lastCheck = -Infinity
    async function check(event) {
      if (document.hidden || checking || !navigator.onLine || !$('update').hidden) return
      if (event?.type !== 'online' && performance.now() - lastCheck < 60000) return
      lastCheck = performance.now()
      checking = true
      worker.update().catch(() => {})
      try {
        await Promise.all(sources.map(async (path, i) => {
          if (!versions[i]) return
          const response = await fetch(path, { method: 'HEAD', cache: 'no-cache' })
          if (response.ok && stamp(response) && stamp(response) !== versions[i]) {
            $('update').hidden = false
          }
        }))
      } catch {
        // Keep playing offline. A new navigation always checks the network again.
      } finally {
        checking = false
      }
    }
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', event => { if (event.persisted) check() })
  }
  watchRelease().catch(error => console.warn('자동 업데이트 확인을 시작하지 못했습니다.', error))
})()
