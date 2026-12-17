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
    InviteGate.markInstalled()
  }
  window.addEventListener('appinstalled', markInstalled)
  standalone.addEventListener?.('change', event => { if (event.matches) markInstalled() })
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    installPrompt = event
  })

  actions.install = async () => {
    if (installed) return
    if (installPrompt) {
      const prompt = installPrompt
      installPrompt = null
      try {
        await prompt.prompt()
        if ((await prompt.userChoice).outcome === 'accepted') markInstalled()
        return
      } catch {
        // The browser may have withdrawn the one-time prompt.
      }
    }
    InviteGate.installHelp()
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
  window.AppUpdates.watch({
    version: 43, probe: 'golfer-maker:check-assets', reply: 'golfer-maker:assets',
    idle: () => !creating && !popup.open && !$('career').hidden && state.phase === 'plan' &&
      !$('save-status').textContent && !MemberView.updating() && !OnlineSync.hasReservation(),
    status: ready => setOfflineStatus(ready ? '오프라인 플레이 준비 완료' : '인터넷에 연결하고 최신 버전을 불러와 주세요.'),
  })
  window.addEventListener('offline', checkOffline)
  checkOffline()
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .catch(() => setOfflineStatus('오프라인 파일을 받지 못했어요. 온라인에서 다시 열어 주세요.'))
})()
