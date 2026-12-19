'use strict'

// A visit represents one informed guest participation window in this browser.
// This receipt is specific to this game. Never derive an entry key from a
// member, an online match, an Amplitude device, an invite or a URL.
function installGuestEntry(usage, env, load = () => import('./guest-entry-api.js')) {
  const slot = 'gm.guest-entry.v1'
  // Matches the 30-day guest participation in the shared sender.
  const lifetime = 30 * 86400000
  let pending, timer, attempts = 0
  function current() {
    const view = usage.choice()
    const end = view?.expiresAt
    const now = Date.now()
    return view?.here === 'golf' && view.guest && !view.pending && usage.consent() && usage.isGuest() &&
      Number.isSafeInteger(end) && now < end && end <= now + lifetime ? end : null
  }
  function receipt() {
    try { return JSON.parse(env.localStorage.getItem(slot)) } catch { return null }
  }
  function valid(r) {
    try {
      return current() === r.end && usage.deliveryReady() && !env.document.hidden &&
        receipt()?.key === r.key
    } catch { return false }
  }
  async function resume() {
    try {
      const r = receipt()
      if (!r) return
      if (current() !== r.end) {
        if (receipt()?.end === r.end) env.localStorage.removeItem(slot)
        return
      }
      if (pending === r.key || typeof r.key !== 'string' || !/^[0-9a-f]{32}$/.test(r.key) || !valid(r)) return
      pending = r.key
      const request = pending
      try {
        const api = await load()
        if (valid(r) && await api.recordVisit(request, () => valid(r)) && valid(r)) {
          // Keep only the expiry after acknowledgment. No persistent guest ID.
          env.localStorage.setItem(slot, JSON.stringify({end:r.end}))
          attempts = 0
        }
      } catch {
        if (valid(r) && attempts < 3) {
          env.clearTimeout(timer)
          timer = env.setTimeout(resume, [3000, 15000, 60000][attempts++])
        }
      } finally {
        if (pending === request) pending = null
      }
    } catch { /* Storage or network errors must never block game entry. */ }
  }
  // Invoked exclusively by the form that displayed the guest directory terms.
  // A legacy guest consent remains valid for analytics but cannot mint a visit.
  usage.startGuestEntry = () => {
    try {
      const end = current()
      if (!end) return
      if (receipt()?.end !== end) {
        const key = env.crypto.randomUUID().replaceAll('-', '')
        env.localStorage.setItem(slot, JSON.stringify({end,key}))
        attempts = 0
      }
      void resume()
    } catch { /* Continue with the existing local game. */ }
  }
  for (const event of ['consentchange', 'online', 'pageshow']) env.addEventListener(event, resume)
  env.document.addEventListener('visibilitychange', resume)
  return resume
}
if (typeof module !== 'undefined') module.exports = installGuestEntry
else window.GolfGuestEntry = { install: installGuestEntry }
