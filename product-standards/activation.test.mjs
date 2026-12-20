import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const project = { projectKey: 'test-only-' + service, region: 'US' }

const member = 'demoSharedMember01'
const email = 'verified+member@example.test'

function fixture(verifiedEmail = uid => uid === member ? email : null) {
  const store = () => {
    const map = new Map()
    return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
  }
  const calls = []
  const env = {
    localStorage: store(), sessionStorage: store(),
    location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/' },
    navigator: { onLine: true },
    fetch: async (_, request) => { calls.push(...JSON.parse(request.body).events); return { ok: true } },
  }
  let uid
  const client = portfolio.create(project, () => uid, env, () => !uid, verifiedEmail)
  function login(next = member) {
    client.clearGuest()
    uid = next
    if (golf) env.localStorage.setItem('gm-session', uid)
  }
  return { env, calls, client, login }
}

test('no backfill, distinct guest and member identities, revocation and rotation', async () => {
  const { calls, client, login } = fixture()
  const send = () => client.record('client_error_observed')
  assert.equal(client.isGuest(), true)
  assert.equal(client.setReplay(true), false)
  assert.equal(await send(), false)
  assert.equal(client.setConsent(true), true)
  assert.equal(await send(), true)
  assert.equal('user_id' in calls[0], false)
  assert.equal(client.setReplay(true), true)
  const stale = send()
  login()
  assert.equal(await stale, false)
  assert.equal(await send(), false)
  assert.equal(client.replayEnabled(), false)
  assert.equal(client.setConsent(true), true)
  assert.equal(await send(), true)
  assert.equal(calls[1].user_id, email)
  assert.notEqual(calls[0].device_id, calls[1].device_id)
  assert.equal(client.setConsent(false), true)
  assert.equal(await send(), false)
  assert.equal(client.setConsent(true), true)
  assert.equal(await send(), true)
  assert.notEqual(calls[1].device_id, calls[2].device_id)
  assert.equal(calls.length, 3)
})

test('only the verified current member email may identify a session', async () => {
  let verified = email
  const { client, calls, login } = fixture(uid => uid === member ? verified : null)
  login()
  assert.ok(client.setConsent(true))
  const send = () => client.record('client_error_observed')
  assert.ok(await send())
  assert.equal(calls[0].user_id, email)
  const pending = send()
  verified = 'updated@example.test'
  assert.equal(await pending, false)
  assert.equal(calls.length, 1)
  assert.ok(await send())
  assert.equal(calls[1].user_id, verified)
  assert.notEqual(calls[0].device_id, calls[1].device_id)
  for (const invalid of [null, undefined, '', member, 123, {}, 'bad@@example.test', 'bad name@example.test']) {
    verified = invalid
    assert.equal(await send(), false)
  }
  assert.equal(calls.length, 2)
})

test('a guest never looks up an email and a missing provider cannot identify members', async () => {
  let reads = 0
  const guest = fixture(() => { reads++; return email })
  assert.ok(guest.client.setConsent(true))
  assert.ok(await guest.client.record('client_error_observed'))
  assert.equal(reads, 0)
  assert.ok(!('user_id' in guest.calls[0]))
  const { client, login, calls } = fixture(null)
  login()
  client.setConsent(true)
  assert.equal(await client.record('client_error_observed'), false)
  assert.deepEqual(calls, [])
})

test('switching Firebase accounts requires a separate grant and never reuses the old email', async () => {
  const second = 'otherMember', otherEmail = 'other-member@example.test'
  const { client, calls, login } = fixture(uid => uid === member ? email : uid === second ? otherEmail : null)
  const send = () => client.record('client_error_observed')
  login()
  assert.ok(client.setConsent(true))
  assert.ok(await send())
  const pending = send()
  login(second)
  assert.equal(await pending, false)
  assert.equal(await send(), false)
  assert.ok(client.setConsent(true))
  assert.ok(await send())
  assert.deepEqual(calls.map(e => e.user_id), [email, otherEmail])
  assert.notEqual(calls[0].device_id, calls[1].device_id)
})

test('30 min inactivity starts a new session without recounting a page load', async t => {
  const { client, calls } = fixture()
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  client.setConsent(true)
  client.activate()
  now += 1799999
  client.activate()
  await Promise.resolve()
  assert.deepEqual(calls.map(c => c.event_type), ['service_opened', 'session_started'])
  now += 1800000
  client.activate()
  await Promise.resolve()
  assert.deepEqual(calls.map(c => c.event_type), ['service_opened', 'session_started', 'session_started'])
  assert.equal(calls[2].session_id, now)
  // A guest keeps one device ID per app for the whole participation.
  assert.equal(calls[0].device_id, calls[2].device_id)
})

test('a member session after 30 idle minutes gets a new random device ID', async t => {
  const { client, calls, login } = fixture()
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  login()
  assert.ok(client.setConsent(true))
  client.activate()
  await Promise.resolve()
  now += 1800000
  client.activate()
  await Promise.resolve()
  const starts = calls.filter(c => c.event_type === 'session_started')
  assert.equal(starts.length, 2)
  assert.ok(starts.every(c => c.user_id === email))
  assert.notEqual(starts[0].device_id, starts[1].device_id)
})

test('a manual event after 30 idle minutes starts its session before the first action', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const { client, calls } = fixture()
  assert.ok(client.setConsent(true))
  client.activate()
  await Promise.resolve()

  // An iframe can report actions without a click in the parent document.
  const event = golf ? 'club_job_action' : 'client_error_observed'
  const send = control => client.record(event, golf ? { job_control: control } : undefined)
  now += 30 * 60 * 1000
  const resumed = now
  assert.ok(await send('drive_aim'))
  now++
  assert.ok(await send('drive_hit'))
  assert.deepEqual(calls.map(c => c.event_type),
    ['service_opened', 'session_started', 'session_started', event, event])
  assert.notEqual(calls[1].session_id, resumed)
  assert.deepEqual(calls.slice(2).map(c => c.session_id), [resumed, resumed, resumed])
})

test('engagement needs its own opt-in and cannot migrate from Replay or a guest session', () => {
  const { client, login } = fixture()
  assert.equal(client.setEngagement(true), false)
  assert.equal(client.setConsent(true, true), true)
  assert.equal(client.engagementEnabled(), false)
  assert.equal(client.setEngagement(true), true)
  assert.equal(client.replayEnabled(), true)
  assert.equal(client.setReplay(false), true)
  assert.equal(client.engagementEnabled(), true)
  assert.equal(client.setEngagement('true'), false)
  login()
  assert.equal(client.engagementEnabled(), false)
  assert.equal(client.setConsent(true), true)
  assert.equal(client.engagementEnabled(), false)
  assert.equal(client.setEngagement(true), true)
  assert.equal(client.setConsent(false), true)
  assert.equal(client.setConsent(true), true)
  assert.equal(client.engagementEnabled(), false)
  assert.equal(client.replayEnabled(), false)
})

test('forged SDK actions cannot use the public event method', async () => {
  const { client, calls } = fixture()
  client.setConsent(true)
  client.setEngagement(true)
  for (const name of ['$impression', '$exposure', '[Guides-Surveys] Survey Submitted']) {
    assert.equal(await client.record(name, {}, { event: { event_type: name } }), false)
  }
  assert.deepEqual(calls, [])
})

test('SMS route is consumed only in a consenting session and does not cross login', async () => {
  const { client, calls, env, login } = fixture()
  env.location.search = '?via=sms'
  const state = { fromApp: true }
  env.history = { state, replaceState(saved, title, path) {
    assert.equal(saved, state)
    assert.equal(path, env.location.pathname)
    env.location.search = ''
  } }
  client.activate()
  assert.equal(calls.length, 0)
  assert.equal(env.location.search, '?via=sms')
  client.setConsent(true)
  client.activate()
  client.activate()
  assert.equal(env.location.search, '')
  await Promise.resolve()
  assert.equal(calls.filter(e => e.event_type === 'service_opened').length, 1)
  assert.equal(await client.record('client_error_observed'), true)
  assert.ok(calls.every(e => e.event_properties.entry_type === 'sms_link' &&
    e.event_properties.visitor_type === 'guest' && !('user_id' in e)))
  login()
  client.setConsent(true)
  assert.equal(await client.record('service_opened'), true)
  assert.equal(calls.at(-1).event_properties.entry_type, 'unmarked')
  assert.equal(calls.at(-1).event_properties.visitor_type, 'member')
})

test('do not consume invitations, unrelated queries, duplicate parameters or private tokens', async () => {
  for (const [search, hash] of [['?via=sms', '#match=secret'], ['?via=sms&token=secret', ''],
    ['?via=sms&via=sms', ''], ['?via=secret', ''], ['?via=sms', '']]) {
    const { client, calls, env } = fixture()
    Object.assign(env.location, { search, hash })
    let tried = false
    env.history = { replaceState() { tried = true; throw Error('history unavailable') } }
    client.setConsent(true)
    assert.equal(await client.record('service_opened'), true)
    assert.equal(tried, !hash && search === '?via=sms')
    assert.equal(calls[0].event_properties.entry_type, 'unmarked')
    assert.doesNotMatch(JSON.stringify(calls), /secret|via=|#match/)
  }
})

test('HTTP V2 retries only transient failures with stable event order and deduplication keys', async () => {
  for (const scenario of ['offline-error', 'server', 'throttle', 'invalid', 'withdraw', 'switched', 'hidden']) {
    const { client, env, login } = fixture()
    const attempts = []
    const status = scenario === 'throttle' ? 429 : scenario === 'invalid' ? 400 : 503
    let timer
    env.setTimeout = (fn, delay) => { timer = { fn, delay } }
    env.clearTimeout = () => { timer = null }
    env.fetch = async (_, req) => {
      attempts.push(req.body)
      if (scenario === 'offline-error' && attempts.length === 1) throw Error('temporary network failure')
      return attempts.length === 1 ? { ok: false, status } : { ok: true, status: 200 }
    }
    assert.ok(client.setConsent(true))
    const delivering = client.record('client_error_observed')
    await new Promise(resolve => setImmediate(resolve))
    const retry = ['offline-error', 'server', 'throttle'].includes(scenario)
    if (scenario === 'invalid') assert.ok(!timer)
    else assert.equal(timer.delay, scenario === 'throttle' ? 30000 : 1000)
    if (scenario === 'withdraw') client.setConsent(false)
    if (scenario === 'switched') login()
    if (scenario === 'hidden') env.document = { hidden: true }
    timer?.fn()
    assert.equal(await delivering, retry, scenario)
    assert.equal(attempts.length, retry ? 2 : 1)
    assert.equal(attempts.at(-1), attempts[0])
    assert.equal(JSON.parse(attempts[0]).events[0].event_id, 1)
    assert.ok(!timer)
  }
})

for (const member of [false, true]) {
  test('one control impression per session, screen and action · ' + (member ? 'member' : 'guest'), async t => {
    const { client, login, env, calls } = fixture()
    let now = 1700000000000, other = false
    t.mock.method(Date, 'now', () => now)
    if (member) login()
    assert.ok(client.setConsent(true))
    client.activate()
    await Promise.resolve()
    env.document = {
      querySelector: selector => other && selector === (golf ? '#creator:not([hidden])' : '#play:not([hidden])') ? {} : null,
      getElementById: () => null,
    }
    const action_id = golf ? 'do:step' : 'data:start'
    const report = (extra = {}) => client.record('control_viewed', { action_id, control_state: 'enabled', ...extra })
    const viewed = () => calls.filter(e => e.event_type === 'control_viewed')
    assert.equal(await report({ action_id: 'unreviewed:contact' }), false)
    const batch = await Promise.all(Array.from({ length: 35 }, () => report()))
    assert.equal(batch.filter(Boolean).length, 1)
    assert.equal(await report({ surface: 'screen', control_state: 'disabled' }), false)
    assert.equal(await report({ action_id: golf ? 'do:home' : 'route:exercises' }), true)
    other = true
    assert.equal(await report(), true)
    other = false
    assert.equal(await report(), false)
    assert.deepEqual(viewed().map(e => e.event_properties.screen_id), ['home', 'home', golf ? 'creator' : 'workout'])
    assert.equal(viewed()[0].event_properties.control_state, 'enabled')
    for (let i = 0; i < 2; i++) assert.ok(await client.record('control_activated', action_id))
    assert.equal(calls.filter(e => e.event_type === 'control_activated').length, 2)
    assert.deepEqual(calls.map(e => e.event_id), calls.map((_, i) => i + 1))
    now += 1800000
    delete env.document
    client.activate()
    await Promise.resolve()
    env.document = { querySelector: () => null, getElementById: () => null }
    assert.equal(await report(), true)
    assert.equal(viewed().length, 4)
    assert.notEqual(viewed()[0].session_id, viewed()[3].session_id)
  })
}

test('simultaneous content impressions are bounded, ordered, scoped and never delivered after withdrawal', async () => {
  const { client, env } = fixture()
  const batches = []
  env.document = { querySelector: () => null, getElementById: () => null }
  env.fetch = async (_, req) => {
    batches.push(JSON.parse(req.body).events)
    return { ok: true }
  }
  assert.ok(client.setConsent(true))
  const report = () => client.record('content_viewed', { section_id: 'today' })
  const results = await Promise.all(Array.from({ length: 35 }, report))
  assert.ok(results.every(Boolean))
  assert.deepEqual(batches.map(group => group.length), [16, 16, 3])
  assert.deepEqual(batches.flat().map(e => e.event_id), Array.from({ length: 35 }, (_, i) => i + 1))
  assert.equal(new Set(batches.flat().map(e => e.insert_id)).size, 35)
  const pending = report()
  await Promise.resolve()
  client.setConsent(false)
  assert.equal(await pending, false)
  assert.equal(batches.length, 3)
})

test('foreground bursts leave the shared keepalive budget for departure beacons', async () => {
  for (const member of [false, true]) {
    const { client, login, env } = fixture()
    if (member) login()
    client.setConsent(true)
    const packets = []
    let release
    const gate = new Promise(resolve => { release = resolve })
    env.fetch = async (_, request) => {
      packets.push(request)
      await gate
      return { ok: true }
    }
    const sends = Array.from({ length: 240 }, () => client.record('content_viewed', { section_id: 'today' }))
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(packets.reduce((sum, req) => sum + Buffer.byteLength(req.body), 0) > 65536)
    assert.ok(packets.every(req => req.keepalive === false))
    sends.push(client.record('session_backgrounded', { replay_state: 'starting' }),
      client.record('page_exited', { replay_state: 'starting', page_state: 'unloaded' }))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(packets.filter(req => req.keepalive).map(req => JSON.parse(req.body).events[0].event_type),
      ['session_backgrounded', 'page_exited'])
    release()
    assert.ok((await Promise.all(sends)).every(Boolean))
  }
})

test('short visits retain open, start and taps without taking the Replay and exit budget', async () => {
  const { client, env } = fixture()
  env.document = { querySelector: () => null, getElementById: () => null }
  const packets = []
  let release
  const held = new Promise(resolve => { release = resolve })
  env.fetch = async (_, req) => { packets.push(req); await held; return { ok: true } }
  client.setConsent(true)
  const tap = () => client.record('control_activated', { action_id: golf ? 'do:step' : 'data:start' })
  const sends = [client.record('service_opened'), client.record('session_started'), ...Array.from({ length: 18 }, tap)]
  await new Promise(resolve => setImmediate(resolve))
  const kept = packets.filter(q => q.keepalive)
  assert.deepEqual(kept.slice(0, 3).map(q => JSON.parse(q.body).events[0].event_type),
    ['service_opened', 'session_started', 'control_activated'])
  assert.ok(kept.reduce((sum, q) => sum + Buffer.byteLength(q.body), 0) <= 2048)
  assert.ok(packets.some(q => !q.keepalive))
  release()
  assert.ok((await Promise.all(sends)).every(Boolean))
  assert.ok(await tap())
  assert.equal(packets.at(-1).keepalive, true)
})
