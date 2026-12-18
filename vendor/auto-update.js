// Only the active worker can confirm that the complete release is available.
// Opening or returning to the app takes priority over the periodic idle check.
'use strict'
;(() => {
  function watch({ version, probe, reply, register, idle, status }) {
    const sw = navigator.serviceWorker
    const active = () => !document.hidden && navigator.onLine !== false
    let registration, pending, retry, checking = false, queued = false, reloading = false
    let returning = true, quietSince = performance.now()
    function touched(event) {
      quietSince = performance.now()
      // A return may refresh an idle home immediately. Once the player
      // starts interacting again, don't reload between two successive taps.
      if (event && event.type !== 'scroll') returning = false
    }
    function ask() {
      try { sw.controller?.postMessage(probe) } catch { /* controller replaced */ }
    }
    function apply() {
      clearTimeout(retry)
      if (!pending || pending !== sw.controller || !active() || reloading) return
      const focused = document.activeElement
      if ((!returning && performance.now() - quietSince < 5000) || focused?.isContentEditable ||
          focused?.matches('input,textarea,select') || document.querySelector('dialog[open],[aria-modal=true]:not([hidden])') ||
          !idle()) {
        retry = setTimeout(apply, 1000)
        return
      }
      reloading = true
      location.reload()
    }
    sw.addEventListener('message', event => {
      if (!event.source || event.source !== sw.controller || event.data?.type !== reply) return
      const { version: incoming, ready } = event.data
      if (!Number.isSafeInteger(incoming) || incoming < version) return
      pending = ready === true && incoming > version ? event.source : null
      status?.({ version, ready: ready === true, next: pending ? incoming : null })
      apply()
    })
    sw.addEventListener('controllerchange', () => {
      pending = null
      touched()
      ask()
    })
    async function check(foreground) {
      if (!active() || reloading) return
      if (foreground) returning = true
      ask()
      // A request suspended in the background can fail after we return.
      // Retain one foreground check, even if several events arrived together.
      if (checking) {
        if (foreground) queued = true
        return
      }
      checking = true
      try {
        // Retry registration on reconnect if the first launch was offline.
        registration ??= await register()
        if (!registration.installing && !registration.waiting) {
          if (!foreground && !pending) returning = false
          await registration.update()
        }
      } catch {
        // A failed check must not replace the last working release.
        registration = null
        ask()
      } finally {
        checking = false
        if (queued) {
          queued = false
          void check(true)
        }
      }
    }
    for (const name of ['pointerdown', 'pointerup', 'keydown', 'input', 'scroll'])
      document.addEventListener(name, touched, { capture: true, passive: true })
    const resume = () => check(true)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', event => { if (event.persisted) resume() })
    setInterval(() => check(false), 5 * 60 * 1000)
    resume()
  }
  window.AppUpdates = { watch }
})()
