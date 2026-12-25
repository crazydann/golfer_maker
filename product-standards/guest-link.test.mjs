import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

// Guest participation lasts 30 days per app from the third notice.
const life = 30 * 86400000
const require = createRequire(import.meta.url)
const { create } = require('../vendor/amplitude/client.js')
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
// Each CI job checks out only its own app. Check its deployed configuration
// against the adapter's pinned pair without copying or logging public keys.
const golf = require('../analytics/events.json').service === 'golfer-maker'
const own = read(golf ? 'assets/portfolio.js' : 'vendor/account/config.js')
const [, ownKey, region] = own.match(/projectKey:\s*'([a-f0-9]{32})',\s*region:\s*'([A-Z]{2})'/) || []
const pins = new Set(read('vendor/amplitude/client.js').match(/\b[a-f0-9]{32}\b/g))
assert.ok(region === 'US' && pins.size === 2 && pins.has(ownKey), 'Expected both approved destinations')
const peerKey = [...pins].find(key => key !== ownKey)
const keys = golf ? { golf: ownKey, baro: peerKey } : { baro: ownKey, golf: peerKey }
const off = { golf: 0, baro: 0, link: false }
const golfOnly = { ...off, golf: 15 }
const baroOnly = { ...off, baro: 15 }
const linked = { golf: 15, baro: 15, link: true }
const member = 'sharedTestAccount01'
const email = 'verified+member@example.test'

function storage(data, change = () => {}) {
  function write(key, value) {
    const before = data.get(key) ?? null
    if (value === before) return
    if (value === null) data.delete(key)
    else data.set(key, value)
    change({ key, oldValue: before, newValue: value })
  }
  return { getItem: key => data.get(key) ?? null, setItem: write, removeItem: key => write(key, null) }
}

// The browser updates storage synchronously but dispatches events later, to
// other tabs only. Each tab has its own session storage and mocked transport.
function browser(t, data = new Map(), unavailable = () => false) {
  const tabs = [], events = [], timers = new Set()
  let random = 0, cloud = 0
  const receipts = []
  const api = {
    async readConsent() { return receipts.at(-1) ?? null },
    async saveConsent(expected, grant, since) {
      assert.equal(expected, receipts.length)
      receipts.push({ ...grant, since, revision: expected + 1, time: Date.now() })
      return receipts.at(-1)
    },
  }
  t.after(() => assert.equal(cloud, 0, 'Guests must not use the member API'))
  function open(app, legacy = false) {
    const service = app === 'golf' ? 'golfer-maker' : 'baro-align'
    const path = app === 'golf' ? '/golfer_maker/' : '/baro-align/'
    const product = { service, path, safePage: () => false, actions: new Set(),
      eventOptions: { service_opened: { entry_context: ['pilot_start'] } },
      events: new Set(['service_opened', 'session_started', 'test_action']) }
    const target = new EventTarget(), sent = []
    const localStorage = storage(data, change => {
      for (const peer of tabs) if (peer !== target) events.push(() => {
        peer.dispatchEvent(Object.assign(new Event('storage'), change))
      })
    })
    const sessionStorage = storage(new Map())
    if (legacy) {
      const marker = region + ':' + keys[app]
      sessionStorage.setItem(service + '.analytics.v2.visit', marker + ':replay:engage')
      sessionStorage.setItem(service + '.analytics.v3.visit', JSON.stringify({
        ...off, [app]: 7, version: '20261216', time: Date.now(), projects: { [app]: marker },
        revision: 0, dirty: false, age: true, overseas: true,
      }))
    }
    tabs.push(target)
    const env = {
      localStorage, sessionStorage, navigator: { onLine: true },
      location: { origin: 'https://crazydann.github.io', pathname: path },
      document: Object.assign(new EventTarget(), { hidden: false, querySelector: () => null }),
      requestAnimationFrame() {},
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: target.addEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target), Event,
      setTimeout(fn, delay) {
        // Browsers run a longer delay at once, as if it were 0.
        assert.ok(!(delay > 2 ** 31 - 1), 'Timer delay ' + delay + ' overflows in browsers')
        const timer = { fn, at: Date.now() + delay }
        timers.add(timer)
        return timer
      },
      clearTimeout(timer) { timers.delete(timer) },
      crypto: { subtle: crypto.subtle, randomUUID() { random++; return crypto.randomUUID() } },
      fetch: async (url, request) => {
        const body = JSON.parse(request.body)
        sent.push(...body.events)
        if (unavailable()) return { ok: false, status: 503 }
        return { ok: url === 'https://api2.amplitude.com/2/httpapi' && body.api_key === keys[app] }
      },
    }
    let uid, changes = 0
    target.addEventListener('consentchange', () => changes++)
    const client = create(product, { projectKey: keys[app], region }, () => uid, env, () => !uid,
      id => id === member && uid === member ? email : null)
    client.bindConsentCloud(() => { if (!uid) cloud++; return api })
    client.activate()
    function login() {
      client.clearGuest()
      uid = member
      if (app === 'golf') localStorage.setItem('gm-session', uid)
      client.activate()
    }
    function visibility(hidden) {
      env.document.hidden = hidden
      env.document.dispatchEvent(new Event('visibilitychange'))
    }
    return { client, login, sent, visibility, changes: () => changes, send: () => client.record('test_action') }
  }
  return {
    open, random: () => random,
    flush() { while (events.length) events.shift()() },
    tick() {
      for (const timer of [...timers]) if (timer.at <= Date.now() && timers.delete(timer)) timer.fn()
    },
  }
}

async function record(tab, scope) {
  assert.equal(await tab.send(), true)
  const e = tab.sent.at(-1)
  assert.equal(e.event_type, 'test_action')
  assert.equal(e.event_properties.identity_scope, scope)
  assert.ok(e.device_id)
  if (scope.startsWith('guest_')) assert.ok(!('user_id' in e))
  else assert.equal(e.user_id, email)
  return e
}

for (const [first, second] of [['golf', 'baro'], ['baro', 'golf']]) {
  test(first + ' drops retries from a former shared device when the peer withdraws', async t => {
    let now = 1700000000000, fail = false
    t.mock.method(Date, 'now', () => now)
    const data = new Map(), b = browser(t, data, () => fail)
    const a = b.open(first), peer = b.open(second)
    const own = { ...off, [first]: 15 }
    assert.ok(a.client.choice().save(own, true))
    b.flush()
    await record(a, 'guest_app')
    now += 500
    assert.ok(peer.client.choice().save(linked, true))
    b.flush()
    const shared = await record(a, 'guest_linked')
    fail = true
    const action = a.send()
    await settle()
    now += 1200
    b.tick()
    assert.equal(await action, false)
    const key = (first === 'golf' ? 'golfer-maker' : 'baro-align') + '.analytics.retry.v1'
    const saved = JSON.parse(data.get(key)).rows
    assert.ok(saved.some(row => row.device_id === shared.device_id && row.event_type === 'test_action'))
    fail = false
    const before = a.sent.length
    now += 1500
    assert.ok(peer.client.choice().save(own, false))
    b.flush()
    const current = await record(a, 'guest_app')
    assert.notEqual(current.device_id, shared.device_id)
    assert.ok(a.sent.slice(before).every(row => row.device_id === current.device_id))
    assert.equal(data.has(key), false)
  })

  test(first + ' hidden during peer linkage waits for foreground before starting a new scope', async t => {
    const b = browser(t), a = b.open(first), peer = b.open(second)
    assert.ok(a.client.choice().save({ ...off, [first]: 15 }, true))
    b.flush()
    const previous = await record(a, 'guest_app')
    a.visibility(true)
    const before = a.sent.length
    assert.ok(peer.client.choice().save(linked, true))
    b.flush()
    const shared = await record(peer, 'guest_linked')
    assert.equal(await a.send(), false)
    assert.equal(a.sent.length, before)
    a.visibility(false)
    assert.equal((await record(a, 'guest_linked')).device_id, shared.device_id)
    assert.notEqual(previous.device_id, shared.device_id)
    assert.deepEqual(a.sent.slice(before).map(e => e.event_type), ['service_opened', 'session_started', 'test_action'])
  })

  test(first + ' guest approval is scoped, linking requires confirmation and stops on withdrawal', async t => {
    const b = browser(t), a = b.open(first, true), peer = b.open(second, true)
    b.tick()
    const only = { ...off, [first]: 15 }
    for (const tab of [a, peer]) {
      const view = tab.client.choice()
      assert.ok(view.guest && view.paired && view.pending)
      await view.prepare()
      assert.equal(view.golf, 0)
      assert.equal(view.baro, 0)
      assert.equal(view.link, false)
      assert.equal(view.save(linked, true), false)
      assert.equal(view.save(only), false)
      assert.equal(view.save({ ...only, link: true }, true), false)
      assert.equal(await tab.send(), false)
      assert.equal(tab.sent.length, 0)
    }
    assert.equal(b.random(), 0)
    const old = peer.client.choice(), changes = peer.changes()
    assert.equal(a.client.choice().save(only, true), true)
    assert.equal(old.save(linked, true), false)
    b.flush()
    assert.ok(peer.changes() > changes)
    const one = await record(a, 'guest_app')
    assert.equal(await peer.send(), false)
    assert.equal(peer.sent.length, 0)
    assert.ok(peer.client.choice().pending)
    assert.equal(peer.client.choice().save(off), false)
    assert.equal(peer.client.choice().save(only), true)
    assert.ok(peer.client.choice().pending && !a.client.choice().pending)
    assert.equal((await record(a, 'guest_app')).device_id, one.device_id)
    assert.equal(peer.client.choice().save(linked), false)
    assert.equal(peer.client.choice().save({ ...linked, link: false }, true), false)
    assert.equal(peer.client.choice().save(linked, true), true)
    b.flush()
    const shared = (await record(peer, 'guest_linked')).device_id
    assert.equal((await record(a, 'guest_linked')).device_id, shared)
    assert.notEqual(one.device_id, shared)
    const restored = b.open(second)
    assert.equal((await record(restored, 'guest_linked')).device_id, shared)
    // Opening the second app can rotate the first app's ID. Only a start
    // on the page that completed its own participation prompt qualifies.
    const starts = tab => tab.sent.filter(e => e.event_properties.entry_context === 'pilot_start')
      .map(e => [e.event_type, e.event_properties.identity_scope, e.device_id, e.user_id])
    assert.deepEqual(starts(a), [['service_opened', 'guest_app', one.device_id, undefined]])
    assert.deepEqual(starts(peer), [['service_opened', 'guest_linked', shared, undefined]])
    assert.deepEqual(starts(restored), [])

    const stale = a.client.choice()
    const pending = peer.send()
    assert.equal(a.client.choice().save(only), false)
    assert.equal(peer.client.choice().save(only), true)
    assert.equal(await pending, false)
    assert.equal(stale.save(linked, true), false)
    b.flush()
    assert.equal(await peer.send(), false)
    assert.notEqual((await record(a, 'guest_app')).device_id, shared)
    assert.equal(starts(a).length, 1)
    assert.ok(peer.client.choice().pending && !peer.client.marketingEnabled())
    assert.ok(a.client.replayEnabled() && a.client.engagementEnabled() && a.client.marketingEnabled())
    assert.equal(a.client.choice().save(off), true)
    b.flush()
    assert.equal(await a.send(), false)
    assert.equal(await peer.send(), false)
  })

  test(first + ' expires first without renewing its grant or shortening ' + second, async t => {
    let now = 1700000000000
    t.mock.method(Date, 'now', () => now)
    const b = browser(t), a = b.open(first), peer = b.open(second)
    b.tick()
    assert.equal(a.client.choice().save({ ...off, [first]: 15 }, true), true)
    const firstEnd = now + life
    now += 3600000
    const secondEnd = now + life
    assert.equal(peer.client.choice().save(linked, true), true)
    b.flush()
    assert.equal(a.client.choice().expiresAt, firstEnd)
    assert.equal(peer.client.choice().expiresAt, secondEnd)
    const shared = (await record(a, 'guest_linked')).device_id
    now = firstEnd
    const before = a.changes()
    b.tick()
    b.flush()
    assert.ok(a.changes() > before)
    assert.equal(await a.send(), false)
    assert.equal(peer.client.choice().link, false)
    assert.equal(peer.client.choice().expiresAt, secondEnd)
    assert.notEqual((await record(peer, 'guest_app')).device_id, shared)
    now = secondEnd
    b.tick()
    assert.equal(await peer.send(), false)
  })
}

for (const [first, second] of [['golf', 'baro'], ['baro', 'golf']]) {
  test(second + ' joined from its notice drops the shared ID when ' + first + ' is withdrawn', async t => {
    const b = browser(t), a = b.open(first)
    assert.ok(a.client.choice().save({ ...off, [first]: 15 }, true))
    const own = (await record(a, 'guest_app')).device_id
    // A first visit to the other app measures its notice, then joins with the link.
    const peer = b.open(second)
    peer.client.notice.start({ open: true, isConnected: true })
    peer.client.notice.decide('accepted')
    await settle()
    assert.deepEqual(peer.sent, [])
    assert.ok(peer.client.choice().save(linked, true))
    b.flush()
    // The notice continues as the shared session of both apps.
    const shared = (await record(peer, 'guest_linked')).device_id
    const notice = peer.sent.filter(e => e.event_properties.screen_id === 'pilot_notice')
    assert.equal(notice.at(-1).event_type, 'pilot_notice_decided')
    assert.equal(shared, notice[0].device_id)
    assert.equal((await record(a, 'guest_linked')).device_id, shared)
    assert.notEqual(shared, own)
    // Withdrawing the first app ends the shared ID. The other app goes on with
    // an ID of its own that was never the shared one.
    assert.ok(a.client.choice().save({ ...off, [second]: 15 }, true))
    b.flush()
    assert.equal(await a.send(), false)
    const after = (await record(peer, 'guest_app')).device_id
    assert.equal(new Set([own, shared, after]).size, 3)
    assert.equal((await record(b.open(second), 'guest_app')).device_id, after)
  })
}

test('unlink and re-link replace the guest ID even before the other tab receives either event', async t => {
  const b = browser(t), a = b.open('golf'), peer = b.open('baro')
  assert.ok(a.client.choice().save(golfOnly, true))
  assert.ok(peer.client.choice().save(linked, true))
  b.flush()
  const old = (await record(peer, 'guest_linked')).device_id
  const pending = peer.send(), stale = peer.client.choice()
  assert.equal(a.client.choice().save(baroOnly), true)
  assert.equal(a.client.choice().save(linked, true), true)
  assert.equal(await pending, false)
  assert.equal(stale.save(off), false)
  const replacement = (await record(a, 'guest_linked')).device_id
  assert.notEqual(replacement, old)
  assert.equal((await record(peer, 'guest_linked')).device_id, replacement)
  b.flush()
  assert.equal((await record(peer, 'guest_linked')).device_id, replacement)
  assert.equal(peer.client.choice().save(golfOnly), true)
  b.flush()
  const one = await record(a, 'guest_app')
  assert.equal(await peer.send(), false)
  assert.equal(new Set([old, replacement, one.device_id]).size, 3)
})

test('guest choice expires after 30 days, including on an open tab and after a new session', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser(t), a = b.open('golf'), peer = b.open('baro')
  assert.ok(a.client.choice().save(golfOnly, true))
  assert.ok(peer.client.choice().save(linked, true))
  const prior = a.client.choice()
  assert.equal(prior.time, now)
  assert.equal(prior.expiresAt, now + life)
  const original = (await record(a, 'guest_linked')).device_id
  now = prior.expiresAt - 1
  assert.equal((await record(b.open('baro'), 'guest_linked')).device_id, original)
  now++
  assert.equal(await peer.send(), false)
  assert.equal(await a.send(), false)
  assert.equal(a.client.choice().pending, true)
  assert.equal(prior.save(linked, true), false)
  assert.equal(b.open('golf').client.consent(), false)
  assert.ok(peer.client.choice().save(baroOnly, true))
  assert.ok(a.client.choice().save(linked, true))
  assert.notEqual((await record(peer, 'guest_linked')).device_id, original)
})

test('a guest keeps one device ID per app across pages until withdrawal or expiry', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser(t), a = b.open('golf')
  assert.ok(a.client.choice().save(golfOnly, true))
  const first = (await record(a, 'guest_app')).device_id
  now += 3 * 86400000
  const again = b.open('golf')
  assert.equal((await record(again, 'guest_app')).device_id, first)
  assert.notEqual(again.sent.at(-1).session_id, a.sent.at(-1).session_id)
  // Withdrawal discards the ID; joining again starts a new one.
  assert.ok(again.client.choice().save(off))
  assert.equal(await again.send(), false)
  assert.ok(again.client.choice().save(golfOnly, true))
  const second = (await record(again, 'guest_app')).device_id
  assert.notEqual(second, first)
  // Expiry does the same.
  now += life
  b.tick()
  assert.equal(await again.send(), false)
  assert.ok(again.client.choice().save(golfOnly, true))
  assert.equal(new Set([first, second, (await record(again, 'guest_app')).device_id]).size, 3)
})

test('prior guest grants and declines require a new decision before any analytics', async t => {
  const now = Date.now()
  const receipt = JSON.stringify({
    ...off, golf: 15, version: 'guest-20261216-v5', age: true, overseas: true,
    projects: { golf: region + ':' + keys.golf }, time: now, until: { golf: now + 86400000 },
  })
  for (const entry of [['portfolio.guest.v4', receipt], ['golfer-maker.analytics.v3.declined', '20261216']]) {
    const b = browser(t, new Map([entry]))
    const tab = b.open('golf')
    const form = tab.client.choice()
    assert.ok(form.guest && form.pending)
    assert.equal(form.golf, 0)
    assert.equal(tab.client.marketingEnabled(), false)
    assert.equal(await tab.send(), false)
    assert.equal(tab.sent.length, 0)
    assert.equal(b.random(), 0)
    assert.ok(form.save(off))
    assert.equal(b.open('golf').client.choice().pending, true)
  }
})

test('guest marketing stops across tabs when revoked, on login and at expiry', t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const b = browser(t), a = b.open('baro'), peer = b.open('baro')
  assert.ok(a.client.choice().save(baroOnly, true))
  b.flush()
  assert.ok(peer.client.marketingEnabled())
  assert.ok(a.client.choice().save(off))
  assert.equal(peer.client.marketingEnabled(), false)
  b.flush()
  assert.ok(peer.client.choice().pending && !peer.client.engagementEnabled())
  assert.ok(peer.client.choice().save(baroOnly, true))
  now += life
  b.tick()
  assert.equal(a.client.marketingEnabled(), false)
  assert.ok(a.client.choice().save(baroOnly, true))
  a.login()
  b.flush()
  assert.equal(peer.client.marketingEnabled(), false)
  assert.equal(a.client.marketingEnabled(), false)
})

test('declines and invalid or unconfirmed grants never create guest IDs or send events', async t => {
  const b = browser(t), a = b.open('golf'), peer = b.open('baro')
  const choice = a.client.choice()
  for (const golf of [-1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, '15']) {
    assert.equal(choice.save({ ...off, golf }, true), false)
  }
  assert.equal(choice.save(golfOnly, 1), false)
  assert.equal(choice.save(off), true)
  b.flush()
  for (const tab of [a, peer]) {
    assert.equal(await tab.send(), false)
    assert.equal(tab.sent.length, 0)
  }
  assert.equal(b.random(), 0)
})

test('login ends guest sharing everywhere and keeps member scopes independent', async t => {
  const b = browser(t), a = b.open('golf'), peer = b.open('baro')
  assert.ok(a.client.choice().save(golfOnly, true))
  assert.ok(peer.client.choice().save(linked, true))
  b.flush()
  const guestId = (await record(peer, 'guest_linked')).device_id
  const stale = a.client.choice()
  a.login()
  b.flush()
  assert.equal(stale.save(linked, true), false)
  assert.equal(await a.send(), false)
  assert.equal(await peer.send(), false)
  peer.login()
  assert.ok(a.client.choice().save(golfOnly, true))
  await settle()
  b.flush()
  await settle()
  const golf = await record(a, 'member_app')
  assert.notEqual(golf.device_id, guestId)
  assert.equal(await peer.send(), false)
  assert.ok(peer.client.choice().pending)
  assert.equal(peer.client.choice().save(linked, true), true)
  await settle()
  b.flush()
  await settle()
  const first = await record(a, 'member_linked'), second = await record(peer, 'member_linked')
  assert.equal(first.user_id, second.user_id)
  assert.equal(golf.user_id, first.user_id)
  assert.equal(new Set([golf.device_id, first.device_id, second.device_id]).size, 3)
  assert.ok(![first.device_id, second.device_id].includes(guestId))
  const guest = b.open('baro')
  assert.equal(await guest.send(), false)
  assert.equal(guest.client.choice().save(off), true)
  assert.equal((await record(a, 'member_linked')).user_id, first.user_id)
})

test('saving unchanged pilot consent does not count another launch on the peer', async t => {
  const b = browser(t), golf = b.open('golf'), baro = b.open('baro')
  assert.ok(golf.client.choice().save(golfOnly, true))
  assert.ok(baro.client.choice().save(linked, true))
  b.flush()
  const first = await record(baro, 'guest_linked')
  assert.ok(golf.client.choice().save(linked, true))
  b.flush()
  const after = await record(baro, 'guest_linked')
  assert.ok(baro.client.engagementEnabled() && baro.client.marketingEnabled())
  assert.equal(first.device_id, after.device_id)
  assert.equal(first.session_id, after.session_id)
  assert.equal(baro.sent.filter(e => e.event_type === 'service_opened').length, 1)
})
