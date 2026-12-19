// The official Amplitude Experiment JavaScript client (feature flags),
// unmodified. vendor/amplitude/client.js starts it only for a participating
// session and passes the existing assignment ID, never an email.
//
// - Caches stay in memory: variants, flag configurations and fetch options
//   never reach localStorage or sessionStorage.
// - The client never tracks. Its exposure queue would persist to browser
//   storage, so automatic exposure tracking is off and no integration is set.
//   client.js sends `$exposure` through the reviewed HTTP V2 path instead.
// - Remote evaluation asks the server not to record assignment events, so no
//   assignment ID becomes a separate user profile.
// - Requests carry no cookies, referrer or cache, and stop when the session
//   or consent ends.
import { ExperimentClient, LogLevel, MemoryStorage } from '@amplitude/experiment-js-client'

const hosts = new Set(['https://api.lab.amplitude.com', 'https://flag.lab.amplitude.com'])
const key = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value)

export function start(deploymentKey, { serverZone, live, fetch, user, flagKeys }) {
  if (serverZone !== 'US' || typeof live !== 'function' || typeof fetch !== 'function' ||
      !Array.isArray(flagKeys) || !flagKeys.length || !flagKeys.every(key)) throw Error('Flags unavailable')
  const requests = new Set()
  const httpClient = {
    async request(url, method, headers, data, timeout) {
      const target = new URL(url)
      if (!live() || method !== 'GET' || data != null || !hosts.has(target.origin)) throw Error('Flags unavailable')
      const controller = new AbortController()
      requests.add(controller)
      const cancel = setTimeout(() => controller.abort(), Math.min(timeout || 5000, 10000))
      try {
        const response = await fetch(target.href, {
          method, headers, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          cache: 'no-store', signal: controller.signal,
        })
        const body = await response.text()
        if (!live() || controller.signal.aborted) throw Error('Flags cancelled')
        return { status: response.status, body }
      } finally {
        clearTimeout(cancel)
        requests.delete(controller)
      }
    },
  }
  const client = new ExperimentClient(deploymentKey, {
    serverZone: 'us', httpClient, fetchOnStart: false, pollOnStart: false, retryFetchOnFailure: false,
    automaticExposureTracking: false, fetchTimeoutMillis: 5000, logLevel: LogLevel.Disable,
  })
  // Swap every persistent cache to memory before the first fetch can store.
  for (const cache of [client.variants, client.flags, client.fetchVariantsOptions]) {
    if (!cache || typeof cache.storage?.put !== 'function') throw Error('Unexpected Experiment client storage')
    cache.storage = new MemoryStorage()
  }
  client.variants.clear()
  client.flags.clear()
  client.fetchVariantsOptions.put(undefined)
  const identity = { device_id: user.device_id, ...(user.user_id && { user_id: user.user_id }) }
  const ready = (async () => {
    // Local evaluation configurations, then remote evaluation of reviewed keys.
    await client.start(identity)
    if (!live()) return
    await client.fetch(identity, { flagKeys, trackingOption: 'no-track' })
  })()
  return {
    ready,
    variant(flagKey) {
      if (!flagKeys.includes(flagKey) || !live()) return
      const v = client.variant(flagKey)
      const value = typeof v?.key === 'string' ? v.key : v?.value
      if (!key(value)) return
      return { value, experiment: key(v.expKey) ? v.expKey : undefined, fallback: v.metadata?.default === true }
    },
    stop() {
      for (const request of requests) request.abort()
      requests.clear()
      client.stop()
    },
  }
}
export const version = '1.25.1'
