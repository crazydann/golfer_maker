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
  // The parser loads exactly one experiment-only SDK, initially denied.
  // The SDK defers client creation and evaluation until the first grant.
  const tag = env.document.getElementById('amplitude-web-experiment')
  const src = 'https://cdn.amplitude.com/script/' + projectKey + '.experiment.js'
  let script, client, timer, stopped = false, paused = true, ready = false
  let owner = false, granted = false, view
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
    if (!owner) return
    if (script) script.onload = script.onerror = null
    seen.clear()
    // Native denial erases the project's cookie, local storage and session
    // caches. Do not clear sibling apps' keys on the shared github.io origin.
    if (granted) try { env.webExperiment?.setConsentStatus('denied') } catch {}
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

  // A redirect may stay in the current app. A second product hosted on
  // the same Pages origin must never inherit this experiment's parameters.
  function destination(url) {
    try {
      const base = new URL('.', env.location.href)
      const target = new URL(url)
      if (target.protocol === 'https:' && target.origin === base.origin &&
          !target.username && !target.password && target.pathname.startsWith(base.pathname) &&
          !/%2f|%5c/i.test(target.pathname)) return target.href
    } catch {}
  }

  function bind(instance) {
    if (!instance || instance.isStub || client) return
    client = instance
    // Guard even redirects scheduled just before a view change.
    client.setRedirectHandler?.(url => {
      const href = active() && destination(url)
      if (!href) throw Error('Unavailable redirect')
      env.location.replace(href)
    })
    if (client.getVariants) {
      const variants = client.getVariants.bind(client)
      client.getVariants = () => Object.fromEntries(Object.entries(variants()).filter(([, variant]) =>
        !Array.isArray(variant?.payload) || variant.payload.every(action =>
          action?.action === 'mutate' || (action?.action === 'redirect' && destination(action.data?.url)))))
    }
    // SDK triggers can outlive the original visit. Do not apply variations
    // on a protected view or restore them after withdrawal.
    for (const method of ['applyVariants', 'previewVariants']) {
      const run = client[method]?.bind(client)
      if (run) client[method] = async options => {
        if (!active()) return
        try { await run(options) } catch {}
        if (!active()) client.revertVariants()
      }
    }
  }

  function waitForStart(attempts = 300) {
    if (!active()) return
    bind(env.webExperiment)
    if (!client || client.isRunning === false) {
      if (!attempts) return stop()
      timer = setTimeout(() => waitForStart(attempts - 1), 50)
      return
    }
    ready = true
    pending.flush(forward)
  }

  function grant() {
    if (!active() || granted) return
    try {
      const stub = env.webExperiment
      if (!stub || stub.isRunning || typeof stub.setConsentStatus !== 'function') return stop()
      granted = true
      stub.setConsentStatus('granted')
      // Preview fetches the latest configuration before replacing the stub.
      // Attach the same safeguards before that client's start() runs, even
      // if the user moved to another screen while the request was in flight.
      if (env.webExperiment?.isStub) {
        const prop = Object.getOwnPropertyDescriptor(env, 'webExperiment')
        if (prop?.configurable && prop.writable) {
          Object.defineProperty(env, 'webExperiment', {
            configurable: true, enumerable: prop.enumerable, get: () => stub,
            set(value) {
              Object.defineProperty(env, 'webExperiment', { ...prop, value })
              bind(value)
            },
          })
        }
      }
      waitForStart()
    } catch { stop() }
  }

  // A missing singleton after the synchronous head tag means its download
  // failed (e.g. offline PWA launch). Retry only this SDK, once, after opt-in.
  function retry() {
    if (env.webExperiment || script || !active()) return
    script = env.document.createElement('script')
    script.referrerPolicy = 'no-referrer'
    script.id = tag.id
    script.src = src
    script.onload = grant
    script.onerror = stop
    try { tag.replaceWith(script) } catch { stop() }
  }

  function resume() {
    if (stopped || signal.aborted || !allowed()) return
    const current = screen?.()
    if (!paused && current === view) return
    view = current
    paused = false
    if (granted) {
      if (ready) {
        void client.applyVariants?.()
        // applyVariants deliberately skips preview overrides. Restore these
        // separately after revertVariants on a protected screen or page hide.
        if (client.isPreviewMode && client.previewFlags) {
          void client.previewVariants?.({ keyToVariant: client.previewFlags })
        }
      } else {
        clearTimeout(timer)
        waitForStart()
      }
      return
    }
    if (!owner) {
      const config = env.experimentConfig
      if (env.experimentIntegration || !/^[a-f0-9]{32}$/.test(projectKey) ||
          tag?.parentNode !== env.document.head || tag.type || tag.src !== src ||
          config?.instanceName !== service || !config.consentOptions?.consentRequired ||
          config.consentOptions.consentStatus !== 'denied') return stop()
      owner = true
      Object.assign(config, {
        redirectConfig: { encodeRedirectInCookie: false, encodeRedirectInUrl: false },
        httpClient: { request },
        userProvider: { getUser: () => ({
          cookie: undefined, referring_url: undefined, landing_url: undefined, url_param: undefined,
        }) },
      })
      env.experimentIntegration = { type: 'integration', getUser: identity, track }
    }
    if (env.webExperiment) grant()
    else retry()
  }

  signal.addEventListener('abort', stop, { once: true })
  env.addEventListener('pagehide', pageHide)
  env.addEventListener('offline', stop, { once: true })
  if (signal.aborted) stop()
  else resume()
  return { forward, stop, pause, resume }
}
