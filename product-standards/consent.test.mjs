import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

const { create } = createRequire(import.meta.url)('../vendor/amplitude/client.js')
const member = 'testSharedMember01'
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
  const user = create({ service, path, events }, { projectKey, region: 'US' }, () => uid, env)
  user.bindConsentCloud(() => api)
  return { user, events, sent, change: value => { uid = value } }
}

test('new actions in the approved scope reuse the choice without widening it', async () => {
  const local = memory()
  const first = setup(local).user
  assert.equal(first.choice().save(golfOnly), false)
  assert.equal(first.choice().save(golfOnly, true), true)
  const before = local.getItem(key)
  const { user, events, sent } = setup(local)
  assert.equal(user.choice().pending, false)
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

test('prior member acceptance and refusal both require a new pilot decision', async () => {
  for (const allowed of [false, true]) {
    const local = memory()
    local.setItem(key, JSON.stringify({
      version: '20261216', time: Date.now(), revision: 1, dirty: false,
      projects: { golf: 'US:golf', baro: 'US:baro' }, age: allowed, overseas: allowed,
      golf: allowed ? 7 : 0, baro: allowed ? 7 : 0, link: allowed,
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
      async saveConsent(head, selection) {
        writes.push({ head, selection })
        remote = { ...selection, revision: head + 1 }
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
  assert.equal(await a.user.record('test_action'), true)
  const original = a.sent.at(-1).user_id
  const b = setup(local, 'baro')
  assert.equal(b.user.choice().pending, true)
  assert.equal(b.user.choice().save(golfOnly, false), true)
  assert.equal(b.user.choice().pending, true)
  assert.equal(a.user.consent(), true)
  assert.equal(b.user.consent(), false)
  assert.equal(await b.user.record('test_action'), false)
  assert.equal(b.user.choice().save(both), false)
  assert.equal(b.user.choice().save(both, true), true)
  for (const x of [a, b]) assert.equal(await x.user.record('test_action'), true)
  assert.equal(a.sent.at(-1).user_id, b.sent.at(-1).user_id)
  assert.notEqual(a.sent.at(-1).user_id, original)
  assert.equal(b.user.choice().save(golfOnly), true)
  assert.equal(await b.user.record('test_action'), false)
  assert.equal(await a.user.record('test_action'), true)
  assert.equal(a.sent.at(-1).user_id, original)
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
    saveConsent: async (head, value) => {
      writes++
      remote = { ...value, revision: head + 1 }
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
  const receipts = []
  const api = {
    reads: 0,
    async readConsent() {
      api.reads++
      return receipts.at(-1) ?? null
    },
    async saveConsent(expected, choice) {
      if (expected !== receipts.length) throw Error('consent/conflict')
      const saved = { ...choice, revision: expected + 1 }
      receipts.push(saved)
      return saved
    },
  }
  return { api, receipts }
}

for (const order of [['golf', 'baro'], ['baro', 'golf']]) {
  test(`separate installs can approve ${order.join(' then ')} and link only after both approvals`, async () => {
    const { api, receipts } = ledger()
    const devices = { golf: memory(), baro: memory() }
    const ids = {}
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
      ids[app] = sent.at(-1).user_id
      assert.ok(ids[app])
      assert.deepEqual(receipts.at(-1), { ...(before ? both : here), revision: before + 1 })
    }
    assert.notEqual(ids.golf, ids.baro)

    // Only a verified link can change the pseudonym. A new install must
    // still ask for local permission even if the cloud confirms both apps.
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
      assert.equal(sent.at(-1).user_id, ids[order[1]])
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
    assert.equal(sent.at(-1).user_id, ids[order[0]])
    assert.equal(sent.at(-1).event_properties.identity_scope, 'member_app')
  })

  test(`newer remote withdrawal wins over a prepared ${order[1]} form`, async () => {
    const { api, receipts } = ledger()
    await api.saveConsent(0, both)
    const app = order[1]
    const { user, sent } = setup(memory(), app, api)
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
  now += day
  assert.ok(baro.choice().save(both, true))
  now = start + 365 * day - 1
  assert.ok(golf.choice().link && baro.choice().link)
  now++
  assert.equal(await golf.record('test_action'), false)
  assert.ok(golf.choice().pending && !golf.marketingEnabled())
  assert.ok(!baro.choice().pending && !baro.choice().link)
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

test('pending security rules leave the local choice usable and withdrawal immediate', async () => {
  const { user } = setup(memory(), 'golf', { readConsent: async () => { throw Error('permission-denied') } })
  user.choice().save(golfOnly, true)
  await settle()
  assert.equal(user.choice().cloud, false)
  assert.equal(await user.record('test_action'), true)
  assert.equal(user.choice().save(none), true)
  assert.equal(await user.record('test_action'), false)
})
