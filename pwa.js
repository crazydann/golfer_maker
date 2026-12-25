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
      const current = (usage.deliveryReady() || usage.counting?.()) && sameAudience()
      let decision = 'failed'
      try {
        await prompt.prompt()
        const { outcome } = await prompt.userChoice
        if (outcome === 'accepted' || outcome === 'dismissed') decision = outcome
      } catch {
        // The browser may have withdrawn the one-time prompt.
      }
      // The result is a browser choice. Neither acceptance nor a button
      // press proves that the PWA was installed or subsequently opened.
      if (current && current() && (usage.deliveryReady() || usage.counting?.())) usage.record('install_prompt_resolved', { decision })
      if (decision === 'accepted') markInstalled()
      if (decision !== 'failed') return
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
    setOfflineStatus('오프라인 파일을 확인하려면 다시 연결해 주세요.')
    navigator.serviceWorker.controller?.postMessage('golfer-maker:check-assets')
  }
  window.addEventListener('offline', checkOffline)
  if (navigator.onLine) setOfflineStatus('새 버전과 오프라인 파일 확인 중…')
  else checkOffline()
  window.AppUpdates.watch({
    // Installed clients compare integer cache generations, independent of the app release.
    version: 76, probe: 'golfer-maker:check-assets', reply: 'golfer-maker:assets',
    register: () => navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .catch(error => {
        setOfflineStatus('오프라인 파일을 받지 못했어요. 온라인에서 다시 열어 주세요.')
        throw error
      }),
    idle: () => !creating && !popup.open && !$('career').hidden && state.phase === 'plan' &&
      !$('save-status').textContent && !MemberView.updating() && !GolferDirectory.updating() && !OnlineSync.hasReservation(),
    status({ version, ready, next }) {
      const detail = next ? '업데이트 준비 완료 · 홈에서 자동으로 적용돼요.'
        : ready ? '오프라인 플레이 준비 완료' : '인터넷에 연결하고 최신 버전을 불러와 주세요.'
      setOfflineStatus(`현재 v${GolfPortfolio.version} (${version}) · ${detail}`)
    },
  })
})()
