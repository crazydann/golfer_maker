// A new SDK instance per opt-in prevents old timers, buffers and callbacks from
// being attached to a different user on a shared browser.
import { ScreenReplay } from './recorder.js'
import { cleanInteraction, pageFor } from './heatmaps.js'
import { cleanPacket, configResponse, layouts, privacyConfig } from './privacy.js'

const property = '[Amplitude] Session Replay ID'
const network = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' }
let current

function stop() {
  const run = current
  current = null
  if (!run) return
  run.controller.abort()
  try { run.sdk.shutdown() } catch { /* Pending init might not have a recorder yet. */ }
  try {
    localStorage.removeItem(run.startKey)
    localStorage.removeItem(run.configKey)
  } catch { /* Storage may be disabled. */ }
}

function properties() {
  const run = current
  if (!run) return {}
  if (!run.live()) { stop(); return {} }
  return run.id ? { [property]: run.id } : {}
}

async function start({ projectKey, deviceId, sessionId, allowed, screen, snapshotSent }) {
  stop()
  const controller = new AbortController()
  const { signal } = controller
  const sdk = new ScreenReplay()
  const keyPrefix = projectKey.slice(0, 10)
  const startKey = 'AMP_SR_START_' + keyPrefix + '_' + sessionId
  const configKey = 'AMP_remote_config_' + keyPrefix
  function live() {
    try { return !signal.aborted && navigator.onLine && !window.opener && allowed() === true }
    catch { return false }
  }
  if (!live()) return false
  const run = current = { controller, live, sdk, startKey, configKey }
  let layout

  const expected = 'https://sr-client-cfg.amplitude.com/config/' + encodeURIComponent(projectKey) + '?config_group=browser'

  // The SDK races its initial config request against a 1.5 s cache fallback.
  // Resolve a fresh policy for this run before starting that clock. Recording
  // still requires the SDK's own sampling, targeting and masking decisions.
  let initial
  async function handleFetchConfig({ url, headers, signal: timeout }) {
    if (!live() || url !== expected) return new Response(null, { status: 403 })
    if (initial) {
      const response = initial
      initial = null
      return response
    }
    const request = new AbortController()
    const abort = () => request.abort()
    const deadline = setTimeout(abort, 6000)
    signal.addEventListener('abort', abort)
    timeout?.addEventListener('abort', abort)
    try {
      // Walk the public CSS while the mandatory remote preference lookup
      // is in flight. A failed lookup still leaves recording disabled.
      const [response] = await Promise.all([
        fetch(url, { ...network, signal: request.signal, headers }),
        Promise.resolve().then(() => { layout ??= layouts() }),
      ])
      if (!response.ok) return response
      const safe = configResponse(await response.json())
      if (!safe || !live()) return new Response(null, { status: 403 })
      layout.heatmaps = safe.configs.sessionReplay.sr_interaction_config?.enabled === true
      return new Response(JSON.stringify(safe), { headers: { 'Content-Type': 'application/json' } })
    } finally {
      clearTimeout(deadline)
      signal.removeEventListener('abort', abort)
      timeout?.removeEventListener('abort', abort)
    }
  }

  const endpoint = type => 'https://api-sr.amplitude.com/sessions/v2/track?' +
    new URLSearchParams({ device_id: deviceId, session_id: sessionId, type })
  const interactions = endpoint('interaction')
  const recordings = endpoint('replay')
  sdk.scope = { deviceId, sessionId, screen, live, sendScroll: request => handleSendEvents(request, true) }

  window.addEventListener('pagehide', () => sdk.leavePage?.(), { signal })

  async function handleSendEvents({ url, headers, body, keepalive }, scroll = false) {
    const interaction = url === interactions
    if (!live() || (!interaction && url !== recordings)) return new Response(null, { status: 403 })
    // The default document-wide scroll beacon must never mix multiple views.
    if (interaction && (!layout.heatmaps || !run.id || !sdk.recordCancelCallback ||
        sdk.getSendDecision(sessionId) !== 'send')) return new Response(null, { status: 204 })
    const packet = {}
    const clean = interaction ? cleanInteraction(body, layout, scroll) : cleanPacket(body, layout, packet)
    if (!clean) return new Response(null, { status: 204 })
    const safeHeaders = new Headers(headers)
    safeHeaders.delete('X-Client-Url')
    if (layout.heatmaps && !scroll) {
      const pages = interaction ? new Set(JSON.parse(clean).events.map(e => e.pageUrl)) : new Set([pageFor(screen())])
      const [page] = pages
      if (pages.size === 1 && page !== 'about:blank') safeHeaders.set('X-Client-Url', page)
    }
    // Restoring the public stylesheet can take a previously small snapshot
    // over the browser's keepalive limit. Check the final payload size.
    if (keepalive && new Blob([clean]).size > 60 * 1024) keepalive = false
    let payload = clean
    if (clean.length > 4096 && !keepalive && typeof CompressionStream === 'function') {
      const compressed = new Blob([clean]).stream().pipeThrough(new CompressionStream('gzip'))
      payload = await new Response(compressed).arrayBuffer()
      safeHeaders.set('Content-Encoding', 'gzip')
    }
    if (!live()) return new Response(null, { status: 403 })
    const response = await fetch(url, { ...network, signal, method: 'POST', headers: safeHeaders, body: payload, keepalive })
    // The receiver accepted a full snapshot, not just a scroll or a mutation.
    // A late response may never attach to a subsequent visitor or recorder.
    if (response.ok && packet.snapshot && !run.sent && run === current && live()) {
      run.sent = true
      try { snapshotSent?.() } catch { /* Observability must not trigger a second upload. */ }
    }
    return response
  }

  try {
    // Do not fall back to a cached, less restrictive configuration.
    for (let attempt = 0; attempt < 2 && live(); attempt++) {
      try {
        initial = await handleFetchConfig({ url: expected, headers: { Accept: '*/*' } })
        // A denied, invalid or rate-limited policy must not be retried here.
        if (initial.status < 500) break
        initial = null
      } catch (error) {
        if (error instanceof SyntaxError || attempt || !live()) throw error
      }
      if (!attempt && live()) await new Promise(resolve => setTimeout(resolve, 300))
    }
    if (!initial?.ok || !live()) throw Error('Replay policy unavailable')
    localStorage.removeItem(configKey)
    await sdk.init(projectKey, {
      deviceId, sessionId, serverZone: 'US', sampleRate: 1, storeType: 'memory',
      // The first send counts. Let the SDK retry a transient failure once
      // while this exact run remains authorized, without persisting a queue.
      logLevel: 0, flushMaxRetries: 2, privacyConfig, handleFetchConfig, handleSendEvents,
      flushIntervalConfig: { minIntervalMs: 1000, maxIntervalMs: 4000 },
      useWebWorker: false, enableTransportCompression: false, eagerFullSnapshotSend: true,
      shouldInlineStylesheet: false, inlineImages: false, captureAdoptedStyleSheets: false,
      captureDocumentTitle: false, crossOriginIframes: { enabled: false },
    }).promise
    // SDK init resolves before the bundled recorder and plugins finish their microtasks.
    await new Promise(resolve => setTimeout(resolve, 0))
    if (live() && sdk.recordCancelCallback) {
      const id = sdk.getSessionReplayProperties()[property]
      if (id === deviceId + '/' + sessionId) {
        run.id = id
        return true
      }
    }
  } catch { /* Playback is optional. Never fall back to unmasked delivery. */ }
  if (current === run) stop()
  else {
    try { sdk.shutdown() } catch { /* Already stopped during initialization. */ }
  }
  return false
}

function syncPage() {
  try { current?.sdk.syncPage?.() } catch { /* Optional telemetry cannot interrupt routing. */ }
}

window.ProductReplay = Object.freeze({ start, stop, properties, syncPage })
