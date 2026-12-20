// Run the bundled CDN loader in a fresh document for each case. Nothing in
// this test can reach a network or depend on an installed copy of the SDK.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'

const source = readFileSync(new URL('../../vendor/amplitude/engage.js', import.meta.url), 'utf8')

const deviceId = '453d48e7-d8af-4d9e-8239-8f68d6a160f4'
const projectKey = 'a'.repeat(32)
function fixture(t, fetch = assert.fail) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const scripts = [], roots = [], webEvents = [], guideEvents = []
  const consent = new AbortController()
  const state = { screen: 'home', boots: 0, grants: 0, ready: 0, receipts: [] }
  const head = {
    appendChild(tag) { scripts.push(tag); tag.parentNode = head },
    removeChild(tag) { tag.remove() },
  }
  const declaration = {
    id: 'amplitude-web-experiment', src: 'https://cdn.amplitude.com/script/' + projectKey + '.experiment.js',
    type: '', parentNode: head, replaceWith(tag) { head.appendChild(tag) },
  }
  const document = {
    head, body: { append(node) { roots.push(node) } },
    getElementsByTagName(tag) { assert.equal(tag, 'head'); return [head] },
    getElementById(id) { return [...roots, ...scripts, declaration].find(tag => tag.id === id && !tag.removed) },
    createElement() {
      return Object.assign(new EventTarget(), { replaceWith(tag) { this.remove(); head.appendChild(tag) }, remove() { this.removed = true; this.parentNode = null } })
    },
  }
  const window = Object.assign(new EventTarget(), { document })
  window.experimentConfig = { instanceName: 'baro-align', consentOptions: { consentRequired: true, consentStatus: 'denied' } }
  runInNewContext(source, { window, document, setTimeout, clearTimeout, console, Response, Headers,
    AbortSignal, atob, btoa, fetch })
  const bridge = window.ProductEngagement.start({
    signal: consent.signal, guidesAllowed: () => ['home', 'exercises'].includes(state.screen), allowed: () => state.screen !== 'private', screen: () => state.screen,
    projectKey, service: 'baro-align', deviceId, sessionId: 1,
    surveyDelivery(...args) { state.receipts.push(args) },
    onReady() { state.ready++ },
  })
  const request = window.engagement._configuration.transport.handleHttpRequest
  const guides = () => document.getElementById('engagement-sdk-bundle')
  const web = () => scripts.find(tag => tag.id === declaration.id && !tag.removed)
  const fail = tag => { tag.onerror?.(); tag.dispatchEvent(new Event('error')) }
  function loadGuides(failBoot = false) {
    window.engagement = {
      async boot() {
        state.boots++
        if (failBoot && state.boots === 1) throw Error('Unavailable')
      },
      forwardEvent({ event_type, event_properties }) { guideEvents.push([event_type, event_properties.screen_id]) },
      shutdown() {},
    }
    guides().onload?.()
    guides().dispatchEvent(new Event('load'))
  }
  function loadWeb() {
    window.webExperiment = {
      setConsentStatus(status) { if (status === 'granted') state.grants++ },
      trackEvent(name, props) { webEvents.push([name, props.screen_id]) },
      revertVariants() {},
    }
    web().onload()
  }
  function forward(name, id = state.screen) {
    bridge.forward({ event_type: name, event_properties: { screen_id: id } })
  }
  return { state, roots, scripts, consent, request, webEvents, guideEvents, bridge, forward, guides, web, fail, loadGuides, loadWeb }
}

test('one Web download after offline launch and one guide retry keeps only current-screen triggers and a single private mount', async t => {
  const f = fixture(t)
  f.forward('screen_viewed')
  f.forward('control_activated')
  f.fail(f.guides())
  await setImmediate()
  f.state.screen = 'exercises'
  f.forward('screen_exited', 'home')
  f.forward('screen_viewed')
  t.mock.timers.tick(1000)
  assert.equal(f.scripts.length, 3)
  assert.equal(f.roots.length, 1)
  assert.equal(f.roots[0].className, 'amp-private')
  assert.equal(f.scripts[2].src, f.scripts.find(s => s.removed).src)
  f.loadGuides()
  f.loadWeb()
  await setImmediate()
  assert.deepEqual(f.guideEvents, [['screen_viewed', 'exercises']])
  assert.deepEqual(f.webEvents, f.guideEvents)
  assert.equal(f.state.grants, 1)
  assert.equal(f.state.boots, 1)
  assert.equal(f.state.ready, 1)
  f.consent.abort()
})

test('guide boot retry is bounded and does not reuse a departed visit, even on return to the same screen', async t => {
  const f = fixture(t)
  f.forward('screen_viewed')
  f.forward('control_activated')
  f.loadGuides(true)
  await setImmediate()
  f.state.screen = 'exercises'
  f.forward('screen_exited', 'home')
  f.forward('screen_viewed')
  f.state.screen = 'home'
  f.forward('screen_exited', 'exercises')
  f.forward('screen_viewed')
  t.mock.timers.tick(1000)
  f.loadWeb()
  await setImmediate()
  assert.equal(f.state.boots, 2)
  assert.equal(f.state.ready, 1)
  assert.deepEqual(f.guideEvents, [['screen_viewed', 'home']])
  assert.deepEqual(f.webEvents, f.guideEvents)
  f.consent.abort()
})

test('a DOM transition before the next animation frame invalidates queued SDK triggers', async t => {
  const f = fixture(t)
  f.forward('screen_viewed')
  f.state.screen = 'exercises'
  f.loadWeb()
  f.loadGuides()
  await setImmediate()
  assert.deepEqual(f.guideEvents, [])
  assert.deepEqual(f.webEvents, [])
  f.consent.abort()
})

for (const reason of ['private', 'withdrawal', 'limit']) {
  test('CDN retries stop on ' + reason, async t => {
    const f = fixture(t)
    f.fail(f.guides())
    f.fail(f.web())
    await setImmediate()
    if (reason === 'private') {
      f.state.screen = 'private'
      f.bridge.visible(false)
    } else if (reason === 'withdrawal') f.consent.abort()
    else {
      t.mock.timers.tick(1000)
      f.fail(f.guides())
      await setImmediate()
    }
    t.mock.timers.tick(5000)
    assert.equal(f.scripts.length, reason === 'limit' ? 3 : 2)
    assert.equal(f.state.boots, 0)
    assert.equal(f.state.grants, 0)
    f.consent.abort()
  })
}

test('the installed G&S transport reports only current, approved response attempts', async t => {
  const statuses = [204, 503]
  const f = fixture(t, async (url, options) => {
    assert.equal(url, 'https://gs.amplitude.com/sdk/v1/responses')
    assert.equal(JSON.parse(options.body).responses[0].response.value, 0)
    return new Response(null, { status: statuses.shift() })
  })
  f.loadGuides()
  await setImmediate()
  const answer = value => f.request({
    url: 'https://gs.amplitude.com/sdk/v1/responses', method: 'POST',
    headers: { Authorization: 'Api-Key ' + projectKey, 'X-Amp-User': btoa(JSON.stringify({ device_id: deviceId })) },
    body: JSON.stringify({ responses: [{ lifecycleId: crypto.randomUUID(), blockId: crypto.randomUUID(),
      nudgeStepId: 2, response: { value } }] }),
  })
  assert.equal((await answer(0)).status, 204)
  assert.equal((await answer(0)).status, 503)
  assert.equal((await answer('unapproved')).status, 403)
  f.consent.abort()
  assert.equal((await answer(0)).status, 403)
  assert.deepEqual(f.state.receipts, [['succeeded'], ['failed']])
  assert.deepEqual(statuses, [])
})

test('a workout is open to Web only, then a public return restores guides once', async t => {
  const f = fixture(t)
  f.loadGuides()
  f.loadWeb()
  await setImmediate()
  f.state.screen = 'workout'
  f.bridge.visible(true)
  f.forward('screen_viewed')
  f.state.screen = 'home'
  f.bridge.visible(true)
  f.bridge.forward({ event_type: 'screen_exited', event_properties: { screen_id: 'workout' } }, false)
  f.forward('screen_viewed')
  assert.deepEqual(f.webEvents, [['screen_viewed', 'workout'], ['screen_exited', 'workout'], ['screen_viewed', 'home']])
  assert.deepEqual(f.guideEvents, [['screen_viewed', 'home']])
  assert.equal(f.state.grants, 1)
  assert.equal(f.state.boots, 1)
  f.consent.abort()
})
