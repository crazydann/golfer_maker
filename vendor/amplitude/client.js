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
  // Separate the SDK's channel from product events. Keep in sync with the
  // positive contracts in tools/engagement-sdk/web.mjs and guides.mjs.
  const uuid = v => typeof v === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)
  const count = v => Number.isSafeInteger(v) && v >= 0
  const experimentKey = v => typeof v === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v)
  const guideKey = v => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(v)
  const prefix = '[Guides-Surveys] '
  const guideSignal = /^(?:Engagement Booted|(?:Guide|Survey) (?:Viewed|Completed|Engaged|Dismissed|Rage Closed|Snoozed|Step Completed|Step Skipped)|Survey (?:Submitted|Abandoned)|Guide (?:Tooltip Icon Viewed|Checklist Expand State Changed)|Error(?:: Pin Target Not Found)?)$/
  const guideFields = {
    Key: guideKey, 'Variant ID': v => count(v) || guideKey(v), 'Step ID': count,
    'Question UUID': uuid, 'Lifecycle UUID': uuid, 'Step Index': count,
    'Action Index': count, 'History Version': count, Version: v => v === '1',
    'Is Last Step': v => typeof v === 'boolean', 'Was Completed Via CTA': v => typeof v === 'boolean',
  }
  const response = prefix + 'Survey Response'
  const closedChoice = v => Array.isArray(v) && v.length === 1 && ['예', '아니요', 'yes', 'no'].includes(v[0])
  function validSDK(name, fields) {
    if (name === '$exposure' || name === '$impression') {
      return experimentKey(fields.flag_key) && experimentKey(fields.variant) &&
        Object.entries(fields).every(([k, v]) =>
          ['flag_key', 'variant', 'experiment_key'].includes(k) && experimentKey(v))
    }
    if (typeof name !== 'string' || !name.startsWith(prefix) || !guideSignal.test(name.slice(prefix.length))) return false
    for (const [key, value] of Object.entries(fields)) {
      if (!key.startsWith(prefix)) return false
      const field = key.slice(prefix.length)
      if (Object.hasOwn(guideFields, field) && guideFields[field](value)) continue
      // A response, if present, must be the exact pair made by guideEvent.
      if (name !== prefix + 'Survey Submitted') return false
      const answer = fields[response]
      if (count(answer) && answer <= 10 && [response, response + ' Number'].includes(key) &&
          fields[response + ' Number'] === answer) continue
      if (closedChoice(answer) && [response, response + ' Array'].includes(key) &&
          closedChoice(fields[response + ' Array']) && answer[0] === fields[response + ' Array'][0]) continue
      return false
    }
    return true
  }
  // Snapshot before awaiting the account digest. Only SDK keys can be merged;
  // never let an integration replace a common field or install a toJSON hook.
  function sdkSnapshot(values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) return
    const copy = Object.create(null)
    for (const [key, value] of Object.entries(values)) {
      if (!key.startsWith(prefix) && !['flag_key', 'variant', 'experiment_key'].includes(key)) return
      if (Array.isArray(value)) {
        if (value.length !== 1) return
        copy[key] = [value[0]]
      } else copy[key] = value
    }
    return copy
  }

  const validUid = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid)
  async function userId(uid, webCrypto = globalThis.crypto, scope = 'portfolio:v1:golfer-maker-mvp') {
    if (!validUid(uid)) throw Error('identity')
    const bytes = new TextEncoder().encode(scope + ':' + uid)
    const hash = await webCrypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
  }

  function create(product, config, currentMember, env, guestReady, verifiedEmail) {
    const { service, path, events, actions, screens, screen, action } = product
    const { projectKey, region } = config || {}
    const configured = typeof projectKey === 'string' && /^[a-zA-Z0-9_-]+$/.test(projectKey) &&
      !projectKey.startsWith('AIza') && Object.hasOwn(endpoints, region) &&
      env?.location?.origin === 'https://crazydann.github.io' &&
      [path, path + 'index.html'].includes(env.location.pathname)
    // The version describes the notified purposes, fields, terms and destination.
    // A new allowlisted action within the same scope does not change this version.
    const version = '20261217-pilot-v2'
    const here = service === 'golfer-maker' ? 'golf' : 'baro'
    const other = here === 'golf' ? 'baro' : 'golf'
    const approval = region + ':' + projectKey
    const STATS = 1, REPLAY = 2, ENGAGE = 4, MARKETING = 8
    // Guest receipts are local to this browser, never synchronized to an account.
    // Pin each service to its own destination. Never accept on a peer’s behalf.
    const pins = { golf: 'US:da419d99c2ebd6c415ee694048de5b20', baro: 'US:efaa643dccf91b5196f35e380ebb9cf9' }
    const guestVersion = 'guest-20261216-v5'
    const lifetime = 24 * 60 * 60 * 1000
    const memberLifetime = 365 * lifetime
    const key = uid => uid === guest ? 'portfolio.guest.v4' : 'portfolio.choice.v3.' + uid
    const seenKey = (uid, app) => 'portfolio.joined.v3.' + app + '.' + uid
    const declined = app => (app === 'golf' ? 'golfer-maker' : 'baro-align') + '.analytics.v3.declined'
    let expiryTimer, noticeTimer, deferredNotice
    const sending = new Set(), blocked = new Set()
    let priorityBytes = 0, consentWrites = new Map()
    let session, opened, loading, replay, observer, frame, views, replayRetryTimer, revision = 0
    let pageExited = false
    let refreshViews = false, scrollTimer
    let pilotStart
    let experience, engagementScript, webRetired = false
    let cloud, sync, lastSync, lastResponse, verified, refreshTimer, deadlineTimer, verificationRetry, checkpoint
    const refreshAfter = 50000, maxAge = 60000
    const retryDelays = [2000, 8000, 30000]
    const pilot = STATS | REPLAY | ENGAGE | MARKETING
    // The bound pilot accepts only complete participation or withdrawal.
    // Unbound SDK contract tests also exercise individual capabilities.
    const validLevel = value => value === 0 || value === pilot ||
      (!cloud && [1, 3, 5, 7, 13].includes(value))
    const valid = value => value && validLevel(value.golf) && validLevel(value.baro) &&
      typeof value.link === 'boolean' && (!value.link || !!(value.golf && value.baro))
    const fields = ({ golf, baro, link }) => ({ golf, baro, link })
    // A saved grant is unusable if the participant cannot review or withdraw
    // it. Keep a failed page paused until a fresh load checks both controls
    // and storage again. Missing/expired receipts still use the normal prompt.
    let paused
    function participationIssue() {
      if (!configured || !config.participationSessionKey || paused) return paused
      const ui = env.ConsentCenter
      if (typeof ui?.open !== 'function' || typeof ui.pending !== 'function' || typeof ui.links !== 'function') {
        paused = 'controls'
      } else {
        try {
          const id = env.localStorage.getItem(config.participationSessionKey)
          env.localStorage.getItem(key(validUid(id) ? id : guest))
        } catch { paused = 'storage' }
      }
      return paused
    }
    function account() {
      if (!configured || participationIssue()) return null
      try {
        const uid = currentMember()
        if (!uid && guestReady?.()) return guest
        if (!validUid(uid)) return null
        if (service === 'golfer-maker' && env.localStorage.getItem('gm-session') !== uid) return null
        return uid
      } catch { return null }
    }
    // Read the authenticated address only after consent. Never use form
    // contents, a stored profile, or a UID as a fallback for a missing email.
    function memberEmail(uid) {
      if (uid === guest) return
      try {
        const value = verifiedEmail?.(uid)
        if (typeof value === 'string' && value.length >= 5 && value.length <= 254 &&
            !/[\s\x00-\x1f\x7f]/.test(value) && /^[^@]+@[^@.]+(?:\.[^@.]+)+$/.test(value)) return value
      } catch { /* A missing or changing session cannot identify an event. */ }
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
        if (r && Number.isSafeInteger(r.time) && Date.now() >= r.time + memberLifetime) {
          env.localStorage.removeItem(key(uid))
          return
        }
        if (!valid(r) || r.version !== version || !Number.isSafeInteger(r.time) || r.time > Date.now() ||
            !Number.isSafeInteger(r.revision) || r.revision < 0 || !r.projects ||
            (r.golf || r.baro) && (r.overseas !== true || r.age !== true)) return
        // Local participation expires per service. Opening the companion
        // service or changing its choice cannot renew this grant.
        for (const app of ['golf', 'baro']) {
          if (!r[app]) continue
          const since = r.since?.[app] ?? r.time
          if (!Number.isSafeInteger(since) || since > r.time) return
          if (Date.now() >= since + memberLifetime) {
            r[app] = 0
            r.link = false
          }
        }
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
    // Local participation unlocks the app even offline. A synchronized member's
    // delivery permission is short-lived and never persisted or shared by tabs.
    function fresh(uid, r) {
      const now = Date.now()
      return verified?.uid === uid && verified.revision === r?.revision && verified.time === r.time && !r.dirty &&
        now >= verified.at && now < verified.until && (!r[here] || verified.email === memberEmail(uid))
    }
    function authorized(uid) {
      const r = read(uid)
      if (!permission(uid)) return false
      if (uid === guest) return true
      return (!cloud || fresh(uid, r)) && !!memberEmail(uid)
    }
    function linked(uid) {
      const r = read(uid)
      if (!r?.age || !r.overseas || !level(r, here, uid)) return false
      if (uid !== guest && cloud) {
        if (!fresh(uid, r) || Date.now() >= verified.linkUntil) return false
        // Never override a locally expired or revoked peer decision.
        if (!r.projects[other]) return true
      }
      return !!(r.link && level(r, other, uid))
    }
    // Use the time of the decision, not a later retry, migration or
    // change in the companion app. Legacy heads without dates are app-only.
    function grantedAt(receipt, app) {
      const date = receipt?.since?.[app]
      return receipt?.[app] && Number.isSafeInteger(date) && date > 0 ? date : 0
    }
    function overlap(receipt) {
      const first = Math.min(grantedAt(receipt, 'golf'), grantedAt(receipt, 'baro'))
      return first ? first + memberLifetime : 0
    }
    function forgetVerification() {
      verified = null
      env.clearTimeout?.(refreshTimer)
      env.clearTimeout?.(deadlineTimer)
      env.clearTimeout?.(verificationRetry)
    }
    function pauseMember(uid) {
      // Retire the sender, queued work and both SDKs. Keep only in-page
      // continuity data, never a usable authorization or missed actions.
      if (session) {
        const { email, link, scope, device, id, entry, last, sequence, background,
          screen, depth, snapshotSent, snapshotReported } = session
        const local = read(uid)
        const retain = session.active && uid === session.uid && uid === verified?.uid &&
          email && email === memberEmail(uid) && permission(uid) === pilot &&
          !local?.dirty && local?.revision === verified.revision && local.time === verified.time
        const prior = retain && { uid, email, link, scope, device, id, entry, last, sequence, background,
          screen, depth, snapshotSent, snapshotReported }
        reset()
        if (prior) {
          checkpoint = { prior, revision: verified.revision, time: verified.time }
          opened = uid
        }
      }
      forgetVerification()
    }
    function scheduleVerification(proof) {
      if (!env.setTimeout) return
      const active = () => verified === proof && account() === proof.uid
      refreshTimer = env.setTimeout(() => {
        if (active() && !pageExited && !env.document?.hidden && session && Date.now() - session.last < 1800000)
          void reconcile(proof.uid)
      }, Math.max(0, proof.at + refreshAfter - Date.now()))
      deadlineTimer = env.setTimeout(() => {
        if (!active()) return
        const resume = session && Date.now() - session.last < 1800000
        pauseMember(proof.uid)
        if (resume && !env.document?.hidden) activate()
        announce()
      }, Math.max(0, proof.until - Date.now()))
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
        link: linked(uid), pending: level(r, here, uid) !== pilot, time: r?.since?.[here] ?? r?.time,
        stoppedOnSync: !!(r?.revision && r.age && !r.golf && !r.baro),
        cloud: !!r?.revision && !r.dirty, delivered: lastResponse?.uid === uid ? lastResponse.ok : null,
      }
      try {
        if (uid === guest) {
          view.expiresAt = r?.until[here]
        }
        // An old choice can explain the new notice, never prefill consent.
        if (uid !== guest && view.pending) {
          const old = env.localStorage.getItem(service + '.analytics.v2.member.' + uid)
          const legacy = [approval, approval + ':replay', approval + ':engage', approval + ':replay:engage']
          const i = legacy.indexOf(old)
          if (i >= 0) view.legacy = [1, 3, 5, 7][i]
          if (JSON.parse(env.localStorage.getItem(key(uid)) || 'null')?.version === '20261216-pilot-v1')
            view.legacy = pilot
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
        if (cloud && (value[other] !== view[other] || value.link !== !!(value[here] && value[other]))) return false
        const extra = (value.golf & ~view.golf) || (value.baro & ~view.baro) || (value.link && !view.link)
        if (extra && confirmed !== true) return false
        try { if (initial !== refusals()) return false } catch {
          blocked.add(uid)
          reset()
          return false
        }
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
      checkpoint = null
      env.clearTimeout?.(verificationRetry)
      lastResponse = null
      views?.stop()
      views = null
      refreshViews = false
      env.clearTimeout?.(scrollTimer)
      env.clearTimeout?.(replayRetryTimer)
      replayRetryTimer = null
      pilotStart = opened = session = null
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
        if (value[here]) env.localStorage.removeItem(declined(here))
        else if (remember) env.localStorage.setItem(declined(here), version)
      } catch {}
      try { removeLegacyGuest() } catch {}
      return true
    }
    function storePermission(uid, value, paired, remember = true, baseline = 0) {
      const old = read(uid)
      const previous = permission(uid), level = value[here]
      if (!level || !previous || linked(uid) !== value.link) reset()
      else {
        if (!(level & REPLAY)) stopReplay()
        if (!(level & ENGAGE) || ((previous & MARKETING) && !(level & MARKETING))) stopEngagement()
      }
      if (uid === guest) {
        if (!storeGuest(value, old, remember)) return false
      } else {
        const projects = { [here]: approval }
        // Merely having an account in the other app is not acceptance
        // of its new terms. Remember only an explicit or prior pilot choice.
        if (paired && (value[other] || old?.projects[other] === marker(uid, other)))
          projects[other] = marker(uid, other)
        const time = Date.now(), since = { [here]: time }
        if (projects[other]) since[other] = old?.since?.[other] ?? old?.time ?? time
        const next = { ...fields(value), version, time, since, projects,
          revision: old?.revision || baseline, dirty: true,
          pendingApps: [...new Set([...(old?.pendingApps || []), here])],
          age: !!(value.golf || value.baro), overseas: !!(value.golf || value.baro) }
        if (!persist(uid, next, !remember && !level)) return false
        try {
          env.localStorage.removeItem(service + '.analytics.v2.member.' + uid)
        } catch {}
      }
      if (remember) {
        // Only a newly persisted full grant from this page can mark a start.
        // A member still needs server confirmation. Nothing about the dialog
        // or its interactions is buffered, and a restored receipt cannot qualify.
        pilotStart = previous !== pilot && level === pilot ? { uid, time: read(uid)?.time } : null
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
        [here]: allow ? STATS | (withReplay ? REPLAY : 0) | (permission(uid) & (ENGAGE | MARKETING)) : 0 }, false, false)
    }
    function setReplay(allow) {
      return typeof allow === 'boolean' && !!permission(account()) && setConsent(true, allow)
    }
    function setEngagement(allow) {
      const uid = account(), level = permission(uid)
      if (cloud || !level || typeof allow !== 'boolean') return false
      return storePermission(uid, { golf: 0, baro: 0, link: false,
        [here]: allow ? level | ENGAGE : level & ~(ENGAGE | MARKETING) }, false, false)
    }
    function removeLegacyGuest() {
      env.sessionStorage.removeItem(service + '.analytics.v3.visit')
      env.sessionStorage.removeItem(service + '.analytics.v2.visit')
    }
    function clearGuest() {
      env.document?.querySelector?.('#consent-center[open]')?.close()
      deferredNotice?.disconnect()
      deferredNotice = null
      reset()
      forgetVerification()
      lastSync = null
      env.clearTimeout?.(expiryTimer)
      try { env.localStorage.removeItem(key(guest)) } catch { blocked.add(guest) }
      try { removeLegacyGuest() } catch {}
    }
    // A local terms dialog never needs analytics, even on invitation links.
    // Defer to an existing system dialog or workout. The SDK still has its
    // own, stricter URL and screen checks below.
    function scheduleNotice() {
      if (!cloud || !configured || !env.ConsentCenter || !env.document ||
          env.document.hidden || noticeTimer || permission(account()) === pilot || !choice()?.pending) return
      noticeTimer = env.setTimeout(() => {
        noticeTimer = null
        const doc = env.document
        if (doc.hidden || !choice()?.pending || doc.querySelector('#consent-center[open]')) return
        const busy = doc.querySelector('dialog[open], #play:not([hidden]), #golf:not([hidden])')
        if (busy) {
          deferredNotice?.disconnect()
          deferredNotice = new env.MutationObserver(() => {
            if (busy.isConnected && busy.matches('dialog[open], #play:not([hidden]), #golf:not([hidden])')) return
            deferredNotice.disconnect()
            scheduleNotice()
          })
          deferredNotice.observe(doc.body, { childList: true, subtree: true,
            attributes: true, attributeFilter: ['hidden', 'open'] })
          return
        }
        env.ConsentCenter.open(usage)
      }, 0)
    }
    function bindConsentCloud(getApi) {
      cloud = getApi
      recognized(account())
      scheduleNotice()
    }
    // An app can always withdraw locally. A server read can reduce permissions,
    // never switch a new device on. Do not overwrite a newer remote withdrawal.
    async function reconcile(uid, retry = 0) {
      if (!cloud || !uid || uid === guest || !online()) return
      // A newer decision invalidates the old read immediately, but an issued
      // transaction may still commit. Wait for that account's write, then
      // re-read the head and the latest local choice. Reset cancels the marker.
      const writer = consentWrites.get(uid)
      if (writer) {
        if (lastSync !== writer) lastSync = writer.followUp = { uid }
        return
      }
      if (sync && sync === lastSync && sync.uid === uid && Date.now() >= sync.at && Date.now() - sync.at < maxAge) return
      const local = read(uid)
      if (!local || !retry && lastSync?.uid === uid && lastSync.time === local.time &&
          lastSync.revision === local.revision && Date.now() >= lastSync.at &&
          Date.now() - lastSync.at < refreshAfter && (lastSync.failed || fresh(uid, local))) return
      const email = permission(uid) ? memberEmail(uid) : undefined
      const attempt = { uid, time: local.time, revision: local.revision, at: Date.now() }
      env.clearTimeout?.(verificationRetry)
      sync = lastSync = attempt
      let confirmed = false, transient = false, timeout
      const unchanged = () => lastSync === attempt && uid === account() &&
        JSON.stringify(read(uid)) === JSON.stringify(local) && (!permission(uid) || email === memberEmail(uid))
      try {
        const api = cloud()
        if (!api?.readConsent) { transient = true; return }
        // An unresponsive read must not hold the page in verification forever.
        // Do not race the write, whose commit may still be in flight.
        const readHead = api.readConsent()
        let remote = env.setTimeout ? await Promise.race([readHead, new Promise((_, reject) => {
          timeout = env.setTimeout(() => reject(Error('timeout')), maxAge)
        })]) : await readHead
        env.clearTimeout?.(timeout)
        if (!unchanged() || remote && !valid(remote)) return
        const head = remote?.revision || 0
        if (remote && (!Number.isSafeInteger(head) || head < 1 || head < local.revision)) return
        if (!remote && local.revision) {
          reset()
          persist(uid, null, true)
          scheduleNotice()
          announce()
          return
        }
        const target = fields(local)
        // Merge only decisions explicitly awaiting upload, never a stale
        // copy of the other app's receipt from this browser.
        for (const app of ['golf', 'baro']) {
          if (!local.pendingApps?.includes(app)) target[app] = remote?.[app] || 0
        }
        // A previous notice has no pilot grants to merge. Its sequence is
        // still required to atomically replace the old receipt.
        if (!remote?.legacy && head !== local.revision) {
          for (const app of ['golf', 'baro']) target[app] &= remote?.[app] || 0
        }
        // Preserve the other service's clock. Backfill a legacy receipt
        // only from this app's actual local grant, never from the head time.
        const since = { golf: 0, baro: 0 }
        for (const app of ['golf', 'baro']) {
          if (!target[app]) continue
          const prior = grantedAt(remote, app)
          const explicit = local.pendingApps?.includes(app)
          const ownProof = app === here && level(local, here, uid) === pilot
          const decided = grantedAt(local, app)
          since[app] = prior
          if (decided && (explicit || ownProof) &&
              (!prior || (explicit && decided >= prior + memberLifetime))) since[app] = decided
        }
        const proposed = { ...target, since }
        target.link = overlap(proposed) > Date.now()
        const backfill = !local.dirty && !grantedAt(remote, here) && since[here]
        const changedDate = ['golf', 'baro'].some(app => since[app] !== grantedAt(remote, app))
        if (backfill || local.dirty && (!remote || remote.legacy || changedDate ||
            Object.keys(target).some(k => remote[k] !== target[k]))) {
          consentWrites.set(uid, attempt)
          try { remote = await api.saveConsent(head, target, since) }
          finally { consentWrites.delete(uid) }
        }
        if (!unchanged() || !valid(remote) || !Number.isSafeInteger(remote.revision) || remote.revision < 1 ||
            Date.now() - attempt.at >= maxAge || Date.now() < attempt.at) return
        const linkUntil = remote.link ? overlap(remote) : 0
        const updated = { ...local, revision: remote.revision, dirty: false }
        delete updated.pendingApps
        for (const app of ['golf', 'baro']) updated[app] &= remote[app]
        updated.link = !!(updated.link && remote.link && updated.golf && updated.baro)
        const changed = updated[here] !== local[here] || updated.link !== local.link
        if (changed && (session || !updated[here])) reset()
        if (JSON.stringify(local) !== JSON.stringify(updated) && !persist(uid, updated)) return
        const localEnd = (updated.since?.[here] ?? updated.time) + memberLifetime
        const peerEnd = updated.projects[other] && updated[other]
          ? (updated.since?.[other] ?? updated.time) + memberLifetime : Infinity
        const linkedEnd = Math.min(linkUntil, peerEnd)
        forgetVerification()
        verified = { uid, email, time: updated.time, revision: remote.revision, at: attempt.at, linkUntil: linkedEnd,
          until: Math.min(attempt.at + maxAge, localEnd, linkedEnd > Date.now() ? linkedEnd : Infinity) }
        confirmed = true
        if (updated[here]) scheduleVerification(verified)
        attempt.revision = remote.revision
        // A background refresh is not user activity. Keep the idle timeout.
        if (!session || !current(session)) activate()
        if (attempt.guideView && session?.uid === uid && current(session)) {
          session.guideView = attempt.guideView
        }
        announce()
      } catch {
        // Keep the local choice for retry, never replay missed actions.
        transient = true
      } finally {
        env.clearTimeout?.(timeout)
        if (!confirmed && lastSync === attempt && uid === account()) {
          // Do not throttle confirmation of a changed account or receipt.
          attempt.failed = unchanged()
          pauseMember(uid)
          const pendingChoice = local.dirty && local.pendingApps?.includes(here)
          if (transient && retry < retryDelays.length && unchanged() && (permission(uid) === pilot || pendingChoice) && env.setTimeout) {
            verificationRetry = env.setTimeout(() => {
              if (unchanged() && online() && !pageExited && !env.document?.hidden &&
                  (!checkpoint || Date.now() - checkpoint.prior.last < 1800000)) void reconcile(uid, retry + 1)
            }, retryDelays[retry])
          }
        }
        attempt.guideView = null
        const latest = sync === attempt
        if (latest) sync = null
        if (lastSync && (latest || lastSync === attempt.followUp) && !unchanged()) void reconcile(account())
      }
    }
    const online = () => env.navigator.onLine === true
    const sameIdentity = s => s.link === linked(s.uid) &&
      (s.uid === guest ? !s.link || s.device === read(guest)?.device : !!s.email && s.email === memberEmail(s.uid))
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
    function cancelGuideView() {
      if (session) session.guideView = null
      if (sync) sync.guideView = null
    }
    function stopEngagement() {
      cancelGuideView()
      if (session) session.guideToken = null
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
    function guideAllowed(uid) {
      return region === 'US' && (permission(uid) & ENGAGE) !== 0 &&
        !env.opener && !env.document.hidden && safePage() &&
        !env.document.querySelector('#consent-center[open]') && publicScreen(screen(env.document))
    }
    function eligible(s) {
      return current(s) && Date.now() - s.last < 1800000 && guideAllowed(s.uid)
    }
    // An offer may wait for a dialog to close, never for a new session.
    // Expose only an opaque in-memory token to compare at those two moments.
    function memberGuideSession() {
      const s = session, age = s && Date.now() - s.last
      if (!s?.active || s.uid === guest || age < 0 || age >= 1800000 ||
          !current(s) || !(permission(s.uid) & MARKETING)) return null
      return s.guideToken ??= Object.freeze({})
    }
    // An existing Golf receipt can still be syncing when the member returns
    // home. Only this already opted-in view can wait for its own verification.
    function onMemberGuideView(id, recordView) {
      const uid = account()
      if (!uid || uid === guest || !(permission(uid) & MARKETING) || !online() || !guideAllowed(uid) || screen(env.document) !== id) return
      if (session?.active && current(session)) {
        session.guideView = { id, recordView }
        observeView()
      } else if (sync?.uid === uid && !authorized(uid)) {
        sync.guideView = { id, recordView }
      }
    }
    async function syncEngagement(s) {
      if (experience && experience.session !== s) stopEngagement()
      if (!(permission(s.uid) & ENGAGE)) return stopEngagement()
      if (experience) {
        experience.sdk?.visible(eligible(s))
        return
      }
      if (!eligible(s) || s.nextAttempt > Date.now()) return
      const active = { session: s, controller: new AbortController(), marketing: !!(permission(s.uid) & MARKETING) }
      experience = active
      const allowed = () => experience === active && eligible(s) &&
        (!active.marketing || !!(permission(s.uid) & MARKETING))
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
          onReady: observeView,
          screen: () => allowed() ? screen(env.document) : null,
          surveyDelivery(outcome) {
            if (!allowed() || !['succeeded', 'failed'].includes(outcome)) return
            // The public record API cannot synthesize an SDK receipt.
            surveySource = active
            try { void usage.record('survey_response_delivery', { outcome }) }
            finally { surveySource = null }
          },
          signal: active.controller.signal,
          emit(event) { if (allowed() && event) void deliver(event.event_type, undefined, { active, event }) },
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
    function replayState(s) {
      if (!(permission(s.uid) & REPLAY)) return 'off'
      if (env.opener || !safePage() || region !== 'US') return 'restricted'
      if (replayProperty(s)) return 'ready'
      return replay?.session === s ? 'starting' : 'unavailable'
    }
    function missingReplay(s, reason) {
      if (!current(s) || s.replayIssue === reason) return
      s.replayIssue = reason
      void usage.record('replay_unavailable', { replay_state: reason })
    }
    async function syncReplay(s) {
      if (pageExited || !current(s)) return
      s.safeRoute = safePage()
      const eligible = () => current(s) && !env.opener && region === 'US' && !!(permission(s.uid) & REPLAY) &&
        (!env.document.hidden || !!replay?.ready) && safePage() && Date.now() - s.last < 1800000
      if (!eligible()) {
        stopReplay()
        if (replayState(s) === 'restricted') missingReplay(s, 'restricted')
        return
      }
      if (replay?.session === s) {
        // A cached page may have lost its recorder while it was suspended.
        if (!replay.ready || replayProperty(s)) return
        stopReplay()
      }
      if (s.retryAfter > Date.now()) return
      env.clearTimeout?.(replayRetryTimer)
      const token = { session: s }
      replay = token
      const allowed = () => token === replay && eligible()
      // The first upload can finish before SDK.start resolves. Both checks
      // must concern this exact run. Never publish an ID from a retired run.
      function snapshotSent() {
        token.sent = true
        if (!token.ready || pageExited || s.snapshotSent || !allowed() || !replayProperty(s)) return
        s.snapshotSent = true
        void usage.record('replay_snapshot_sent', { duration_band: duration(s) })
      }
      let sdk
      try {
        sdk = await (loading ??= loadModule('replay.js', 'ProductReplay').catch(e => { loading = null; throw e }))
        if (!allowed()) { if (replay === token) stopReplay(); return }
        const readScreen = () => env.document.querySelector('#consent-center[open]') ? null :
          (product.heatmapScreen || screen)(env.document)
        const ready = await sdk.start({ projectKey, deviceId: s.device, sessionId: s.id, allowed, screen: readScreen, snapshotSent })
        if (ready && allowed() && replayProperty(s)) {
          token.ready = true
          s.replayIssue = null
          void usage.record('replay_started')
          if (token.sent) snapshotSent()
          return
        }
      } catch { /* Optional SDK or configuration unavailable. */ }
      if (token === replay) {
        stopReplay()
        if (!eligible()) return
        // A local bundle fetch can fail before the SDK even attempts remote
        // eligibility. Retry it promptly once, keeping the remote cooldown.
        const reload = !sdk && !s.retriedLoad
        const delay = reload ? 1000 : 60000
        s.retryAfter = Date.now() + delay
        missingReplay(s, 'unavailable')
        if ((reload || !s.retried) && env.setTimeout) {
          if (reload) s.retriedLoad = true
          else s.retried = true
          replayRetryTimer = env.setTimeout(() => {
            if (eligible() && !env.document.hidden) void syncReplay(s)
          }, delay + 10)
        }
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
      if (checkpoint) {
        const prior = checkpoint.prior
        const match = prior.uid === uid && verified?.uid === uid && checkpoint.revision === verified.revision &&
          checkpoint.time === verified.time && sameIdentity(prior)
        checkpoint = null
        if (!match) opened = null
        else if (now >= prior.last && now - prior.last < 1800000) {
          // Use a distinct object so old promises can never become current.
          // A silent recheck alone does not restart the inactivity clock.
          session = prior
          session.restored = true
          return session
        }
      }
      if (session && (uid !== session.uid || !sameIdentity(session) || now - session.last >= 1800000 || now < session.last)) {
        const samePage = uid === opened
        reset()
        if (samePage) opened = uid
      }
      if (!session) session = {
        // Only HTTP V2 uses email. Keep assignment and guide SDKs on their
        // existing opaque identifier so no address enters their URLs or stores.
        uid, link, email: memberEmail(uid), scope: link ? 'linked:v3' : 'app:v3:' + service,
        device: link && uid === guest ? read(guest).device : (env.crypto || globalThis.crypto).randomUUID(),
        id: now, entry: entryType(), sequence: 0,
      }
      session.last = now
      return session
    }
    const controls = new Set(['control_activated', 'control_viewed', 'opportunity_selected'])
    const impressions = new Set(['control_viewed', 'content_viewed', 'club_job_control_viewed'])
    const passive = new Set([...impressions, 'session_backgrounded', 'page_exited', 'replay_unavailable',
      'replay_started', 'replay_snapshot_sent', 'performance_measured', 'scroll_depth_reached'])
    function duration(s) {
      const ms = Date.now() - s.id
      return ms < 1000 ? 'under_1s' : ms < 3000 ? '1_to_3s' : ms < 10000 ? '3_to_10s' : '10s_plus'
    }
    // Check the complete HTTP V2 event after all SDK, screen, release and
    // replay data have been added. Fail closed on an unreviewed field or type.
    function approved(entry, s, native) {
      const { event_type: name, event_properties: props, user_id, device_id, session_id, time,
        insert_id, event_id, app_version, ...unknown } = entry
      if (!count(event_id) || event_id < 1 || event_id !== s.sequence || Object.keys(unknown).length || !uuid(insert_id) || !uuid(device_id) || device_id !== s.device ||
          !count(session_id) || session_id !== s.id || !count(time) || time < session_id ||
          (s.uid === guest ? user_id !== undefined : !s.email || user_id !== s.email) ||
          (app_version !== undefined && (typeof app_version !== 'string' || !/^v?\d{1,6}(?:\.\d{1,6}){0,3}$/.test(app_version)))) return false
      const { service: productName, schema_version, display_mode, visitor_type, identity_scope,
        entry_type, [replayID]: link, ...fields } = props
      if (productName !== service || schema_version !== 1 || !['browser', 'standalone'].includes(display_mode) ||
          !['sms_link', 'unmarked'].includes(entry_type) || visitor_type !== (s.uid === guest ? 'guest' : 'member') ||
          identity_scope !== visitor_type + (s.link ? '_linked' : '_app') ||
          (link !== undefined && link !== s.device + '/' + s.id)) return false
      if (native) {
        const { screen_id, ...signal } = fields
        return publicScreen(screen_id) && screens.has(screen_id) && validSDK(name, signal)
      }
      if (!events.has(name)) return false
      if (controls.has(name) && !actions.has(fields.action_id)) return false
      for (const [key, value] of Object.entries(fields)) {
        if (key === 'screen_id' && screens.has(value)) continue
        if (controls.has(name) && key === 'action_id' && actions.has(value)) continue
        const options = product.eventOptions?.[name]
        if (!options || !Object.hasOwn(options, key) || !options[key].includes(value)) return false
      }
      return true
    }
    // Group only the simultaneous impressions of one paint. Never queue across
    // pages, identity changes, consent boundaries, offline time or SDK bridges.
    function impression(s, entry) {
      let batch = s.batch
      if (!batch || batch.rows.length >= 16) {
        batch = { rows: [] }
        s.batch = batch
        batch.result = Promise.resolve().then(() => {
          if (s.batch === batch) s.batch = null
          return post(s, batch.rows)
        })
      }
      batch.rows.push(entry)
      return batch.result
    }
    async function post(s, rows, parent, retrySDK = false) {
      if (!current(s) || parent?.aborted) return false
      const request = new AbortController()
      const cancel = () => request.abort()
      sending.add(request)
      parent?.addEventListener('abort', cancel, { once: true })
      let reserved = 0
      try {
        // Serialize once. A transient transport retry keeps every insert_id.
        const body = JSON.stringify({ api_key: projectKey, events: rows })
        const type = rows.length === 1 && rows[0].event_type
        const leaving = type === 'session_backgrounded' || type === 'page_exited'
        // Unfinished keepalive bodies share 64 KiB with Replay (up to 60 KiB).
        // Leave room for both exit rows. Protect the first visit and taps even
        // on short visits, without making bulk delivery depend on that quota.
        if (['service_opened', 'session_started', 'control_activated', 'club_job_action'].includes(type)) {
          const size = new TextEncoder().encode(body).byteLength
          if (priorityBytes + size <= 2048) {
            priorityBytes += size
            reserved = size
          }
        }
        const options = {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
          signal: request.signal, keepalive: leaving || reserved > 0, body,
        }
        let ok = false
        for (let n = 0; n < 2; n++) {
          if (!current(s) || request.signal.aborted) return false
          if (n && (env.document?.hidden || s.exited || Date.now() - s.last >= 1800000)) return false
          if (n && parent && (!retrySDK || !eligible(s) ||
              screen(env.document) !== rows[0].event_properties.screen_id)) return false
          let response
          try { response = await env.fetch(endpoints[region], options) } catch { /* transient network error */ }
          ok = response?.ok === true
          if (ok || n || request.signal.aborted || !env.setTimeout || !current(s) ||
              (response && response.status !== 429 && !(response.status >= 500))) break
          // Never replay a promotion trigger or start a retry during teardown.
          if ((parent && !retrySDK) || env.document?.hidden || s.exited || leaving) break
          const delay = response?.status === 429 ? 30000 : 1000
          await new Promise(resolve => {
            const timer = env.setTimeout(finish, delay)
            function finish() {
              env.clearTimeout?.(timer)
              request.signal.removeEventListener('abort', finish)
              resolve()
            }
            request.signal.addEventListener('abort', finish, { once: true })
          })
        }
        if (!current(s) || request.signal.aborted) return false
        lastResponse = { uid: s.uid, ok }
        return ok
      } catch { return false }
      finally {
        priorityBytes -= reserved
        parent?.removeEventListener('abort', cancel)
        sending.delete(request)
      }
    }
    let pilotView, surveySource
    const record = (name, detail) => deliver(name, detail)
    async function deliver(name, detail, native) {
      try {
        if (!native && !events.has(name)) return false
        const sdk = native && sdkSnapshot(native.event.event_properties)
        if (native && !sdk) return false
        const uid = account(), opening = name === 'service_opened'
        const survey = name === 'survey_response_delivery'
        const source = survey && surveySource
        if (survey && (!source || source !== experience || !eligible(source.session))) return false
        const promotion = name === product.marketingEvent
        if (promotion && (!pilotView || session !== pilotView || !(permission(uid) & MARKETING))) return false
        if (!authorized(uid) || !online() || (opening && opened === uid)) return false
        if (pageExited && name !== 'page_exited') return false
        if (name === 'replay_snapshot_sent' && (!session?.snapshotSent || session.snapshotReported)) return false
        if (name === 'replay_snapshot_sent') session.snapshotReported = true
        const wasActive = session?.active && session.uid === uid
        const time = Date.now()
        if (env.document?.hidden && (!wasActive || !current(session) || time < session.last ||
            time - session.last >= 1800000)) return false
        const background = !native && passive.has(name)
        if (background && session && (!current(session) || time - session.last >= 1800000 || time < session.last)) return false
        const s = background && session ? session : ensureSession(uid, time)
        const version = revision
        // A canvas gesture or an embedded game's message can be the first
        // action after idle. Restore observation before dispatching it, just
        // like a parent click. activate marks the session active synchronously.
        if (wasActive && !s.active && !native && !opening && name !== 'session_started') {
          activate()
          if (!s.active || !current(s)) return false
        }
        if (opening) {
          opened = uid
          // Derive this classification here, never from caller-supplied detail.
          detail = pilotStart?.uid === uid && pilotStart.time === read(uid)?.time
            ? { entry_context: 'pilot_start' } : undefined
          pilotStart = null
        }
        const props = { service, schema_version: 1, display_mode: standalone() ? 'standalone' : 'browser' }
        if (!native && controls.has(name)) {
          const id = typeof detail === 'string' ? detail : detail?.action_id
          if (!actions.has(id)) return false
          props.action_id = id
        }
        // Snapshot approved options before any await. Never copy the caller's
        // object, or forward its values to guide and experiment triggers.
        const options = {}
        if (!native && detail && product.eventOptions?.[name]) {
          for (const [key, allowed] of Object.entries(product.eventOptions[name])) {
            const value = Object.hasOwn(detail, key) ? detail[key] : undefined
            if (allowed.includes(value)) options[key] = value
          }
        }
        if (native) {
          if (experience !== native.active || !eligible(s)) return false
          props.screen_id = screen(env.document)
        } else {
          const id = name === 'screen_exited' ? s.screen : env.document && screen?.(env.document)
          if (screens?.has(id)) props.screen_id = id
          else if (name === 'screen_exited' || name === 'screen_viewed' || controls.has(name)) return false
        }
        // Capture the source before a tap or an identity lookup can move the UI.
        // In particular, screen_exited refers to the old screen, not the new DOM.
        const destination = !native && !survey && !passive.has(name) && experience?.sdk && eligible(s) &&
          (!props.screen_id || publicScreen(props.screen_id)) ? experience : null
        const webCrypto = env.crypto || globalThis.crypto
        // Let synchronous logout, account changes and withdrawal cancel an
        // event before it leaves the page, then validate the live identity.
        await Promise.resolve()
        if (revision !== version || !current(s)) return false
        if (promotion && (!destination || destination !== experience || !eligible(s) ||
            !(permission(uid) & MARKETING) || screen(env.document) !== s.screen)) return false
        if (survey && (experience !== source || source.session !== s || !eligible(s))) return false
        if (native) {
          if (experience !== native.active || !eligible(s) || props.screen_id !== screen(env.document)) return false
          Object.assign(props, sdk)
        } else if (destination && destination === experience && eligible(s)) {
          // Never echo an SDK event, a private screen or a Replay identifier.
          // Keep the original guide criteria. Expanded screen context is
          // for HTTP V2 analysis only, not a change to campaign targeting.
          const trigger = { ...props }
          if (!['screen_viewed', 'screen_exited', 'control_activated'].includes(name)) delete trigger.screen_id
          destination.sdk.forward({ event_type: name, event_properties: trigger })
        }
        // Keep the classification local to the HTTP V2 event, out of targeting.
        Object.assign(props, options)
        props.entry_type = s.entry
        props.visitor_type = uid === guest ? 'guest' : 'member'
        props.identity_scope = props.visitor_type + (s.link ? '_linked' : '_app')
        const link = replayProperty(s)
        if (link) props[replayID] = link
        if ((name === 'replay_started' || name === 'replay_snapshot_sent') && (!link || pageExited)) return false
        const entry = {
          user_id: s.email, device_id: s.device, session_id: s.id,
          // A tap and its result can share a millisecond and arrive in reverse
          // network order. Assign their order before batching or retrying.
          event_type: name, event_id: ++s.sequence, time, insert_id: webCrypto.randomUUID(), event_properties: props,
          app_version: product.version,
        }
        if (!approved(entry, s, native) || revision !== version || !current(s)) return false
        if (!native && impressions.has(name)) return impression(s, entry)
        const owner = native?.active || source || (promotion && destination)
        return post(s, [entry], owner?.controller?.signal, !!native || survey)
      } catch { return false }
    }
    function refreshVisibility() {
      if (!session || pageExited || env.document.hidden) return
      refreshViews = true
      observeView()
    }
    function resetPanelDepth(s) {
      const panel = product.views?.panel?.(env.document)
      if (panel === s.depthPanel) return
      s.depthPanel = panel
      s.depth = 0
    }
    function scrollView(e) {
      const s = session, doc = env.document
      if (!s?.active || pageExited || doc.hidden || !e.isTrusted || !s.screen) return
      // Recheck controls uncovered by a sticky bar even in browsers with
      // no scrollend event. Do not rescan the document on every scroll tick.
      if (env.setTimeout) {
        env.clearTimeout?.(scrollTimer)
        scrollTimer = env.setTimeout(refreshVisibility, 120)
      }
      const el = e.target === doc ? doc.scrollingElement : e.target
      if (!el || el.closest?.('form,input,textarea,select,[contenteditable],.amp-private,[data-private],#membership,#accountPanel,#consent-center,#participation-recovery,#golf-operator')) return
      const max = el.scrollHeight - el.clientHeight
      if (!(max > 1 && el.clientHeight > 0 && el.scrollTop > 0)) return
      resetPanelDepth(s)
      const depth = Math.floor((el.scrollTop + 1) * 100 / max)
      if (depth < 25 || (s.depth || 0) >= Math.min(100, depth)) return
      const overlay = doc.querySelector('dialog[open],#sheet:not([hidden]),#play:not([hidden]),#golf:not([hidden])')
      if ((overlay && !overlay.contains(el)) || !current(s) || screen(doc) !== s.screen ||
          Date.now() - s.last >= 1800000) return
      for (const step of [25, 50, 75, 100]) {
        if (step <= (s.depth || 0) || step > depth) continue
        s.depth = step
        void usage.record('scroll_depth_reached', { depth_pct: step })
      }
    }
    function observeView() {
      if (frame || !session || session.exited || env.document.hidden) return
      frame = env.requestAnimationFrame(() => {
        frame = null
        const s = session
        // A pending animation frame can run after pagehide. The SDK has
        // already closed the current view. Only pageshow or a visible
        // return can reattach it and count new impressions.
        if (!s || s.exited || !current(s) || env.document.hidden) return
        const id = screen(env.document)
        // History.replaceState removes invitation fragments without hashchange.
        // Never expose an invitation to Replay or wait for another tap after cleanup.
        if (s.safeRoute !== safePage()) void syncReplay(s)
        env.ProductReplay?.syncPage?.()
        if (screens.has(id) && id !== s.screen) {
          if (s.screen) void usage.record('screen_exited')
          const first = !s.screen
          s.screen = id
          s.depth = 0
          void usage.record('screen_viewed')
          if (first) void usage.record('performance_measured', { metric_id: 'first_screen', duration_band: duration(s) })
        }
        resetPanelDepth(s)
        if (screens.has(id)) views?.sync(id, refreshViews)
        refreshViews = false
        void syncEngagement(s)
        const view = s.guideView
        if (view) {
          if (id !== view.id || !eligible(s) || !(permission(s.uid) & MARKETING) ||
              experience?.session !== s) s.guideView = null
          else if (experience.sdk?.ready) {
            s.guideView = null
            pilotView = s
            try { view.recordView() } finally { pilotView = null }
          }
        }
      })
    }
    function activate() {
      if (pageExited) return
      try {
        const uid = account()
        recognized(uid)
        scheduleNotice()
        if (uid === guest) scheduleExpiry()
        if (checkpoint && (checkpoint.prior.uid !== uid || !permission(uid) ||
            checkpoint.prior.email !== memberEmail(uid))) reset()
        void reconcile(uid)
        if (!authorized(uid) || !online()) {
          // A throttled background timer may not have fired by pageshow.
          if (session && online() && uid && uid === verified?.uid) pauseMember(uid)
          else if (session) reset()
          return
        }
        // A peer decision can rotate identity, but cannot open a hidden tab.
        if (env.document?.hidden) {
          if (session && !current(session)) reset()
          return
        }
        const s = ensureSession(uid, Date.now())
        if (!s.active) {
          s.active = true
          if (!s.restored) {
            void usage.record('service_opened')
            void usage.record('session_started')
            if (standalone()) void usage.record('standalone_opened')
          }
          if (env.document) {
            views = product.views?.observe(env, product, () => current(s) && Date.now() - s.last < 1800000,
              control => void usage.record('control_viewed', control),
              section => void usage.record('content_viewed', section))
            observer = new env.MutationObserver(changes => {
              if (changes?.some(m => (m.type === 'attributes' && ['hidden', 'open', 'inert', 'aria-hidden'].includes(m.attributeName)) ||
                (m.removedNodes?.length && [...m.removedNodes].some(node => node.nodeType === 1)))) refreshViews = true
              observeView()
            })
            observer.observe(env.document.body, { childList: true, subtree: true,
              attributes: true, attributeFilter: ['open', 'hidden', 'inert', 'aria-hidden', 'data-r', 'aria-pressed', 'disabled', 'aria-disabled', 'data-do', 'data-g'] })
          }
        }
        // The visibility event may have returned before member verification.
        // Only the first authorized foreground activation consumes the resume.
        if (s.background) {
          s.background = false
          void usage.record('session_resumed')
        }
        if (env.document) { observeView(); void syncReplay(s) }
      } catch { reset() }
    }
    function interaction(e, target) {
      if (!e.isTrusted || !permission(account()) || !online()) return
      if (!target && product.views?.ignoreClick?.(e)) return
      const el = target || product.views?.target?.(e) || e.target.closest?.('button,a,summary,input,select,[role=button],.gstage[data-g],#gIntro[data-g]')
      if (!el || el.disabled || el.closest('.amp-private,form,[data-private]')) return
      if ((e.type === 'change') !== el.matches('input,select')) return
      const control = product.views ? product.views.describe(el, product) : action(el)
      if (!control || !actions.has(control.action_id || control)) return
      activate()
      views?.tap(el, control, screen(env.document))
      void usage.record('control_activated', control)
    }
    function pointerActivation(e, el) {
      if (e?.isTrusted && e.type === 'pointerdown' && el?.isConnected && el.ownerDocument === env.document &&
          e.target?.closest?.('#gSwing') === el) interaction(e, el)
    }
    function keyboardActivation(e, el) {
      if (e?.type !== 'keydown' || !e.isTrusted || !el?.isConnected || el.ownerDocument !== env.document ||
          e.target?.closest?.('form,input,textarea,select,[contenteditable],.amp-private,[data-private]')) return
      interaction(e, el)
    }
    const consent = () => !!permission(account())
    const usage = { configured, participationIssue, available: () => !!account(), isGuest: () => account() === guest,
      // Read-only for offline play. Never use a local owner as a sender,
      // create a consent draft for them, or start any SDK without account().
      localParticipation: uid => configured && !participationIssue() && validUid(uid) && permission(uid) === pilot,
      isEnabled: consent, consent, deliveryReady: () => online() && authorized(account()),
      replayEnabled: () => !!(permission(account()) & REPLAY),
      engagementEnabled: () => !!(permission(account()) & ENGAGE), setEngagement,
      marketingEnabled: () => !!(permission(account()) & MARKETING),
      experimentNeedsReload: () => webRetired && !!(permission(account()) & ENGAGE),
      choice, bindConsentCloud, setConsent, setReplay, activate, clearGuest, record, keyboardActivation, pointerActivation, onMemberGuideView, memberGuideSession,
      reset() { forgetVerification(); lastSync = null; reset() } }
    if (configured && env.document) {
      env.document.addEventListener('click', interaction, true)
      env.document.addEventListener('change', interaction, true)
      env.document.addEventListener('scroll', scrollView, { capture: true, passive: true })
      env.addEventListener('resize', refreshVisibility)
      env.visualViewport?.addEventListener?.('resize', refreshVisibility)
      env.document.addEventListener('animationend', refreshVisibility, true)
      env.document.addEventListener('transitionend', e => {
        if (['opacity', 'visibility', 'transform'].includes(e.propertyName)) refreshVisibility()
      }, true)
      env.addEventListener('storage', e => {
        // A second open app can receive a decision while it is still asking.
        // Dismiss its first-visit prompt, never save a stale draft over that choice.
        const uid = account()
        if (!e.key || e.key === key(uid) || (uid === guest
          ? e.key === declined(here) || e.key === declined(other)
          : uid && e.key === seenKey(uid, other))) {
          // A changed receipt invalidates the draft. A retired scope must
          // never stay visible as an active settings screen.
          const draft = env.document.querySelector?.('#consent-center[open]')
          if (draft && (!choice()?.pending || !draft.querySelector('[data-consent=back]'))) draft.close()
          scheduleNotice()
        }
        if (uid === guest && e.key === declined(here)) { announce(); return }
        if (!e.key || e.key === key(account()) ||
          (service === 'golfer-maker' ? e.key === 'gm-session' : e.key === 'baro.auth.present')) {
          if (e.key === key(account()) && session && sameIdentity(session) &&
              authorized(session.uid) && e.oldValue && e.newValue) {
            try {
              const [a,b] = [e.oldValue,e.newValue].map(v=>JSON.parse(v))
              if (a.link === b.link && a.device === b.device && (a[here] === b[here] || session.uid === guest)) {
                if (a[here] !== b[here]) {
                  if (!(b[here] & REPLAY)) stopReplay()
                  if (!(b[here] & ENGAGE) || ((a[here] & MARKETING) && !(b[here] & MARKETING))) stopEngagement()
                  activate()
                }
                if (session.uid === guest) scheduleExpiry()
                announce()
                return
              }
            } catch {}
          }
          forgetVerification()
          lastSync = null
          reset()
          activate()
          announce()
        }
      })
      env.addEventListener('offline', () => {
        const previous = opened
        forgetVerification()
        lastSync = null
        reset()
        opened = previous
      })
      env.addEventListener('online', () => { forgetVerification(); lastSync = null; activate() })
      env.addEventListener('hashchange', activate)
      // The replay SDK flushes on pagehide. On revocation/reset we abort it immediately.
      function reportError() { void usage.record('client_error_observed') }
      env.addEventListener('error', reportError)
      env.addEventListener('unhandledrejection', reportError)
      function finishView(e) {
        const s = session
        views?.stop()
        if (!s?.active || !current(s) || Date.now() - s.last >= 1800000) return
        const status = { replay_state: replayState(s) }
        if (e.type === 'pagehide') {
          if (s.exited) return
          s.exited = true
          if (e.persisted) s.background = true
          status.page_state = e.persisted ? 'cached' : 'unloaded'
          void usage.record('page_exited', status)
        } else if (!s.background && !s.exited) {
          s.background = true
          void usage.record('session_backgrounded', status)
        }
      }
      env.addEventListener('pagehide', e => {
        pageExited = true
        pilotStart = null
        finishView(e)
        // A live SDK still needs its own pagehide listener to flush. Invalidate
        // pending loads and configuration requests before they can start a
        // recording or publish a late outcome for the page we just left.
        if (replay && !replay.ready) stopReplay()
        stopEngagement()
      })
      function resumeView() {
        pageExited = false
        if (lastSync?.failed && !env.document.hidden) lastSync = null
        if (session) session.exited = false
        activate()
      }
      env.addEventListener('pageshow', resumeView)
      env.document.addEventListener('visibilitychange', e => {
        if (env.document.hidden) {
          finishView(e)
          cancelGuideView()
          experience?.sdk?.visible(false)
          return
        }
        resumeView()
      })
    }
    return usage
  }
  return { create, userId }
})()
if (typeof window !== 'undefined') window.ProductUsage = ProductUsage
if (typeof module !== 'undefined') module.exports = ProductUsage
