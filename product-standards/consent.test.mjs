import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

const { create } = createRequire(import.meta.url)('../vendor/amplitude/client.js')
const member = 'testSharedMember01'
const email = 'verified+member@example.test'
const key = 'portfolio.choice.v3.' + member
const none = { golf: 0, baro: 0, link: false }
const golfOnly = { ...none, golf: 15 }
const both = { golf: 15, baro: 15, link: true }
function memory() {
  const data = new Map([['gm-session', member]])
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k,v) => data.set(k,v),
    removeItem: k => data.delete(k),
  }
}
const ledgers = new WeakMap()
function setup(localStorage = memory(), here = 'golf', api, projectKey = here) {
  const service = here === 'golf' ? 'golfer-maker' : 'baro-align'
  const path = here === 'golf' ? '/golfer_maker/' : '/baro-align/'
  const events = new Set(['test_action'])
  const sent = []
  let uid = member
  const env = {
    localStorage, sessionStorage: memory(), navigator: { onLine: true },
    location: { origin: 'https://crazydann.github.io', pathname: path },
    matchMedia: () => ({ matches: false }),
    fetch: async (_, request) => { sent.push(JSON.parse(request.body).events[0]); return { ok: true } },
  }
  const eventOptions = { service_opened: { entry_context: ['pilot_start'] } }
  const user = create({ service, path, events, eventOptions }, { projectKey, region: 'US' }, () => uid, env, undefined,
    id => id === member && uid === member ? email : null)
  if (!ledgers.has(localStorage)) ledgers.set(localStorage, ledger().api)
  user.bindConsentCloud(() => api === undefined ? ledgers.get(localStorage) : api)
  return { user, events, sent, env, change: value => { uid = value } }
}

test('pilot purpose and terms explain tracking, with the US recipient identified in the transfer notice', () => {
  const html = readFileSync(new URL('../vendor/amplitude/privacy.html', import.meta.url), 'utf8')
  const intro = html.match(/<header>([\s\S]*?)<\/header>/)[1]
  const terms = html.match(/<section id="terms"[^>]*>([\s\S]*?)<\/section>/)[1]
  for (const section of [intro, terms]) {
    assert.match(section, /사용자 행동을 추적/)
    assert.doesNotMatch(section, /amplitude/i)
  }
  const transfer = html.match(/<section id="transfer"[^>]*>([\s\S]*?)<\/section>/)[1]
  assert.match(transfer, /미국/)
  assert.match(transfer, /Amplitude, Inc\./)
  assert.match(transfer, /privacy@amplitude\.com/)
})

test('new actions in the approved scope reuse the choice without widening it', async () => {
  const local = memory()
  const first = setup(local).user
  assert.equal(first.choice().save(golfOnly), false)
  assert.equal(first.choice().save(golfOnly, true), true)
  await settle()
  const before = local.getItem(key)
  const { user, events, sent } = setup(local)
  assert.equal(user.choice().pending, false)
  user.activate()
  await settle()
  assert.equal(await user.record('next_action'), false)
  events.add('next_action')
  assert.equal(await user.record('next_action'), true)
  assert.equal(sent.length, 1)
  assert.equal(user.choice().delivered, true)
  assert.equal(user.choice().save({ ...golfOnly, golf: 3 }), false)
  assert.ok(user.replayEnabled() && user.engagementEnabled() && user.marketingEnabled())
  assert.equal(local.getItem(key), before)
  const changed = setup(local, 'golf', null, 'replacement-project').user
  assert.equal(changed.consent(), false)
  assert.equal(changed.choice().pending, true)
})

test('incomplete or outdated receipts never grant permission', async () => {
  const local = memory()
  const old = 'golfer-maker.analytics.v2.member.' + member
  local.setItem(old, 'US:golf:replay')
  const { user, sent } = setup(local)
  assert.equal(user.choice().legacy, 3)
  assert.equal(await user.record('test_action'), false)
  assert.equal(user.choice().save(golfOnly, true), true)
  assert.equal(local.getItem(old), null)
  const approved = JSON.parse(local.getItem(key))
  for (const patch of [{ age: false }, { overseas: false }, { version: 'outdated' }, { golf: 2 }, { golf: 7 }, { golf: 13 },
    { link: true }, { time: Date.now() - 366 * 86400000 }]) {
    local.setItem(key, JSON.stringify({ ...approved, ...patch }))
    assert.equal(user.choice().pending, true)
    assert.equal(await user.record('test_action'), false)
  }
  assert.equal(local.getItem(key), null)
  assert.equal(sent.length, 0)
})

test('prior acceptance and refusal cannot authorize the third notice', async () => {
  for (const [version, grant] of [['20261216', 0], ['20261216', 7], ['20261216-pilot-v1', 0], ['20261216-pilot-v1', 15],
    ['20261217-pilot-v2', 0], ['20261217-pilot-v2', 15]]) {
    const allowed = !!grant
    const local = memory()
    local.setItem(key, JSON.stringify({
      version, time: Date.now(), revision: 1, dirty: false,
      projects: { golf: 'US:golf', baro: 'US:baro' }, age: allowed, overseas: allowed,
      golf: grant, baro: grant, link: allowed,
    }))
    const { user, sent } = setup(local)
    user.activate()
    const form = user.choice()
    assert.ok(form.pending && !form.guest)
    assert.deepEqual({ golf: form.golf, baro: form.baro, link: form.link }, none)
    assert.equal(user.marketingEnabled(), false)
    assert.equal(await user.record('test_action'), false)
    assert.deepEqual(sent, [])
    assert.equal(form.save(none, false), true)
    const restored = setup(local).user
    assert.equal(restored.choice().pending, true)
    assert.equal(await restored.record('test_action'), false)
  }
})

test('bound member clients reject partial grants and attempts to change another app', async () => {
  const local = memory()
  const a = setup(local).user
  const b = setup(local, 'baro').user
  for (const golf of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, '15']) {
    assert.equal(a.choice().save({ ...none, golf }, true), false)
  }
  assert.equal(a.choice().save(both, true), false)
  assert.equal(b.choice().save(golfOnly, true), false)
  assert.equal(await a.record('test_action'), false)
  assert.ok(a.choice().save(golfOnly, true))
  assert.ok(a.marketingEnabled() && a.engagementEnabled() && a.replayEnabled())
  assert.ok(b.choice().pending && !b.marketingEnabled())
  assert.equal(b.choice().save(none), false)
  assert.equal(b.choice().save({ ...both, link: false }, true), false)
  assert.ok(b.choice().save(both, true))
  assert.ok(b.marketingEnabled() && b.replayEnabled())
  assert.equal(a.choice().save(none), false)
  assert.ok(b.choice().save(golfOnly))
  assert.ok(b.choice().pending && !b.marketingEnabled() && !b.engagementEnabled() && !b.replayEnabled())
  assert.ok(a.marketingEnabled() && !a.choice().link)
})

test('a legacy cloud revision is replaced only by a new pilot decision', async () => {
  for (const golf of [0, 15]) {
    const local = memory()
    let remote = { ...none, legacy: true, revision: 4 }
    const writes = []
    const api = {
      readConsent: async () => remote,
      async saveConsent(head, selection, since) {
        writes.push({ head, selection })
        remote = { ...selection, revision: head + 1, since }
        return remote
      },
    }
    // Same account, both apps installed. Only one has reviewed this version.
    const peer = setup(local, 'baro').user
    const { user, sent } = setup(local, 'golf', api)
    user.activate()
    const form = user.choice()
    await form.prepare()
    assert.ok(form.pending && !user.marketingEnabled())
    assert.deepEqual(writes, [])
    assert.deepEqual(sent, [])
    const selection = { ...none, golf }
    assert.ok(form.save(selection, !!golf))
    await settle()
    assert.deepEqual(writes, [{ head: 4, selection }])
    assert.equal(JSON.parse(local.getItem(key)).version, '20261219-pilot-v3')
    assert.ok(!local.getItem(key).includes(email))
    assert.equal(await user.record('test_action'), !!golf)
    if (golf) assert.equal(sent.at(-1).user_id, email)
    else assert.deepEqual(sent, [])
    assert.ok(user.choice().cloud)
    assert.equal(user.choice().pending, !golf)
    assert.equal(user.marketingEnabled(), !!golf)
    assert.ok(peer.choice().pending && !peer.marketingEnabled())
    assert.equal(await peer.record('test_action'), false)
  }
})

test('declining a second app preserves the first, linking requires independent participation', async () => {
  const local = memory()
  const a = setup(local)
  assert.equal(a.user.choice().save(both, true), false)
  assert.equal(a.user.choice().save(golfOnly, true), true)
  await settle()
  assert.equal(await a.user.record('test_action'), true)
  assert.equal(a.sent.at(-1).user_id, email)
  assert.equal(a.sent.at(-1).event_properties.identity_scope, 'member_app')
  const b = setup(local, 'baro')
  assert.equal(b.user.choice().pending, true)
  assert.equal(b.user.choice().save(golfOnly, false), true)
  assert.equal(b.user.choice().pending, true)
  assert.equal(a.user.consent(), true)
  assert.equal(b.user.consent(), false)
  assert.equal(await b.user.record('test_action'), false)
  assert.equal(b.user.choice().save(both), false)
  assert.equal(b.user.choice().save(both, true), true)
  await settle()
  a.user.activate()
  await settle()
  for (const x of [a, b]) {
    assert.equal(await x.user.record('test_action'), true)
    assert.equal(x.sent.at(-1).user_id, email)
    assert.equal(x.sent.at(-1).event_properties.identity_scope, 'member_linked')
  }
  assert.equal(b.user.choice().save(golfOnly), true)
  await settle()
  a.user.activate()
  await settle()
  assert.equal(await b.user.record('test_action'), false)
  assert.equal(await a.user.record('test_action'), true)
  assert.equal(a.sent.at(-1).user_id, email)
  assert.equal(a.sent.at(-1).event_properties.identity_scope, 'member_app')
  assert.equal(new Set(a.sent.map(e => e.device_id)).size, 3)
  const stale = b.user.choice()
  assert.equal(a.user.choice().save(none), true)
  assert.equal(stale.save(both, true), false)
  b.change('unrelated')
  assert.equal(b.user.choice().paired, false)
  assert.equal(stale.save(both, true), false)
  assert.equal(await b.user.record('test_action'), false)
})

test('cloud receipt gates first send until a fresh read, newer withdrawal wins', async () => {
  const local = memory()
  let remote = null, writes = 0
  const api = {
    readConsent: async () => remote,
    saveConsent: async (head, value, since) => {
      writes++
      remote = { ...value, revision: head + 1, since }
      return remote
    },
  }
  const first = setup(local, 'golf', api).user
  assert.equal(first.choice().save(golfOnly, true), true)
  const draft = first.choice()
  await settle()
  assert.equal(first.choice().cloud, true)
  assert.equal(draft.save(golfOnly, false), true)
  await settle()
  assert.equal(writes, 1)
  const next = setup(local, 'golf', api).user
  next.activate()
  assert.equal(await next.record('test_action'), false)
  await settle()
  assert.equal(await next.record('test_action'), true)
  remote = { ...none, revision: 2 }
  const { user, sent } = setup(local, 'golf', api)
  user.activate()
  assert.equal(await user.record('test_action'), false)
  await settle()
  assert.equal(user.consent(), false)
  assert.equal(writes, 1)
  assert.equal(sent.length, 0)
  assert.equal(await user.record('test_action'), false)
})

// Separate home-screen installs can share a Firebase account but no storage.
// The server holds one revision for both apps, including explicit withdrawals.
function ledger() {
  const receipts = [], times = []
  const entry = n => receipts[n] && { ...receipts[n], ...times[n] }
  const api = {
    reads: 0,
    async readConsent() {
      api.reads++
      return entry(receipts.length - 1) ?? null
    },
    async saveConsent(expected, choice, since) {
      if (expected !== receipts.length) throw Error('consent/conflict')
      const saved = { ...choice, revision: expected + 1 }
      receipts.push(saved)
      times.push({ time: Date.now(), since })
      return entry(expected)
    },
  }
  return { api, receipts }
}

for (const order of [['golf', 'baro'], ['baro', 'golf']]) {
  test(`separate installs can approve ${order.join(' then ')} and link only after both approvals`, async () => {
    const { api, receipts } = ledger()
    const devices = { golf: memory(), baro: memory() }
    for (const app of order) {
      const { user, sent, events } = setup(devices[app], app, api)
      events.add('service_opened')
      user.activate()
      const before = receipts.length, reads = api.reads
      const choice = user.choice()
      await choice.prepare()
      await settle()
      assert.ok(api.reads > reads)
      assert.equal(receipts.length, before)
      assert.equal(await user.record('test_action'), false)
      assert.equal(sent.length, 0)
      const here = { ...none, [app]: both[app] }
      assert.equal(choice.save(here, true), true)
      await settle()
      assert.equal(user.choice().cloud, true)
      assert.equal(await user.record('test_action'), true)
      assert.equal(sent.at(-1).user_id, email)
      assert.equal(sent.at(-1).event_properties.identity_scope, before ? 'member_linked' : 'member_app')
      assert.deepEqual(receipts.at(-1), { ...(before ? both : here), revision: before + 1 })
    }

    // A new install must still ask for local permission even if the cloud confirms both apps.
    for (const app of order) {
      const fresh = setup(memory(), app, api).user
      fresh.activate()
      await fresh.choice().prepare()
      assert.ok(fresh.choice().pending)
      assert.equal(await fresh.record('test_action'), false)
      const { user, sent, change } = setup(devices[app], app, api)
      user.activate()
      await settle()
      assert.equal(user.choice()[app], 15)
      assert.equal(await user.record('test_action'), true)
      assert.equal(sent.at(-1).user_id, email)
      assert.equal(sent.at(-1).event_properties.identity_scope, 'member_linked')
      devices[app].setItem('gm-session', 'unrelated')
      change('unrelated')
      assert.equal(await user.record('test_action'), false)
      devices[app].setItem('gm-session', member)
    }
    assert.equal(receipts.length, 2)

    const leaving = setup(devices[order[1]], order[1], api).user
    assert.ok(leaving.choice().save(none))
    await settle()
    assert.deepEqual(receipts.at(-1), { ...none, [order[0]]: 15, revision: 3 })
    const { user, sent } = setup(devices[order[0]], order[0], api)
    user.activate()
    await settle()
    assert.equal(await user.record('test_action'), true)
    assert.equal(sent.at(-1).user_id, email)
    assert.equal(sent.at(-1).event_properties.identity_scope, 'member_app')
  })

  test(`newer remote withdrawal wins over a prepared ${order[1]} form`, async () => {
    const { api, receipts } = ledger()
    await api.saveConsent(0, both)
    const app = order[1]
    const local = memory()
    const { user, sent, events } = setup(local, app, api)
    events.add('service_opened')
    const choice = user.choice()
    await choice.prepare()
    assert.equal(user.consent(), false)
    assert.equal(await user.record('test_action'), false)
    await api.saveConsent(1, none)
    choice.save({ ...none, [app]: both[app] }, true)
    await settle()
    assert.equal(user.consent(), false)
    assert.equal(await user.record('test_action'), false)
    assert.equal(sent.length, 0)
    assert.deepEqual(receipts.at(-1), { ...none, revision: 2 })

    // This tab's superseded approval must not label a later activation
    // caused by a different tab sharing the same account and storage.
    const other = setup(local, app, api).user
    assert.ok(other.choice().save({ ...none, [app]: 15 }, true))
    await settle()
    user.activate()
    await settle()
    assert.deepEqual(sent.map(e => e.event_type), ['service_opened'])
    assert.ok(!Object.hasOwn(sent[0].event_properties, 'entry_context'))
  })
}

test('each local member grant expires independently after a year on a shared browser', async t => {
  const day = 86400000, start = 1700000000000
  let now = start
  t.mock.method(Date, 'now', () => now)
  const local = memory()
  const golf = setup(local).user
  const baro = setup(local, 'baro').user
  assert.ok(golf.choice().save(golfOnly, true))
  await settle()
  now += day
  assert.ok(baro.choice().save(both, true))
  await settle()
  now = start + 365 * day - 1
  golf.activate()
  baro.activate()
  await settle()
  assert.ok(golf.choice().link && baro.choice().link)
  now++
  assert.equal(await golf.record('test_action'), false)
  assert.ok(golf.choice().pending && !golf.marketingEnabled())
  assert.ok(!baro.choice().pending && !baro.choice().link)
  baro.activate()
  await settle()
  assert.equal(await baro.record('test_action'), true)
  assert.ok(golf.choice().save({ ...none, baro: 15 }))
  now += day
  assert.equal(await baro.record('test_action'), false)
  assert.ok(baro.choice().pending && !baro.marketingEnabled())
})

test('withdrawing on a shared browser preserves a newer peer approval from a different install', async () => {
  const { api, receipts } = ledger()
  const local = memory()
  const golf = setup(local, 'golf', api).user
  const baro = setup(local, 'baro', api).user
  assert.ok(golf.choice().save(golfOnly, true))
  await settle()
  assert.ok(baro.choice().save(golfOnly))
  await settle()
  assert.equal(receipts.length, 1)
  const remote = setup(memory(), 'baro', api).user.choice()
  await remote.prepare()
  assert.ok(remote.save({ ...none, baro: 15 }, true))
  await settle()
  assert.deepEqual(receipts.at(-1), { ...both, revision: 2 })
  assert.equal(baro.consent(), false)
  assert.ok(golf.choice().save(none))
  await settle()
  assert.deepEqual(receipts.at(-1), { ...none, baro: 15, revision: 3 })
  assert.equal(baro.consent(), false)
})

test('a failed first cloud check preserves local participation, blocks delivery and allows withdrawal', async () => {
  const { user } = setup(memory(), 'golf', { readConsent: async () => { throw Error('permission-denied') } })
  user.choice().save(golfOnly, true)
  await settle()
  assert.equal(user.choice().cloud, false)
  assert.equal(user.consent(), true)
  assert.equal(await user.record('test_action'), false)
  assert.equal(user.choice().save(none), true)
  assert.equal(await user.record('test_action'), false)
})

for (const app of ['baro', 'golf']) {
  test(`only the initiating ${app} page marks its first verified member launch`, async () => {
    const { api } = ledger(), local = memory()
    const grant = { ...none, [app]: 15 }
    const { user, events, sent } = setup(local, app, api)
    events.add('service_opened')
    const form = user.choice()
    await form.prepare()
    assert.ok(form.pending)
    assert.equal(form.save(grant), false)
    const save = api.saveConsent
    let release
    api.saveConsent = (...args) => new Promise(resolve => { release = () => resolve(save(...args)) })
    assert.ok(form.save(grant, true))
    user.activate()
    await settle()
    assert.deepEqual(sent, [])
    assert.equal(user.deliveryReady(), false)
    assert.ok(!local.getItem(key).includes('pilot_start'))
    release()
    await settle()
    api.saveConsent = save
    assert.equal(user.deliveryReady(), true)
    assert.deepEqual(sent.map(e => e.event_type), ['service_opened'])
    assert.equal(sent[0].event_properties.entry_context, 'pilot_start')
    assert.equal(user.choice().pending, false)
    assert.ok(user.choice().save(grant, true))
    user.activate()
    await settle()
    assert.equal(sent.filter(e => e.event_properties.entry_context).length, 1)

    const restored = setup(local, app, api)
    restored.events.add('service_opened')
    restored.user.activate()
    await settle()
    assert.deepEqual(restored.sent.map(e => e.event_type), ['service_opened'])
    assert.ok(!Object.hasOwn(restored.sent[0].event_properties, 'entry_context'))
  })

  test('failed revalidation stops an open ' + app + ' session, including a withdrawal from another install', async t => {
    const { api } = ledger(), local = memory()
    let now = 1700000000000
    t.mock.method(Date, 'now', () => now)
    const grant = { ...none, [app]: 15 }
    const a = setup(local, app, api)
    assert.ok(a.user.choice().save(grant, true))
    await settle()
    assert.ok(await a.user.record('test_action'))
    const b = setup(memory(), app, api).user
    const form = b.choice()
    await form.prepare()
    assert.ok(form.save(grant, true))
    await settle()
    assert.ok(b.choice().save(none))
    await settle()
    const original = api.readConsent
    api.readConsent = async () => { throw Error('temporary read failure') }
    now += 50000
    a.user.activate()
    await settle()
    assert.equal(await a.user.record('test_action'), false)
    now += 86400000
    a.user.activate()
    assert.equal(await a.user.record('test_action'), false)
    await settle()
    assert.equal(await a.user.record('test_action'), false)
    api.readConsent = original
    now += 61000
    a.user.activate()
    await settle()
    assert.ok(a.user.choice().pending)
    assert.equal(await a.user.record('test_action'), false)
    assert.equal(a.sent.length, 1)
  })

  test('a stalled or late recheck cannot extend the ' + app + ' sending deadline', async t => {
    const { api } = ledger()
    let now = 1700000000000, resolveRead
    t.mock.method(Date, 'now', () => now)
    const { user, sent } = setup(memory(), app, api)
    assert.ok(user.choice().save({ ...none, [app]: 15 }, true))
    await settle()
    const head = await api.readConsent()
    assert.ok(await user.record('test_action'))
    const read = api.readConsent
    api.readConsent = () => new Promise(resolve => { resolveRead = resolve })
    now += 50000
    user.activate()
    now += 10000
    assert.equal(await user.record('test_action'), false)
    now += 86400000
    resolveRead(head)
    await settle()
    assert.equal(await user.record('test_action'), false)
    api.readConsent = read
    user.activate()
    await settle()
    assert.ok(await user.record('test_action'))
    assert.equal(sent.length, 2)
    assert.notEqual(sent.at(-1).device_id, sent[0].device_id)
  })

  test('separate installs drop the linked scope at the first expiry, ' + app + ' first', async t => {
    const day = 86400000, start = 1700000000000
    const second = app === 'golf' ? 'baro' : 'golf'
    let now = start
    t.mock.method(Date, 'now', () => now)
    const { api } = ledger()
    const a = setup(memory(), app, api)
    assert.ok(a.user.choice().save({ ...none, [app]: 15 }, true))
    await settle()
    now += 30 * day
    const otherStore = memory()
    const b = setup(otherStore, second, api)
    const choice = b.user.choice()
    await choice.prepare()
    assert.ok(choice.save({ ...none, [second]: 15 }, true))
    await settle()
    assert.ok(await b.user.record('test_action'))
    const linked = b.sent.at(-1)
    assert.equal(linked.user_id, email)
    assert.equal(linked.event_properties.identity_scope, 'member_linked')
    async function check(expected) {
      const { user, sent } = setup(otherStore, second, api)
      user.activate()
      await settle()
      assert.ok(await user.record('test_action'))
      const event = sent.at(-1)
      assert.equal(event.event_properties.identity_scope, expected)
      assert.equal(event.user_id, email)
      return user
    }
    const read = api.readConsent
    api.readConsent = async () => {
      const head = await read()
      return { ...head, since: { ...head.since, [app]: 0 } }
    }
    await check('member_app')
    api.readConsent = read
    now = start + 365 * day - 1
    const open = await check('member_linked')
    now++
    assert.equal(await a.user.record('test_action'), false)
    assert.equal(await open.record('test_action'), false)
    await check('member_app')
    now += 30 * day
    assert.equal(await b.user.record('test_action'), false)
  })
}

test('offline approval preserves the original date and only an explicit new decision restores linking', async t => {
  const start = 1700000000000, day = 86400000
  let now = start
  t.mock.method(Date, 'now', () => now)
  const { api } = ledger(), read = api.readConsent
  const a = setup(memory(), 'golf', api)
  api.readConsent = async () => { throw Error('connection lost') }
  assert.ok(a.user.choice().save(golfOnly, true))
  await settle()
  assert.equal(await a.user.record('test_action'), false)
  now += 30 * day
  api.readConsent = read
  a.user.activate()
  await settle()
  assert.equal((await read()).since.golf, start)
  const local = memory()
  const b = setup(local, 'baro', api)
  now += 30 * day
  const form = b.user.choice()
  await form.prepare()
  assert.ok(form.save({ ...none, baro: 15 }, true))
  await settle()
  assert.equal((await read()).since.golf, start)
  assert.ok(b.user.choice().link)
  now = start + 365 * day
  b.user.activate()
  await settle()
  assert.ok(await b.user.record('test_action'))
  assert.equal(b.sent.at(-1).event_properties.identity_scope, 'member_app')
  const renew = a.user.choice()
  assert.ok(renew.pending)
  await renew.prepare()
  assert.ok(renew.save(golfOnly, true))
  await settle()
  assert.deepEqual((await read()).since, { golf: now, baro: start + 60 * day })
  const reopened = setup(local, 'baro', api)
  reopened.user.activate()
  await settle()
  assert.ok(await reopened.user.record('test_action'))
  assert.equal(reopened.sent.at(-1).event_properties.identity_scope, 'member_linked')
})

test('a missing cloud adapter never starts member delivery', async () => {
  const { user, sent } = setup(memory(), 'golf', null)
  assert.ok(user.choice().save(golfOnly, true))
  await settle()
  assert.equal(user.consent(), true)
  assert.equal(await user.record('test_action'), false)
  assert.deepEqual(sent, [])
})

test('an open page rechecks without a tap and aborts pending requests when confirmation fails', { timeout: 5000 }, async t => {
  const { api } = ledger()
  const { user, env, sent } = setup(memory(), 'golf', api)
  let now = 1700000000000, next = 1, aborted = false, started
  const ready = new Promise(resolve => { started = resolve })
  const timers = new Map()
  t.mock.method(Date, 'now', () => now)
  env.setTimeout = (fn, delay) => {
    timers.set(++next, { fn, at: now + delay })
    return next
  }
  env.clearTimeout = id => timers.delete(id)
  function advance(ms) {
    now += ms
    for (const [id, { fn, at }] of [...timers]) if (at <= now && timers.delete(id)) fn()
  }
  assert.ok(user.choice().save(golfOnly, true))
  await settle()
  assert.ok(await user.record('test_action'))
  const original = sent[0].device_id
  const reads = api.reads
  advance(50000)
  await settle()
  assert.equal(api.reads, reads + 1)
  assert.ok(await user.record('test_action'))
  assert.equal(sent.at(-1).device_id, original)
  const fetch = env.fetch
  env.fetch = (_, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => { aborted = true; resolve({ ok: false }) })
    started()
  })
  const pending = user.record('test_action')
  await ready
  api.readConsent = async () => { throw Error('offline') }
  advance(50000)
  await settle()
  assert.ok(aborted)
  assert.equal(await pending, false)
  env.fetch = fetch
  assert.equal(await user.record('test_action'), false)
  assert.equal(sent.length, 2)
  assert.ok(user.consent())
})
