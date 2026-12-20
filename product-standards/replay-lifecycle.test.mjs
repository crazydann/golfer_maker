import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setImmediate as settle } from 'node:timers/promises'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const replayID = '[Amplitude] Session Replay ID'

// Keep the first-party script download and remote SDK initialization separately
// controllable. No real SDK, identity service or ingestion endpoint is reached.
function fixture(t, member = false) {
  let now = 1700000000000, link
  t.mock.method(Date, 'now', () => now)
  const timers = new Set(), scripts = [], starts = [], sent = []
  const uid = member ? 'demoSharedMember01' : null
  const values = new Map(golf && member ? [['gm-session', uid]] : [])
  const env = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), {
      querySelector: () => null, getElementById: () => null,
      // Only the Replay bundle is under test. Analytics and flag bundles
      // stay pending here and have their own tests.
      createElement: () => ({}), head: { append: script => { if (/\/replay\.js$/.test(script.src)) scripts.push(script) } },
    }),
    location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/' },
    navigator: { onLine: true },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame() {},
    setTimeout(fn, ms) {
      const timer = { fn, at: now + ms }
      timers.add(timer)
      return timer
    },
    clearTimeout: timer => timers.delete(timer),
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
    fetch: async (_, req) => {
      for (const row of JSON.parse(req.body).events) sent.push({ ...row, keepalive: req.keepalive })
      return { ok: true }
    },
  })
  const client = portfolio.create({ projectKey: 'test-only-' + service, region: 'US' },
    () => uid, env, () => !uid, () => 'verified+member@example.test')
  assert.ok(client.setConsent(true, true))
  client.activate()
  function loaded() {
    env.ProductReplay = {
      start: ({ deviceId, sessionId, allowed, snapshotSent, snapshotFailed }) => new Promise(resolve => {
        starts.push({ allowed, snapshotSent, snapshotFailed, provisional() { link = deviceId + '/' + sessionId }, finish(ok = true) {
          if (ok && allowed()) link = deviceId + '/' + sessionId
          resolve(ok)
        } })
      }),
      stop() { link = null },
      properties: () => ({ [replayID]: link }),
    }
    scripts.at(-1).onload()
    return settle()
  }
  function advance(ms) {
    now += ms
    for (const timer of timers) if (timer.at <= now) {
      timers.delete(timer)
      timer.fn()
    }
    return settle()
  }
  const events = type => sent.filter(e => e.event_type === type)
  const hide = (persisted = true) => env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }))
  const show = () => env.dispatchEvent(new Event('pageshow'))
  return { client, scripts, starts, loaded, advance, events, hide, show, document: env.document }
}

test('a late Replay script cannot start a recorder in a hidden tab', async t => {
  const { document, loaded, starts, events } = fixture(t)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  await loaded()
  assert.equal(starts.length, 0)
  assert.equal(events('replay_unavailable').length, 0)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  assert.equal(starts.length, 1)
  starts[0].finish()
  await settle()
  assert.equal(events('replay_started').length, 1)
  assert.equal(events('session_resumed').length, 1)
})

for (const member of [false, true]) {
  test(service + ' · one exit per visible interval · ' + (member ? 'member' : 'guest'), async t => {
    const { client, document, events, hide, show } = fixture(t, member)
    const visible = yes => {
      document.hidden = !yes
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const exits = () => events('page_exited').map(row => row.event_properties.page_state)
    await settle()
    // On mobile the browser can disappear without ever delivering pagehide.
    visible(false)
    visible(false)
    await settle()
    assert.deepEqual(exits(), golf ? ['hidden'] : [])
    assert.equal(events('session_backgrounded').length, 1)
    hide()
    hide()
    await settle()
    assert.deepEqual(exits(), golf ? ['hidden'] : ['cached'])
    visible(true)
    show()
    await settle()
    // The opposite order must work on a cached navigation as well.
    hide()
    visible(false)
    await settle()
    assert.deepEqual(exits(), [golf ? 'hidden' : 'cached', 'cached'])
    assert.equal(events('session_backgrounded').length, 1)
    show()
    visible(true)
    await settle()
    assert.equal(events('session_resumed').length, 2)
    assert.equal(events('session_started').length, 1)
    visible(false)
    visible(true)
    await settle()
    assert.equal(events('session_resumed').length, 3)
    assert.equal(events('session_backgrounded').length, 2)
    hide(false)
    await settle()
    assert.deepEqual(exits(), golf ? ['hidden', 'cached', 'hidden', 'unloaded'] : ['cached', 'cached', 'unloaded'])
    const signals = [...events('session_backgrounded'), ...events('page_exited')]
    assert.ok(signals.every(row => row.keepalive && row.session_id === events('session_started')[0].session_id))
    assert.ok(events('session_backgrounded').every(row => !('page_state' in row.event_properties)))
    show()
    visible(false)
    client.setConsent(false)
    await settle()
    assert.equal(events('page_exited').length + events('session_backgrounded').length, signals.length)
  })

  test(service + ' · loading replay exits and resumes once · ' + (member ? 'member' : 'guest'), async t => {
    const { client, starts, loaded, events, hide, show } = fixture(t, member)
    hide()
    client.activate()
    await loaded()
    assert.equal(events('page_exited')[0].event_properties.replay_state, 'starting')
    assert.equal(starts.length, 0)
    assert.equal(events('replay_started').length, 0)
    assert.equal(events('replay_unavailable').length, 0)
    show()
    show()
    await settle()
    assert.equal(starts.length, 1)
    starts[0].finish()
    await settle()
    hide()
    assert.equal(starts[0].allowed(), true, 'active SDK may flush on pagehide')
    show()
    await settle()
    assert.equal(events('page_exited')[1].event_properties.replay_state, 'ready')
    assert.equal(starts.length, 1)
    assert.equal(events('session_resumed').length, 2)
    assert.equal(events('session_started').length, 1)
    assert.equal(events('service_opened').length, 1)
    const opened = events('service_opened')[0]
    assert.deepEqual(events('replay_started').map(e => e.event_properties[replayID]),
      [opened.device_id + '/' + opened.session_id])
  })
}

test('late SDK completion cannot interrupt the resumed recorder', async t => {
  const { starts, loaded, events, hide, show } = fixture(t)
  await loaded()
  hide()
  assert.equal(starts[0].allowed(), false)
  show()
  await settle()
  starts[1].finish()
  starts[0].finish(false)
  await settle()
  assert.equal(starts[1].allowed(), true)
  assert.equal(events('replay_started').length, 1)
  assert.equal(events('replay_unavailable').length, 0)
})

test('a failed local bundle retries promptly, remote eligibility retains its cooldown', async t => {
  const { starts, scripts, loaded, events, advance } = fixture(t)
  scripts[0].onerror()
  await settle()
  await advance(1100)
  assert.equal(scripts.length, 2)
  await loaded()
  starts[0].finish(false)
  await settle()
  await advance(59000)
  assert.equal(starts.length, 1)
  await advance(1100)
  starts[1].finish()
  await settle()
  assert.equal(events('replay_unavailable').length, 1)
  assert.equal(events('replay_started').length, 1)
})

test('withdrawal cancels a pending script retry', async t => {
  const { client, scripts, advance } = fixture(t)
  scripts[0].onerror()
  await settle()
  assert.ok(client.setConsent(false))
  await advance(65000)
  assert.equal(scripts.length, 1)
})

for (const when of ['before', 'after', 'exit', 'withdraw']) {
  test(service + ' · accepted snapshot is bound to its live recorder · ' + when, async t => {
    const { client, starts, loaded, events, hide } = fixture(t, when === 'after')
    await loaded()
    const run = starts[0]
    if (when === 'before') run.snapshotSent()
    await settle()
    assert.equal(events('replay_snapshot_sent').length, 0)
    run.finish()
    await settle()
    if (when === 'exit') hide()
    if (when === 'withdraw') client.setConsent(false)
    run.snapshotSent()
    run.snapshotSent()
    await settle()
    const accepted = events('replay_snapshot_sent')
    assert.equal(accepted.length, ['exit', 'withdraw'].includes(when) ? 0 : 1)
    if (accepted.length) {
      assert.equal(accepted[0].event_properties[replayID], events('replay_started')[0].event_properties[replayID])
      assert.ok(accepted[0].event_id > events('replay_started')[0].event_id)
    }
  })
}

test('an SDK ID is provisional until remote eligibility is confirmed', async t => {
  const { client, starts, loaded, events } = fixture(t)
  await loaded()
  const run = starts[0]
  run.provisional()
  assert.ok(await client.record('client_error_observed'))
  assert.ok(!(replayID in events('client_error_observed')[0].event_properties))
  run.finish(false)
  await settle()
  assert.equal(events('replay_started').length, 0)
  assert.equal(events('replay_unavailable').length, 1)
})

test('a server stop blocks same-session retries even after navigation or cooldown', async t => {
  const { starts, loaded, events, advance, hide, show } = fixture(t)
  await loaded()
  starts[0].finish()
  await settle()
  starts[0].snapshotFailed(true)
  await advance(61000)
  hide()
  show()
  await settle()
  assert.equal(starts.length, 1)
  assert.equal(events('replay_unavailable').length, 1)
  assert.equal(events('replay_snapshot_sent').length, 0)
})
