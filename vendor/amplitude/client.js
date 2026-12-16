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
  async function userId(uid, webCrypto = globalThis.crypto, scope = 'portfolio:v1:golfer-maker-mvp') {
    if (!validUid(uid)) throw Error('identity')
    const bytes = new TextEncoder().encode(scope + ':' + uid)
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
    // The version describes the notified purposes, fields, terms and destination.
    // A new allowlisted action within the same scope does not change this version.
    const version = '20261216'
    const here = service === 'golfer-maker' ? 'golf' : 'baro'
    const other = here === 'golf' ? 'baro' : 'golf'
    const approval = region + ':' + projectKey
    const STATS = 1, REPLAY = 2, ENGAGE = 4
    // Guest receipts are local to this browser, never synchronized to an account.
    // Only the two displayed destinations may share a guest's choice.
    const pins = { golf: 'US:da419d99c2ebd6c415ee694048de5b20', baro: 'US:efaa643dccf91b5196f35e380ebb9cf9' }
    const guestVersion = 'guest-20261216-v4'
    const lifetime = 24 * 60 * 60 * 1000
    const key = uid => uid === guest ? 'portfolio.guest.v4' : 'portfolio.choice.v3.' + uid
    const seenKey = (uid, app) => 'portfolio.joined.v3.' + app + '.' + uid
    const declined = app => (app === 'golf' ? 'golfer-maker' : 'baro-align') + '.analytics.v3.declined'
    let expiryTimer
    const sending = new Set(), blocked = new Set()
    let session, opened, loading, replay, observer, frame, revision = 0
    let experience, engagementScript, webRetired = false
    let cloud, sync, lastSync, lastResponse, verified
    const validLevel = value => [0, 1, 3, 5, 7].includes(value)
    const valid = value => value && validLevel(value.golf) && validLevel(value.baro) &&
      typeof value.link === 'boolean' && (!value.link || !!(value.golf && value.baro))
    const fields = ({ golf, baro, link }) => ({ golf, baro, link })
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
    function marker(uid, app) {
      if (app === here) return approval
      if (uid === guest) return pins[here] === approval ? pins[app] : null
      if (!uid) return null
      try { return env.localStorage.getItem(seenKey(uid, app)) || null } catch { return null }
    }
    function readGuest() {
      const raw = env.localStorage.getItem(key(guest))
      if (!raw) return
      const r = JSON.parse(raw), now = Date.now()
      if (!valid(r) || r.version !== guestVersion || r.age !== true || r.overseas !== true ||
          !Number.isSafeInteger(r.time) || r.time > now || !r.projects || !r.until ||
          (r.link && (typeof r.device !== 'string' ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.device)))) return
      let expired = false
      for (const app of ['golf', 'baro']) {
        if (!r[app]) continue
        const end = r.until[app]
        if (!Number.isSafeInteger(end) || end > r.time + lifetime ||
            !r.projects[app] || r.projects[app] !== marker(guest, app)) return
        if (now >= end) {
          r[app] = 0
          delete r.projects[app]
          delete r.until[app]
          r.link = false
          delete r.device
          expired = true
        }
      }
      if (expired && env.localStorage.getItem(key(guest)) === raw) {
        if (r.golf || r.baro) env.localStorage.setItem(key(guest), JSON.stringify(r))
        else env.localStorage.removeItem(key(guest))
      }
      if (r.golf || r.baro) return r
    }
    function scheduleExpiry() {
      env.clearTimeout?.(expiryTimer)
      const r = read(guest)
      if (!r || !env.setTimeout) return
      const end = Math.min(r.golf ? r.until.golf : Infinity, r.baro ? r.until.baro : Infinity)
      expiryTimer = env.setTimeout(() => {
        if (account() !== guest) return
        activate()
        announce()
      }, Math.max(0, end - Date.now()))
    }
    function read(uid) {
      if (!uid || blocked.has(uid)) return
      try {
        if (uid === guest) return readGuest()
        const r = JSON.parse(env.localStorage.getItem(key(uid)) || 'null')
        if (r && Number.isSafeInteger(r.time) && Date.now() >= r.time + 365 * 86400000) {
          env.localStorage.removeItem(key(uid))
          return
        }
        if (!valid(r) || r.version !== version || !Number.isSafeInteger(r.time) || r.time > Date.now() ||
            !Number.isSafeInteger(r.revision) || r.revision < 0 || !r.projects ||
            (r.golf || r.baro) && (r.overseas !== true || r.age !== true)) return
        return r
      } catch {}
    }
    function level(r, app, uid) {
      return r && marker(uid, app) && marker(uid, app) === r.projects[app] ? r[app] : 0
    }
    function permission(uid) {
      const r = read(uid)
      return r?.overseas === true && r.age === true ? level(r, here, uid) : 0
    }
    // A previous server receipt needs a fresh check on launch and reconnect.
    // Unsynced first-time choices still work locally while rules are pending.
    function authorized(uid) {
      const r = read(uid)
      return permission(uid) && (!cloud || !r?.revision ||
        verified?.uid === uid && verified.revision === r.revision)
    }
    function linked(uid) {
      const r = read(uid)
      return !!(r?.link && r.overseas && r.age && level(r, here, uid) && level(r, other, uid))
    }
    function announce() {
      if (env.dispatchEvent && env.Event) env.dispatchEvent(new env.Event('consentchange'))
    }
    function recognized(uid) {
      if (!uid || uid === guest || !cloud) return
      try {
        const k = seenKey(uid, here)
        if (env.localStorage.getItem(k) !== approval) env.localStorage.setItem(k, approval)
      } catch {}
    }
    function choice() {
      const uid = account(), r = read(uid)
      if (!uid) return null
      const peer = marker(uid, other), paired = !!peer
      const view = {
        here, guest: uid === guest, paired, golf: level(r, 'golf', uid), baro: level(r, 'baro', uid),
        link: linked(uid), pending: !r || r.projects[here] !== approval, time: r?.time,
        stoppedOnSync: !!(r?.revision && r.age && !r.golf && !r.baro),
        cloud: !!r?.revision && !r.dirty, delivered: lastResponse?.uid === uid ? lastResponse.ok : null,
      }
      try {
        if (uid === guest) {
          if (env.localStorage.getItem(declined(here)) === version) view.pending = false
          view.expiresAt = r?.until[here]
        }
        // v2 did not capture a separate transfer decision. Carry only the old,
        // affirmative choices into a draft, never grant a new flag from them.
        if (uid !== guest && view.pending) {
          const old = env.localStorage.getItem(service + '.analytics.v2.member.' + uid)
          const legacy = [approval, approval + ':replay', approval + ':engage', approval + ':replay:engage']
          const i = legacy.indexOf(old)
          if (i >= 0) view.legacy = [1, 3, 5, 7][i]
        }
      } catch {}
      const snapshot = v => v && JSON.stringify([fields(v), v.time, v.projects, v.until, v.device])
      // A decline in another tab also invalidates an unsubmitted draft.
      const refusals = () => uid === guest && ['golf', 'baro'].map(app => env.localStorage.getItem(declined(app))).join('/')
      let initial
      try { initial = refusals() } catch { /* persist will fail closed */ }
      // A separately installed PWA can share a Firebase login but have no
      // local receipt. Read the account revision while its choices are open.
      // Never import grants, write a choice, or start a sender on this read.
      let baseline = 0, preparing
      async function inspect() {
        if (uid === guest || r?.revision || view.golf || view.baro || !cloud || !online() || account() !== uid) return
        try {
          const remote = await cloud()?.readConsent?.()
          if (account() === uid && valid(remote) && Number.isSafeInteger(remote.revision) && remote.revision > 0)
            baseline = remote.revision
        } catch { /* Offline choices still use the conservative merge. */ }
      }
      const prepare = () => preparing ??= inspect()
      const save = (value, confirmed = false) => {
        if (account() !== uid || !valid(value) || !paired && (value[other] || value.link)) return false
        const extra = (value.golf & ~view.golf) || (value.baro & ~view.baro) || (value.link && !view.link)
        if (extra && confirmed !== true) return false
        try { if (initial !== refusals()) return false } catch { return false }
        if (snapshot(read(uid)) !== snapshot(r) || peer !== marker(uid, other)) return false
        // Only an explicit grant can use the version seen before confirmation.
        // A later remote withdrawal still wins in reconcile().
        return storePermission(uid, value, paired, true, extra && confirmed ? baseline : 0)
      }
      return { ...view, prepare, save }
    }
    function stopReplay() {
      if (!replay) return
      replay = null
      try { env.ProductReplay?.stop() } catch {}
    }
    function reset() {
      revision++
      lastResponse = null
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
    function persist(uid, next, remove = false) {
      try {
        if (remove) env.localStorage.removeItem(key(uid))
        else env.localStorage.setItem(key(uid), JSON.stringify(next))
        blocked.delete(uid)
        if (remove ? !read(uid) : JSON.stringify(read(uid)) === JSON.stringify(next)) return true
      } catch {}
      // Failure, including a full browser store, must not restore an old grant.
      try { env.localStorage.removeItem(key(uid)) } catch {}
      blocked.add(uid)
      reset()
      return false
    }
    function storeGuest(value, old, remember) {
      const time = Date.now(), projects = {}, until = {}
      const next = { ...fields(value), version: guestVersion, time, projects, until, age: true, overseas: true }
      for (const app of ['golf', 'baro']) {
        if (!value[app]) continue
        projects[app] = marker(guest, app)
        // Changing options, linking or visiting the peer never extends an existing grant.
        until[app] = old?.until[app] || time + lifetime
      }
      if (value.link) next.device = old?.device || (env.crypto || globalThis.crypto).randomUUID()
      if (!persist(guest, next, !value.golf && !value.baro)) return false
      try {
        for (const app of ['golf', 'baro']) {
          if (value[app]) env.localStorage.removeItem(declined(app))
          else if (remember && (app === here || old?.[app])) env.localStorage.setItem(declined(app), version)
        }
        removeLegacyGuest()
      } catch {}
      return true
    }
    function storePermission(uid, value, paired, remember = true, baseline = 0) {
      const old = read(uid)
      const previous = permission(uid), level = value[here]
      if (!level || !previous || linked(uid) !== value.link) reset()
      else {
        if (!(level & REPLAY)) stopReplay()
        if (!(level & ENGAGE)) stopEngagement()
      }
      if (uid === guest) {
        if (!storeGuest(value, old, remember)) return false
      } else {
        const projects = { [here]: approval }
        if (paired) projects[other] = marker(uid, other)
        const next = { ...fields(value), version, time: Date.now(), projects,
          revision: old?.revision || baseline, dirty: true,
          age: !!(value.golf || value.baro), overseas: !!(value.golf || value.baro) }
        if (!persist(uid, next, !remember && !level)) return false
        try {
          env.localStorage.removeItem(service + '.analytics.v2.member.' + uid)
          if (paired) env.localStorage.removeItem((here === 'golf' ? 'baro-align' : 'golfer-maker') + '.analytics.v2.member.' + uid)
        } catch {}
      }
      if (remember) {
        lastSync = null
        announce()
        activate()
      }
      return true
    }
    // Low-level setters are for the isolated SDK contract tests. Once bound to
    // an app, all positive choices go through a versioned, account-bound form.
    function setConsent(allow, withReplay = false) {
      const uid = account()
      if (cloud || !uid || typeof allow !== 'boolean' || typeof withReplay !== 'boolean') return false
      return storePermission(uid, { golf: 0, baro: 0, link: false,
        [here]: allow ? STATS | (withReplay ? REPLAY : 0) | (permission(uid) & ENGAGE) : 0 }, false, false)
    }
    function setReplay(allow) {
      return typeof allow === 'boolean' && !!permission(account()) && setConsent(true, allow)
    }
    function setEngagement(allow) {
      const uid = account(), level = permission(uid)
      if (cloud || !level || typeof allow !== 'boolean') return false
      return storePermission(uid, { golf: 0, baro: 0, link: false,
        [here]: allow ? level | ENGAGE : level & ~ENGAGE }, false, false)
    }
    function removeLegacyGuest() {
      env.sessionStorage.removeItem(service + '.analytics.v3.visit')
      env.sessionStorage.removeItem(service + '.analytics.v2.visit')
    }
    function clearGuest() {
      reset()
      verified = lastSync = null
      env.clearTimeout?.(expiryTimer)
      try { env.localStorage.removeItem(key(guest)) } catch { blocked.add(guest) }
      try { removeLegacyGuest() } catch {}
    }
    function bindConsentCloud(getApi) {
      cloud = getApi
      recognized(account())
      const { search, hash } = env.location || {}
      // Never cover an invitation, authentication redirect or private route.
      if (!configured || hash || search && search !== '?via=sms' || account() !== guest) return
      env.setTimeout?.(() => {
        if (account() === guest && choice()?.pending && !env.document?.querySelector('dialog[open]'))
          env.ConsentCenter?.open(usage)
      }, 0)
    }
    // An app can always withdraw locally. A server read can reduce permissions,
    // never switch a new device on. Do not overwrite a newer remote withdrawal.
    async function reconcile(uid) {
      if (!cloud || !uid || uid === guest || !online() || sync) return
      const local = read(uid)
      if (!local || lastSync?.uid === uid && lastSync.time === local.time &&
          lastSync.revision === local.revision && Date.now() - lastSync.at < 60000) return
      const attempt = { uid, time: local.time, revision: local.revision, at: Date.now() }
      sync = lastSync = attempt
      const unchanged = () => uid === account() && JSON.stringify(read(uid)) === JSON.stringify(local)
      try {
        const api = cloud()
        if (!api?.readConsent) return
        let remote = await api.readConsent()
        if (!unchanged() || remote && !valid(remote)) return
        const head = remote?.revision || 0
        if (!remote && local.revision) {
          reset()
          persist(uid, null, true)
          announce()
          return
        }
        const target = fields(local)
        // Preserve the other app's settings if it has never been used here.
        if (!local.projects[other]) target[other] = remote?.[other] || 0
        if (head !== local.revision) {
          for (const app of ['golf', 'baro']) target[app] &= remote?.[app] || 0
          target.link = !!(remote?.link && target.link && target.golf && target.baro)
        }
        if (local.dirty && (!remote || Object.keys(target).some(k => remote[k] !== target[k]))) {
          remote = await api.saveConsent(head, target)
        }
        if (!unchanged() || !valid(remote) || !Number.isSafeInteger(remote.revision)) return
        const updated = { ...local, revision: remote.revision, dirty: false }
        for (const app of ['golf', 'baro']) updated[app] &= remote[app]
        updated.link = !!(updated.link && remote.link && updated.golf && updated.baro)
        const changed = updated[here] !== local[here] || updated.link !== local.link
        if (changed) reset()
        if (JSON.stringify(local) !== JSON.stringify(updated) && !persist(uid, updated)) return
        verified = { uid, revision: remote.revision }
        attempt.revision = remote.revision
        activate()
        announce()
      } catch {
        // Current production rules may not yet include the private receipt path.
        // Leave a pending receipt for retry. Never upload a deferred event.
      } finally {
        sync = null
        if (!unchanged() || lastSync !== attempt) void reconcile(account())
      }
    }
    const online = () => env.navigator.onLine === true
    const sameIdentity = s => s.link === linked(s.uid) &&
      (s.uid !== guest || !s.link || s.device === read(guest)?.device)
    const current = s => s === session && s.uid === account() && sameIdentity(s) && authorized(s.uid) && online()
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
        !env.document.querySelector('#consent-center[open]') && publicScreen(screen(env.document))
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
          s.uid === guest ? undefined : s.pseudonym ??= userId(s.uid, env.crypto || globalThis.crypto, s.scope),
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
    // Evaluate only on an authorized session. Consume the fixed public launch
    // route once, without persisting a source, referrer, or recipient identifier.
    function entryType() {
      const loc = env.location
      if (loc.search !== '?via=sms' || loc.hash || ![path, path + 'index.html'].includes(loc.pathname)) return 'unmarked'
      try {
        // The replay and engagement SDKs may only start on a clean route.
        env.history.replaceState(env.history.state, '', loc.pathname)
        return 'sms_link'
      } catch { return 'unmarked' }
    }
    function ensureSession(uid, now) {
      const link = linked(uid)
      if (session && (uid !== session.uid || !sameIdentity(session) || now - session.last >= 1800000 || now < session.last)) {
        const samePage = uid === opened
        reset()
        if (samePage) opened = uid
      }
      if (!session) session = {
        uid, link, scope: link ? 'linked:v3' : 'app:v3:' + service,
        device: link && uid === guest ? read(guest).device : (env.crypto || globalThis.crypto).randomUUID(),
        id: now, entry: entryType(),
      }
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
        if (!authorized(uid) || !online() || (opening && opened === uid)) return false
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
        const id = await (uid === guest ? undefined : s.pseudonym ??= userId(uid, webCrypto, s.scope))
        if (revision !== version || !current(s)) return false
        if (native) {
          if (experience !== native.active || !eligible(s)) return false
          Object.assign(props, native.event.event_properties)
        } else if (destination && destination === experience && eligible(s)) {
          // Never echo an SDK event, a private screen or a Replay identifier.
          destination.sdk.forward({ event_type: name, event_properties: { ...props } })
        }
        // Keep the classification local to the HTTP V2 event, out of targeting.
        props.entry_type = s.entry
        props.visitor_type = uid === guest ? 'guest' : 'member'
        props.identity_scope = props.visitor_type + (s.link ? '_linked' : '_app')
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
        const ok = result.ok === true && !request.signal.aborted
        if (current(s) && !request.signal.aborted) lastResponse = { uid, ok }
        return ok
      } catch {
        if (request && !request.signal.aborted && session?.uid === account()) lastResponse = { uid: session.uid, ok: false }
        return false
      } finally {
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
        recognized(uid)
        if (uid === guest) scheduleExpiry()
        void reconcile(uid)
        if (!authorized(uid) || !online()) { if (session) reset(); return }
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
      choice, bindConsentCloud, setConsent, setReplay, activate, clearGuest, reset, record }
    if (configured && env.document) {
      env.document.addEventListener('click', interaction, true)
      env.document.addEventListener('change', interaction, true)
      env.addEventListener('storage', e => {
        // A second open app can receive a decision while it is still asking.
        // Dismiss its first-visit prompt, never save a stale draft over that choice.
        if (e.key === key(guest) && account() === guest && permission(guest))
          env.document.querySelector?.('#consent-center[open][data-first-visit]')?.close()
        if (account() === guest && e.key === declined(here)) { announce(); return }
        if (!e.key || e.key === key(account()) ||
          (service === 'golfer-maker' ? e.key === 'gm-session' : e.key === 'baro.auth.present')) {
          if (e.key === key(account()) && session && sameIdentity(session) &&
              authorized(session.uid) && e.oldValue && e.newValue) {
            try {
              const [a,b] = [e.oldValue,e.newValue].map(v=>JSON.parse(v))
              if (a.link === b.link && a.device === b.device && (a[here] === b[here] || session.uid === guest)) {
                if (a[here] !== b[here]) {
                  if (!(b[here] & REPLAY)) stopReplay()
                  if (!(b[here] & ENGAGE)) stopEngagement()
                  activate()
                }
                if (session.uid === guest) scheduleExpiry()
                announce()
                return
              }
            } catch {}
          }
          reset()
          activate()
          announce()
        }
      })
      env.addEventListener('offline', () => {
        const previous = opened
        reset()
        opened = previous
      })
      env.addEventListener('online', () => { verified = lastSync = null; activate() })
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
