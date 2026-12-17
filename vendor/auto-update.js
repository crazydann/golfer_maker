// Update a visible, idle page only after its own worker confirms a complete release.
// No version information or activity is shared between applications or sent to a server.
'use strict'
;(() => {
  function watch({ version, probe, reply, idle, status }) {
    const sw = navigator.serviceWorker
    const interval = 5 * 60 * 1000
    let pending, retry, checking, reloading = false, last = -Infinity
    let quietSince = performance.now()
    const active = () => !document.hidden && navigator.onLine !== false
    function touched() { quietSince = performance.now() }
    function ask() {
      try { sw.controller?.postMessage(probe) } catch { /* controller replaced */ }
    }
    function apply() {
      clearTimeout(retry)
      if (!pending || pending !== sw.controller || !active() || reloading) return
      const focused = document.activeElement
      if (performance.now() - quietSince < 5000 || focused?.isContentEditable ||
          focused?.matches('input,textarea,select') || document.querySelector('dialog[open],[aria-modal=true]:not([hidden])') ||
          !idle()) {
        retry = setTimeout(apply, 2000)
        return
      }
      reloading = true
      location.reload()
    }
    sw.addEventListener('message', event => {
      if (!event.source || event.source !== sw.controller || event.data?.type !== reply) return
      const { version: incoming, ready } = event.data
      if (!Number.isSafeInteger(incoming) || incoming < version) return
      status?.(ready === true)
      pending = ready === true && incoming > version ? event.source : null
      apply()
    })
    sw.addEventListener('controllerchange', () => {
      pending = null
      touched()
      ask()
    })
    async function check(event) {
      if (!active() || reloading) return
      ask()
      if (checking || (event?.type !== 'online' && performance.now() - last < 30000)) return
      last = performance.now()
      checking = true
      try {
        const registration = await sw.getRegistration()
        if (registration && !registration.installing) await registration.update()
      } catch { /* A failed install leaves the previous release available. */ }
      finally { checking = false }
    }
    for (const name of ['pointerdown', 'pointerup', 'keydown', 'input', 'scroll'])
      document.addEventListener(name, touched, { capture: true, passive: true })
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('pageshow', e => { if (e.persisted) check(e) })
    setInterval(check, interval)
    ask()
  }
  window.AppUpdates = { watch }
})()
