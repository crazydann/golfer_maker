// A new SDK instance per opt-in prevents old timers, buffers and callbacks from
// being attached to a different user on a shared browser.
import { ScreenReplay } from './recorder.js'
import { cleanInteraction, pageFor } from './heatmaps.js'
import { cleanPacket, configResponse, heldPolicy, layouts, privacyConfig, sameAsHeld, textHidden } from './privacy.js'

const property = '[Amplitude] Session Replay ID'
const skippedHeader = 'X-Session-Replay-Event-Skipped'
const network = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' }
let current
// The project's masking settings as last read on this page. Until one is
// read, the recorder's local rules apply.
let projectPrivacy

// match: stop only the recording of that device and session, if current.
function stop(match) {
  const run = current
  if (!run || (match && (run.deviceId !== match.deviceId || run.sessionId !== match.sessionId))) return
  current = null
  run.controller.abort()
  run.pendingInteractions = run.pendingFrames = null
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
  // The notice recorder already has an SDK ID while the server may still
  // deny recording. Do not attach that provisional ID to HTTP events.
  return run.id && !run.held ? { [property]: run.id } : {}
}

// Called only after this recorder's replay_started has been emitted. Taps
// during adoption were sanitized on their original page. A rejected policy,
// page change to an unsafe route or replaced recorder discards the queue.
function releaseInteractions(id) {
  const run = current
  if (!run?.pendingInteractions || run.held || run.id !== id || !run.live()) return
  const pending = run.pendingInteractions
  run.pendingInteractions = null
  for (const { url, headers, clean } of pending) {
    void run.upload(url, headers, clean, false).catch(() => {})
  }
}

// The SDK saw a successful in-memory write, so it cannot retry the network
// leg of this batch. Match the live sender's two-attempt limit here.
async function uploadHeld(run, item) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 350))
    if (current !== run || !run.live()) return false
    let response
    try { response = await run.upload(item.url, item.headers, item.clean, item.keepalive && !attempt) } catch { continue }
    if (response.ok) return !response.headers.get(skippedHeader)
    if (response.status < 500 && response.status !== 429) return false
  }
  return false
}

// Participation continues a first-visit notice's session. Its recording,
// held in memory so far, goes on under the session's own conditions.
// { policy }: the project's policy differs, so the caller starts a new
// recording under the policy just read, or reads it again if there is none.
async function adopt(run, scope) {
  Object.assign(run.scope, scope)
  run.pendingInteractions = []
  const ready = await run.ready
  if (!ready || current !== run || !run.live()) {
    if (current === run) stop()
    return false
  }
  run.sdk.syncPage?.()
  let policy
  try { policy = await run.policy() } catch { /* Unreadable policy: record anew. */ }
  if (current !== run || !run.live()) {
    if (current === run) stop()
    return false
  }
  if (!sameAsHeld(policy)) {
    stop()
    return { policy }
  }
  // Keep new frame batches behind the first snapshot while it retries.
  // No mutation-only recording or success signal if that snapshot is lost.
  for (const item of run.held) {
    const accepted = await uploadHeld(run, item)
    if (current !== run || !run.live()) return false
    if (item.snapshot && !run.sent) {
      if (!accepted) {
        stop()
        return false
      }
      run.held = null
      run.sent = true
      try { run.scope.snapshotSent?.() } catch { /* Observability must not trigger a second upload. */ }
    }
  }
  if (current !== run || !run.live()) return false
  run.held = null
  // The SDK still buffers the notice's latest changes until a later change
  // or the page hides. Send them with the joining, as it does on blur.
  try { run.sdk.sendEvents?.(run.sessionId) } catch { /* The next change sends them. */ }
  return true
}

// hold: record in memory only. Nothing is uploaded until a session adopts
// this recording, and stopping it discards everything held.
async function start({ projectKey, deviceId, sessionId, allowed, screen, snapshotSent, snapshotFailed, hold = false }) {
  const prior = current
  let known
  if (!hold && prior?.held && prior.deviceId === deviceId && prior.sessionId === sessionId &&
      !prior.controller.signal.aborted) {
    const adopted = await adopt(prior, { allowed, screen, snapshotSent, snapshotFailed })
    if (typeof adopted === 'boolean') return adopted
    known = adopted.policy
  }
  stop()
  const controller = new AbortController()
  const { signal } = controller
  const sdk = new ScreenReplay()
  const keyPrefix = projectKey.slice(0, 10)
  const startKey = 'AMP_SR_START_' + keyPrefix + '_' + sessionId
  const configKey = 'AMP_remote_config_' + keyPrefix
  const scope = { allowed, screen, snapshotSent, snapshotFailed }
  function live() {
    try { return !signal.aborted && navigator.onLine && !window.opener && scope.allowed() === true }
    catch { return false }
  }
  if (!live()) return false
  const run = current = { controller, live, sdk, startKey, configKey, deviceId, sessionId, scope,
    held: hold ? [] : null, heldBytes: 0, pendingInteractions: hold ? null : [] }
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
    // Until participation adopts it, a held recording stays offline.
    if (run.held) return new Response(JSON.stringify(heldPolicy()), { headers: { 'Content-Type': 'application/json' } })
    return remotePolicy(url, headers, timeout)
  }
  async function remotePolicy(url, headers, timeout) {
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
      if (safe) projectPrivacy = safe.configs.sessionReplay.sr_privacy_config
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
  sdk.scope = { deviceId, sessionId, screen: () => scope.screen?.(), live, sendScroll: request => handleSendEvents(request, true) }

  window.addEventListener('pagehide', () => {
    // A notice left undecided keeps nothing: drop the recording and the SDK's
    // start and policy entries before the page goes.
    if (run.held) stop(run)
    else sdk.leavePage?.()
  }, { signal })

  function failSnapshot() {
    if (current !== run || run.sent) return
    const notify = live()
    stop()
    if (notify) scope.snapshotFailed?.()
  }

  async function handleSendEvents({ url, headers, body, keepalive }, scroll = false) {
    const interaction = url === interactions
    if (!live() || (!interaction && url !== recordings)) return new Response(null, { status: 403 })
    // The default document-wide scroll beacon must never mix multiple views.
    if (interaction && (!layout.heatmaps || !run.id || !sdk.recordCancelCallback ||
        sdk.getSendDecision(sessionId) !== 'send')) return new Response(null, { status: 204 })
    // A held notice recording has no heatmap: its taps belong to no screen.
    if (interaction && run.held && !run.pendingInteractions) return new Response(null, { status: 204 })
    const packet = {}
    const clean = interaction ? cleanInteraction(body, layout, scroll) : cleanPacket(body, layout, packet)
    if (!clean) return new Response(null, { status: 204 })
    const safeHeaders = new Headers(headers)
    safeHeaders.delete('X-Client-Url')
    if (!interaction && run.held) {
      // Before participation nothing leaves the page. Keep the cleaned packet
      // in memory, within a bound, and report it as accepted to the SDK.
      run.heldBytes += clean.length
      if (run.heldBytes > 4 * 1024 * 1024) {
        stop()
        return new Response(null, { status: 403 })
      }
      run.held.push({ url, headers: safeHeaders, clean, snapshot: !!packet.snapshot })
      return new Response(null, { status: 200 })
    }
    if (layout.heatmaps && !scroll) {
      const pages = interaction ? new Set(JSON.parse(clean).events.map(e => e.pageUrl)) : new Set([pageFor(scope.screen?.())])
      const [page] = pages
      if (pages.size === 1 && page !== 'about:blank') safeHeaders.set('X-Client-Url', page)
    }
    if (interaction && run.pendingInteractions) {
      // Only consented public views can reach here. Use a bounded in-memory
      // queue while the same policy and recording are being confirmed.
      if (run.pendingInteractions.length < 64) run.pendingInteractions.push({ url, headers: safeHeaders, clean })
      return new Response(null, { status: 204 })
    }
    // Restoring the public stylesheet can take a previously small snapshot
    // over the browser's keepalive limit. Check the final payload size.
    if (keepalive && new Blob([clean]).size > 60 * 1024) keepalive = false
    if (interaction || run.sent) return upload(url, safeHeaders, clean, keepalive)
    // A background flush can overtake the first full snapshot or its retry.
    // Keep only sanitized changes from this recorder until there is a base.
    if (!packet.snapshot) {
      const pending = run.pendingFrames ??= []
      run.heldBytes += clean.length
      if (pending.length >= 64 || run.heldBytes > 4 * 1024 * 1024) {
        failSnapshot()
        return new Response(null, { status: 403 })
      }
      pending.push({ url, headers: safeHeaders, clean, keepalive })
      return new Response(null, { status: 204 })
    }
    // The SDK's 10s timeout stops awaiting a custom transport without
    // cancelling its fetch. Abort the actual request before that deadline.
    const attempt = new AbortController()
    const cancel = () => attempt.abort()
    const deadline = setTimeout(cancel, 9000)
    signal.addEventListener('abort', cancel)
    let response
    try { response = await upload(url, safeHeaders, clean, keepalive, attempt.signal) }
    catch (error) {
      // A full keepalive budget triggers the SDK's normal fetch fallback.
      if (keepalive && error?.name === 'TypeError') throw error
      response = new Response(null, { status: 503 })
    }
    finally {
      clearTimeout(deadline)
      signal.removeEventListener('abort', cancel)
    }
    if (current !== run || !live() || run.sent) return response
    if (response.ok && !response.headers.get(skippedHeader)) {
      run.sent = true
      try { scope.snapshotSent?.() } catch { /* Observability must not trigger a second upload. */ }
      for (const batch of run.pendingFrames || []) void uploadHeld(run, batch)
      run.pendingFrames = null
    } else {
      // Let SDK 1.55.6 split multi-event WAF failures and own transient
      // retries. Its memory store has no later recovery once both fail.
      const status = response.status
      if (status === 413 && JSON.parse(body).events.length > 1 &&
          /payload.*exceed/i.test(await response.clone().text().catch(() => ''))) {
        run.retrying = false
      } else if (!run.retrying && (status >= 500 || [408, 429, 499].includes(status))) {
        run.retrying = true
      } else failSnapshot()
    }
    return response
  }
  async function upload(url, headers, clean, keepalive, requestSignal = signal) {
    let payload = clean
    if (clean.length > 4096 && !keepalive && typeof CompressionStream === 'function') {
      const compressed = new Blob([clean]).stream().pipeThrough(new CompressionStream('gzip'))
      payload = await new Response(compressed).arrayBuffer()
      headers.set('Content-Encoding', 'gzip')
    }
    if (!live()) return new Response(null, { status: 403 })
    const response = await fetch(url, { ...network, signal: requestSignal, method: 'POST', headers, body: payload, keepalive })
    // The SDK can receive an HTTP 200 with a session stop directive. The
    // wrapper must honor it too, including for held and delayed uploads.
    const skip = response.headers.get(skippedHeader)
    if ((skip === '4004' || skip === '4005') && current === run && live()) {
      stop()
      scope.snapshotFailed?.(true)
    }
    return response
  }
  run.upload = upload
  run.policy = async () => {
    const response = await remotePolicy(expected, { Accept: '*/*' })
    return response.ok ? response.json() : null
  }

  run.ready = (async () => {
  try {
    if (hold) {
      layout ??= layouts()
      layout.heatmaps = true
      initial = new Response(JSON.stringify(heldPolicy()), { headers: { 'Content-Type': 'application/json' } })
    } else if (known?.configs?.sessionReplay) {
      // The policy the project returned a moment ago, when the notice's
      // recording could not continue. Already checked; not read twice.
      layout ??= layouts()
      layout.heatmaps = known.configs.sessionReplay.sr_interaction_config?.enabled === true
      initial = new Response(JSON.stringify(known), { headers: { 'Content-Type': 'application/json' } })
    }
    // Do not fall back to a cached, less restrictive configuration.
    for (let attempt = 0; attempt < 2 && live() && !initial; attempt++) {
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
  })()
  return run.ready
}

function syncPage() {
  try { current?.sdk.syncPage?.() } catch { /* Optional telemetry cannot interrupt routing. */ }
}

// Text a replay of this page would hide, under the project's last-read settings.
const hidden = el => textHidden(el, projectPrivacy)

window.ProductReplay = Object.freeze({ start, stop, properties, syncPage, hidden, releaseInteractions })
