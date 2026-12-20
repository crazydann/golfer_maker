// Loaded only by the product consent controller. Use standalone integrations
// so there is no second analytics instance, session, autocapture or event queue.
import { init } from '@amplitude/engagement-browser'
import { guideEvent, guideRequest } from './guides.mjs'
import { pendingTriggers } from './triggers.mjs'
import { startWeb } from './web.mjs'

let runtime, owner, configured = false
const mountId = 'app-guides'
function optional(call) {
  try { Promise.resolve(call()).catch(() => {}) } catch { /* An SDK failure cannot interrupt the app. */ }
}

function load(options) {
  if (runtime) return runtime
  // The loader ignores repeated init() calls. On a failed download keep the
  // configured transport and retry only the same permitted script, once.
  const id = 'engagement-sdk-bundle'
  runtime = new Promise((resolve, reject) => {
    let script
    if (!configured) {
      const mount = document.createElement('div')
      mount.id = mountId
      mount.className = 'amp-private'
      document.body.append(mount)
      init(options.projectKey, {
        serverZone: 'US', locale: 'ko-KR', instanceName: options.service,
        options: { splitting: false, persistResourceCenter: false, mountElementId: mountId, webMcp: false },
        transport: {
          handleHttpRequest(request) {
            return owner ? guideRequest(request, owner) : Promise.resolve(new Response(null, { status: 403 }))
          },
        },
      })
      script = document.getElementById(id)
      if (!script) return reject(Error('Guide script unavailable'))
      configured = true
    } else {
      script = document.createElement('script')
      script.id = id
      script.src = 'https://cdn.amplitude.com/engagement-browser/prod/index.min.js.gz'
      script.referrerPolicy = 'no-referrer'
      document.head.appendChild(script)
    }
    script.addEventListener('load', () => resolve(window.engagement), { once: true })
    script.addEventListener('error', () => {
      script.remove()
      runtime = null
      reject(Error('Guide script unavailable'))
    }, { once: true })
  })
  return runtime
}

function start(options) {
  const { signal, allowed, emit, userId, deviceId, sessionId, projectKey } = options
  let web, guides, booting = false, live = true, ready = false, retried = false, exhausted = false, timer
  const pending = pendingTriggers(options.screen)
  const current = () => owner === guideOptions && !signal.aborted && allowed()
  const active = () => current() && live && (options.guidesAllowed?.() ?? true)
  const guideOptions = { ...options, allowed: active }
  function track(event) {
    if (!active()) return
    const clean = guideEvent(event)
    if (clean) emit(clean)
  }
  function forwardGuide(event) {
    if (!active()) return
    if (ready) optional(() => guides.forwardEvent(event))
    else if (!exhausted) pending.add(event)
  }
  async function boot() {
    if (booting || ready || exhausted || !active()) return
    booting = true
    try {
      const sdk = await load(options)
      if (!active()) return
      guides = sdk
      await sdk.boot({
        user: { device_id: deviceId, user_id: userId, getSessionId: () => sessionId },
        integrations: [{ track }],
      })
      if (owner !== guideOptions || signal.aborted) return
      // A previous stop can leave the runtime disabled. Only re-enable after
      // binding this owner's integrations, never while old boot args exist.
      if (active()) optional(() => sdk.enable?.())
      ready = true
      if (active()) pending.flush(forwardGuide)
      else pending.clear()
      if (active()) options.onReady?.()
    } catch {
      if (!retried && active() && !ready) {
        retried = true
        timer = setTimeout(boot, 1000)
      } else {
        if (retried && active()) exhausted = true
        pending.clear()
      }
    } finally { booting = false }
  }
  function visible(show) {
    if (owner !== guideOptions) return
    // Experiments can follow public app screens independently of guides.
    optional(() => show ? web?.resume() : web?.pause())
    show = show && (options.guidesAllowed?.() ?? true)
    if (live === show) return
    live = show
    const mount = document.getElementById(mountId)
    if (mount) mount.hidden = !show
    if (show) {
      optional(() => guides?.enable?.())
      void boot()
    } else {
      clearTimeout(timer)
      pending.clear()
      optional(() => guides?.disable?.())
    }
  }
  function stop() {
    if (owner !== guideOptions) return
    owner = null
    clearTimeout(timer)
    pending.clear()
    optional(() => web?.stop())
    optional(() => guides?.disable?.())
    optional(() => guides?.rc?.clearState?.())
    optional(() => guides?.assistant?.clearSession?.())
    optional(() => guides?.shutdown())
    const root = document.getElementById(mountId)
    if (root) root.hidden = true
    const suffix = userId ? 'user_id:' + userId : 'device_id:' + deviceId
    optional(() => localStorage.removeItem('amplitude.engagement.eus.' + projectKey.slice(0, 6) + '.' + suffix))
  }
  if (!allowed() || signal.aborted || owner) throw Error('Unavailable session')
  owner = guideOptions
  live = options.guidesAllowed?.() ?? true
  signal.addEventListener('abort', stop, { once: true })
  const mount = document.getElementById(mountId)
  if (mount) mount.hidden = !live
  optional(() => { web = startWeb(options) })
  void boot()
  return {
    get ready() { return ready },
    visible,
    forward(event, sendToGuides = true) {
      if (!current()) return
      optional(() => web?.forward(event))
      if (sendToGuides) forwardGuide(event)
    },
  }
}

window.ProductEngagement = { start }
