import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setImmediate as settle } from 'node:timers/promises'
import test from 'node:test'

const require = createRequire(import.meta.url)
const golf = require('../analytics/events.json').service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const off = { golf: 0, baro: 0, link: false }
const grant = { ...off, [golf ? 'golf' : 'baro']: 15 }
const uid = 'syntheticMember12'

// Simulate the 50s refresh, 60s authorization deadline and 30min idle
// boundary without making any SDK, account or analytics service requests.
async function open(t, firstFailure = false, setupCloud) {
  let now = 1700000000000, link, email = 'verified@example.test'
  t.mock.method(Date, 'now', () => now)
  const timers = new Set(), events = [], recorders = []
  const data = new Map(golf ? [['gm-session', uid]] : [])
  const cloud = {
    fail: firstFailure, reads: 0,
    async readConsent() {
      this.reads++
      if (this.fail) throw Error('temporary')
      return this.head
    },
    async saveConsent(head, value, since) {
      return this.head = { ...value, revision: head + 1, time: now, since }
    },
  }
  const env = Object.assign(new EventTarget(), {
    location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/' },
    document: Object.assign(new EventTarget(), { hidden: false, querySelector: () => null, getElementById: () => null }),
    navigator: { onLine: true }, MutationObserver: class { observe() {} disconnect() {} }, requestAnimationFrame() {},
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    },
    setTimeout(fn, delay) {
      const timer = { at: now + delay, fn }
      timers.add(timer)
      return timer
    },
    clearTimeout: timer => timers.delete(timer),
    ProductReplay: {
      async start(options) {
        recorders.push(options)
        link = options.deviceId + '/' + options.sessionId
        return true
      },
      stop() { link = null },
      properties: () => ({ '[Amplitude] Session Replay ID': link }),
    },
    fetch: async (_, request) => { events.push(...JSON.parse(request.body).events); return { ok: true } },
  })
  const client = portfolio.create({ projectKey: 'synthetic-only', region: 'US' },
    () => uid, env, () => false, () => email)
  setupCloud?.(cloud)
  client.bindConsentCloud(() => cloud)
  assert.ok(client.choice().save(grant, true))
  await settle()
  return {
    client, cloud, env, recorders, events, all: name => events.filter(event => event.event_type === name),
    action: () => client.record('client_error_observed'),
    changeAddress() { email = 'updated@example.test' },
    visibility(hidden) {
      env.document.hidden = hidden
      env.document.dispatchEvent(new Event('visibilitychange'))
    },
    async advance(ms, frozen = false) {
      now += ms
      if (!frozen) for (const timer of [...timers]) if (timer.at <= now && timers.delete(timer)) timer.fn()
      await settle()
    },
  }
}

for (const frozen of [false, true]) {
  test('61s hidden, timers ' + (frozen ? 'suspended' : 'running') + ' restores only after fresh verification', async t => {
    const { client, cloud, events, all, visibility, advance, action, recorders } = await open(t)
    const report = () => client.record('control_viewed', golf ? 'do:step' : 'data:start')
    assert.ok(await report())
    visibility(true)
    await advance(61000, frozen)
    assert.equal(client.deliveryReady(), false)
    assert.equal(recorders[0].allowed(), false)
    let release
    cloud.readConsent = () => new Promise(resolve => { release = resolve })
    visibility(false)
    assert.equal(await action(), false)
    assert.equal(recorders.length, 1)
    release(cloud.head)
    await settle()
    assert.ok(await action())
    assert.equal(await report(), false)
    assert.equal(all('control_viewed').length, 1)
    assert.equal(all('service_opened').length, 1)
    assert.equal(all('session_started').length, 1)
    assert.equal(all('session_resumed').length, 1)
    assert.equal(all('client_error_observed').length, 1)
    assert.equal(new Set(events.map(e => e.device_id)).size, 1)
    assert.equal(new Set(events.map(e => e.session_id)).size, 1)
    assert.deepEqual(events.map(e => e.event_id), events.map((_, i) => i + 1))
    assert.equal(recorders.length, 2)
    assert.equal(recorders[0].allowed(), false)
    assert.ok(recorders[1].allowed())
  })
}

test('member refresh failure recovers without a tap and cannot backfill actions', async t => {
  const { client, cloud, all, advance, action, recorders } = await open(t)
  cloud.fail = true
  await advance(50000)
  assert.equal(client.deliveryReady(), false)
  assert.equal(recorders[0].allowed(), false)
  assert.equal(await action(), false)
  cloud.fail = false
  await advance(1999)
  assert.equal(cloud.reads, 2)
  await advance(1)
  assert.equal(cloud.reads, 3)
  assert.ok(client.deliveryReady())
  assert.ok(await action())
  assert.equal(all('session_started').length, 1)
  assert.equal(all('session_resumed').length, 0)
  assert.equal(all('client_error_observed').length, 1)
  assert.equal(all('client_error_observed')[0].device_id, all('service_opened')[0].device_id)
})

test('initial cloud failure does not activate or replay until the retry succeeds', async t => {
  const { cloud, events, all, advance, action, recorders } = await open(t, true)
  assert.equal(await action(), false)
  assert.equal(recorders.length, 0)
  assert.deepEqual(events, [])
  cloud.fail = false
  await advance(2000)
  assert.equal(all('client_error_observed').length, 0)
  assert.equal(all('service_opened')[0].event_properties.entry_context, 'pilot_start')
  assert.equal(recorders.length, 1)
})

test('retries stop after three automatic attempts, then only resume on a valid activation', async t => {
  const { cloud, all, advance, client } = await open(t)
  cloud.fail = true
  for (const ms of [50000, 2000, 8000, 30000, 120000]) await advance(ms)
  assert.equal(cloud.reads, 5)
  assert.equal(client.deliveryReady(), false)
  cloud.fail = false
  client.activate()
  await settle()
  assert.ok(client.deliveryReady())
  assert.equal(all('session_started').length, 1)
})

test('a hanging read times out, a remote withdrawal overrides the late successful read', async t => {
  const { cloud, all, advance, client, recorders, action } = await open(t)
  let release
  const old = cloud.head
  cloud.readConsent = () => new Promise(resolve => { release = resolve })
  await advance(50000)
  await advance(10000)
  assert.equal(await action(), false)
  await advance(50000)
  cloud.readConsent = async () => ({ ...off, revision: 2 })
  await advance(2000)
  release(old)
  await settle()
  assert.ok(client.choice().pending)
  assert.equal(client.deliveryReady(), false)
  assert.equal(recorders.length, 1)
  assert.equal(all('client_error_observed').length, 0)
})

test('withdrawal cancels automatic verification retries', async t => {
  const { client, cloud, advance, recorders } = await open(t)
  cloud.fail = true
  await advance(50000)
  cloud.fail = false
  assert.ok(client.choice().save(off))
  await settle()
  const reads = cloud.reads
  await advance(120000)
  assert.equal(cloud.reads, reads)
  assert.equal(recorders.length, 1)
  assert.equal(client.deliveryReady(), false)
})

for (const reset of [false, true]) {
  test('withdrawal during initial save waits for the current cloud revision' + (reset ? ' after reset' : ''), async t => {
    let release
    const writes = []
    const { client, cloud, events, recorders, action } = await open(t, false, cloud => {
      const save = cloud.saveConsent.bind(cloud)
      cloud.saveConsent = async (head, value, since) => {
        writes.push(head)
        if (writes.length === 1) await new Promise(resolve => { release = resolve })
        if (head !== (cloud.head?.revision || 0)) throw Error('consent/conflict')
        return save(head, value, since)
      }
    })
    assert.ok(client.choice().save(off))
    client.activate()
    await settle()
    assert.deepEqual(writes, [0])
    if (reset) client.reset()
    release()
    await settle()
    if (reset) {
      assert.deepEqual(writes, [0], 'a late write cannot revive the reset sender')
      assert.equal(await action(), false)
      client.activate()
      await settle()
    }
    assert.deepEqual(writes, [0, 1])
    assert.equal(cloud.head.revision, 2)
    assert.equal(cloud.head[golf ? 'golf' : 'baro'], 0)
    assert.ok(client.choice().pending)
    assert.equal(await action(), false)
    assert.equal(recorders.length, 0)
    assert.deepEqual(events, [])
  })
}

test('a conflicting withdrawal retries the receipt without restarting measurement', async t => {
  const { client, cloud, advance, action, recorders, events } = await open(t)
  const save = cloud.saveConsent.bind(cloud)
  const count = events.length
  cloud.saveConsent = async () => {
    cloud.head = { ...cloud.head, revision: 2 }
    cloud.saveConsent = save
    throw Error('consent/conflict')
  }
  assert.ok(client.choice().save(off))
  await settle()
  assert.equal(await action(), false)
  assert.equal(cloud.head.revision, 2)
  await advance(2000)
  assert.equal(cloud.head.revision, 3)
  assert.equal(cloud.head[golf ? 'golf' : 'baro'], 0)
  assert.equal(await action(), false)
  assert.equal(recorders.length, 1)
  assert.equal(events.length, count)
})

test('a changed authenticated address cannot inherit a previous verification or sender', async t => {
  const { client, changeAddress, action, cloud, events } = await open(t)
  changeAddress()
  assert.equal(await action(), false)
  client.activate()
  await settle()
  assert.equal(cloud.reads, 2)
  assert.ok(await action())
  assert.equal(events.at(-1).user_id, 'updated@example.test')
  assert.notEqual(events.at(-1).device_id, events[0].device_id)
})

test('an address change during a refresh requires another proof before any new sender', async t => {
  const { action, changeAddress, advance, cloud, events, recorders } = await open(t)
  let releaseFirst, releaseSecond
  cloud.readConsent = () => new Promise(resolve => { releaseFirst = resolve })
  await advance(50000)
  changeAddress()
  cloud.readConsent = () => new Promise(resolve => { releaseSecond = resolve })
  releaseFirst(cloud.head)
  await settle()
  assert.equal(await action(), false)
  assert.equal(recorders[0].allowed(), false)
  releaseSecond(cloud.head)
  await settle()
  assert.ok(await action())
  assert.equal(events.at(-1).user_id, 'updated@example.test')
  assert.notEqual(events.at(-1).device_id, events[0].device_id)
})

test('30 minutes inactive starts another session but does not reopen the page', async t => {
  const { visibility, all, advance } = await open(t)
  visibility(true)
  await advance(1800000)
  visibility(false)
  await settle()
  assert.equal(all('service_opened').length, 1)
  assert.equal(all('session_started').length, 2)
  assert.equal(all('session_resumed').length, 0)
  assert.notEqual(all('session_started')[0].device_id, all('session_started')[1].device_id)
})

test('after foreground idle a failed check allows a later embedded action to verify again', async t => {
  const { advance, client, cloud, all } = await open(t)
  for (let i = 0; i < 36; i++) await advance(50000)
  await advance(11000)
  const marker = golf ? 'club_job_action' : 'baro_tour_map_aimed'
  const reads = cloud.reads
  cloud.fail = true
  assert.equal(await client.record(marker), false)
  await settle()
  cloud.fail = false
  await advance(49999)
  assert.equal(await client.record(marker), false)
  await settle()
  assert.equal(cloud.reads, reads + 1)
  await advance(1)
  assert.equal(await client.record(marker), false)
  await settle()
  assert.equal(cloud.reads, reads + 2)
  assert.equal(all(marker).length, 0)
  assert.ok(await client.record(marker))
  assert.equal(all(marker).length, 1)
  assert.equal(all('session_started').length, 2)
})

test('an embedded action after a long foreground idle restarts verification without backfill', async t => {
  const { advance, client, cloud, all } = await open(t)
  for (let i = 0; i < 36; i++) await advance(50000)
  await advance(11000)
  const marker = golf ? 'club_job_action' : 'baro_tour_map_aimed'
  const reads = cloud.reads
  assert.equal(await client.record(marker), false)
  await settle()
  assert.equal(cloud.reads, reads + 1)
  assert.equal(all(marker).length, 0)
  assert.ok(await client.record(marker))
  assert.equal(all(marker).length, 1)
  assert.equal(all('session_started').length, 2)
})
