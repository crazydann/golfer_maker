// Read the same public settings the published replay SDK sees. No event,
// device/user identifier, test upload, dashboard token or raw remote response.
import { readFileSync } from 'node:fs'
const { service } = JSON.parse(readFileSync('analytics/events.json'))
const file = service === 'golfer-maker' ? 'assets/portfolio.js' : 'vendor/account/config.js'
const key = readFileSync(file, 'utf8').match(/projectKey: '([a-f0-9]{32})', region: 'US'/)?.[1]
if (!key) throw Error('Missing US ingestion key')
const endpoint = 'https://sr-client-cfg.amplitude.com/config/' + key + '?config_group=browser'
try {
  const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw Error('HTTP ' + response.status)
  const config = (await response.json())?.configs?.sessionReplay
  if (!config) throw Error('No sessionReplay section')
  const sampling = config.sr_sampling_config || {}
  const rate = Number(sampling.sample_rate ?? 1)
  const enabled = sampling.capture_enabled !== false
  const minimum = Number(sampling.min_session_duration_ms ?? 0)
  const targeted = Object.keys(config.sr_targeting_config || {}).length > 0
  // Never print selector values. They can contain application-specific identifiers.
  const privacy = config.sr_privacy_config || {}
  const mask = ['light', 'medium', 'conservative'].includes(privacy.defaultMaskLevel)
    ? privacy.defaultMaskLevel : 'local'
  const count = key => Array.isArray(privacy[key]) ? privacy[key].length : Number(!!privacy[key])
  const heatmaps = config.sr_interaction_config?.enabled === true
  const level = enabled && heatmaps && rate === 1 && !minimum && !targeted &&
    ['light', 'local'].includes(mask) ? 'notice' : 'warning'
  console.log('::' + level + ' title=Replay configuration::' +
    [service, 'US', 'enabled=' + enabled, 'heatmaps=' + heatmaps, 'sample=' + rate, 'minMs=' + minimum, 'targeted=' + targeted,
      'remoteMask=' + mask, 'maskSelectors=' + count('maskSelector'),
      'blockSelectors=' + count('blockSelector'), 'maskAttributes=' + count('maskAttributes')].join(' '))
} catch (error) {
  // Configuration service outages must not take the game or workout offline.
  const status = /^HTTP [0-9]{3}$/.test(error.message) ? error.message : 'settings unavailable'
  console.log('::warning title=Replay configuration::' + service + ' US ' + status)
}
