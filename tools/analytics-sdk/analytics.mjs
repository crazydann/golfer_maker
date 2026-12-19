// The official Amplitude Browser SDK (lite client) and its official autocapture
// plugins, unmodified. The lite client skips remote configuration and the
// diagnostics store, so nothing is written to cookies, localStorage or IndexedDB.
// Consent, identity, field allowlists and delivery stay in
// vendor/amplitude/client.js, shared by both apps and covered by their tests.
import { createInstance } from '@amplitude/analytics-browser/lite'
import { MemoryStorage, OfflineDisabled } from '@amplitude/analytics-core'
import { autocapturePlugin, frustrationPlugin, performancePlugin } from '@amplitude/plugin-autocapture-browser'
import { plugin as networkCapturePlugin } from '@amplitude/plugin-network-capture-browser'
import { webVitalsPlugin } from '@amplitude/plugin-web-vitals-browser'
export {
  createInstance, MemoryStorage, OfflineDisabled,
  autocapturePlugin, frustrationPlugin, performancePlugin, networkCapturePlugin, webVitalsPlugin,
}
export const version = '2.55.1'
