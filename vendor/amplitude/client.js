// A single HTTP V2 destination. Only reviewed IDs can leave this module.
// No global SDK cookies, DOM text, URL enrichment, persistent event queue or backfill.
'use strict'
const ProductUsage = (() => {
  const endpoints = {
    US: 'https://api2.amplitude.com/2/httpapi',
    EU: 'https://api.eu.amplitude.com/2/httpapi',
  }
  const guest = Symbol('guest')
  const replayID = '[Amplitude] Session Replay ID'
  const validUid = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid)
  async function userId(uid, webCrypto = globalThis.crypto) {
    if (!validUid(uid)) throw Error('identity')
    const bytes = new TextEncoder().encode('portfolio:v1:golfer-maker-mvp:' + uid)
    const hash = await webCrypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
  }

  function create(product, config, currentMember, env, guestReady) {
    const { service, path, events, actions, screens, screen, action } = product
    const { projectKey, region } = config || {}
    const configured = typeof projectKey === 'string' && /^[a-zA-Z0-9_-]+$/.test(projectKey) &&
      !projectKey.startsWith('AIza') && Object.hasOwn(endpoints, region) &&
      env?.location?.origin === 'https://crazydann.github.io' &&
      [path, path + 'index.html'].includes(env.location.pathname)
    const prefix = service + '.analytics.v2.'
    const approval = region + ':' + projectKey
    const storage = uid => uid === guest ? env.sessionStorage : env.localStorage
    const key = uid => prefix + (uid === guest ? 'visit' : 'member.' + uid)
    const sending = new Set(), blocked = new Set()
    let session, opened, loading, replay, observer, frame, revision = 0
    function account() {
      if (!configured) return null
      try {
        const uid = currentMember()
        if (!uid && guestReady?.()) return guest
        if (!validUid(uid)) return null
        if (service === 'golfer-maker' && env.localStorage.getItem('gm-session') !== uid) return null
        return uid
      } catch { return null }
    }
    function permission(uid) {
      try {
        if (!uid || blocked.has(uid)) return 0
        const value = storage(uid).getItem(key(uid))
        return value === approval + ':replay' ? 2 : value === approval ? 1 : 0
      } catch { return 0 }
    }
    function stopReplay() {
      if (!replay) return
      replay = null
      try { env.ProductReplay?.stop() } catch {}
    }
    function reset() {
      revision++
      opened = session = null
      observer?.disconnect()
      observer = null
      if (frame) env.cancelAnimationFrame(frame)
      frame = null
      stopReplay()
      for (const request of sending) request.abort()
      sending.clear()
    }
    function setConsent(allow, withReplay = false) {
      const uid = account()
      if (!uid || typeof allow !== 'boolean' || typeof withReplay !== 'boolean') return false
      const level = allow ? (withReplay ? 2 : 1) : 0
      const previous = permission(uid)
      if (!allow || !previous) reset()
      else if (level < previous) stopReplay()
      blocked.add(uid)
      try {
        if (!allow) storage(uid).removeItem(key(uid))
        else storage(uid).setItem(key(uid), approval + (withReplay ? ':replay' : ''))
        blocked.delete(uid)
        if (permission(uid) === level) return true
      } catch {}
      blocked.add(uid)
      reset()
      return false
    }
    function setReplay(allow) {
      return typeof allow === 'boolean' && !!permission(account()) && setConsent(true, allow)
    }
    function clearGuest() {
      reset()
      try { env.sessionStorage.removeItem(key(guest)) } catch {}
    }
    const online = () => env.navigator.onLine === true
    const current = s => s === session && s.uid === account() && permission(s.uid) && online()
    const safePage = () => product.safePage(env.location) && !env.location.search &&
      [path, path + 'index.html'].includes(env.location.pathname)
    function loadReplay() {
      if (env.ProductReplay) return Promise.resolve(env.ProductReplay)
      if (!loading) loading = new Promise((resolve, reject) => {
        const script = env.document.createElement('script')
        script.src = path + 'vendor/amplitude/replay.js'
        script.onload = () => resolve(env.ProductReplay)
        script.onerror = () => { loading = null; reject(Error('replay unavailable')) }
        env.document.head.append(script)
      })
      return loading
    }
    async function syncReplay(s) {
      const eligible = () => current(s) && region === 'US' && permission(s.uid) === 2 &&
        safePage() && Date.now() - s.last < 1800000
      if (!eligible()) { stopReplay(); return }
      if (replay?.session === s || s.retryAfter > Date.now()) return
      const token = { session: s }
      replay = token
      const allowed = () => token === replay && eligible()
      try {
        const sdk = await loadReplay()
        if (!allowed()) { if (replay === token) stopReplay(); return }
        const ready = await sdk.start({ projectKey, deviceId: s.device, sessionId: s.id, allowed })
        if (ready && allowed() && replayProperty(s)) {
          void usage.record('replay_started')
          return
        }
      } catch { /* Optional SDK or configuration unavailable. */ }
      if (token === replay) {
        s.retryAfter = Date.now() + 60000
        stopReplay()
      }
    }
    function replayProperty(s) {
      if (replay?.session !== s || permission(s.uid) !== 2 || !safePage()) return
      try {
        const value = env.ProductReplay?.properties()?.[replayID]
        if (value === s.device + '/' + s.id) return value
      } catch {}
    }
    const standalone = () => !!(env.navigator.standalone || env.matchMedia?.('(display-mode: standalone)').matches)
    function ensureSession(uid, now) {
      if (session && (uid !== session.uid || now - session.last >= 1800000 || now < session.last)) {
        const samePage = uid === opened
        reset()
        if (samePage) opened = uid
      }
      if (!session) session = { uid, device: (env.crypto || globalThis.crypto).randomUUID(), id: now }
      session.last = now
      return session
    }
    async function record(name, control) {
      let request
      try {
        if (!events.has(name)) return false
        const uid = account(), opening = name === 'service_opened'
        if (!permission(uid) || !online() || (opening && opened === uid)) return false
        const time = Date.now(), s = ensureSession(uid, time), version = revision
        if (opening) opened = uid
        const props = { service, schema_version: 1, display_mode: standalone() ? 'standalone' : 'browser' }
        if (name === 'control_activated') {
          if (!actions.has(control)) return false
          props.action_id = control
        }
        if (['screen_viewed', 'control_activated', 'screen_exited'].includes(name)) {
          const id = name === 'screen_exited' ? s.screen : env.document && screen(env.document)
          if (!screens.has(id)) return false
          props.screen_id = id
        }
        const webCrypto = env.crypto || globalThis.crypto
        // Keep one digest promise in memory for the session. Later transitions
        // can start a keepalive request before the current page navigates away.
        const id = await (uid === guest ? undefined : s.pseudonym ??= userId(uid, webCrypto))
        if (revision !== version || !current(s)) return false
        const link = replayProperty(s)
        if (link) props[replayID] = link
        if (name === 'replay_started' && !link) return false
        const entry = {
          user_id: id, device_id: s.device, session_id: s.id,
          event_type: name, time, insert_id: webCrypto.randomUUID(), event_properties: props,
        }
        request = new AbortController()
        sending.add(request)
        const result = await env.fetch(endpoints[region], {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
          signal: request.signal, keepalive: true, body: JSON.stringify({ api_key: projectKey, events: [entry] }),
        })
        return result.ok === true && !request.signal.aborted
      } catch { return false }
      finally { sending.delete(request) }
    }

    // A render may rebuild the whole view every second. Count visible transitions only.
    function observeView() {
      if (frame || !session || env.document.hidden) return
      frame = env.requestAnimationFrame(() => {
        frame = null
        const s = session
        if (!s || !current(s) || env.document.hidden) return
        const id = screen(env.document)
        if (screens.has(id) && id !== s.screen) {
          if (s.screen) void usage.record('screen_exited')
          s.screen = id
          void usage.record('screen_viewed')
        }
      })
    }
    function activate() {
      try {
        const uid = account()
        if (!permission(uid) || !online()) { if (session) reset(); return }
        const s = ensureSession(uid, Date.now())
        if (!s.active) {
          s.active = true
          void usage.record('service_opened')
          void usage.record('session_started')
          if (standalone()) void usage.record('standalone_opened')
          if (env.document) {
            observer = new env.MutationObserver(observeView)
            observer.observe(env.document.body, { childList: true, subtree: true,
              attributes: true, attributeFilter: ['open', 'hidden', 'data-r'] })
          }
        }
        if (env.document) { observeView(); void syncReplay(s) }
      } catch { reset() }
    }
    function interaction(e) {
      if (!e.isTrusted || !permission(account()) || !online()) return
      const el = e.target.closest?.('button,a,summary,input,select,[role=button]')
      if (!el || el.disabled || el.closest('.amp-private,form,[data-private]')) return
      if ((e.type === 'change') !== el.matches('input,select')) return
      const control = action(el)
      if (!actions.has(control)) return
      activate()
      void usage.record('control_activated', control)
    }
    const consent = () => !!permission(account())
    const usage = { configured, available: () => !!account(), isGuest: () => account() === guest,
      isEnabled: consent, consent, replayEnabled: () => permission(account()) === 2,
      setConsent, setReplay, activate, clearGuest, reset, record }
    if (configured && env.document) {
      env.document.addEventListener('click', interaction, true)
      env.document.addEventListener('change', interaction, true)
      env.addEventListener('storage', e => {
        if (!e.key || e.key === key(account()) ||
          (service === 'golfer-maker' ? e.key === 'gm-session' : e.key === 'baro.auth.present')) {
          reset()
          activate()
        }
      })
      env.addEventListener('offline', () => {
        const previous = opened
        reset()
        opened = previous
      })
      env.addEventListener('online', activate)
      env.addEventListener('hashchange', activate)
      // The replay SDK flushes on pagehide. On revocation/reset we abort it immediately.
      function reportError() { void usage.record('client_error_observed') }
      env.addEventListener('error', reportError)
      env.addEventListener('unhandledrejection', reportError)
      env.addEventListener('pageshow', activate)
      env.document.addEventListener('visibilitychange', () => {
        if (env.document.hidden) return
        const prior = session
        activate()
        if (prior && prior === session) void usage.record('session_resumed')
      })
    }
    return usage
  }
  return { create, userId }
})()
if (typeof window !== 'undefined') window.ProductUsage = ProductUsage
if (typeof module !== 'undefined') module.exports = ProductUsage
