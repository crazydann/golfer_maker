// Read-only release check. Never execute external JavaScript here, send test events
// or include identifiers, project keys or remote content in Actions annotations.
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
const { service } = JSON.parse(readFileSync('analytics/events.json'))
const file = service === 'golfer-maker' ? 'assets/portfolio.js' : 'vendor/account/config.js'
const key = readFileSync(file, 'utf8').match(/projectKey: '([a-f0-9]{32})', region: 'US'/)?.[1]
if (!key) throw Error('Missing US project key')
const destination = process.env.AMPLITUDE_SDK_DIR
async function check(filename, label, path, inspect) {
  let ready = false, detail = 'unavailable'
  try {
    const response = await fetch('https://cdn.amplitude.com/' + path, {
      redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    detail = 'HTTP ' + response.status
    if (response.ok) {
      const script = await response.text()
      const markers = inspect(script)
      detail += ' ' + Object.entries(markers).map(([name, value]) => name + '=' + value).join(' ')
      ready = Object.values(markers).every(Boolean)
      // CI serves these bytes to an isolated browser, with every network request
      // intercepted. Never point the mobile test at production ingestion.
      if (ready && destination) writeFileSync(join(destination, filename), script, { flag: 'wx' })
    }
  } catch { /* Public CDN issues must never affect normal app startup. */ }
  console.log('::' + (ready ? 'notice' : 'warning') + ' title=Engagement SDK::' +
    service + ' ' + label + ' ' + detail)
}
await Promise.all([
  check('project.js', 'Project tag', 'script/' + key + '.js', source => ({
    project: source.includes(key), tag: source.includes('WebExperiment'),
  })),
  check('web.js', 'Web Experiment', 'script/' + key + '.experiment.js', source => ({
    tag: source.includes('WebExperiment'), project: source.includes(key),
    consent: source.includes('setConsentStatus'), integration: source.includes('experimentIntegration'),
  })),
  check('gs.js', 'Guides & Surveys', 'engagement-browser/prod/index.min.js.gz', source => ({
    engagement: source.includes('engagement'), boot: source.includes('boot'),
    transport: source.includes('handleHttpRequest'),
  })),
])
