import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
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

function browser(beforeDigest) {
  const map = new Map()
  const local = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
  const bodies = [], checks = []
  const webCrypto = {
    randomUUID: () => crypto.randomUUID(),
    subtle: {
      digest(...args) {
        const pending = Promise.resolve(beforeDigest?.()).then(() => crypto.subtle.digest(...args))
        checks.push(pending)
        return pending
      },
    },
  }
  let status = 503
  // One page of the app on this browser's storage. Every page shares the network.
  function page(uid, address = email) {
    const env = {
      crypto: webCrypto,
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
    const client = portfolio.create(project, () => uid, env, () => !uid, id => id === member ? address : null)
    return { client, env, send: name => client.record(name || 'client_error_observed') }
  }
  return {
    map, bodies, page, webCrypto,
    async drain() {
      await Promise.all(checks)
      await new Promise(resolve => setImmediate(resolve))
    },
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
  await b.drain() // Finish all of this page's concurrent writes before closing it.
  assert.ok(b.stored().rows.length >= 1)
  assert.ok(!b.map.get(retryKey).includes(email))
  assert.ok(!b.map.get(retryKey).includes(member))
  b.status = 200
  now += 60000
  const next = b.page(member)
  next.client.activate()
  await b.drain()
  const resent = b.delivered().filter(e => e.event_type === 'client_error_observed')
  assert.equal(resent.length, 1)
  assert.equal(resent[0].user_id, email)
})

test('upgrade preserves old retry IDs without sending an IP or requesting location', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  for (const uid of [undefined, member]) {
    const b = browser()
    const first = b.page(uid)
    assert.ok(first.client.setConsent(true))
    first.client.activate()
    assert.equal(await first.send(), false)
    await b.drain()
    const saved = b.stored()
    const original = saved.rows.find(row => row.event_type === 'client_error_observed')
    assert.ok(original && !Object.hasOwn(original, 'ip'))
    original.ip = '$remote'
    const injected = { ...original, insert_id: crypto.randomUUID(), ip: '192.0.2.1' }
    const nested = { ...original, insert_id: crypto.randomUUID(),
      event_properties: { ...original.event_properties, ip: '$remote' } }
    saved.rows.push(injected, nested)
    b.map.set(retryKey, JSON.stringify(saved))
    now += 60000
    b.status = 200
    b.page(uid).client.activate()
    await b.drain()
    const events = b.delivered()
    assert.equal(events.filter(e => e.insert_id === original.insert_id).length, 1)
    assert.ok(events.every(e => !Object.hasOwn(e, 'ip') && !Object.hasOwn(e.event_properties, 'ip')))
    assert.ok(!events.some(e => e.insert_id === injected.insert_id || e.insert_id === nested.insert_id))
  }
})

test('a changed verified address, receipt revision or legacy queue cannot attach old events to a new session', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  for (const change of ['address', 'revision', 'legacy']) {
    const b = browser(), first = b.page(member)
    assert.ok(first.client.setConsent(true))
    first.client.activate()
    assert.equal(await first.send(), false)
    await b.drain()
    const ids = b.stored().rows.map(row => row.insert_id)
    assert.ok(ids.length)
    const receipt = 'portfolio.choice.v3.' + member
    const grant = JSON.parse(b.map.get(receipt))
    if (change === 'revision') b.map.set(receipt, JSON.stringify({ ...grant, revision: grant.revision + 1 }))
    if (change === 'legacy') b.map.set(retryKey, JSON.stringify({ ...b.stored(), owner: 'member:' + member + ':' + now }))
    b.status = 200
    now += 60000
    const address = change === 'address' ? 'changed@example.test' : email
    const next = b.page(member, address)
    next.client.activate()
    await b.drain()
    assert.ok(b.delivered().some(row => row.user_id === address))
    assert.ok(!b.delivered().some(row => ids.includes(row.insert_id)), change)
    assert.equal(b.stored(), null)
  }
})

for (const change of ['offline', 'replacement']) {
  test('queue ownership check interrupted by ' + change + ' preserves the waiting batch', async t => {
    t.mock.method(Date, 'now', () => 1700000000000)
    let pause, release, started
    const waiting = new Promise(resolve => { release = resolve })
    const checking = new Promise(resolve => { started = resolve })
    const b = browser(() => { if (pause) { started(); return waiting } })
    const first = b.page(member)
    assert.ok(first.client.setConsent(true))
    first.client.activate()
    assert.equal(await first.send(), false)
    await b.drain()
    const saved = b.stored()
    assert.ok(saved.rows.length)
    b.status = 200
    pause = true
    const next = b.page(member)
    next.client.activate()
    await checking
    if (change === 'offline') next.env.navigator.onLine = false
    else {
      saved.rows = saved.rows.slice(-1)
      saved.rows[0].insert_id = crypto.randomUUID()
      b.map.set(retryKey, JSON.stringify(saved))
    }
    release()
    await b.drain()
    assert.deepEqual(b.stored(), saved)
    b.page(member).client.activate()
    await b.drain()
    const ids = saved.rows.map(row => row.insert_id)
    assert.deepEqual(b.delivered().filter(row => ids.includes(row.insert_id)).map(row => row.insert_id), ids)
    assert.equal(b.stored(), null)
  })
}

test('withdrawing during a pending queue check cannot resurrect failed rows', async t => {
  t.mock.method(Date, 'now', () => 1700000000000)
  let release, started
  const waiting = new Promise(resolve => { release = resolve })
  const checking = new Promise(resolve => { started = resolve })
  const b = browser(() => { started(); return waiting })
  const first = b.page(member)
  assert.ok(first.client.setConsent(true))
  first.client.activate()
  const send = first.send()
  await checking
  assert.ok(first.client.setConsent(false))
  assert.ok(first.client.setConsent(true)) // Same UID and local millisecond.
  release()
  await send
  await b.drain()
  assert.equal(b.stored(), null)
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
    navigator: nav, Event, crypto: b.webCrypto,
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
    let page, dropped
    const offline = new Promise(resolve => { dropped = () => { page.offline(); resolve() } })
    // Wait for the actual disconnect, then all asynchronous ownership checks.
    page = flaky(b, uid, async () => {
      if (when === 'before') dropped()
      else setTimeout(dropped, 1)
    })
    assert.ok(page.client.setConsent(true))
    page.client.activate()
    await offline
    await settle() // Allow the 5ms retry wait to finish before checking the writes.
    await b.drain()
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
    await b.drain()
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


// Execute the actual app boot hooks. A bare client.activate() bypasses
// clearGuest() in the account adapters where a silent restore used to lose rows.
async function restorePage(b, backend) {
  const { env } = b.page(backend.current().uid)
  const window = Object.assign(new EventTarget(), { ConsentCenter: { pending: () => false } })
  const document = Object.assign(new EventTarget(), { querySelector: () => null, querySelectorAll: () => [] })
  const context = { window, document, backend, localStorage: env.localStorage, navigator: env.navigator }
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  if (golf) {
    let view
    const usage = portfolio.create(project, () => view?.profile()?.uid, env, () => false, backend.verifiedEmail)
    const code = read('assets/member-view.js').replaceAll("import('./members-api.js')", 'backend')
    view = runInNewContext(code + '\nMemberView', {
      ...context, usage, popup: new EventTarget(), $: id => id === 'save-status' ? {} : null,
      OnlineSync: { configured: () => true, memberKey: () => 'rooms', useAccount() {}, migrateSeats() {} },
      CloudSeason: { recover: () => false }, FriendlyView: { useAccount() {} }, SocialView: { start() {} },
      GolferDirectory: { paintOffer() {}, activate() {} }, staleSeason: () => false,
      guestSeason: 'season', saveKey: 'season', creating: false, state: {}, sessionStorage: env.sessionStorage,
    })
    usage.bindConsentCloud(() => backend)
    await view.prepare(() => view.listen())
  } else {
    b.map.set('baro.auth.present', '1')
    window.BaroConfig = { firebase: { appId: 'test', apiKey: 'test' }, amplitude: project }
    const fakeSdk = { connect(_, observe) {
      backend.ready = Promise.resolve().then(() => observe(backend.current()))
      return backend
    } }
    const BaroPortfolio = { create: (config, current, _, guest, verified) =>
      portfolio.create(config, current, env, guest, verified) }
    const code = read('vendor/account/account.js').replace("import('./firebase.js')", 'fakeSdk')
    runInNewContext(code, { ...context, fakeSdk, BaroPortfolio, matchMedia: () => ({}) })
    window.BaroAccount.create({ select() {} }).start()
  }
  await b.drain()
}

test('restoring a member retries the original event only after fresh consent on the same grant', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  for (const mode of ['restore', 'withdraw', 'deleted', 'changed-email', 'account', 'login', 'expired']) {
    const b = browser()
    const uid = mode === 'account' ? 'otherTestMember' : member
    const backend = {
      localAccount: async () => uid, sameAccount: id => id === uid,
      verifiedEmail: () => mode === 'changed-email' ? 'changed@example.test' : email,
      ready: async () => uid, getProfile: async () => ({ uid }), readSave: () => new Promise(() => {}),
      current: () => ({ uid, verified: true }), enrolled: async () => true,
      readConsent: async () => backend.head,
      async saveConsent(head, grant, since) { return this.head = { ...grant, since, revision: head + 1, time: now } },
    }
    const first = b.page(member)
    first.client.bindConsentCloud(() => backend)
    b.status = 200
    assert.ok(first.client.choice().save({ golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }, true))
    await b.drain()
    b.status = 503
    assert.equal(await first.send(), false)
    await b.drain()
    const [row] = b.stored().rows
    assert.ok(row && !('user_id' in row))
    now += mode === 'expired' ? 7 * 86400000 : 60000
    b.status = 200
    const start = b.bodies.length
    let confirm
    backend.readConsent = () => new Promise(resolve => { confirm = resolve })
    if (mode === 'login') b.page(member).client.clearGuest()
    if (mode === 'account') b.map.set('portfolio.choice.v3.' + uid, b.map.get('portfolio.choice.v3.' + member))
    await restorePage(b, backend)
    assert.equal(typeof confirm, 'function', mode)
    assert.equal(b.bodies.length, start, mode)
    confirm(mode === 'withdraw' ? { golf: 0, baro: 0, link: false, revision: 2 } : mode === 'deleted' ? null : backend.head)
    await b.drain()
    await b.drain()
    const resent = b.delivered().filter(e => e.insert_id === row.insert_id)
    assert.deepEqual(resent, mode === 'restore' ? [{ ...row, user_id: email }] : [], mode)
    assert.equal(b.stored(), null, mode)
  }
})
