import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createHash } from 'node:crypto'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
test('the first head script declares this app’s Web Experiment project once and waits for participation', () => {
  const golf = JSON.parse(read('analytics/events.json')).service === 'golfer-maker'
  const key = read(golf ? 'assets/portfolio.js' : 'vendor/account/config.js')
    .match(/projectKey: '([a-f0-9]{32})', region: 'US'/)[1]
  const html = read('index.html')
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1]
  const scripts = [...head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  const [setup, tag] = scripts
  assert.ok(head.includes('Content-Security-Policy') && head.indexOf('Content-Security-Policy') < setup.index)
  const hash = 'sha256-' + createHash('sha256').update(setup[2]).digest('base64')
  const policy = head.match(/script-src ([^;]+)/)[1].split(' ')
  assert.ok(policy.includes("'" + hash + "'") && !policy.includes("'unsafe-inline'"))
  const service = golf ? 'golfer-maker' : 'baro-align'
  assert.equal(setup[1], '')
  assert.equal(setup[2], `window.experimentConfig={instanceName:"${service}",consentOptions:{consentRequired:true,consentStatus:"denied"}}`)
  assert.equal(tag[1], ` src="https://cdn.amplitude.com/script/${key}.experiment.js" id="amplitude-web-experiment" referrerpolicy="no-referrer"`)
  assert.equal(tag[2], '')
  assert.equal(html.match(/<script\b[^>]*src="https:\/\/cdn\.amplitude\.com\/script\//g)?.length, 1)
  assert.equal(html.match(/id="amplitude-web-experiment"/g)?.length, 1)
})
