'use strict'
// Local SDK doubles only. Exercise the final HTTP boundary, downstream of
// the separate Web Experiment and Guides & Surveys adapters.
const test = require('node:test')
const assert = require('node:assert/strict')
const portfolio = require('./assets/portfolio.js')
const { service } = require('./analytics/events.json')
const { protocol } = require('./analytics/properties.json')
const { create } = require('./vendor/amplitude/client.js')
const golf = service === 'golfer-maker'
const prefix = '[Guides-Surveys] ', response = prefix + 'Survey Response'
const submit = prefix + 'Survey Submitted'
const sensitive = 'private@example.invalid'
const verifiedEmail = () => 'verified@example.test'
const path = golf ? '/golfer_maker/' : '/baro-align/'
const project = { region: 'US', projectKey: 'test-only' }

test('페이지와 서비스 워커, 분석 버전이 같은 출시판을 가리킨다', () => {
  const read = file => require('node:fs').readFileSync(require('node:path').join(__dirname, file), 'utf8')
  const worker = read('sw.js').match(/const version = (\d+)/)[1]
  const page = read('pwa.js').match(/version: (\d+), probe:/)[1]
  assert.equal(page, worker)
  assert.equal(protocol.app_version, portfolio.version)
  assert.deepEqual([portfolio.version, worker], ['71.1', '75'])
})

function setup() {
  const requests = [], forwarded = [], store = new Map([['gm-session', 'demoMember']])
  const boot = Promise.withResolvers()
  let bridge, frame
  const env = {
    location: { origin: 'https://crazydann.github.io', pathname: path },
    navigator: { onLine: true },
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key),
    },
    fetch: async (_, request) => { requests.push(JSON.parse(request.body).events[0]); return { ok: true } },
    ProductEngagement: { start(options) {
      bridge = options
      boot.resolve()
      return { ready: true, visible() {}, forward: e => forwarded.push(e) }
    } },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(callback) { frame = callback; return 1 },
    cancelAnimationFrame() { frame = null },
  }
  const member = () => 'demoMember'
  const client = portfolio.create(project, member, env, undefined, verifiedEmail)
  async function start() {
    env.document = { querySelector: () => null, getElementById: () => null }
    assert.equal(client.choice().save({ golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }, true), true)
    frame()
    assert.equal(await client.record('client_error_observed'), true)
    const timeout = setTimeout(() => boot.reject(Error('Guide did not start')), 3000)
    try { await boot.promise } finally { clearTimeout(timeout) }
    assert.ok(bridge)
    assert.match(bridge.userId, /^[a-f0-9]{64}$/)
    requests.length = forwarded.length = 0
    return (event_type, event_properties) => bridge.emit({ event_type, event_properties })
  }
  return { env, client, member, start, requests, forwarded, sdk: () => bridge }
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('the final request accepts only SDK signal names, types and closed answers from their own channels', async () => {
  const { start, requests, forwarded } = setup()
  const emit = await start()
  const accepted = [
    ['$impression', { flag_key: 'first-cta', variant: 'b' }],
    ['$exposure', { flag_key: 'first-cta', experiment_key: 'copy.1', variant: 'control' }],
    [prefix + 'Engagement Booted', {}],
    [prefix + 'Guide Viewed', { [prefix + 'Key']: 'test-card', [prefix + 'Step Index']: 0,
      [prefix + 'Variant ID']: 2, [prefix + 'Lifecycle UUID']: crypto.randomUUID(), [prefix + 'Is Last Step']: false }],
    [submit, { [response]: 0, [response + ' Number']: 0 }],
    [submit, { [response]: ['예'], [response + ' Array']: ['예'] }],
  ]
  for (const [name, fields] of accepted) {
    const values = structuredClone(fields)
    emit(name, values)
    if (Array.isArray(values[response])) values[response][0] = sensitive
    values.email = sensitive
  }
  const no = { [response]: ['no'], [response + ' Array']: ['no'] }
  for (const [name, props] of [
    ['control_activated', {}], ['workout_completed', {}], ['training_claimed', {}],
    ['unexpected', {}], [prefix + 'Guide Viewed', { service: 'other' }],
    [prefix + 'Guide Viewed', { [prefix + 'Key']: sensitive }],
    [prefix + 'Guide Viewed', { [prefix + 'Step ID']: '4' }],
    [prefix + 'Guide Viewed', { [prefix + 'Step Index']: 0.5 }],
    [prefix + 'Guide Viewed', { [prefix + 'Variant ID']: { toJSON: () => sensitive } }],
    [prefix + 'Guide Viewed', { [prefix + 'Is Last Step']: 'true' }],
    [prefix + 'Guide Viewed', { [prefix + 'Question UUID']: sensitive }],
    [prefix + 'Guide Viewed', JSON.parse('{"__proto__":{"email":"private"}}')],
    [prefix + 'Guide Viewed', { toJSON: () => sensitive }],
    [prefix + 'Guide Viewed', { [prefix + 'Page']: sensitive }],
    [prefix + 'Guide Viewed', no], [submit, null], [submit, { [response]: sensitive }],
    [submit, { [response]: 4, [response + ' Number']: 5 }],
    [submit, { [response]: 11, [response + ' Number']: 11 }],
    [submit, { [response]: ['yes'], [response + ' Array']: ['no'] }],
    [submit, { [response]: [sensitive], [response + ' Array']: [sensitive] }],
    [submit, { [response]: 3 }], [submit, { [response + ' Number']: 3 }],
    ['$exposure', { flag_key: sensitive, variant: 'a' }],
    ['$exposure', { flag_key: 'cta', variant: ['a'] }],
    ['$exposure', { flag_key: 'cta', variant: 'a', email: sensitive }],
    ['$exposure', { flag_key: 'cta', variant: 'a', [prefix + 'Key']: 'ok' }],
    ['$impression', { flag_key: 'cta', variant: 'a', identity_scope: 'member_linked' }],
  ]) emit(name, props)
  await settle()
  assert.deepEqual(requests.map(e => e.event_type), accepted.map(([n]) => n))
  requests.forEach((e, i) => {
    assert.equal(e.user_id, verifiedEmail())
    assert.equal(e.app_version, protocol.app_version)
    assert.deepEqual(e.event_properties, { service, schema_version: 1, display_mode: 'browser',
      entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app', screen_id: 'home', ...accepted[i][1] })
  })
  assert.equal(new Set(requests.map(e => e.insert_id)).size, accepted.length)
  assert.equal(forwarded.length, 0)
})

test('a retained callback or delayed promise cannot bypass revocation or reuse a guide token', async () => {
  const { client, start, requests, env } = setup()
  assert.equal(client.memberGuideSession(), null)
  const emit = await start()
  const token = client.memberGuideSession()
  assert.ok(token && token === client.memberGuideSession())
  assert.equal(JSON.stringify(token), '{}')
  env.navigator.onLine = false
  assert.equal(client.memberGuideSession(), null)
  emit(submit, {})
  env.navigator.onLine = true
  emit(submit, {})
  assert.equal(client.setConsent(false), true)
  emit(submit, {})
  await settle()
  assert.deepEqual(requests, [])
  assert.equal(client.memberGuideSession(), null)
  assert.equal(client.setConsent(true), true)
  assert.equal(client.setEngagement(true), true)
  assert.equal(client.memberGuideSession(), null)
})

test('expired guide eligibility cannot cross the session boundary', async t => {
  let time = 1760000000000
  t.mock.method(Date, 'now', () => time)
  const { client, start } = setup()
  await start()
  const token = client.memberGuideSession()
  assert.ok(token)
  time += 1800000
  assert.equal(client.memberGuideSession(), null)
  client.activate()
  assert.ok(client.memberGuideSession() && client.memberGuideSession() !== token)
})

test('reject malformed release and transport IDs without invoking the network', async () => {
  const { env, member, requests } = setup()
  const name = 'client_error_observed'
  for (const version of [sensitive, { toJSON: () => sensitive }, '1.2.3#token']) {
    const client = create({ service, path, version, events: new Set([name]) }, project, member, env, undefined, verifiedEmail)
    client.setConsent(true)
    assert.equal(await client.record(name), false)
  }
  env.crypto = { randomUUID: () => sensitive, subtle: crypto.subtle }
  const client = portfolio.create(project, member, env, undefined, verifiedEmail)
  assert.equal(await client.record(name), false)
  assert.deepEqual(requests, [])
})

test('without a retry timer HTTP failures are not queued for another session', async () => {
  const { client, start, env, forwarded } = setup()
  await start()
  const ids = []
  env.fetch = async (_, req) => {
    ids.push(JSON.parse(req.body).events[0].insert_id)
    if (ids.length === 1) throw Error('offline')
    return { ok: false }
  }
  assert.equal(await client.record('client_error_observed'), false)
  assert.equal(await client.record('client_error_observed'), false)
  env.navigator.onLine = false
  assert.equal(await client.record('client_error_observed'), false)
  env.navigator.onLine = true
  await settle()
  assert.equal(ids.length, 2)
  assert.notEqual(ids[0], ids[1])
  assert.deepEqual(forwarded.map(e => e.event_properties),
    Array.from({ length: 2 }, () => ({ service, schema_version: 1, display_mode: 'browser' })))
})

test('out-of-order responses keep distinct IDs and revocation cancels a pending delivery', async () => {
  const { client, start, env } = setup()
  await start()
  const sent = []
  env.fetch = (_, request) => new Promise(resolve => {
    sent.push({ signal: request.signal, id: JSON.parse(request.body).events[0].insert_id, resolve })
  })
  const first = client.record('client_error_observed')
  const second = client.record('client_error_observed')
  const pending = client.record('client_error_observed')
  await settle()
  assert.equal(sent.length, 3)
  assert.equal(new Set(sent.map(row => row.id)).size, 3)
  sent[1].resolve({ ok: true })
  assert.equal(await second, true)
  sent[0].resolve({ ok: false })
  assert.equal(await first, false)
  client.setConsent(false)
  assert.equal(sent[2].signal.aborted, true)
  sent[2].resolve({ ok: true })
  assert.equal(await pending, false)
  assert.equal(client.choice().delivered, null)
  assert.equal(sent.length, 3)
})

test('survey receipt is a closed SDK-only outcome and cannot feed another campaign', async () => {
  const { start, client, sdk, requests, forwarded } = setup()
  await start()
  const send = sdk().surveyDelivery
  assert.equal(sdk().screen(), 'home')
  assert.equal(await client.record('survey_response_delivery', { outcome: 'succeeded' }), false)
  for (const outcome of ['succeeded', 'failed', 'cancelled', sensitive, { value: 10 }]) send(outcome)
  await settle()
  assert.deepEqual(requests.map(e => [e.event_type, e.event_properties.screen_id, e.event_properties.outcome]),
    [['survey_response_delivery', 'home', 'succeeded'], ['survey_response_delivery', 'home', 'failed']])
  assert.deepEqual(forwarded, [])
  client.setConsent(false)
  send('succeeded')
  await settle()
  assert.equal(requests.length, 2)
})

test('native SDK retries one transient failure with the same envelope on the same active screen only', async () => {
  for (const way of ['live', 'withdraw', 'private', 'hidden']) {
    const { start, env, client } = setup()
    const emit = await start()
    const calls = []
    let again
    env.setTimeout = (fn, ms) => { if (ms === 1000) again = fn }
    env.clearTimeout = () => {}
    env.fetch = async (_, req) => { calls.push(req.body); return { ok: false, status: 503 } }
    emit('$impression', { flag_key: 'cta', variant: 'b' })
    await settle()
    assert.equal(typeof again, 'function')
    if (way === 'withdraw') client.setConsent(false)
    if (way === 'private') env.location.search = '?unapproved'
    if (way === 'hidden') env.document.hidden = true
    again()
    await settle()
    assert.equal(calls.length, way === 'live' ? 2 : 1)
    assert.equal(calls.at(-1), calls[0])
  }
})
