import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

// Third notice: rows that failed transiently wait in this browser for up to
// 7 days and leave again on a later page of the same participation only.
const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const project = { projectKey: 'test-only-' + service, region: 'US' }
const member = 'demoSharedMember01'
const email = 'verified+member@example.test'
const retryKey = service + '.analytics.retry.v1'

function browser() {
  const map = new Map()
  const local = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
  const bodies = []
  let status = 503
  // One page of the app on this browser's storage. Every page shares the network.
  function page(uid) {
    const env = {
      localStorage: local, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/' },
      navigator: { onLine: true },
      fetch: async (_, request) => {
        const events = JSON.parse(request.body).events
        bodies.push({ status, events })
        if (status === 0) throw TypeError('offline')
        return { ok: status < 300, status }
      },
    }
    if (golf && uid) local.setItem('gm-session', uid)
    const client = portfolio.create(project, () => uid, env, () => !uid, id => id === member ? email : null)
    return { client, send: name => client.record(name || 'client_error_observed') }
  }
  return {
    map, bodies, page,
    set status(value) { status = value },
    stored: () => JSON.parse(map.get(retryKey) || 'null'),
    delivered: () => bodies.filter(b => b.status === 200).flatMap(b => b.events),
  }
}

test('a guest row that failed transiently leaves again on the next page, once', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser()
  const first = b.page()
  assert.ok(first.client.setConsent(true))
  first.client.activate()
  assert.equal(await first.send(), false)
  const kept = b.stored()
  assert.ok(kept.rows.length >= 1)
  assert.ok(kept.rows.every(row => !('user_id' in row)))
  const failed = kept.rows.map(row => row.insert_id)
  b.status = 200
  now += 60000
  const next = b.page()
  next.client.activate()
  await new Promise(resolve => setImmediate(resolve))
  const delivered = b.delivered()
  for (const id of failed) assert.equal(delivered.filter(e => e.insert_id === id).length, 1, id)
  assert.equal(b.stored(), null)
  // Resending happens before nothing else on later pages.
  next.client.activate()
  await new Promise(resolve => setImmediate(resolve))
  for (const id of failed) assert.equal(b.delivered().filter(e => e.insert_id === id).length, 1, id)
})

test('a member row is kept without the email and carries it again only for the same participation', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser()
  const first = b.page(member)
  assert.ok(first.client.setConsent(true))
  first.client.activate()
  b.status = 0
  assert.equal(await first.send(), false)
  assert.ok(b.stored().rows.length >= 1)
  assert.ok(!b.map.get(retryKey).includes(email))
  b.status = 200
  now += 60000
  const next = b.page(member)
  next.client.activate()
  await new Promise(resolve => setImmediate(resolve))
  const resent = b.delivered().filter(e => e.event_type === 'client_error_observed')
  assert.equal(resent.length, 1)
  assert.equal(resent[0].user_id, email)
})

test('refusal, a new participation, a non-transient answer and age drop the waiting rows', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  // A client error is never kept.
  const b = browser()
  b.status = 400
  const first = b.page()
  assert.ok(first.client.setConsent(true))
  assert.equal(await first.send(), false)
  assert.equal(b.stored(), null)
  // Withdrawal forgets them.
  b.status = 503
  assert.equal(await first.send(), false)
  assert.ok(b.stored())
  assert.ok(first.client.setConsent(false))
  assert.equal(b.stored(), null)
  // Rows of an ended participation never reach the one that follows.
  assert.ok(first.client.setConsent(true))
  assert.equal(await first.send(), false)
  const before = b.stored().rows.map(row => row.insert_id)
  now += 1000
  assert.ok(first.client.setConsent(false))
  assert.ok(first.client.setConsent(true))
  b.status = 200
  const again = b.page()
  again.client.activate()
  await new Promise(resolve => setImmediate(resolve))
  for (const id of before) assert.equal(b.delivered().some(e => e.insert_id === id), false)
  // Rows older than 7 days are dropped on the next page.
  b.status = 503
  assert.equal(await again.send(), false)
  const old = b.stored().rows.map(row => row.insert_id)
  assert.ok(old.length)
  now += 7 * 86400000
  b.status = 200
  const late = b.page()
  late.client.activate()
  await new Promise(resolve => setImmediate(resolve))
  for (const id of old) assert.equal(b.delivered().some(e => e.insert_id === id), false)
})

// A page of the same browser whose connection drops while a delivery is in
// flight. Only the in-page retry wait runs, shortened; longer timers never fire.
function flaky(b, uid, drop) {
  const target = new EventTarget(), nav = { onLine: true }
  const env = {
    localStorage: { getItem: k => b.map.get(k) ?? null, setItem: (k, v) => b.map.set(k, v), removeItem: k => b.map.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/' },
    navigator: nav, Event,
    addEventListener: target.addEventListener.bind(target), dispatchEvent: target.dispatchEvent.bind(target),
    setTimeout: (fn, ms) => ms <= 30000 ? setTimeout(fn, 5) : 0, clearTimeout: id => clearTimeout(id),
    fetch: async (_, request) => {
      b.bodies.push({ status: 0, events: JSON.parse(request.body).events })
      await drop()
      throw TypeError('Failed to fetch')
    },
  }
  const offline = () => { nav.onLine = false; target.dispatchEvent(new Event('offline')) }
  if (golf && uid) b.map.set('gm-session', uid)
  const account = { uid }
  const client = portfolio.create(project, () => account.uid, env, () => !account.uid, id => id === member ? email : null)
  return { client, account, offline }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 30))

test('a row in flight when the connection drops is kept for the same participation', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  for (const [uid, when] of [[undefined, 'before'], [undefined, 'waiting'], [member, 'before'], [member, 'waiting']]) {
    const b = browser()
    let page
    // The browser reports offline as the request fails, or during the retry wait.
    page = flaky(b, uid, async () => {
      if (when === 'before') page.offline()
      else setTimeout(page.offline, 1)
    })
    assert.ok(page.client.setConsent(true))
    page.client.activate()
    await settle()
    const inFlight = b.bodies.flatMap(body => body.events.map(e => e.insert_id))
    assert.ok(inFlight.length >= 1, when)
    // Nothing is recorded while offline.
    assert.equal(await page.client.record('client_error_observed'), false)
    const kept = b.stored()
    assert.deepEqual(new Set(kept.rows.map(row => row.insert_id)), new Set(inFlight), when)
    assert.ok(!b.map.get(retryKey).includes(email))
    // The next page of the same participation sends each of them once.
    b.status = 200
    now += 60000
    const next = b.page(uid)
    next.client.activate()
    await settle()
    for (const id of inFlight) assert.equal(b.delivered().filter(e => e.insert_id === id).length, 1, when)
    if (uid) assert.ok(b.delivered().every(e => e.user_id === email))
    assert.equal(b.stored(), null)
  }
})

test('a row in flight when the participant withdraws or the account changes is not kept', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  for (const [uid, change] of [[undefined, 'withdraw'], [member, 'withdraw'], [member, 'switch']]) {
    const b = browser()
    let page, done = false
    page = flaky(b, uid, async () => {
      if (done) return
      done = true
      if (change === 'withdraw') assert.ok(page.client.setConsent(false))
      else {
        page.account.uid = 'demoOtherMember02'
        page.client.activate()
      }
    })
    assert.ok(page.client.setConsent(true))
    page.client.activate()
    await settle()
    assert.ok(b.bodies.length >= 1)
    assert.equal(b.stored(), null, change)
  }
})

test('experiment, guide and survey SDK signals never wait for a later page', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser()
  const first = b.page()
  assert.ok(first.client.setConsent(true))
  first.client.activate()
  assert.equal(await first.send(), false)
  const kept = b.stored()
  const app = kept.rows.map(row => row.insert_id)
  // Rows a sender of an older page might have kept are dropped on the way out.
  const signals = ['$exposure', '$impression', '[Guides-Surveys] Guide Viewed', '[Guides-Surveys] Survey Submitted']
    .map(event_type => ({ ...kept.rows[0], event_type, insert_id: crypto.randomUUID() }))
  b.map.set(retryKey, JSON.stringify({ ...kept, rows: [...kept.rows, ...signals] }))
  b.status = 200
  now += 60000
  const next = b.page()
  next.client.activate()
  await settle()
  for (const id of app) assert.equal(b.delivered().filter(e => e.insert_id === id).length, 1)
  for (const signal of signals) assert.equal(b.delivered().some(e => e.insert_id === signal.insert_id), false, signal.event_type)
})
