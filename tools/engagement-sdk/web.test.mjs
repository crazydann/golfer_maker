import test from 'node:test'
import assert from 'node:assert/strict'
import { startWeb } from './web.mjs'

const projectKey = 'ab'.repeat(16)
const deviceId = 'c9b8d1a8-febc-4ae9-94c0-35464e31915e'
const userId = '9'.repeat(64)
const url = 'https://flag.lab.amplitude.com/sdk/v2/flags?delivery_method=web'
const headers = { Authorization: 'Api-Key ' + projectKey, 'X-Amp-Exp-User': 'private', Cookie: 'private' }
const target = { event_type: 'screen_viewed', event_properties: { screen_id: 'home' } }
const impression = {
  eventType: '$impression',
  eventProperties: { flag_key: 'cta', experiment_key: 'test-a', variant: 'B', metadata: { url: 'private' } },
}

function page(visible = true, uid = userId) {
  const env = new EventTarget(), controller = new AbortController()
  const scripts = [], consent = [], emits = [], triggers = []
  const state = { visible, rendering: false, applies: 0 }
  env.location = { href: 'https://example.test/golfer_maker/', replace(url) { state.redirect = url } }
  env.experimentConfig = { instanceName: 'golfer-maker', consentOptions: { consentRequired: true, consentStatus: 'denied' } }
  env.document = {
    head: {},
    getElementById(id) {
      return { id, src: 'https://cdn.amplitude.com/script/' + projectKey + '.experiment.js', type: '',
        parentNode: this.head, replaceWith: next => scripts.push(next) }
    },
    createElement(tag) { assert.equal(tag, 'script'); return { remove() { this.removed = true } } },
  }
  const options = {
    window: env, allowed: () => state.visible, signal: controller.signal,
    projectKey, deviceId, userId: uid, service: 'golfer-maker', emit: event => emits.push(event),
  }
  const web = startWeb(options)
  function load() {
    const client = {
      setConsentStatus(value) {
        consent.push(value)
        if (value === 'granted') env.webExperiment = client
      },
      getVariants() {
        return {
          hello: { payload: [{ action: 'mutate' }] },
          baseline: { payload: [] },
          internal: { payload: [{ action: 'redirect', data: { url: env.location.href + 'index.html' } }] },
          outbound: { payload: [{ action: 'redirect', data: { url: 'https://example.test/baro-align/' } }] },
          custom: { payload: [{ action: 'mutate' }, { action: 'inject' }] },
        }
      },
      setRedirectHandler(callback) { this.redirect = callback },
      trackEvent(name, props) { triggers.push({ event_type: name, event_properties: props }) },
      applyVariants() { state.rendering = true; state.applies++ },
      revertVariants() { state.rendering = false },
    }
    env.webExperiment = { setConsentStatus: client.setConsentStatus }
    scripts[0].onload()
    return client
  }
  return { options, env, controller, scripts, consent, emits, triggers, web, load, state }
}

test('a failed initial script is retried only with permission and cannot grant after abort', () => {
  const { state, scripts, web, env, controller, consent } = page(false)
  web.resume()
  assert.equal(scripts.length, 0)
  state.visible = true
  web.resume()
  web.resume()
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, 'https://cdn.amplitude.com/script/' + projectKey + '.experiment.js')
  assert.equal(scripts[0].referrerPolicy, 'no-referrer')
  assert.deepEqual(env.experimentConfig.consentOptions, { consentRequired: true, consentStatus: 'denied' })
  const delayed = scripts[0].onload
  controller.abort()
  env.webExperiment = { setConsentStatus(value) { consent.push(value) } }
  delayed()
  assert.equal(scripts[0].onload, null)
  assert.deepEqual(consent, [])
  assert.deepEqual(env.experimentIntegration.getUser(), {})
})

test('native impressions once per variation, no raw URL or other SDK metadata, no loop', () => {
  const { web, load, env, emits, triggers, consent } = page()
  web.forward(target)
  const client = load()
  assert.equal(typeof client.redirect, 'function')
  client.redirect(env.location.href + 'index.html')
  assert.throws(() => client.redirect('https://example.test/baro-align/'))
  assert.throws(() => client.redirect('https://other.test/'))
  assert.deepEqual(Object.keys(client.getVariants()), ['hello', 'baseline', 'internal'])
  assert.deepEqual(consent, ['granted'])
  assert.deepEqual(env.experimentIntegration.getUser(), { user_id: userId, device_id: deviceId })
  const { track } = env.experimentIntegration
  assert.equal(track(impression), true)
  track(impression)
  track({ ...impression, eventType: '$exposure' })
  track({ ...impression, eventType: 'page_viewed' })
  track({ eventType: '$impression', eventProperties: { flag_key: 'private@example.com', variant: 'A' } })
  track({ eventType: '$exposure', eventProperties: { flag_key: 'cta', experiment_key: 'test-a', variant: 'A' } })
  assert.deepEqual(emits, [
    { event_type: '$impression', event_properties: { flag_key: 'cta', experiment_key: 'test-a', variant: 'B' } },
    { event_type: '$exposure', event_properties: { flag_key: 'cta', experiment_key: 'test-a', variant: 'A' } },
  ])
  for (const event of emits) web.forward(event)
  assert.deepEqual(triggers, [target])
  web.stop()
})

test('pause reverts and prevents automatic changes, resume uses the same instance', async () => {
  const { env, web, load, consent, triggers, emits, state, scripts } = page(true, null)
  web.forward(target)
  web.pause()
  const client = load()
  assert.deepEqual(consent, [])
  web.resume()
  assert.deepEqual(env.experimentIntegration.getUser(), { device_id: deviceId })
  await client.applyVariants()
  assert.equal(state.rendering, true)
  state.visible = false
  web.pause()
  await client.applyVariants()
  web.forward(target)
  assert.equal(state.rendering, false)
  assert.deepEqual(env.experimentIntegration.getUser(), {})
  assert.equal(env.experimentIntegration.track(impression), true)
  assert.deepEqual(emits, [])
  state.visible = true
  web.resume()
  web.resume()
  assert.equal(state.applies, 2)
  assert.equal(scripts.length, 1)
  assert.deepEqual(consent, ['granted'])
  assert.deepEqual(triggers, [])
  web.stop()
})

test('back-forward cache suspends the assignment until the controller validates the original session', () => {
  const { env, scripts, web, load, state, consent, controller } = page()
  load()
  env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
  assert.deepEqual(env.experimentIntegration.getUser(), {})
  assert.equal(state.rendering, false)
  state.visible = false
  web.resume()
  assert.deepEqual(env.experimentIntegration.getUser(), {})
  state.visible = true
  web.resume()
  assert.deepEqual(env.experimentIntegration.getUser(), { user_id: userId, device_id: deviceId })
  assert.equal(scripts.length, 1)
  assert.deepEqual(consent, ['granted'])
  env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
  controller.abort()
  web.resume()
  assert.deepEqual(consent, ['granted', 'denied'])
  assert.deepEqual(env.experimentIntegration.getUser(), {})
})

for (const end of ['offline', 'pagehide', 'abort']) {
  test(end + ' denies once and prevents another account using the current singleton', async () => {
    const { options, env, controller, load, web, state, consent, emits, scripts } = page()
    const client = load()
    const previous = env.experimentIntegration.track
    await client.applyVariants()
    if (end === 'abort') controller.abort()
    else env.dispatchEvent(new Event(end))
    web.stop()
    web.resume()
    startWeb({ ...options, signal: new AbortController().signal, userId: 'f'.repeat(64) })
    await client.applyVariants()
    assert.equal(state.rendering, false)
    assert.equal(previous(impression), true)
    assert.deepEqual(consent, ['granted', 'denied'])
    assert.deepEqual(emits, [])
    assert.equal(scripts.length, 1)
    assert.deepEqual(env.experimentIntegration.getUser(), {})
  })
}

test('only Web flags GET with current identity is allowed, inflight responses expire on pause', async () => {
  const { env, web, load } = page()
  load()
  const { request } = env.experimentConfig.httpClient
  const calls = []
  env.fetch = async (path, options) => {
    calls.push({ path, options })
    return new Response('[]')
  }
  await assert.rejects(request(url + '&private', 'GET', headers))
  await assert.rejects(request(url, 'POST', headers, '{}'))
  await assert.rejects(request(url, 'GET', { Authorization: 'Api-Key ' + 'c'.repeat(32) }))
  assert.equal(calls.length, 0)
  assert.deepEqual(await request(url, 'GET', headers), { status: 200, body: '[]' })
  const { options } = calls[0]
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.ok(!JSON.stringify(calls).includes('private'))
  const user = Buffer.from(options.headers['X-Amp-Exp-User'], 'base64url').toString()
  assert.deepEqual(JSON.parse(user), { user_id: userId, device_id: deviceId })
  const inflight = request(url, 'GET', headers)
  web.pause()
  assert.equal(calls.at(-1).options.signal.aborted, true)
  await assert.rejects(inflight)
  await assert.rejects(request(url, 'GET', headers))
  web.stop()
})

test('the static denied singleton starts once and never inserts a second script', () => {
  const { env, web, state, scripts, consent } = page(false)
  const running = { isRunning: true, trackEvent() {}, setConsentStatus(status) { consent.push(status) } }
  env.webExperiment = {
    isStub: true,
    setConsentStatus(status) {
      consent.push(status)
      assert.equal(typeof env.experimentIntegration.track, 'function')
      env.webExperiment = running
    },
  }
  assert.deepEqual(consent, [])
  state.visible = true
  web.resume()
  web.pause()
  web.resume()
  assert.equal(scripts.length, 0)
  assert.deepEqual(consent, ['granted'])
  web.stop()
  assert.deepEqual(consent, ['granted', 'denied'])
})

test('a delayed preview grant observes pause and withdrawal before applying', async () => {
  const { env, web, state, scripts } = page(false)
  env.webExperiment = { isStub: true, setConsentStatus() {} }
  state.visible = true
  web.resume()
  web.pause()
  env.webExperiment = { isRunning: true, previewVariants() { state.applies++ }, revertVariants() {} }
  await env.webExperiment.previewVariants()
  assert.equal(state.applies, 0)
  web.resume()
  await env.webExperiment.previewVariants()
  assert.equal(state.applies, 1)
  env.webExperiment.isPreviewMode = true
  env.webExperiment.previewFlags = { label: 'A' }
  web.pause()
  web.resume()
  web.resume()
  assert.equal(state.applies, 2)
  web.stop()
  await env.webExperiment.previewVariants()
  assert.equal(state.applies, 2)
  assert.equal(scripts.length, 0)
})
