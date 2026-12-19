import test from 'node:test'
import assert from 'node:assert/strict'
import { guideEvent, guideRequest } from './guides.mjs'

const canary = 'DoNotShip-94983'
const leak = 'https://example.invalid/?invite=' + canary
const prefix = '[Guides-Surveys] '
const projectKey = 'a'.repeat(32)
const deviceId = crypto.randomUUID()
const userId = '1'.repeat(64)
const sessionId = 1750000000000
const auth = 'Api-Key ' + projectKey
const config = { projectKey, sessionId, deviceId, userId, allowed: () => true }
const identity = { device_id: deviceId, user_id: userId }
const encoded = user => btoa(JSON.stringify(user))
const api = 'https://gs.amplitude.com/sdk/v1/'
const get = path => ({
  url: api + path, method: 'GET',
  headers: { Authorization: auth, 'X-Amp-User': encoded({ ...identity, user_properties: { email: canary } }), extra: canary },
})
const post = (path, data) => ({ ...get(path), method: 'POST', body: JSON.stringify(data) })
const lifecycleId = crypto.randomUUID(), blockId = crypto.randomUUID()
const row = response => ({ lifecycleId, blockId, nudgeStepId: 8, response, title: canary })
const survey = response => post('responses', { responses: [row(response)], page: leak })

async function send(request, options = {}) {
  let sent
  const response = new Response('{}')
  const result = await guideRequest(request, { ...config, ...options }, (url, init) => {
    sent = { url, ...init }
    return response
  })
  assert.equal(result, response)
  assert.ok(!JSON.stringify(sent).includes(canary))
  return sent
}

test('native names retain approved IDs without page or user data', () => {
  const type = prefix + 'Guide Viewed'
  const ids = { [prefix + 'Key']: 'first-guide', [prefix + 'Variant ID']: 'treatment',
    [prefix + 'Step Index']: 0, [prefix + 'Is Last Step']: false, [prefix + 'Lifecycle UUID']: lifecycleId }
  const event = { event_type: type, user_id: canary, event_properties: {
    ...ids, [prefix + 'Page']: { hash: leak }, [prefix + 'Title']: canary, [prefix + 'Question UUID']: leak,
    [prefix + 'Source']: { selector: canary }, [prefix + 'Survey Response Number']: 2,
  } }
  assert.deepEqual(guideEvent(event), { event_type: type, event_properties: ids })
  for (const event_type of ['[Assistant] Chat Input', prefix + 'Guide Viewed ' + canary, 'Survey Submitted', undefined]) {
    assert.equal(guideEvent({ ...event, event_type }), undefined)
  }
  event.event_properties[prefix + 'Is From Test Mode'] = true
  assert.equal(guideEvent(event), undefined)
  assert.deepEqual(guideEvent({ event_type: prefix + 'Engagement Booted', event_properties: {
    [prefix + 'bootArguments']: canary, [prefix + 'initArguments']: leak,
  }}).event_properties, {})
})

test('survey analytics keeps fixed answers only, including zero, and drops all raw text', () => {
  const response = prefix + 'Survey Response'
  const props = (v, other = null) => guideEvent({ event_type: prefix + 'Survey Submitted', event_properties: {
    [response]: v, [response + ' String']: leak, [response + ' Other']: other, [prefix + 'Question Prompt']: canary,
  }}).event_properties
  assert.deepEqual(props(0), { [response]: 0, [response + ' Number']: 0 })
  assert.deepEqual(props(['예']), { [response]: ['예'], [response + ' Array']: ['예'] })
  for (const value of [11, -1, 3.2, '4', canary, [canary], ['yes', leak], { text: leak }]) {
    assert.deepEqual(props(value), {})
  }
  assert.deepEqual(props(5, canary), {})
})

test('US reads isolate the project and reconstruct anonymous and member headers', async () => {
  for (const path of ['config', 'config?locale=ko-KR', 'resource_center', 'decide', 'state']) {
    const sent = await send(get(path))
    const personal = path === 'decide' || path === 'state'
    assert.equal(sent.url, api + path)
    assert.equal(sent.headers['X-Amp-User'], personal ? encoded(identity) : undefined)
    assert.equal(sent.headers.Authorization, auth)
    assert.equal(sent.body, undefined)
    assert.equal(sent.referrerPolicy, 'no-referrer')
    assert.equal(sent.redirect, 'error')
    assert.equal(sent.credentials, 'omit')
    assert.equal(sent.cache, 'no-store')
  }
  const guest = get('decide')
  guest.headers['X-Amp-User'] = encoded({ device_id: deviceId })
  const sent = await send(guest, { userId: undefined })
  assert.deepEqual(JSON.parse(atob(sent.headers['X-Amp-User'])), { device_id: deviceId })
})

test('state stores only the current session’s guide progress', async () => {
  const state = { type: 'tour', activatedTs: [sessionId], lastSeenSessionId: sessionId, lastSeenDeviceId: deviceId,
    currentStep: 1, isCompleted: false, activelifeCycleUuid: lifecycleId, steps: { 8: { completedTs: -1 } } }
  const sent = await send(post('state', { nudgeInteractions: { 45: { ...state, title: canary, steps: {
    8: { completedTs: -1, text: canary },
  } } }, comment: canary }))
  assert.deepEqual(JSON.parse(sent.body), { nudgeInteractions: { 45: state } })
})

test('direct G&S responses strip raw labels independently of the event integration', async () => {
  for (const value of [0, 10, ['no']]) {
    const sent = await send(survey({ value, stringResponse: canary, otherText: null }))
    const expected = { value, stringResponse: Array.isArray(value) ? value : String(value), otherText: null }
    assert.deepEqual(JSON.parse(sent.body).responses, [{ lifecycleId, blockId, nudgeStepId: 8, response: expected }])
  }
})

test('unrelated domains, URLs, AI, text, uploads, stale identity and pre-consent requests never reach fetch', async () => {
  const denied = async (request, options = {}) => {
    let called = false
    const result = await guideRequest(request, { ...config, ...options }, () => { called = true })
    assert.equal(called, false)
    assert.equal(result.status, 403)
  }
  for (const path of ['config?invite=' + canary, '../state', 'chat', 'preview/config', 'responses', 'state#' + canary]) {
    await denied(get(path))
  }
  for (const url of [leak, 'https://gs.amplitude.com.invalid/sdk/v1/config', 'https://houston-chat.prod.us-west-2.amplitude.com']) {
    await denied({ ...get('config'), url })
  }
  for (const value of [canary, '5', -1, 11, [canary], ['yes', canary], { text: canary }]) await denied(survey({ value }))
  await denied(survey({ value: 5, otherText: canary }))
  await denied(post('state', { nudgeInteractions: { 45: { steps: {}, lastSeenSessionId: sessionId - 1 } } }))
  await denied({ ...post('responses', {}), body: new FormData() })
  await denied({ ...post('responses', {}), body: '{' })
  await denied(get('decide'), { userId: undefined })
  await denied(get('decide'), { deviceId: crypto.randomUUID() })
  await denied(get('state'), { projectKey: 'b'.repeat(32) })
  await denied(get('config'), { allowed: () => false })
  await denied(get('config'), { signal: AbortSignal.abort() })
})

test('consent withdrawal cancels requests and withholds late responses', async () => {
  const controller = new AbortController()
  const request = { ...get('state'), signal: new AbortController().signal }
  const result = await guideRequest(request, { ...config, signal: controller.signal }, (_, init) => {
    controller.abort()
    assert.equal(init.signal.aborted, true)
    return new Response('{}')
  })
  assert.equal(result.status, 403)
})

test('submission actions and actual /responses HTTP outcomes are independent', async () => {
  const outcomes = [], hooks = { ...config, surveyDelivery: (...args) => outcomes.push(args) }
  const submitted = guideEvent({ event_type: prefix + 'Survey Submitted', event_properties: {
    [prefix + 'Survey Response']: ['예'],
  } })
  assert.deepEqual(submitted.event_properties[prefix + 'Survey Response'], ['예'])
  assert.deepEqual(outcomes, [])

  const request = survey({ value: ['예'] })
  for (const status of [204, 503, 403]) {
    const original = new Response(null, { status })
    const result = await guideRequest(request, hooks, async () => original)
    assert.equal(result, original)
  }
  await assert.rejects(guideRequest(request, hooks, async () => { throw Error('offline') }), /offline/)
  assert.deepEqual(outcomes, [['succeeded'], ['failed'], ['failed'], ['failed']])

  // Invalid choices, test traffic, non-survey requests, and late replies after
  // withdrawal must not generate false positives or count as delivery failures.
  await guideRequest(survey({ value: canary }), hooks, assert.fail)
  await guideRequest(post('responses', { ...JSON.parse(request.body), isFromTestMode: true }), hooks, assert.fail)
  await guideRequest(get('state'), hooks, async () => new Response('{}'))
  const controller = new AbortController()
  const late = await guideRequest(request, { ...hooks, signal: controller.signal }, async () => {
    controller.abort()
    return new Response('{}')
  })
  assert.equal(late.status, 403)
  assert.equal(outcomes.length, 4)
  await send(request, { surveyDelivery() { throw Error('listener unavailable') } })
})
