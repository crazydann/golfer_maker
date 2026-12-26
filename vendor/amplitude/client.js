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
  const uuid4 = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)
  // Do not request location lookup. An IP field fails the envelope allowlist.
  const userAgent = v => typeof v === 'string' && v.length <= 512 && /^[\x20-\x7e]+$/.test(v)
  const languageTag = v => typeof v === 'string' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(v)
  const validDevice = (platform, agent, language) => platform === 'Web' &&
    (agent === undefined || userAgent(agent)) && (language === undefined || languageTag(language))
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

  // The official Browser SDK and its autocapture plugins only produce these
  // events. Each one is rebuilt here from reviewed scalar fields. Text, labels,
  // links, attribute values, queries, headers, bodies, stacks and script
  // sources never leave. Unknown shapes fail closed.
  const A = '[Amplitude] '
  const pageViewed = A + 'Page Viewed', webVitals = A + 'Web Vitals'
  const elementEvents = new Set([A + 'Element Clicked', A + 'Element Changed', A + 'Rage Click', A + 'Dead Click', A + 'Error Click'])
  const standardEvents = new Set([...elementEvents, pageViewed, webVitals, A + 'Thrashed Cursor',
    A + 'Viewport Content Updated', A + 'Network Request', A + 'Main Thread Block'])
  const finite = v => typeof v === 'number' && Number.isFinite(v)
  const whole = v => Number.isSafeInteger(v) && v >= 0
  const word = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
  const tagName = v => typeof v === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(v)
  const isoTime = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v)
  const pathStep = /^([a-z][a-z0-9-]{0,31})((?:[#.][A-Za-z_][\w-]{0,63})*)((?::nth-(?:of-type|child)\(\d{1,4}\))?)$/
  // Visible copy of a tapped public control, read by this sender at the tap.
  // Anything that looks like a link, contact detail, token or long number
  // drops the whole text.
  const unsafeCopy = /https?:\/\/|www\.|[^\s@]+@[^\s@]+|(?:\+?\d[-. ()]*){9,}|\d{6,}|[A-Za-z0-9_-]{24,}|[\u0000-\u001f\u007f]/i
  const publicCopy = v => typeof v === 'string' && v.length > 0 && v.length <= 255 && v === v.trim() && !unsafeCopy.test(v)
  // Keep a structural selector only. Drop an ID or class that is not a token
  // of the app's own public stylesheets or a reviewed id: action.
  function publicPath(value, tokens) {
    if (typeof value !== 'string' || !value || value.length > 2048) return
    const steps = value.split(' > ')
    if (steps.length > 64) return
    const out = []
    for (const step of steps) {
      const m = pathStep.exec(step)
      if (!m) return
      out.push(m[1] + (m[2].match(/[#.][A-Za-z_][\w-]*/g) || []).filter(t => tokens.has(t)).join('') + m[3])
    }
    return out.join(' > ')
  }
  function publicAttributes(attrs, actions) {
    if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return
    const out = {}
    for (const [k, v] of Object.entries(attrs)) {
      if (typeof v !== 'string') continue
      if (k === 'data-do' ? word(v) && actions.has('do:' + v)
        : ['data-g', 'role', 'type'].includes(k) ? word(v)
          : /^aria-(?:pressed|expanded|checked|selected|disabled)$/.test(k) ? ['true', 'false', 'mixed'].includes(v)
            : ['disabled', 'hidden', 'open', 'checked', 'selected'].includes(k) && v === '') out[k] = v
    }
    return Object.keys(out).length ? out : undefined
  }
  function publicHierarchy(list, tokens, actions) {
    if (!Array.isArray(list) || list.length > 64) return
    const out = []
    for (const node of list) {
      if (!node || typeof node !== 'object' || !tagName(node.tag)) return
      const item = { tag: node.tag }
      for (const k of ['index', 'indexOfType']) if (whole(node[k])) item[k] = node[k]
      if (tagName(node.prevSib)) item.prevSib = node.prevSib
      if (typeof node.id === 'string' && tokens.has('#' + node.id)) item.id = node.id
      const classes = Array.isArray(node.classes) ? node.classes.filter(c => typeof c === 'string' && tokens.has('.' + c)) : []
      if (classes.length) item.classes = classes
      const attrs = publicAttributes(node.attrs, actions)
      if (attrs) item.attrs = attrs
      out.push(item)
    }
    return out
  }
  function vital(metric) {
    if (!metric || typeof metric !== 'object' || !finite(metric.value)) return
    const out = { value: metric.value }
    if (['good', 'needs-improvement', 'poor'].includes(metric.rating)) out.rating = metric.rating
    if (finite(metric.delta)) out.delta = metric.delta
    if (['navigate', 'reload', 'back-forward', 'back-forward-cache', 'prerender', 'restore'].includes(metric.navigationType)) {
      out.navigationType = metric.navigationType
    }
    return out
  }
  // Same-origin app paths keep only their path. Other hosts keep only their origin.
  function publicUrl(value, ctx) {
    if (typeof value !== 'string' || value.length > 4096) return
    try {
      const url = new URL(value, ctx.origin + ctx.path)
      if (!['https:', 'http:', 'wss:'].includes(url.protocol)) return
      if (url.origin === ctx.origin) return url.pathname.startsWith(ctx.path) && /^[\w./-]{1,256}$/.test(url.pathname) ? url.origin + url.pathname : url.origin
      return url.origin
    } catch {}
  }
  // ctx: { tokens, actions, page, pageView, title, origin, path }. Returns the
  // complete reviewed property object, or undefined to drop the event.
  function standardFields(name, props, ctx) {
    // The official frustration plugin supplies only a timestamp for this event.
    if (name === A + 'Thrashed Cursor' && props === undefined) props = {}
    if (!standardEvents.has(name) || !props || typeof props !== 'object' || Array.isArray(props) ||
        !uuid(ctx.pageView) || typeof ctx.page !== 'string') return
    const out = { [A + 'Page URL']: ctx.page, [A + 'Page View ID']: ctx.pageView }
    const copy = (key, test) => { if (test(props[A + key])) out[A + key] = props[A + key] }
    if (name === pageViewed || name === webVitals) {
      out[A + 'Page Domain'] = ctx.origin.slice(8)
      out[A + 'Page Location'] = ctx.page
      out[A + 'Page Path'] = ctx.page.slice(ctx.origin.length)
      out[A + 'Page Title'] = ctx.title
    }
    if (elementEvents.has(name)) {
      if (!tagName(props[A + 'Element Tag'])) return
      out[A + 'Element Tag'] = props[A + 'Element Tag']
      const hierarchy = publicHierarchy(props[A + 'Element Hierarchy'], ctx.tokens, ctx.actions)
      if (hierarchy) out[A + 'Element Hierarchy'] = hierarchy
      const path = publicPath(props[A + 'Element Path'], ctx.tokens)
      if (path) out[A + 'Element Path'] = path
      const id = props[A + 'Element ID']
      if (typeof id === 'string' && id && ctx.tokens.has('#' + id)) out[A + 'Element ID'] = id
      const classes = typeof props[A + 'Element Class'] === 'string'
        ? props[A + 'Element Class'].split(/\s+/).filter(c => c && ctx.tokens.has('.' + c)) : []
      if (classes.length) out[A + 'Element Class'] = classes.join(' ')
      for (const key of ['Element Position Left', 'Element Position Top', 'Viewport Height', 'Viewport Width']) copy(key, finite)
      copy('Element Click Cell', v => typeof v === 'string' && /^\d{1,3}x\d{1,3}:\d{1,3},\d{1,3}$/.test(v))
      copy('Element Click Cell Min Size', whole)
      copy('Element Click Cell Max Per Axis', whole)
      // Never the SDK's own text, which can include hidden descendants.
      if (name === A + 'Element Clicked' && publicCopy(ctx.text)) out[A + 'Element Text'] = ctx.text
    }
    if (name === A + 'Rage Click') {
      copy('Begin Time', isoTime)
      copy('End Time', isoTime)
      copy('Duration', finite)
      copy('Click Count', whole)
      const clicks = props[A + 'Clicks']
      if (Array.isArray(clicks) && clicks.length <= 64) {
        const list = clicks.filter(c => c && finite(c.X) && finite(c.Y) && finite(c.Time)).map(c => ({ X: c.X, Y: c.Y, Time: c.Time }))
        if (list.length === clicks.length) out[A + 'Clicks'] = list
      }
    } else if (name === A + 'Dead Click') {
      copy('X', finite)
      copy('Y', finite)
    } else if (name === A + 'Error Click') {
      copy('Kind', v => ['error', 'unhandledrejection', 'console'].includes(v))
      copy('Line Number', whole)
      copy('Column Number', whole)
      const file = publicUrl(props[A + 'Filename'], ctx)
      if (file) out[A + 'Filename'] = file
    } else if (name === A + 'Viewport Content Updated') {
      for (const key of ['Max Page X', 'Max Page Y', 'Min Page Y', 'Viewport Height', 'Viewport Width']) copy(key, finite)
      const exposed = props[A + 'Element Exposed']
      // The SDK sends a batch once its paths reach 18,000 characters, so an
      // app that keeps one address can hold hundreds. Bound the work; never
      // drop a whole batch for its length.
      if (Array.isArray(exposed)) {
        const paths = [...new Set(exposed.slice(0, 2048).filter(p => !ctx.hidden?.(p)).map(p => publicPath(p, ctx.tokens)).filter(Boolean))]
        if (paths.length) out[A + 'Element Exposed'] = paths
      }
    } else if (name === webVitals) {
      let any = false
      for (const metric of ['LCP', 'FCP', 'INP', 'CLS', 'TTFB']) {
        const value = vital(props[A + metric])
        if (value) { out[A + metric] = value; any = true }
      }
      if (!any) return
    } else if (name === A + 'Network Request') {
      const url = publicUrl(props[A + 'URL'], ctx)
      if (!url) return
      out[A + 'URL'] = url
      copy('Request Method', v => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(v))
      copy('Request Type', v => ['fetch', 'xmlhttprequest'].includes(v))
      copy('Status Code', whole)
      for (const key of ['Duration', 'Start Time', 'Completion Time']) copy(key, finite)
      copy('Request Body Size', whole)
      copy('Response Body Size', whole)
    } else if (name === A + 'Main Thread Block') {
      const block = 'Main Thread Block '
      copy(block + 'Source', v => ['long-task', 'long-animation-frame'].includes(v))
      for (const key of ['Duration', 'Blocking Duration', 'Start Time', 'Render Start', 'Style And Layout Start']) copy(block + key, finite)
      copy(block + 'Script Count', whole)
      const invokers = props[A + block + 'Invoker Types']
      if (Array.isArray(invokers) && invokers.length <= 32 && invokers.every(v => ['user-callback', 'event-listener',
        'resolve-promise', 'reject-promise', 'classic-script', 'module-script'].includes(v))) out[A + block + 'Invoker Types'] = [...invokers]
    }
    return out
  }

  const validUid = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid)
  async function userId(uid, webCrypto = globalThis.crypto, scope = 'portfolio:v1:golfer-maker-mvp') {
    if (!validUid(uid)) throw Error('identity')
    const bytes = new TextEncoder().encode(scope + ':' + uid)
    const hash = await webCrypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
  }

  function create(product, config, currentMember, env, guestReady, verifiedEmail) {
    const { service, path, events, actions, action } = product
    // Keep the fixed public counter vocabulary independent of detailed views.
    const screen = product.detailedScreen || product.screen
    const screens = product.detailedScreens ? new Set([...product.screens, ...product.detailedScreens]) : product.screens
    const detailProduct = product.detailedScreens ? { ...product, screen, screens } : product
    const { projectKey, region } = config || {}
    const configured = typeof projectKey === 'string' && /^[a-zA-Z0-9_-]+$/.test(projectKey) &&
      !projectKey.startsWith('AIza') && Object.hasOwn(endpoints, region) &&
      env?.location?.origin === 'https://crazydann.github.io' &&
      [path, path + 'index.html'].includes(env.location.pathname)
    // The version describes the notified purposes, fields, terms and destination.
    // A new allowlisted action within the same scope does not change this version.
    const version = '20261219-pilot-v3'
    const here = service === 'golfer-maker' ? 'golf' : 'baro'
    const other = here === 'golf' ? 'baro' : 'golf'
    const approval = region + ':' + projectKey
    const STATS = 1, REPLAY = 2, ENGAGE = 4, MARKETING = 8
    // Guest receipts are local to this browser, never synchronized to an account.
    // Pin each service to its own destination. Never accept on a peer’s behalf.
    const pins = { golf: 'US:da419d99c2ebd6c415ee694048de5b20', baro: 'US:efaa643dccf91b5196f35e380ebb9cf9' }
    const guestVersion = 'guest-20261219-v6'
    const day = 24 * 60 * 60 * 1000
    // A guest decision lasts 30 days in this browser, a member's 365 days.
    const lifetime = 30 * day
    const memberLifetime = 365 * day
    const key = uid => uid === guest ? 'portfolio.guest.v5' : 'portfolio.choice.v3.' + uid
    const seenKey = (uid, app) => 'portfolio.joined.v3.' + app + '.' + uid
    const declined = app => (app === 'golf' ? 'golfer-maker' : 'baro-align') + '.analytics.v3.declined'
    let expiryTimer, noticeTimer, deferredNotice
    const sending = new Set(), blocked = new Set()
    let priorityBytes = 0, consentWrites = new Map()
    let session, opened, loading, replay, observer, frame, views, replayRetryTimer, revision = 0
    let pageExited = false
    // From beforeunload until the page is shown or used again.
    let unloading = false
    let refreshViews = false, scrollTimer
    let pilotStart
    let experience, engagementScript, webRetired = false
    let autocapture, analyticsScript, publicTokens, flagRun, flagsScript, notice, wrappedFetch
    // The SDK network plugin wraps the page's fetch to observe requests.
    // Reviewed deliveries and flag checks call the fetch underneath it, so
    // they are never observed and a cancelled request cannot surface there.
    const plainFetch = (url, init) => (wrappedFetch && env.fetch === wrappedFetch.by ? wrappedFetch.under : env.fetch).call(env, url, init)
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
    function deviceFields() {
      const nav = env.navigator || {}
      const out = { platform: 'Web' }
      if (userAgent(nav.userAgent)) out.user_agent = nav.userAgent
      if (languageTag(nav.language)) out.language = nav.language
      return out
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
          !Number.isSafeInteger(r.time) || r.time > now || !r.projects || !r.until || !r.devices ||
          (r.link && !uuid4(r.device))) return
      let expired = false
      for (const app of ['golf', 'baro']) {
        if (!r[app]) continue
        const end = r.until[app]
        if (!Number.isSafeInteger(end) || end > r.time + lifetime || !uuid4(r.devices[app]) ||
            !r.projects[app] || r.projects[app] !== marker(guest, app)) return
        if (now >= end) {
          r[app] = 0
          delete r.projects[app]
          delete r.until[app]
          delete r.devices[app]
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
      // Browsers run a delay above 2^31-1 ms (about 24.8 days) at once, so a
      // 30-day participation waits at most a day at a time.
      expiryTimer = env.setTimeout(() => {
        if (Date.now() < end) return scheduleExpiry()
        if (account() !== guest) return
        activate()
        announce()
      }, Math.min(Math.max(0, end - Date.now()), day))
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
          screen, depth, pageView, pageSent, screenAt, startedAt, flagExposures, controlViews,
          autocaptureOff, snapshotSent, snapshotReported, retryAfter } = session
        const local = read(uid)
        const retain = session.active && uid === session.uid && uid === verified?.uid &&
          email && email === memberEmail(uid) && permission(uid) === pilot &&
          !local?.dirty && local?.revision === verified.revision && local.time === verified.time
        const prior = retain && { uid, email, link, scope, device, id, entry, last, sequence, background,
          screen, depth, pageView, pageSent, screenAt, startedAt, flagExposures, controlViews,
          autocaptureOff, snapshotSent, snapshotReported, retryAfter }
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
        // Reconciling a companion-only receipt can also emit consentchange.
        // It carries no local accept/refuse decision for this membership.
        companionOnly: uid !== guest && !!r?.projects?.[other] && !r.projects[here],
        stoppedOnSync: !!(r?.revision && r.age && !r.golf && !r.baro),
        cloud: !!r?.revision && !r.dirty, delivered: lastResponse?.uid === uid ? lastResponse.ok : null,
        // How the sender treats this notice's steps. The dialog explains it.
        notice: 'deferred',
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
          if (['20261216-pilot-v1', '20261217-pilot-v2'].includes(JSON.parse(env.localStorage.getItem(key(uid)) || 'null')?.version))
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
      const trySave = (value, confirmed) => {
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
      const save = (value, confirmed = false) => {
        const saved = trySave(value, confirmed)
        if (!saved) reopenNotice(uid)
        return saved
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
      stopAutocapture()
      stopFlags()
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
      const time = Date.now(), projects = {}, until = {}, devices = {}
      const webCrypto = env.crypto || globalThis.crypto
      // Participation continues the random ID of this page's notice.
      const carry = carried(guest)
      const next = { ...fields(value), version: guestVersion, time, projects, until, devices, age: true, overseas: true }
      for (const app of ['golf', 'baro']) {
        if (!value[app]) continue
        projects[app] = marker(guest, app)
        // Changing options, linking or visiting the peer never extends an existing grant.
        until[app] = old?.until[app] || time + lifetime
        // One random ID per app for the whole participation period. A notice that
        // starts a linked participation continues as the shared ID only, so the
        // app's own ID differs and ending either participation ends the shared one.
        devices[app] = old?.devices?.[app] || (app === here && !value.link && carry?.device) || webCrypto.randomUUID()
      }
      if (value.link) next.device = old?.device || carry?.device || webCrypto.randomUUID()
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
      if (!level) {
        // A refusal drops notice steps kept in memory and rows kept for retry.
        if (notice?.uid === uid && !notice.adopted) discardNotice(notice)
        forgetFailed()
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
    function removeLegacyGuest(login = false) {
      // The second notice's shared guest receipt holds the other app's grant
      // too. Only a login ends it, as it ends every guest grant. Otherwise it
      // runs out within its own 24 hours.
      if (login) env.localStorage.removeItem('portfolio.guest.v4')
      env.sessionStorage.removeItem(service + '.analytics.v3.visit')
      env.sessionStorage.removeItem(service + '.analytics.v2.visit')
    }
    function clearGuest({ restoredMember } = {}) {
      totals?.flush?.()
      env.document?.querySelector?.('#consent-center[open]')?.close()
      deferredNotice?.disconnect()
      deferredNotice = null
      reset()
      forgetVerification()
      lastSync = null
      env.clearTimeout?.(expiryTimer)
      try { env.localStorage.removeItem(key(guest)) } catch { blocked.add(guest) }
      try { removeLegacyGuest(true) } catch {}
      forgetFailed(restoredMember)
      if (notice?.uid === guest && !notice.adopted) discardNotice(notice)
    }
    // A local terms dialog never needs analytics, even on invitation links.
    // Defer to an existing system dialog or workout. The SDK still has its
    // own, stricter URL and screen checks below.
    function scheduleNotice() {
      if (!cloud || !configured || !env.ConsentCenter || !env.document ||
          env.document.hidden || noticeTimer || permission(account()) === pilot || !choice()?.pending || account() === guest) return
      noticeTimer = env.setTimeout(() => {
        noticeTimer = null
        const doc = env.document
        if (doc.hidden || account() === guest || !choice()?.pending || doc.querySelector('#consent-center[open]')) return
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
      env.ConsentCenter?.bind?.(usage)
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
          if (local[here]) forgetFailed()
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
        if (local[here] && !updated[here]) forgetFailed()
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
          if (attempt.failed) attempt.failedAt = Date.now()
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
    const sameIdentity = s => s.link === linked(s.uid) && (s.uid === guest
      ? s.device === (s.link ? read(guest)?.device : read(guest)?.devices?.[here])
      : !!s.email && s.email === memberEmail(s.uid))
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
    // Web Experiment may run on registered gameplay screens. Guides & Surveys
    // keep their original audience and never boot in the editor or preview.
    const guideScreen = id => ['home', 'daily', 'weekly', 'exercises'].includes(id)
    const privateScreens = new Set(['account', 'membership', 'settings', 'email_login', 'email_signup',
      'email_recovery', 'external_browser_help', 'signup_guide', 'signup_guide_external', 'creator',
      'golf_publication', 'stats', 'dialog'])
    const webScreen = id => screens.has(id) && !privateScreens.has(id)
    const webSignal = name => name === '$exposure' || name === '$impression'
    // Support future variants without accepting arbitrary invitation, account
    // or tracking parameters as flags. The SDK treats every other key as one.
    function previewQuery(search) {
      if (!search?.startsWith('?PREVIEW=true&')) return false
      const prefix = here === 'golf' ? 'gm_' : 'ba_'
      return search.slice('?PREVIEW=true&'.length).split('&').every(pair => {
        const [flag, variant, extra] = pair.split('=')
        return extra === undefined && flag.startsWith(prefix) && experimentKey(flag) && experimentKey(variant)
      })
    }
    function openChannel(win) {
      try { return !!win.opener && !win.opener.closed } catch { return false }
    }
    function deviceFrame() {
      try {
        return env.frameElement?.id === 'amp-device-iframe' && env.parent !== env &&
          env.parent.location.origin === env.location.origin && openChannel(env.parent)
      } catch { return false }
    }
    // The official SDK removes its query parameters with replaceState. Only
    // remember an approved tool launch for this document. Never retain a URL.
    function toolLaunch() {
      const location = env?.location
      if (!configured || ![path, path + 'index.html'].includes(location.pathname) || !product.safePage?.(location)) return
      if (location.search === '?VISUAL_EDITOR=true' && (openChannel(env) || deviceFrame())) return 'editor'
      if (!location.search && deviceFrame()) return 'device'
      if (previewQuery(location.search)) return 'preview'
    }
    const tool = toolLaunch()
    function webPage() {
      if (!tool) return !env.opener && safePage()
      if (env.location.search) return toolLaunch() === tool
      return safePage() && (tool === 'preview' || openChannel(env) || deviceFrame())
    }
    function protectedArea(doc, id) {
      if (doc.querySelector('#consent-center[open]') || doc.querySelector(
        '#participation-recovery[open],#popup[open] #golf-operator[open],#sheet:not([hidden]) #accountPanel,' +
        '#play:not([hidden]) #camBox:not([hidden]),#sheet:not([hidden]) #checkVideo,' +
        ':is(input[type="password"],input[autocomplete^="cc-" i],input[autocomplete="one-time-code" i])' +
        ':not(dialog:not([open]) *,[hidden] *)')) return true
      // A generic Baro sheet may contain a camera check or a private result.
      return id === 'sheet' && !doc.querySelector('#sheetBody .lrn,#sheetBody .rtitle')
    }
    function campaignAllowed(uid, guides) {
      const doc = env.document
      if (pageExited || region !== 'US' || !(permission(uid) & ENGAGE) || doc.hidden ||
          (guides && tool) || !webPage()) return false
      const id = screen(doc)
      return (guides ? guideScreen(id) : webScreen(id)) && !protectedArea(doc, id)
    }
    const guideAllowed = uid => campaignAllowed(uid, true)
    function eligible(s, guides = false) {
      return current(s) && Date.now() - s.last < 1800000 && campaignAllowed(s.uid, guides)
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
      const guidesAllowed = () => allowed() && guideAllowed(s.uid)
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
          service, projectKey, deviceId: s.device, userId: id, sessionId: s.id, allowed, guidesAllowed,
          onReady: observeView,
          screen: () => allowed() ? screen(env.document) : null,
          surveyDelivery(outcome) {
            if (!guidesAllowed() || !['succeeded', 'failed'].includes(outcome)) return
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
        if (webScreen(s.screen) && allowed() && screen(env.document) === s.screen) active.sdk.forward({ event_type: 'screen_viewed',
          event_properties: { service, screen_id: s.screen } }, guidesAllowed())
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
        const ready = await sdk.start({ projectKey, deviceId: s.device, sessionId: s.id, allowed, screen: readScreen,
          snapshotSent, snapshotFailed: failed })
        token.ready = !!ready && allowed()
        if (token.ready && replayProperty(s)) {
          s.replayIssue = null
          void usage.record('replay_started')
          // Let the start signal enter delivery before releasing eligible
          // taps. Do not block the heatmap on an analytics HTTP response.
          queueMicrotask(() => {
            if (allowed()) sdk.releaseInteractions?.(s.device + '/' + s.id)
          })
          if (token.sent) snapshotSent()
          return
        }
      } catch { /* Optional SDK or configuration unavailable. */ }
      failed()
      function failed(disabled = false) {
        if (token !== replay) return
        const report = !pageExited && eligible()
        stopReplay()
        // Preserve a server stop across foreground and identity rechecks.
        if (disabled) s.retryAfter = Infinity
        if (!report) return
        missingReplay(s, 'unavailable')
        if (disabled) return
        // A local bundle fetch can fail before the SDK even attempts remote
        // eligibility. Retry it promptly once, keeping the remote cooldown.
        const reload = !sdk && !s.retriedLoad
        const delay = reload ? 1000 : 60000
        s.retryAfter = Date.now() + delay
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
      if (replay?.session !== s || !replay.ready || !(permission(s.uid) & REPLAY) || !safePage()) return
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
          // Keep the current virtual page and session-level exposure keys.
          // No inputs, buffered requests or SDKs survive re-verification.
          if (prior.screen && prior.pageView) {
            session.views = [{ screen: prior.screen, pageView: prior.pageView, at: prior.screenAt }]
          }
          session.restored = true
          return session
        }
      }
      if (session && (uid !== session.uid || !sameIdentity(session) || now - session.last >= 1800000 || now < session.last)) {
        const samePage = uid === opened
        reset()
        if (samePage) opened = uid
      }
      if (!session) {
        const webCrypto = env.crypto || globalThis.crypto
        // A guest keeps one random ID per app for the participation period,
        // or the shared ID while two participations overlap. A member is
        // identified by the verified email; each session gets a new device ID.
        let device
        if (uid === guest) {
          const r = read(guest), stored = link ? r?.device : r?.devices?.[here]
          device = uuid4(stored) ? stored : webCrypto.randomUUID()
        }
        // Participation decided on this page's notice continues its session,
        // so the notice and the first actions form one session (third notice).
        const carry = carried(uid)
        const resume = carry && (uid !== guest || carry.device === device) &&
          now >= carry.last && now - carry.last < 1800000 ? carry : null
        if (resume) resume.adopted = true
        else if (carry) discardNotice(carry)
        if (uid !== guest) device = resume ? resume.device : webCrypto.randomUUID()
        session = {
          // Only HTTP V2 uses email. Keep assignment and guide SDKs on their
          // existing opaque identifier so no address enters their URLs or stores.
          uid, link, email: memberEmail(uid), scope: link ? 'linked:v3' : 'app:v3:' + service, device,
          // Keep the notice's ID for ordering, not for performance timing.
          startedAt: now, id: resume ? resume.id : now, entry: entryType(), sequence: resume ? resume.sequence : 0,
          notice: resume || null, held: resume ? resume.held.splice(0) : null,
        }
      }
      session.last = now
      return session
    }
    const controls = new Set(['control_activated', 'control_viewed', 'opportunity_selected'])
    const impressions = new Set(['control_viewed', 'content_viewed', 'club_job_control_viewed'])
    const passive = new Set([...impressions, 'session_backgrounded', 'page_exited', 'replay_unavailable',
      'replay_started', 'replay_snapshot_sent', 'performance_measured', 'scroll_depth_reached'])
    function duration(s) {
      const ms = Date.now() - s.startedAt
      return ms < 1000 ? 'under_1s' : ms < 3000 ? '1_to_3s' : ms < 10000 ? '3_to_10s' : '10s_plus'
    }
    // Check the complete HTTP V2 event after all SDK, screen, release and
    // replay data have been added. Fail closed on an unreviewed field or type.
    function approved(entry, s, native) {
      const { event_type: name, event_properties: props, user_id, device_id, session_id, time,
        insert_id, event_id, app_version, platform, user_agent, language, ...unknown } = entry
      if (!count(event_id) || event_id < 1 || event_id !== s.sequence || Object.keys(unknown).length || !uuid(insert_id) || !uuid(device_id) || device_id !== s.device ||
          !validDevice(platform, user_agent, language) ||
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
        if (!validSDK(name, signal) || !screens.has(screen_id)) return false
        // Feature Experiment owns its own keys and exposure queue.
        return webSignal(name) ? webScreen(screen_id) && !product.flags?.has(signal.flag_key) : guideScreen(screen_id)
      }
      if (!events.has(name)) return false
      if (controls.has(name) && !actions.has(fields.action_id)) return false
      if (name === 'ui_clicked' && (!fields.click_target || !fields.click_method || !fields.autocapture_state)) return false
      for (const [key, value] of Object.entries(fields)) {
        if (key === 'screen_id' && screens.has(value)) continue
        if ((controls.has(name) || name === 'ui_clicked') && key === 'action_id' && actions.has(value)) continue
        const options = product.eventOptions?.[name]
        if (!options || !Object.hasOwn(options, key)) return false
        if (options[key] === 'attempt_digest') {
          if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return false
        } else if (!options[key].includes(value)) return false
      }
      return true
    }
    // Group only the simultaneous impressions of one paint. Never queue across
    // pages, identity changes, consent boundaries, offline time or SDK bridges.
    function impression(s, entry) {
      let batch = s.batch
      if (!batch || batch.rows.length >= batchLimit) {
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
    async function post(s, rows, parent, retrySDK = false, live = current) {
      if (!live(s) || parent?.aborted) return false
      const request = new AbortController()
      const cancel = () => request.abort()
      // Withdrawal and identity resets abort session traffic.
      if (live === current) sending.add(request)
      parent?.addEventListener('abort', cancel, { once: true })
      let reserved = 0
      try {
        // Serialize once. A transient transport retry keeps every insert_id.
        const body = JSON.stringify({ api_key: projectKey, events: rows })
        const type = rows.length === 1 && rows[0].event_type
        const leaving = type === 'session_backgrounded' || type === 'page_exited' || type === 'pilot_notice_exited'
        // Unfinished keepalive bodies share 64 KiB with Replay (up to 60 KiB).
        // Leave room for both exit rows. Protect the first visit and taps even
        // on short visits, without making bulk delivery depend on that quota.
        // A delivery that starts while the page is hidden or unloading, such
        // as Web Vitals or the SDK's page-end exposure batch, is cancelled
        // with the page unless it is keepalive. It uses the same pool when it
        // fits, else tries normally.
        if (!leaving && (unloading || env.document?.hidden ||
            ['service_opened', 'session_started', 'control_activated', 'club_job_action', 'ui_clicked', 'pilot_notice_clicked'].includes(type))) {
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
        // The participation these rows belong to, read before anything can
        // change it. SDK-owned signals have none.
        const owner = live === current && !parent ? retryOwner(s) : undefined
        let ok = false, transient = false
        for (let n = 0; n < 2; n++) {
          if (!live(s) || request.signal.aborted) break
          if (n && (env.document?.hidden || s.exited || Date.now() - s.last >= 1800000)) break
          if (n && parent && (!retrySDK || !eligible(s, !webSignal(rows[0].event_type)) ||
              screen(env.document) !== rows[0].event_properties.screen_id)) return false
          let response
          try { response = await plainFetch(endpoints[region], options) } catch { /* transient network error */ }
          ok = response?.ok === true
          transient = !ok && (!response || response.status === 429 || response.status >= 500)
          if (ok || n || request.signal.aborted || !env.setTimeout || !live(s) || !transient) break
          // Never replay a promotion trigger or start a retry during teardown.
          if ((parent && !retrySDK) || env.document?.hidden || s.exited || leaving || unloading) break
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
        // Keep a session's transient failure for a later visit, also when the
        // connection dropped meanwhile and cancelled the request. A refusal,
        // a login or another account ends the participation: nothing is kept.
        if (transient && owner && retryOwner(s) === owner) await keepFailed(s, rows, owner)
        if (!live(s) || request.signal.aborted) return false
        if (live === current) lastResponse = { uid: s.uid, ok }
        return ok
      } catch { return false }
      finally {
        priorityBytes -= reserved
        parent?.removeEventListener('abort', cancel)
        sending.delete(request)
      }
    }
    // ---- Failed delivery ----------------------------------------------------
    // Third notice: rows that failed transiently wait in this browser for up
    // to 7 days, at most 200 per app, and leave again only while the same
    // participation is valid. A member's rows never keep the email; the
    // verified address is added again when they leave. A refusal, a login
    // or another participant drops them.
    const retryKey = service + '.analytics.retry.v1'
    const retryLimit = 200, retryAge = 7 * day, batchLimit = 16
    let retryEpoch = 0
    function retryOwner(s) {
      // A cleared queue stays cleared even if a fetch or local digest finishes
      // after the same account has signed back in.
      s.retryEpoch ??= retryEpoch
      if (s.retryEpoch !== retryEpoch || account() !== s.uid) return
      const r = read(s.uid)
      if (!level(r, here, s.uid)) return
      if (s.uid === guest) {
        if (!sameIdentity(s)) return
        return 'guest:v2:' + r.until[here] + ':' + s.scope + ':' + s.device
      }
      if (!s.email || memberEmail(s.uid) !== s.email) return
      const since = r.since?.[here] ?? r.time
      return [service, version, s.scope, since, r.revision].join(':')
    }
    function memberQueueKey(s, owner) {
      // Domain-separated, per-grant proof for this queue only. Neither the
      // address nor the UID is written to the queue or sent as a property.
      return userId(s.uid, env.crypto || globalThis.crypto, 'retry:v2:' + owner + ':' + s.email)
    }
    function forgetFailed(restoredMember) {
      retryEpoch++
      workout = null
      // A silent restoration may leave a member batch waiting. Only
      // resendFailed can claim it after fresh consent and an exact owner match.
      if (restoredMember && usage.localParticipation(restoredMember) && !read(restoredMember)?.dirty) {
        try {
          const saved = JSON.parse(env.localStorage.getItem(retryKey))
          if (/^[a-f0-9]{64}$/.test(saved?.owner) && Array.isArray(saved.rows) &&
              saved.rows.every(row => row?.event_properties?.visitor_type === 'member')) return
        } catch {}
      }
      try { env.localStorage.removeItem(retryKey) } catch {}
    }
    // Prior releases queued the lookup directive. Retain the original event
    // and insert_id, but never send or requeue the directive. Other IP values
    // remain unknown fields and are rejected by storedRow.
    function restoreRow(row) {
      if (row?.ip !== '$remote') return row
      const { ip, ...clean } = row
      return clean
    }
    function storedRow(row, now, s) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return false
      const { event_type: name, event_properties: props, device_id, session_id, time, insert_id, event_id,
        app_version, library, platform, user_agent, language, ...unknown } = row
      // Experiment, guide and survey SDK signals ($exposure among them) are never kept.
      return !Object.keys(unknown).length && typeof name === 'string' && name.length >= 1 && name.length <= 128 &&
        !/^\$|^\[Guides-Surveys\] /.test(name) && uuid(device_id) && count(session_id) && count(time) &&
        time >= session_id && time <= now && now - time < retryAge && uuid(insert_id) && count(event_id) && event_id >= 1 &&
        (app_version === undefined || (typeof app_version === 'string' && app_version.length <= 32)) &&
        (library === undefined || /^amplitude-ts\/\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(library)) &&
        validDevice(platform, user_agent, language) && !!props && typeof props === 'object' &&
        !Array.isArray(props) && !Object.hasOwn(props, 'ip') && props.service === service &&
        props.visitor_type === (s.uid === guest ? 'guest' : 'member') &&
        props.identity_scope === props.visitor_type + (s.link ? '_linked' : '_app') &&
        (s.uid !== guest || device_id === s.device)
    }
    async function keepFailed(s, rows, scope) {
      try {
        const owner = s.uid === guest ? scope : await memberQueueKey(s, scope)
        if (retryOwner(s) !== scope) return
        const now = Date.now()
        const saved = JSON.parse(env.localStorage.getItem(retryKey) || 'null')
        const kept = saved?.owner === owner && Array.isArray(saved.rows) ? saved.rows.map(restoreRow).filter(row => storedRow(row, now, s)) : []
        for (const row of rows) {
          const { user_id, ...rest } = row
          if (storedRow(rest, now, s)) kept.push(rest)
        }
        let list = kept.slice(-retryLimit), text
        while ((text = JSON.stringify({ owner, rows: list })).length > 262144 && list.length) list = list.slice(1)
        env.localStorage.setItem(retryKey, text)
      } catch { /* A full store must never block the app. */ }
    }
    async function resendFailed(s) {
      let saved
      try {
        const raw = env.localStorage.getItem(retryKey)
        if (!raw) return
        saved = JSON.parse(raw)
        const scope = retryOwner(s)
        if (!scope) return
        const owner = s.uid === guest ? scope : await memberQueueKey(s, scope)
        // A transient disconnect can interrupt verification. Leave the batch
        // intact unless this session can still claim this exact copy.
        if (!current(s) || retryOwner(s) !== scope || env.localStorage.getItem(retryKey) !== raw) return
        env.localStorage.removeItem(retryKey)
        if (saved?.owner !== owner || !Array.isArray(saved.rows)) return
      } catch { return }
      const now = Date.now()
      const rows = saved.rows.slice(-retryLimit).map(restoreRow).filter(row => storedRow(row, now, s))
        .map(row => s.uid === guest ? row : { ...row, user_id: s.email })
      for (let i = 0; i < rows.length; i += batchLimit) void post(s, rows.slice(i, i + batchLimit))
    }
    // ---- Official Browser SDK autocapture ----------------------------------
    // One SDK instance per analytics session, entirely in memory, with its own
    // destination removed. Its plugins only generate events. Each one passes
    // the same consent, identity, session and field checks as an app event and
    // leaves through post(). Read it next to app events; never add them up.
    const root = 'https://crazydann.github.io' + path
    const pageFor = id => id === 'home' ? root : root + id
    const interactive = 'a,button,input,select,textarea,label,summary,[role=button],[data-do],[data-g],[data-amp-default-track],.amp-default-track'
    const privateArea = 'form,[contenteditable],input[type=password],input[type=hidden],.amp-private,[data-private],' +
      '#membership,#member-intro,#golf-operator,#accountPanel,#participation-recovery,#consent-center' +
      (product.privateSelector ? ',' + product.privateSelector : '')
    const publicElement = el => typeof el?.closest === 'function' && !el.closest(privateArea)
    // Exposure tracking has no per-element hook: the SDK watches every element
    // that matches the allowlist. Leave private areas and their contents out.
    const exposable = interactive.split(',').map(sel => sel + ':not(' + privateArea + '):not(:is(' + privateArea + ') *)')
    // An exposed path that still resolves on the page to a private element is
    // dropped as well, for an area that became private after it was watched.
    const privatePath = p => {
      try {
        const el = env.document.querySelector(p)
        return !!el && !publicElement(el)
      } catch { return true }
    }
    const trackable = (type, el) => (type === 'click' || (type === 'change' && !!el?.matches?.('input,select'))) &&
      publicElement(el) && !!el.matches?.(interactive)
    // IDs and classes of the app's own stylesheets are layout names, not content.
    function tokens() {
      if (publicTokens) return publicTokens
      const found = new Set()
      for (const a of actions) if (a.startsWith('id:')) found.add('#' + a.slice(3))
      const visit = rules => {
        for (const rule of rules || []) {
          for (const t of rule.selectorText?.match(/[.#][a-zA-Z_][\w-]*/g) || []) found.add(t)
          if (rule.cssRules) visit(rule.cssRules)
        }
      }
      for (const sheet of env.document.styleSheets || []) {
        try { if (sheet.href?.startsWith(env.location.origin + path)) visit(sheet.cssRules) } catch {}
      }
      if (env.document.readyState === 'complete') publicTokens = found
      return found
    }
    const standardContext = (s, view = s) => ({ tokens: tokens(), actions, page: pageFor(view.screen), pageView: view.pageView,
      title: service + ' · ' + view.screen, origin: env.location.origin, path, hidden: privatePath })
    // The screen that was in front when an SDK event happened. A tap that
    // opens another screen is processed after the change, and belongs to the
    // screen it was made on.
    function viewAt(s, time) {
      const views = s.views || []
      for (let i = views.length - 1; i >= 0; i--) if (views[i].at <= time) return views[i]
    }
    // The SDK reports a tap some time after it happened. Note the screen at
    // the tap itself. A screen change is only detected in a later frame.
    // Copy the page draws: no box under display:none or a closed details,
    // nothing under visibility:hidden. A box-less display:contents wrapper
    // still draws its text, so the text itself is measured.
    function rendered(node, parent) {
      const style = env.getComputedStyle?.(parent)
      if (style?.visibility === 'hidden' || style?.visibility === 'collapse') return false
      const range = env.document.createRange?.()
      if (!range) return true
      range.selectNodeContents(node)
      return range.getClientRects().length > 0
    }
    // Text a replay would show: skip private and replay-hidden descendants,
    // hidden and decorative nodes. No replay bundle means no text.
    function controlText(el) {
      const hidden = env.ProductReplay?.hidden
      if (typeof hidden !== 'function' || hidden(el) || !publicElement(el)) return
      let text = ''
      try {
        const walker = env.document.createTreeWalker(el, 4)
        for (let node = walker.nextNode(); node && text.length <= 1024; node = walker.nextNode()) {
          const parent = node.parentElement
          if (!parent || hidden(parent) || !publicElement(parent) ||
              parent.closest('svg,script,style,template,[hidden],[aria-hidden="true"]') || !rendered(node, parent)) continue
          text += ' ' + node.data
        }
      } catch { return }
      text = text.replace(/\s+/g, ' ').trim()
      return publicCopy(text) ? text : undefined
    }
    function noteInput(e) {
      // A page that is used again did not unload after all.
      unloading = false
      const s = session
      if (!s?.views?.length || autocapture?.session !== s) return
      const inputs = s.inputs ||= []
      const input = { at: Date.now(), view: s.views[s.views.length - 1], kind: e?.type }
      const el = e?.type === 'click' && typeof e.target?.closest === 'function' ? e.target.closest(interactive) : null
      if (el && trackable('click', el)) {
        input.tag = el.tagName.toLowerCase()
        input.text = controlText(el)
      }
      inputs.push(input)
      if (inputs.length > 32) inputs.shift()
    }
    function lastInput(s, time, kind) {
      const inputs = s.inputs || []
      for (let i = inputs.length - 1; i >= 0; i--) {
        if (inputs[i].at <= time && (!kind || inputs[i].kind === kind)) return inputs[i]
      }
    }
    // The copy of the control this click was made on: the latest tap before
    // the SDK event, on an element of the same tag, used once.
    function clickText(s, props, time) {
      const input = lastInput(s, time, 'click')
      if (!input?.text || input.used || input.tag !== props?.[A + 'Element Tag']) return
      input.used = true
      return input.text
    }
    // Returns [screen view, event time]. A click or change keeps the time of
    // the tap itself, so it stays before the screen that it opened.
    function eventView(s, name, props, time) {
      if (name === A + 'Rage Click') {
        const begin = Date.parse(props?.[A + 'Begin Time'])
        if (Number.isFinite(begin) && begin >= s.id && begin <= time) return [viewAt(s, begin), time]
      }
      const input = elementEvents.has(name) && lastInput(s, time)
      if (!input) return [viewAt(s, time), time]
      return [input.view, name === A + 'Element Clicked' || name === A + 'Element Changed' ? Math.max(input.at, s.id) : time]
    }
    // Same envelope as approved(). The property set must equal the one
    // rebuilt by standardFields or the exposure check, field for field.
    function approvedExtra(entry, s, expected) {
      const { event_type: name, event_properties: props, user_id, device_id, session_id, time,
        insert_id, event_id, app_version, library, platform, user_agent, language, ...unknown } = entry
      if (!count(event_id) || event_id < 1 || event_id !== s.sequence || Object.keys(unknown).length || !uuid(insert_id) ||
          !validDevice(platform, user_agent, language) ||
          !uuid(device_id) || device_id !== s.device || !count(session_id) || session_id !== s.id || !count(time) ||
          time < session_id || (s.uid === guest ? user_id !== undefined : !s.email || user_id !== s.email) ||
          app_version !== product.version || (library !== undefined && !/^amplitude-ts\/\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(library)) ||
          !(standardEvents.has(name) || (name === '$exposure' && validSDK(name, expected)))) return false
      const { service: productName, schema_version, display_mode, visitor_type, identity_scope, entry_type,
        screen_id, [replayID]: link, ...fields } = props
      if (productName !== service || schema_version !== 1 || !['browser', 'standalone'].includes(display_mode) ||
          !['sms_link', 'unmarked'].includes(entry_type) || visitor_type !== (s.uid === guest ? 'guest' : 'member') ||
          identity_scope !== visitor_type + (s.link ? '_linked' : '_app') || !screens.has(screen_id) ||
          (link !== undefined && link !== s.device + '/' + s.id)) return false
      return JSON.stringify(fields) === JSON.stringify(expected)
    }
    async function deliverExtra(s, name, fields, time, insertId, library, view = s) {
      const version = revision
      // Same ordering point as deliver(): a synchronous reset or withdrawal wins.
      await Promise.resolve()
      if (revision !== version || pageExited || !current(s) || !s.active || !s.screen) return false
      const props = { service, schema_version: 1, display_mode: standalone() ? 'standalone' : 'browser',
        screen_id: view.screen, ...fields, entry_type: s.entry, visitor_type: s.uid === guest ? 'guest' : 'member' }
      props.identity_scope = props.visitor_type + (s.link ? '_linked' : '_app')
      const link = replayProperty(s)
      if (link) props[replayID] = link
      const entry = { user_id: s.email, device_id: s.device, session_id: s.id, event_type: name, event_id: ++s.sequence,
        time: Math.max(Math.round(time), s.id), insert_id: uuid(insertId) ? insertId : (env.crypto || globalThis.crypto).randomUUID(),
        event_properties: props, app_version: product.version, ...deviceFields() }
      if (library) entry.library = library
      if (!approvedExtra(entry, s, fields)) return false
      return name === A + 'Viewport Content Updated' ? impression(s, entry) : post(s, [entry])
    }
    function autocaptureState(s) {
      const run = autocapture
      if (!s?.active || !run || run.session !== s || run.stopped || s.autocaptureOff) return 'off'
      return !run.ready || (flagRun?.session === s && !flagRun.settled) ? 'loading' : 'ready'
    }
    // The SDK and Experiment client load in parallel. While either is pending
    // keep only reviewed properties, not DOM events, elements or SDK objects.
    // A stop decision or session reset discards the entire in-memory batch.
    function sendStandard(run, name, fields, time, insertId, library, view) {
      const s = run.session, state = autocaptureState(s)
      if (autocapture !== run || state === 'off' || pageExited || !s.active || !current(s)) return
      if (state === 'loading') {
        const size = JSON.stringify(fields).length
        if (size > 128 * 1024) return
        while (run.pending.length >= 128 || run.pendingSize + size > 256 * 1024) {
          run.pendingSize -= run.pending.shift().size
        }
        run.pending.push({ size, name, fields, time, insertId, library, view })
        run.pendingSize += size
        return
      }
      if (name === pageViewed) s.pageSent = view.pageView
      void deliverExtra(s, name, fields, time, insertId, library, view)
    }
    function releaseStandard(s) {
      if (pageExited || autocaptureState(s) !== 'ready') return
      const run = autocapture
      for (const { name, fields, time, insertId, library, view } of run.pending.splice(0)) {
        sendStandard(run, name, fields, time, insertId, library, view)
      }
      run.pendingSize = 0
      sendPageView(s)
    }
    // Each visible virtual page keeps its own screen, timestamp and page ID
    // even if the player navigates again before the loaders resolve.
    function sendPageView(s) {
      if (!s?.pageView || !s.screen) return
      if (flagRun?.session === s) sendFlagExposures(flagRun)
      const run = autocapture
      if (run?.session !== s || s.pageSent === s.pageView || run.queuedView === s.pageView) return
      run.queuedView = s.pageView
      const fields = standardFields(pageViewed, {}, standardContext(s))
      if (fields) sendStandard(run, pageViewed, fields, s.screenAt || Date.now(), undefined, undefined,
        { screen: s.screen, pageView: s.pageView })
    }
    function forward(run, event) {
      const s = run.session
      try {
        const name = event?.event_type
        if (autocapture !== run || run.stopped || pageExited || !s.active || !current(s) || !s.screen ||
            !standardEvents.has(name) || name === pageViewed) return
        const now = Date.now()
        if (now - s.last >= 1800000 || now < s.last) {
          // A tap after idle starts a new session through the reviewed path.
          // This event belongs to neither session.
          if (elementEvents.has(name) && !env.document.hidden) activate()
          return
        }
        if (env.document.hidden && name !== webVitals) return
        const reported = Number.isSafeInteger(event.time) && event.time >= s.id && event.time <= now ? event.time : now
        const [view, time] = eventView(s, name, event.event_properties, reported)
        if (!view) return
        const ctx = standardContext(s, view)
        if (name === A + 'Element Clicked') ctx.text = clickText(s, event.event_properties, reported)
        const fields = standardFields(name, event.event_properties, ctx)
        if (!fields) return
        if (name === A + 'Element Clicked' || name === A + 'Element Changed') s.last = now
        sendStandard(run, name, fields, time, event.insert_id,
          typeof event.library === 'string' ? event.library : undefined, view)
      } catch {}
    }
    function teardown(run) {
      if (!run || run.stopped) return
      run.stopped = true
      run.ready = false
      run.pending.length = 0
      const sdk = run.sdk
      if (!sdk) return
      try { sdk.setOptOut(true) } catch {}
      for (const name of run.plugins.splice(0)) {
        try { sdk.remove(name)?.promise?.catch(() => {}) } catch {}
      }
    }
    function stopAutocapture() {
      const run = autocapture
      autocapture = null
      teardown(run)
    }
    async function syncAutocapture(s) {
      if (!product.autocapture || s.autocaptureOff || autocapture?.session === s || pageExited || !current(s) ||
          env.document?.hidden || (!env.ProductAnalytics && typeof env.document?.createElement !== 'function')) return
      stopAutocapture()
      const run = { session: s, plugins: [], pending: [], pendingSize: 0 }
      autocapture = run
      const live = () => autocapture === run && !run.stopped && !pageExited && current(s) && !s.autocaptureOff
      try {
        const lib = await (analyticsScript ??= loadModule('analytics.js', 'ProductAnalytics'))
        if (!live()) return teardown(run)
        const sdk = lib.createInstance()
        run.sdk = sdk
        await sdk.init(projectKey, undefined, {
          instanceName: service + '-autocapture-' + s.id, serverZone: region,
          deviceId: s.device, sessionId: s.id, sessionTimeout: 1800000, appVersion: product.version,
          identityStorage: 'none', storageProvider: new lib.MemoryStorage(), cookieOptions: { upgrade: false },
          offline: lib.OfflineDisabled, autocapture: false, fetchRemoteConfig: false, logLevel: 0,
          trackingOptions: { ipAddress: false, language: false, platform: false },
          transportProvider: { send: async () => null },
        }).promise
        if (!live()) return teardown(run)
        // Replace the SDK transport with the reviewed sender before any plugin starts.
        await sdk.remove('amplitude').promise
        await sdk.add({ name: 'product-delivery', type: 'destination', setup: async () => undefined,
          execute: async event => { forward(run, event); return { event, code: 200, message: 'forwarded' } } }).promise
        const plugins = [
          lib.autocapturePlugin({ cssSelectorAllowlist: exposable, shouldTrackEventResolver: trackable,
            visualTaggingOptions: { enabled: false }, viewportContentUpdated: { enabled: true } }),
          lib.frustrationPlugin({ shouldTrackEventResolver: (type, el) => publicElement(el),
            rageClicks: true, deadClicks: true, errorClicks: true, thrashedCursor: true }),
          lib.webVitalsPlugin(),
          lib.networkCapturePlugin({ captureRules: [{ hosts: ['*'], statusCodeRange: '0,400-599' }] }),
          lib.performancePlugin({ mainThreadBlock: true }),
        ]
        for (const plugin of plugins) {
          if (!live()) return teardown(run)
          const before = env.fetch
          await sdk.add(plugin).promise
          run.plugins.push(plugin.name)
          if (env.fetch !== before && typeof before === 'function') wrappedFetch = { by: env.fetch, under: before }
        }
        if (!live()) return teardown(run)
        run.ready = true
        releaseStandard(s)
      } catch {
        teardown(run)
        if (autocapture === run) autocapture = null
        if (!env.ProductAnalytics) analyticsScript = null
      }
    }
    // ---- Feature flags ------------------------------------------------------
    // The official Experiment client with in-memory caches. It evaluates only
    // reviewed flag keys with the existing assignment ID, never the email, and
    // never tracks by itself. $exposure leaves through the reviewed sender.
    function stopFlags() {
      const run = flagRun
      flagRun = null
      if (!run) return
      env.clearTimeout?.(run.timer)
      run.controller.abort()
      try { run.client?.stop() } catch {}
    }
    function finishFlags(run) {
      if (flagRun !== run || run.settled) return
      run.settled = true
      env.clearTimeout?.(run.timer)
      if (!run.ready) {
        // An unavailable evaluation uses the documented default for this
        // session. Retire the request so a stale result cannot change it.
        run.controller.abort()
        try { run.client?.stop() } catch {}
      }
      releaseStandard(run.session)
    }
    async function syncFlags(s) {
      if (!product.flags?.size || flagRun?.session === s) return
      stopFlags()
      if (pageExited || !current(s) || !(permission(s.uid) & ENGAGE) || region !== 'US' ||
          (!env.ProductFlags && typeof env.document?.createElement !== 'function')) return
      const run = { session: s, controller: new AbortController(), pending: new Map() }
      flagRun = run
      // Bound the script load as well as the client's own network timeouts.
      run.timer = env.setTimeout?.(() => finishFlags(run), 15000)
      const live = () => flagRun === run && !run.controller.signal.aborted && current(s) && !!(permission(s.uid) & ENGAGE)
      try {
        const [lib, id] = await Promise.all([
          flagsScript ??= loadModule('flags.js', 'ProductFlags'),
          s.uid === guest ? undefined : s.pseudonym ??= userId(s.uid, env.crypto || globalThis.crypto, s.scope),
        ])
        if (!live()) return
        run.client = lib.start(projectKey, { serverZone: region, live, fetch: plainFetch,
          user: { device_id: s.device, ...(id && { user_id: id }) }, flagKeys: [...product.flags] })
        await run.client.ready
        if (!live()) return
        run.ready = true
        if (flagValue('pilot-autocapture-stop') === 'on') {
          s.autocaptureOff = true
          stopAutocapture()
        }
      } catch {
        run.ready = false
        if (!env.ProductFlags) flagsScript = null
      } finally {
        finishFlags(run)
      }
    }
    function sendFlagExposures(run) {
      const s = run.session
      if (!run.ready || !s.screen || !current(s) || !s.active || pageExited || !(permission(s.uid) & ENGAGE)) return
      for (const [key, fields] of run.pending) {
        run.pending.delete(key)
        s.flagExposures ??= new Set()
        s.flagExposures.add(key)
        void deliverExtra(s, '$exposure', fields, Date.now())
      }
    }
    function flagValue(key) {
      const run = flagRun, s = session
      if (!run?.ready || run.session !== s || !product.flags?.has(key) || !current(s) || !(permission(s.uid) & ENGAGE)) return
      const variant = run.client.variant(key)
      if (!variant || !experimentKey(variant.value)) return
      if (!variant.fallback && !s.flagExposures?.has(key)) {
        const fields = { flag_key: key, variant: variant.value }
        if (experimentKey(variant.experiment)) fields.experiment_key = variant.experiment
        run.pending.set(key, fields)
        sendFlagExposures(run)
      }
      return variant.value
    }
    // ---- Participation notice -----------------------------------------------
    // All notice steps are deferred and discarded unless the visitor
    // chooses to join. No recording runs while reviewing this choice.
    const noticeChoices = ['all', 'terms', 'stats', 'replay', 'engage', 'marketing', 'link', 'age', 'overseas']
    const noticeOptions = {
      pilot_notice_viewed: {},
      pilot_notice_clicked: { notice_target: [...noticeChoices, 'accept', 'decline', 'details', 'policy', 'transfer', 'background', 'other'] },
      pilot_notice_choice_changed: { choice_id: noticeChoices, checked: [true, false] },
      pilot_notice_blocked_tap: { missing_count: [1, 2, 3, 4, 5, 6, 7, 8] },
      pilot_notice_decided: { decision: ['accepted', 'declined'] },
      pilot_notice_exited: { page_state: ['hidden', 'cached', 'unloaded'] },
    }
    const heldLimit = 64
    function expiredNotice(n) {
      const elapsed = Date.now() - n.last
      return elapsed < 0 || elapsed >= 1800000
    }
    function declinedHere() {
      try { return !!env.localStorage.getItem(declined(here)) } catch { return true }
    }
    // The accepted notice that the participant's next session may continue.
    function carried(uid) {
      const n = notice
      if (!n?.accepted || n.adopted || n.discarded || n.uid !== uid) return null
      if (!expiredNotice(n)) return n
      discardNotice(n)
      return null
    }
    function discardNotice(n) {
      n.discarded = true
      n.held = []
    }
    function noticeLive(n, final) {
      return !!n && n === notice && !n.closed && !n.discarded && !expiredNotice(n) && configured && !participationIssue() && online() &&
        account() === n.uid && (final || (permission(n.uid) !== pilot &&
          !!n.dialog.open && n.dialog.isConnected !== false && !env.document?.hidden))
    }
    const noticePage = n => standardFields(pageViewed, {}, { tokens: new Set(), actions, page: root + 'pilot_notice',
      pageView: n.pageView, title: service + ' · pilot_notice', origin: 'https://crazydann.github.io', path })
    function noticeFields(name, fields, n) {
      if (name === pageViewed) return JSON.stringify(fields) === JSON.stringify(noticePage(n))
      const options = noticeOptions[name]
      return !!options && Object.keys(fields).length === Object.keys(options).length &&
        Object.entries(fields).every(([k, v]) => Object.hasOwn(options, k) && options[k].includes(v))
    }
    // Notice steps that a participation's first session sends under its own
    // confirmed identity, in their original order and time.
    function approvedHeld(entry, s, n) {
      const { event_type: name, event_properties: props, user_id, device_id, session_id, time, insert_id, event_id,
        app_version, platform, user_agent, language, ...unknown } = entry
      if (Object.keys(unknown).length || device_id !== s.device || device_id !== n.device || session_id !== s.id ||
          session_id !== n.id || !count(event_id) || event_id < 1 || event_id > s.sequence || !count(time) ||
          time < session_id || time > Date.now() || !uuid(insert_id) || app_version !== product.version ||
          !validDevice(platform, user_agent, language) ||
          (s.uid === guest ? user_id !== undefined : !s.email || user_id !== s.email)) return false
      const { service: productName, schema_version, display_mode, screen_id, entry_type, visitor_type,
        identity_scope, ...fields } = props
      if (productName !== service || schema_version !== 1 || !['browser', 'standalone'].includes(display_mode) ||
          screen_id !== 'pilot_notice' || entry_type !== s.entry || visitor_type !== (s.uid === guest ? 'guest' : 'member') ||
          identity_scope !== visitor_type + (s.link ? '_linked' : '_app')) return false
      return noticeFields(name, fields, n)
    }
    function sendHeld(s) {
      const list = s.held, n = s.notice
      s.held = null
      if (!list?.length || !n || !current(s)) return
      const display_mode = standalone() ? 'standalone' : 'browser'
      const visitor_type = s.uid === guest ? 'guest' : 'member'
      const rows = []
      for (const step of list) {
        const entry = { user_id: s.email, device_id: s.device, session_id: s.id, event_type: step.name,
          event_id: step.event_id, time: step.time, insert_id: step.insert_id, app_version: product.version,
          ...deviceFields(), event_properties: { service, schema_version: 1, display_mode, screen_id: 'pilot_notice',
            entry_type: s.entry, visitor_type, identity_scope: visitor_type + (s.link ? '_linked' : '_app'), ...step.options } }
        if (entry.user_id === undefined) delete entry.user_id
        if (!approvedHeld(entry, s, n)) return
        rows.push(entry)
      }
      // The same batch size as exposures, in their original order.
      for (let i = 0; i < rows.length; i += batchLimit) void post(s, rows.slice(i, i + batchLimit))
    }
    function noticeSend(name, options = {}, final = false) {
      const n = notice
      if (!noticeLive(n, final)) return false
      const time = Date.now()
      n.last = time
      // No tracking request or recorder on review. Only a confirmed
      // participation can send the held draft in its first session.
      if (n.held.length >= heldLimit - 1 && name !== 'pilot_notice_decided') return false
      n.held.push({ name, options: { ...options }, time, event_id: ++n.sequence,
        insert_id: (env.crypto || globalThis.crypto).randomUUID() })
      return true
    }
    function noticeShown() {
      const n = notice
      if (!n || n.seen || !noticeLive(n)) return
      n.seen = true
      noticeSend('pilot_notice_viewed')
      noticeSend(pageViewed, noticePage(n))
    }
    // This dialog also hosts settings, withdrawal and deletion requests. Never
    // pass any of it to ordinary click tracking. Only the pending form counts.
    function noticeClick(target) {
      const dialog = target?.closest?.('#consent-center')
      if (!dialog) return !!env.document?.querySelector?.('#consent-center[open]')
      if (dialog !== notice?.dialog || notice.closed || notice.discarded || !dialog.hasAttribute('data-first-visit') ||
          target.closest('form,[contenteditable],input:not([type=checkbox]),textarea,select,[data-private],.amp-private:not(#consent-center),.cc-delete')) return true
      let notice_target = target === dialog ? 'background' : 'other'
      const item = target.closest('a,summary,button,label,input')
      const box = item?.control || item
      if (item?.matches('a')) notice_target = item.closest('.cc-transfer') ? 'transfer' : 'policy'
      else if (item?.matches('summary')) notice_target = 'details'
      else if (item?.matches('button[data-consent=accept]')) notice_target = 'accept'
      else if (item?.matches('button[data-consent=decline]')) notice_target = 'decline'
      else if (box?.matches('input[type=checkbox]')) {
        const id = box.dataset.choice || box.dataset.consent
        if (!noticeChoices.includes(id)) return true
        notice_target = id
      }
      renewNotice()
      noticeShown()
      noticeSend('pilot_notice_clicked', { notice_target })
      return true
    }
    function noticeExit(e) {
      const n = notice
      if (!n || n.closed || !n.seen) return
      if (e.type === 'pagehide') {
        if (n.gone) return
        n.gone = true
        noticeSend('pilot_notice_exited', { page_state: e.persisted ? 'cached' : 'unloaded' }, true)
      } else if (!n.hidden) {
        n.hidden = true
        noticeSend('pilot_notice_exited', { page_state: 'hidden' }, true)
      }
    }
    function noticeReturn() {
      if (!notice) return
      notice.hidden = notice.gone = false
      renewNotice()
      noticeShown()
    }
    // Do this before the next step updates last. A visible dialog can outlive
    // its session, but neither the old steps nor its recording may follow it.
    function renewNotice() {
      const n = notice
      if (n && !n.closed && !n.discarded && expiredNotice(n) && n.uid === account() &&
          n.dialog.open && n.dialog.isConnected !== false && !env.document?.hidden && online())
        noticeApi.start(n.dialog)
    }
    // A decision describes a button press. Failed storage leaves the same
    // dialog on screen, so another press can change that decision.
    function reopenNotice(uid) {
      const n = notice
      if (!n?.accepted || n.adopted || n.discarded || n.uid !== uid || account() !== uid ||
          !n.dialog.open || n.dialog.isConnected === false || permission(uid) === pilot) return
      n.closed = n.decided = n.accepted = false
      if (n.held.length === heldLimit) {
        n.held.pop()
        n.sequence--
      }
    }
    const noticeApi = Object.freeze({
      start(dialog) {
        const uid = account()
        if (!dialog || !configured || participationIssue() || !uid || permission(uid) === pilot) return
        const webCrypto = env.crypto || globalThis.crypto
        if (!notice || notice.decided || notice.discarded || notice.uid !== uid || expiredNotice(notice)) {
          if (notice && !notice.adopted && !notice.discarded) discardNotice(notice)
          const loc = env.location, id = Date.now()
          notice = { uid, held: [],
            device: webCrypto.randomUUID(), id, last: id, sequence: 0, pageView: webCrypto.randomUUID(),
            // Read the public launch route without consuming it.
            entry: loc.search === '?via=sms' && !loc.hash && [path, path + 'index.html'].includes(loc.pathname) ? 'sms_link' : 'unmarked' }
        } else if (notice.dialog === dialog && !notice.closed) return
        Object.assign(notice, { dialog, closed: false, seen: false, hidden: false, gone: false })
        noticeShown()
      },
      choice(id, checked) {
        if (!noticeChoices.includes(id) || typeof checked !== 'boolean') return
        renewNotice()
        noticeSend('pilot_notice_choice_changed', { choice_id: id, checked })
      },
      blocked(missing) {
        if (!Number.isSafeInteger(missing) || missing < 1 || missing > 8) return
        renewNotice()
        noticeSend('pilot_notice_blocked_tap', { missing_count: missing })
      },
      decide(decision) {
        if (!['accepted', 'declined'].includes(decision)) return
        renewNotice()
        const n = notice
        if (!n || n.closed || n.discarded) return
        noticeSend('pilot_notice_decided', { decision }, true)
        n.closed = n.decided = true
        if (decision === 'accepted') n.accepted = true
        else discardNotice(n)
      },
      stop() {
        const n = notice
        if (!n) return
        n.closed = true
        // A member's participation may still await the server. Anything else
        // that did not continue this notice's session drops it here.
        if (!n.adopted && (!n.accepted || n.uid === guest)) discardNotice(n)
      },
    })
    let pilotView, surveySource
    // Correlate one attempt within a single verified grant, including reloads.
    // Neither the local job key nor an account or exercise goes in properties.
    // A missing Web Crypto API must not drop the original product event.
    function attemptId(s, key) {
      if (!Number.isSafeInteger(key) || key < 1) return
      const owner = retryOwner(s)
      if (!owner) return
      return userId(s.uid === guest ? s.device : s.uid, env.crypto || globalThis.crypto,
        'attempt:v1:' + service + ':' + owner + ':' + key).catch(() => undefined)
    }
    let workout
    function attemptContext(s, name, detail, view, options) {
      const fields = product.eventOptions?.[name]
      if (fields?.training_id) return attemptId(s, detail?.trainingKey)
      if (!fields?.workout_session_id) return
      const owner = retryOwner(s)
      if (name === 'workout_started' || name === 'workout_resumed') {
        const id = attemptId(s, detail?.workoutKey)
        workout = id && { id, uid: s.uid, owner, epoch: retryEpoch }
      }
      if (!workout || workout.epoch !== retryEpoch || workout.uid !== s.uid || workout.owner !== owner) return
      const leaving = name === 'screen_exited' || name === 'page_exited' || name === 'session_backgrounded'
      const player = view === 'workout' || view === 'workout_result'
      // A help sheet temporarily hides the player. Never interpret opening it
      // as quitting, or attach a stale attempt to an unrelated recovery card.
      if (!player && !(leaving && view === 'sheet' && env.document?.querySelector?.('#play:not([hidden])'))) return
      if (name === 'workout_exit_selected') workout.reason = 'user_aborted'
      if (name === 'workout_completed' || name === 'workout_result_viewed' ||
          (name === 'workout_save_failed' && detail?.finished === true)) workout.reason = 'completed'
      const id = workout.id
      if (leaving) {
        const reason = workout.reason || (view === 'workout_result' ? 'completed' :
          name !== 'screen_exited' ? 'backgrounded' : null)
        if (reason) options.exit_reason = reason
        if (name === 'screen_exited' && (view === 'workout_result' || reason === 'user_aborted')) workout = null
      }
      return id
    }
    // Count reviewed outcomes only. No event payload or visitor key leaves
    // this adapter for unregistered visitors. Detailed delivery stays gated.
    let totals
    const record = (name, detail) => {
      try { totals?.note(name, detail) } catch { /* never block a product action */ }
      return deliver(name, detail)
    }
    async function deliver(name, detail, native) {
      try {
        if (!native && !events.has(name)) return false
        const sdk = native && sdkSnapshot(native.event.event_properties)
        if (native && !sdk) return false
        const uid = account(), opening = name === 'service_opened'
        const survey = name === 'survey_response_delivery'
        const source = survey && surveySource
        if (survey && (!source || source !== experience || !eligible(source.session, true))) return false
        const promotion = name === product.marketingEvent
        if (promotion && (!pilotView || session !== pilotView || !(permission(uid) & MARKETING))) return false
        if (!online() || (opening && opened === uid)) return false
        if (!authorized(uid)) {
          // An embedded game can be the first interaction after a foreground
          // idle timeout. Restart cloud verification for subsequent actions.
          // Never replay this unverified action, even if the read succeeds.
          if (!native && !opening && !passive.has(name) && !env.document?.hidden &&
              uid && uid !== guest && cloud && !sync && permission(uid) === pilot &&
              (!lastSync?.failed || Date.now() - lastSync.failedAt >= refreshAfter) &&
              checkpoint?.prior.uid === uid && Date.now() - checkpoint.prior.last >= 1800000) activate()
          return false
        }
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
        if (!native && (controls.has(name) || (name === 'ui_clicked' && detail?.action_id !== undefined))) {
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
            if (Array.isArray(allowed) && key !== 'exit_reason' && allowed.includes(value)) options[key] = value
          }
        }
        if (name === 'control_activated' || name === 'ui_clicked') options.autocapture_state = autocaptureState(s)
        if (name === 'ui_clicked' && (!options.click_target || !options.click_method)) return false
        if (native) {
          if (experience !== native.active || !eligible(s, !webSignal(name))) return false
          props.screen_id = screen(env.document)
        } else {
          const id = name === 'screen_exited' ? s.screen : env.document && screen?.(env.document)
          if (screens?.has(id)) props.screen_id = id
          else if (name === 'screen_exited' || name === 'screen_viewed' || controls.has(name)) return false
        }
        const attempt = !native && attemptContext(s, name, detail, props.screen_id, options)
        // Capture the source before a tap or an identity lookup can move the UI.
        // In particular, screen_exited refers to the old screen, not the new DOM.
        const destination = !native && !survey && name !== 'ui_clicked' && !passive.has(name) && experience?.sdk && eligible(s) &&
          (!props.screen_id || webScreen(props.screen_id)) ? experience : null
        const toGuides = destination && guideAllowed(s.uid) && (!props.screen_id || guideScreen(props.screen_id))
        const webCrypto = env.crypto || globalThis.crypto
        // Let synchronous logout, account changes and withdrawal cancel an
        // event before it leaves the page, then validate the live identity.
        if (attempt) {
          const id = await attempt
          if (id) options[here === 'golf' ? 'training_id' : 'workout_session_id'] = id
        } else await Promise.resolve()
        if (revision !== version || !current(s)) return false
        if (promotion && (!toGuides || destination !== experience || !eligible(s, true) ||
            !(permission(uid) & MARKETING) || screen(env.document) !== s.screen)) return false
        if (survey && (experience !== source || source.session !== s || !eligible(s, true))) return false
        if (native) {
          if (experience !== native.active || !eligible(s, !webSignal(name)) || props.screen_id !== screen(env.document)) return false
          Object.assign(props, sdk)
        } else if (destination && destination === experience && eligible(s)) {
          // Never echo an SDK event, a private screen or a Replay identifier.
          // Keep the original guide criteria. Expanded screen context is
          // for HTTP V2 analysis only, not a change to campaign targeting.
          const trigger = { ...props }
          if (!['screen_viewed', 'screen_exited', 'control_activated'].includes(name)) delete trigger.screen_id
          destination.sdk.forward({ event_type: name, event_properties: trigger }, toGuides && guideAllowed(s.uid))
        }
        // Keep the classification local to the HTTP V2 event, out of targeting.
        Object.assign(props, options)
        props.entry_type = s.entry
        props.visitor_type = uid === guest ? 'guest' : 'member'
        props.identity_scope = props.visitor_type + (s.link ? '_linked' : '_app')
        const link = replayProperty(s)
        if (link) props[replayID] = link
        if ((name === 'replay_started' || name === 'replay_snapshot_sent') && (!link || pageExited)) return false
        // Visibility and fast taps may race, and several slots may share one
        // action. Count only the first state on each screen in this session.
        // Both keys come from the product allowlists. No DOM data is retained.
        if (name === 'control_viewed') {
          const seen = s.controlViews ??= new Set()
          const key = props.screen_id + '/' + props.action_id
          if (seen.has(key)) return false
          seen.add(key)
        }
        const entry = {
          user_id: s.email, device_id: s.device, session_id: s.id,
          // A tap and its result can share a millisecond and arrive in reverse
          // network order. Assign their order before batching or retrying.
          event_type: name, event_id: ++s.sequence, time, insert_id: webCrypto.randomUUID(), event_properties: props,
          app_version: product.version, ...deviceFields(),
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
          s.pageView = (env.crypto || globalThis.crypto).randomUUID()
          s.screenAt = Date.now()
          const views = s.views ||= []
          views.push({ screen: id, pageView: s.pageView, at: s.screenAt })
          if (views.length > 16) views.shift()
          void usage.record('screen_viewed')
          if (first) void usage.record('performance_measured', { metric_id: 'first_screen', duration_band: duration(s) })
          sendPageView(s)
        }
        resetPanelDepth(s)
        if (screens.has(id)) views?.sync(id, refreshViews)
        refreshViews = false
        void syncEngagement(s)
        const view = s.guideView
        if (view) {
          if (id !== view.id || !eligible(s, true) || !(permission(s.uid) & MARKETING) ||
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
        totals?.start()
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
            sendHeld(s)
            void usage.record('service_opened')
            void usage.record('session_started')
            if (standalone()) void usage.record('standalone_opened')
            resendFailed(s)
          }
          if (env.document) {
            views = product.views?.observe(env, detailProduct, () => current(s) && Date.now() - s.last < 1800000,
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
          // An evaluation can finish while a cached page is being frozen.
          // Release its pending view and exposure only on a valid return.
          if (flagRun?.session === s) sendFlagExposures(flagRun)
          releaseStandard(s)
        }
        if (env.document) { observeView(); void syncReplay(s); void syncAutocapture(s); void syncFlags(s) }
      } catch { reset() }
    }
    // One row per browser click, independent of the SDK and of whether the
    // button has a business action. Never serialize DOM identifiers or text.
    const actionControls = 'button,a,summary,input,select,[role=button],.gstage[data-g],#gIntro[data-g]'
    const clickControls = interactive + ',[role=link],[role=tab],[role=radio],[role=checkbox],canvas,video,audio'
    const sensitive = '[autocomplete^="cc-" i],[autocomplete*=" cc-" i],[autocomplete~="one-time-code" i],' +
      '[autocomplete~="current-password" i],[autocomplete~="new-password" i],input[type=password],input[type=hidden]'
    function reportClick(target, method, embedded) {
      if (!target?.closest || env.document.hidden || pageExited) return
      if (noticeClick(target) || (!totals?.allowed() && (!online() || !permission(account())))) return
      // Use the same owner as interaction(). A card illustration can have
      // data attributes of its own; a background can also carry a route.
      const owner = !embedded && (product.views?.target?.({ type: 'click', target }) || target.closest(actionControls))
      const element = owner || target.closest(clickControls) || target
      const control = element.matches('label') ? element.control : null
      // Only the public entry button in the protected introduction is eligible.
      // Keep SDK text, replay masks and account screens independent of this.
      const intro = !embedded && element.matches('#member-intro [data-do=member]') &&
        !element.closest('form,[contenteditable],.amp-private,[data-private],#membership,#accountPanel,#golf-operator')
      if ((!intro && !publicElement(target)) || target.closest(sensitive) ||
          (control && (!publicElement(control) || control.matches(sensitive)))) return
      let kind = 'background'
      if (element.matches(':disabled,[aria-disabled=true]') || control?.disabled) kind = 'disabled'
      else if (element.matches('a,[role=link]')) kind = 'link'
      else if (element.matches('button,[role=button]')) kind = 'button'
      else if (element.matches('input,textarea')) kind = 'input'
      else if (element.matches('video,audio')) kind = 'media'
      else if (element.matches('summary,select,label,canvas')) kind = element.localName
      else if (element.matches(clickControls)) kind = 'other'
      const click = { click_target: kind, click_method: method }
      const id = owner && action?.(owner)
      if (actions.has(id)) click.action_id = id
      void usage.record('ui_clicked', click)
    }
    const clickDocuments = new WeakSet()
    let swingPress
    function listenClicks(win, ready) {
      if (!configured || !win.document || clickDocuments.has(win.document)) return
      clickDocuments.add(win.document)
      const embedded = win !== env
      let press, forwarded, touchAt
      const send = (el, method) => {
        if (!embedded || ready()) reportClick(el, method, embedded)
      }
      // A coarse screen can also have a mouse. Trust its actual pointer
      // stream, but not an isolated compatibility click claiming "mouse".
      const methodFor = (e, direct, touched) => {
        if (direct === 'pen' || e.pointerType === 'pen') return 'pen'
        if (direct === 'touch' || e.pointerType === 'touch' || touched || e.sourceCapabilities?.firesTouchEvents) return 'touch'
        if (direct === 'mouse') return 'mouse'
        if (win.matchMedia?.('(pointer: coarse)')?.matches) return 'touch'
        return e.pointerType === 'mouse' ? 'mouse' : 'other'
      }
      win.addEventListener('pointerdown', e => {
        if (!e.isTrusted) return
        touchAt = null
        forwarded = null
        press = { id: e.pointerId, method: methodFor(e, e.pointerType), at: e.timeStamp }
        if (!embedded) swingPress = press
        // Native disabled buttons usually suppress click. Count the completed
        // tap, not a scroll, a cancelled gesture or a press released elsewhere.
        if (e.button !== 0) return
        const button = e.target?.closest?.(':disabled')
        if (button) Object.assign(press, { button, x: e.clientX, y: e.clientY })
      }, true)
      function cancelPress(e) {
        if (!e.isTrusted || (e.type === 'pointercancel' && e.pointerId !== press?.id)) return
        if (press === swingPress) swingPress = null
        press = null
        touchAt = null
      }
      win.addEventListener('pointercancel', cancelPress, true)
      win.addEventListener('touchcancel', cancelPress, true)
      // Some mobile engines expose the compatibility click as a mouse event.
      // Touch events only supply input provenance. They never count as clicks.
      win.addEventListener('touchstart', e => {
        if (e.isTrusted) touchAt = e.touches.length === 1 ? e.timeStamp : null
      }, { capture: true, passive: true })
      win.addEventListener('touchend', e => {
        if (e.isTrusted && !e.touches.length && e.changedTouches.length === 1) touchAt = e.timeStamp
      }, { capture: true, passive: true })
      win.addEventListener('pointerup', e => {
        if (!e.isTrusted || !press || e.pointerId !== press.id) return
        press.at = e.timeStamp
        if (!press.button || press.counted) return
        const { button, x, y, method } = press
        if (button.matches(':disabled') && button.contains(e.target) && Math.hypot(e.clientX - x, e.clientY - y) <= 12) {
          press.counted = true
          send(button, method)
        }
        delete press.button
      }, true)
      function capture(e) {
        if (!e.isTrusted) return
        const target = e.target === win.document ? win.document.documentElement : e.target
        if (!target?.closest) return
        const previous = press
        const touch = touchAt
        touchAt = null
        press = null
        // Activating a label dispatches another trusted click on its control
        // in the same task. A second physical tap always starts a new press.
        if (target === forwarded) { forwarded = null; return }
        if (previous?.counted && e.detail > 0) return
        const label = target.closest('label')
        if (label?.control && !target.closest('a,input,select,textarea,button')) {
          forwarded = label.control
          win.setTimeout(() => { forwarded = null }, 0)
        }
        if (e.type === 'auxclick') return send(target, 'auxiliary')
        if (e.detail === 0) return send(target, 'keyboard')
        const recent = time => Number.isFinite(time) && e.timeStamp >= time && e.timeStamp - time < 700
        send(target, methodFor(e, recent(previous?.at) && previous.method, recent(touch)))
      }
      win.addEventListener('click', capture, true)
      win.addEventListener('auxclick', capture, true)
    }
    function observeClubClicks(frame, ready) {
      if (service === 'golfer-maker' && frame?.id === 'club-jobs' && frame.isConnected &&
          frame.ownerDocument === env.document && typeof ready === 'function') listenClicks(frame.contentWindow, ready)
    }
    function interaction(e, target) {
      if (!e.isTrusted || (!totals?.allowed() && (!permission(account()) || !online()))) return
      if (!target && product.views?.ignoreClick?.(e)) return
      const el = target || product.views?.target?.(e) || e.target.closest?.(actionControls)
      if (!el || el.disabled || el.closest('.amp-private,form,[data-private]')) return
      if ((e.type === 'change') !== el.matches('input,select')) return
      const control = product.views ? product.views.describe(el, product) : action(el)
      if (!control || !actions.has(control.action_id || control)) return
      totals?.control(el, control)
      if (permission(account())) activate()
      views?.tap(el, control, screen(env.document))
      void usage.record('control_activated', control)
    }
    function pointerActivation(e, el) {
      if (e?.isTrusted && e.type === 'pointerdown' && el?.isConnected && el.ownerDocument === env.document &&
          e.target?.closest?.('#gSwing') === el) {
        // The tour commits on down and can replace the button before click.
        if (swingPress && swingPress.id === e.pointerId) {
          swingPress.counted = true
          reportClick(el, swingPress.method, false)
        }
        interaction(e, el)
      }
    }
    function keyboardActivation(e, el) {
      if (e?.type !== 'keydown' || !e.isTrusted || !el?.isConnected || el.ownerDocument !== env.document ||
          e.target?.closest?.('form,input,textarea,select,[contenteditable],.amp-private,[data-private]')) return
      reportClick(el, 'keyboard', false)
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
      choice, bindConsentCloud, setConsent, setReplay, activate, clearGuest, record, keyboardActivation, pointerActivation, observeClubClicks, onMemberGuideView, memberGuideSession,
      notice: noticeApi, flag: flagValue,
      // The ordinary entry stays usable without opening a participation form.
      // totals.allowed() also respects the local opt-out, GPC and withdrawal.
      canOfferGuestParticipation: () => account() === guest && !permission(guest) && !!totals?.allowed(),
      counting: () => !!totals?.allowed(),
      reset() { forgetVerification(); lastSync = null; reset() } }
    if (configured && env.document) {
      try {
        totals = env.ProductTotals?.install(env, product, here, () => {
          const id = account()
          return id === guest ? !declinedHere() : !!id && authorized(id)
        }, plainFetch, usage.isGuest)
      } catch { /* Optional counters never gate play. */ }
      listenClicks(env)
      env.document.addEventListener('click', interaction, true)
      env.document.addEventListener('change', interaction, true)
      env.document.addEventListener('click', noteInput, true)
      env.document.addEventListener('change', noteInput, true)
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
      function reportError(e) {
        // A fixed classification only. Never send arbitrary error strings,
        // stack frames, URLs or rejection objects (even as truncated text).
        let error_group = 'other'
        const error_source = e?.type === 'unhandledrejection' ? 'rejection' : 'script'
        try {
          const err = error_source === 'rejection' ? e.reason : e.error
          if (err?.name === 'SecurityError' || err?.name === 'QuotaExceededError') error_group = 'storage_access'
          else if (err?.name === 'TypeError') error_group = /\b(null|undefined)\b/i.test(err.message) ? 'missing_value' : 'type'
          else if (err?.name === 'ReferenceError') error_group = 'reference'
          else if (err?.name === 'NetworkError') error_group = 'network'
          else if (err?.name === 'AbortError') error_group = 'abort'
          else if (err?.name === 'SyntaxError') error_group = 'syntax'
        } catch { /* a thrown object may have inaccessible properties */ }
        void usage.record('client_error_observed', { error_group, error_source })
      }
      env.addEventListener('error', reportError)
      env.addEventListener('unhandledrejection', reportError)
      function finishView(e) {
        const s = session
        views?.stop()
        if (!s?.active || s.exited || !current(s) || Date.now() - s.last >= 1800000) return
        const status = { replay_state: replayState(s) }
        if (e.type === 'pagehide') {
          s.exited = true
          // Hidden already sent an exit, but keep the view closed until pageshow.
          if (s.background) return
          if (e.persisted) s.background = true
          status.page_state = e.persisted ? 'cached' : 'unloaded'
        } else {
          if (s.background) return
          s.background = true
          void usage.record('session_backgrounded', status)
          // Mobile browsers may freeze here without dispatching pagehide.
          // Report a reversible exit until the next foreground activation.
          status.page_state = 'hidden'
        }
        // HTTP V2 sends this row individually with its reserved keepalive budget.
        void usage.record('page_exited', status)
      }
      // The SDK sends its page-end exposure batch from its own beforeunload
      // listener, added after this one. Mark the page first.
      env.addEventListener('beforeunload', () => { unloading = true }, true)
      env.addEventListener('pagehide', e => {
        pageExited = true
        pilotStart = null
        noticeExit(e)
        finishView(e)
        // A live SDK still needs its own pagehide listener to flush. Invalidate
        // pending loads and configuration requests before they can start a
        // recording or publish a late outcome for the page we just left.
        if (replay && !replay.ready) stopReplay()
        if (e.persisted && experience?.sdk) {
          cancelGuideView()
          experience.sdk.visible(false)
        } else stopEngagement()
      })
      function resumeView() {
        pageExited = false
        unloading = false
        noticeReturn()
        if (lastSync?.failed && !env.document.hidden) lastSync = null
        if (session) session.exited = false
        activate()
      }
      env.addEventListener('pageshow', resumeView)
      env.document.addEventListener('visibilitychange', e => {
        if (env.document.hidden) {
          noticeExit(e)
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
  return { create, userId, standardFields }
})()
if (typeof window !== 'undefined') window.ProductUsage = ProductUsage
if (typeof module !== 'undefined') module.exports = ProductUsage
