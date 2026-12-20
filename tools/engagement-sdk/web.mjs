// The visual Web Experiment script contains the project's live page objects and
// flags. It is a document singleton, not a Feature Experiment client. A new
// account may use it only in a fresh document, never with old assignments.
import { pendingTriggers } from './triggers.mjs'

const flagsUrl = 'https://flag.lab.amplitude.com/sdk/v2/flags?delivery_method=web'
const native = name => name === '$impression' || name === '$exposure'
const key = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value)
const empty = () => ({})
const discard = () => true

export function startWeb({ allowed, signal, projectKey, userId, deviceId, service, emit, screen, window: env = window }) {
  // A non-JavaScript type lets the HTML declare the exact project without
  // executing CDN code on a private page or before the session is approved.
  const tag = env.document.getElementById('amplitude-web-experiment')
  const src = 'https://cdn.amplitude.com/script/' + projectKey + '.js'
  let script, client, timer, stopped = false, paused = true, ready = false
  let retry = false, retried = false
  const seen = new Map(), pending = pendingTriggers(screen), requests = new Set()
  const active = () => !stopped && !paused && !signal.aborted && allowed()
  const identity = () => active() ? { device_id: deviceId, ...(userId && { user_id: userId }) } : {}

  // Returning false (also on a refused event) would put it in the SDK's
  // persistent retry queue. Only native, deduplicated impressions go to HTTP V2.
  function track(event) {
    try {
      const { eventType, eventProperties = {} } = event
      const { flag_key, variant, experiment_key } = eventProperties
      if (!active() || !native(eventType) || !key(flag_key) || !key(variant)) return true
      const experiment = key(experiment_key) ? experiment_key : undefined
      const id = JSON.stringify([flag_key, experiment])
      if (seen.get(id) === variant) return true
      seen.set(id, variant)
      const props = { flag_key, variant }
      if (experiment) props.experiment_key = experiment
      // Metadata contains the full URL. Never copy the original payload.
      emit({ event_type: eventType, event_properties: props })
    } catch { /* An optional analytics failure must not trigger a retry. */ }
    return true
  }

  // The tag fetches remote web flags with an API or client deployment key.
  // Rebuild the identity header from this session, excluding any other context.
  async function request(url, method, headers, data, timeout) {
    const auth = headers?.Authorization
    if (!active() || method !== 'GET' || url !== flagsUrl || data != null ||
        !(auth === 'Api-Key ' + projectKey || /^Api-Key client-[\w-]+$/.test(auth))) {
      throw Error('Web flags unavailable')
    }
    const controller = new AbortController()
    requests.add(controller)
    const cancel = setTimeout(() => controller.abort(), Math.min(timeout || 1000, 5000))
    try {
      const user = btoa(JSON.stringify(identity())).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      const response = await env.fetch(flagsUrl, {
        method, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        cache: 'no-store', signal: controller.signal,
        headers: { Authorization: auth, 'X-Amp-Exp-User': user },
      })
      const body = await response.text()
      if (!active() || controller.signal.aborted) throw Error('Web flags cancelled')
      return { status: response.status, body }
    } finally {
      clearTimeout(cancel)
      requests.delete(controller)
    }
  }

  function pause() {
    paused = true
    clearTimeout(timer)
    pending.clear()
    for (const request of requests) request.abort()
    try { client?.revertVariants() } catch {}
  }

  // A cached document may be restored only for the same participating
  // session. The controller calls resume after checking ownership again.
  function pageHide(event) {
    if (event.persisted) pause()
    else stop()
  }

  function stop() {
    if (stopped) return
    stopped = true
    pause()
    signal.removeEventListener('abort', stop)
    env.removeEventListener('pagehide', pageHide)
    env.removeEventListener('offline', stop)
    if (!script) return
    script.onload = script.onerror = null
    script.remove()
    seen.clear()
    // Native denial erases the project's cookie, local storage and session
    // caches. Do not clear sibling apps' keys on the shared github.io origin.
    try { env.webExperiment?.setConsentStatus('denied') } catch {}
    if (env.experimentIntegration) {
      env.experimentIntegration.getUser = empty
      env.experimentIntegration.track = discard
    }
  }

  function forward({ event_type, event_properties }) {
    if (!active() || native(event_type)) return
    if (ready) {
      try { client.trackEvent(event_type, event_properties) } catch {}
    } else pending.add({ event_type, event_properties })
  }

  function waitForStart(attempts = 100) {
    if (!active()) return
    if (client.isRunning === false) {
      if (!attempts) return stop()
      timer = setTimeout(() => waitForStart(attempts - 1), 50)
      return
    }
    ready = true
    pending.flush(forward)
  }

  function grant() {
    if (!active()) return
    try {
      // The denied stub is replaced synchronously on first grant. Startup
      // continues asynchronously, including evaluation of remote flags.
      env.webExperiment.setConsentStatus('granted')
      client = env.webExperiment
      client.setRedirectHandler?.(() => {})
      // This integration supports visual changes on the current page only.
      // Exclude redirect and custom injection campaigns before the SDK can
      // set navigation cookies, load campaign code or count an impression.
      if (client.getVariants) {
        const variants = client.getVariants.bind(client)
        client.getVariants = () => Object.fromEntries(Object.entries(variants()).filter(([, variant]) =>
          !Array.isArray(variant?.payload) || variant.payload.every(action => action?.action === 'mutate')))
      }
      // SDK page triggers can outlive a view or even a revocation. Also guard
      // automatic applications, including those finishing after a pause.
      for (const method of ['applyVariants', 'previewVariants']) {
        const run = client[method]?.bind(client)
        if (run) client[method] = async options => {
          if (!active()) return
          try { await run(options) } catch {}
          if (!active()) client.revertVariants()
        }
      }
      waitForStart()
    } catch { stop() }
  }

  // Only repeat a failed script download. A partially installed singleton
  // must never be granted a second assignment or another identity.
  function download() {
    if (!active() || env.webExperiment) return
    retry = false
    const previous = script || tag
    script = env.document.createElement('script')
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.id = tag.id
    // The general tag also injects an Analytics loader, even with the
    // existing Browser SDK. Use the same project's Web Experiment-only
    // endpoint so there is only one Analytics, Replay and identity owner.
    script.src = tag.src.replace(/\.js$/, '.experiment.js')
    script.onload = grant
    script.onerror = () => {
      if (retried || env.webExperiment || stopped) return stop()
      script.onload = script.onerror = null
      retry = retried = true
      if (active()) timer = setTimeout(download, 1000)
    }
    try { previous.replaceWith(script) } catch { stop() }
  }

  function resume() {
    if (!paused || stopped || signal.aborted || !allowed()) return
    paused = false
    if (client) {
      if (!ready) waitForStart()
      if (ready) void client.applyVariants?.()
      return
    }
    if (script) {
      if (retry) download()
      else if (env.webExperiment) grant()
      return
    }
    if (env.webExperiment || env.experimentIntegration || !/^[a-f0-9]{32}$/.test(projectKey) ||
        tag?.parentNode !== env.document.head || tag.type !== 'text/plain' || tag.src !== src) return stop()
    // Only after opt-in. Start denied even on the CDN path to close the
    // download/revocation race and discard prior visitors' browser assignments.
    env.experimentConfig = {
      instanceName: service,
      consentOptions: { consentRequired: true, consentStatus: 'denied' },
      redirectConfig: { encodeRedirectInCookie: false, encodeRedirectInUrl: false },
      useDefaultNavigationHandler: false,
      httpClient: { request },
      userProvider: { getUser: () => ({
        cookie: undefined, referring_url: undefined, landing_url: undefined, url_param: undefined,
      }) },
    }
    env.experimentIntegration = { type: 'integration', getUser: identity, track }
    download()
  }

  signal.addEventListener('abort', stop, { once: true })
  env.addEventListener('pagehide', pageHide)
  env.addEventListener('offline', stop, { once: true })
  if (signal.aborted) stop()
  else resume()
  return { forward, stop, pause, resume }
}
