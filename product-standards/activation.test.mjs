import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const project = { projectKey: 'test-only-' + service, region: 'US' }

function fixture() {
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
  const client = portfolio.create(project, () => uid, env, () => !uid)
  function login() {
    client.clearGuest()
    uid = 'demoSharedMember01'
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
  assert.match(calls[1].user_id, /^[a-f0-9]{64}$/)
  assert.notEqual(calls[0].device_id, calls[1].device_id)
  assert.equal(client.setConsent(false), true)
  assert.equal(await send(), false)
  assert.equal(client.setConsent(true), true)
  assert.equal(await send(), true)
  assert.notEqual(calls[1].device_id, calls[2].device_id)
  assert.equal(calls.length, 3)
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
  assert.notEqual(calls[0].device_id, calls[2].device_id)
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
