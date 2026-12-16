// A single HTTP V2 destination. Only reviewed IDs can leave this module.
// Native SDK signals share this sender. No raw DOM values, URLs or event backfill.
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
    let experience, engagementScript, webRetired = false
    // Keep the two pre-existing opt-ins intact. The new purpose needs its own choice.
    const STATS = 1, REPLAY = 2, ENGAGE = 4
    const approvals = new Map([
      [STATS, approval], [STATS | REPLAY, approval + ':replay'],
      [STATS | ENGAGE, approval + ':engage'], [STATS | REPLAY | ENGAGE, approval + ':replay:engage'],
    ])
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
        for (const [level, stored] of approvals) if (value === stored) return level
        return 0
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
      stopEngagement()
      for (const request of sending) request.abort()
      sending.clear()
    }
    function setConsent(allow, withReplay = false) {
      const uid = account()
      if (!uid || typeof allow !== 'boolean' || typeof withReplay !== 'boolean') return false
      return storePermission(uid, allow ? STATS | (withReplay ? REPLAY : 0) | (permission(uid) & ENGAGE) : 0)
    }
    function storePermission(uid, level) {
      const previous = permission(uid)
      const allow = !!level
      if (!allow || !previous) reset()
      else {
        if (!(level & REPLAY)) stopReplay()
        if (!(level & ENGAGE)) stopEngagement()
      }
      blocked.add(uid)
      try {
        if (!allow) storage(uid).removeItem(key(uid))
        else storage(uid).setItem(key(uid), approvals.get(level))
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
    function setEngagement(allow) {
      const uid = account(), level = permission(uid)
      if (!level || typeof allow !== 'boolean') return false
      return storePermission(uid, allow ? level | ENGAGE : level & ~ENGAGE)
    }
    function clearGuest() {
      reset()
      try { env.sessionStorage.removeItem(key(guest)) } catch {}
    }
    const online = () => env.navigator.onLine === true
    const current = s => s === session && s.uid === account() && permission(s.uid) && online()
    const safePage = () => product.safePage(env.location) && !env.location.search &&
      [path, path + 'index.html'].includes(env.location.pathname)
    function loadModule(file, name) {
      if (env[name]) return Promise.resolve(env[name])
      return new Promise((resolve, reject) => {
        const script = env.document.createElement('script')
        script.src = path + 'vendor/amplitude/' + file
        script.onload = () => env[name] ? resolve(env[name]) : reject(Error('missing SDK'))
        script.onerror = () => reject(Error('SDK unavailable'))
        env.document.head.append(script)
      })
    }
    function stopEngagement() {
      const active = experience
      experience = null
      // The visual tag is a singleton. Never transfer a previous player's
      // assignments to a new SDK session, and never reload mid-game.
      if (active?.sdk && env.experimentIntegration) webRetired = true
      active?.controller.abort()
    }
    // An opt-in never expands the eligible URLs or gives a campaign access to the
    // login, invitation, settings, camera, records or recording screens.
    const publicScreen = id => ['home', 'daily', 'weekly', 'exercises'].includes(id)
    function eligible(s) {
      return current(s) && region === 'US' && (permission(s.uid) & ENGAGE) !== 0 &&
        Date.now() - s.last < 1800000 && !env.opener && !env.document.hidden && safePage() &&
        publicScreen(screen(env.document))
    }
    async function syncEngagement(s) {
      if (experience && experience.session !== s) stopEngagement()
      if (!(permission(s.uid) & ENGAGE)) return stopEngagement()
      if (experience) {
        experience.sdk?.visible(eligible(s))
        return
      }
      if (!eligible(s) || s.nextAttempt > Date.now()) return
      const active = { session: s, controller: new AbortController() }
      experience = active
      const allowed = () => experience === active && eligible(s)
      try {
        const [sdk, id] = await Promise.all([
          engagementScript ??= loadModule('engage.js', 'ProductEngagement'),
          s.uid === guest ? undefined : s.pseudonym ??= userId(s.uid, env.crypto || globalThis.crypto),
        ])
        if (!allowed()) {
          if (experience === active) stopEngagement()
          return
        }
        active.sdk = sdk.start({
          service, projectKey, deviceId: s.device, userId: id, sessionId: s.id, allowed,
          signal: active.controller.signal,
          emit(event) { if (allowed()) void deliver(event.event_type, undefined, { active, event }) },
        })
        // An event from the initial paint may predate SDK loading. Forward the
        // current screen only to local triggers, without sending HTTP V2 twice.
        if (publicScreen(s.screen) && allowed() && screen(env.document) === s.screen) active.sdk.forward({ event_type: 'screen_viewed',
          event_properties: { service, screen_id: s.screen } })
      } catch {
        if (experience === active) {
          stopEngagement()
          engagementScript = null
          s.nextAttempt = Date.now() + 60000
        }
      }
    }
    async function syncReplay(s) {
      const eligible = () => current(s) && region === 'US' && !!(permission(s.uid) & REPLAY) &&
        safePage() && Date.now() - s.last < 1800000
      if (!eligible()) { stopReplay(); return }
      if (replay?.session === s || s.retryAfter > Date.now()) return
      const token = { session: s }
      replay = token
      const allowed = () => token === replay && eligible()
      try {
        const sdk = await (loading ??= loadModule('replay.js', 'ProductReplay').catch(e => { loading = null; throw e }))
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
      if (replay?.session !== s || !(permission(s.uid) & REPLAY) || !safePage()) return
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
    const record = (name, control) => deliver(name, control)
    async function deliver(name, control, native) {
      let request
      const cancel = () => request.abort()
      try {
        if (!native && !events.has(name)) return false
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
        // Capture the source before a tap or an identity lookup can move the UI.
        // In particular, screen_exited refers to the old screen, not the new DOM.
        const destination = !native && experience?.sdk && eligible(s) &&
          (!props.screen_id || publicScreen(props.screen_id)) ? experience : null
        const webCrypto = env.crypto || globalThis.crypto
        // Keep one digest promise in memory for the session. Later transitions
        // can start a keepalive request before the current page navigates away.
        const id = await (uid === guest ? undefined : s.pseudonym ??= userId(uid, webCrypto))
        if (revision !== version || !current(s)) return false
        if (native) {
          if (experience !== native.active || !eligible(s)) return false
          Object.assign(props, native.event.event_properties)
        } else if (destination && destination === experience && eligible(s)) {
          // Never echo an SDK event, a private screen or a Replay identifier.
          destination.sdk.forward({ event_type: name, event_properties: { ...props } })
        }
        const link = replayProperty(s)
        if (link) props[replayID] = link
        if (name === 'replay_started' && !link) return false
        const entry = {
          user_id: id, device_id: s.device, session_id: s.id,
          event_type: name, time, insert_id: webCrypto.randomUUID(), event_properties: props,
        }
        request = new AbortController()
        sending.add(request)
        if (native) native.active.controller.signal.addEventListener('abort', cancel, { once: true })
        const result = await env.fetch(endpoints[region], {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
          signal: request.signal, keepalive: true, body: JSON.stringify({ api_key: projectKey, events: [entry] }),
        })
        return result.ok === true && !request.signal.aborted
      } catch { return false }
      finally {
        native?.active.controller.signal.removeEventListener('abort', cancel)
        sending.delete(request)
      }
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
        void syncEngagement(s)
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
      isEnabled: consent, consent, replayEnabled: () => !!(permission(account()) & REPLAY),
      engagementEnabled: () => !!(permission(account()) & ENGAGE), setEngagement,
      experimentNeedsReload: () => webRetired && !!(permission(account()) & ENGAGE),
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
      env.addEventListener('pagehide', stopEngagement)
      env.addEventListener('pageshow', activate)
      env.document.addEventListener('visibilitychange', () => {
        if (env.document.hidden) { experience?.sdk?.visible(false); return }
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
