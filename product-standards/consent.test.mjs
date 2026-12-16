import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

const { create } = createRequire(import.meta.url)('../vendor/amplitude/client.js')
const member = 'testSharedMember01'
const key = 'portfolio.choice.v3.' + member
const none = { golf: 0, baro: 0, link: false }
const golfOnly = { ...none, golf: 1 }
const both = { golf: 3, baro: 5, link: false }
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
  assert.equal(user.replayEnabled(), false)
  assert.equal(user.engagementEnabled(), false)
  assert.equal(local.getItem(key), before)
  const changed = setup(local, 'golf', null, 'replacement-project').user
  assert.equal(changed.consent(), false)
  assert.equal(changed.choice().pending, true)
})

test('old selections prefill only, incomplete or outdated receipts never grant permission', async () => {
  const local = memory()
  const old = 'golfer-maker.analytics.v2.member.' + member
  local.setItem(old, 'US:golf:replay')
  const { user, sent } = setup(local)
  assert.equal(user.choice().legacy, 3)
  assert.equal(await user.record('test_action'), false)
  assert.equal(user.choice().save(golfOnly, true), true)
  assert.equal(local.getItem(old), null)
  const approved = JSON.parse(local.getItem(key))
  for (const patch of [{ age: false }, { overseas: false }, { version: 'outdated' }, { golf: 2 },
    { link: true }, { time: Date.now() - 366 * 86400000 }]) {
    local.setItem(key, JSON.stringify({ ...approved, ...patch }))
    assert.equal(user.choice().pending, true)
    assert.equal(await user.record('test_action'), false)
  }
  assert.equal(local.getItem(key), null)
  assert.equal(sent.length, 0)
})

test('declining a second app preserves the first, cross-app identity requires separate choice', async () => {
  const local = memory()
  const a = setup(local)
  assert.equal(a.user.choice().save(both, true), false)
  assert.equal(a.user.choice().save(golfOnly, true), true)
  const b = setup(local, 'baro')
  assert.equal(b.user.choice().pending, true)
  assert.equal(b.user.choice().save(golfOnly, false), true)
  assert.equal(b.user.choice().pending, false)
  assert.equal(a.user.consent(), true)
  assert.equal(b.user.consent(), false)
  assert.equal(b.user.choice().save(both, true), true)
  async function pair() {
    for (const x of [a,b]) assert.equal(await x.user.record('test_action'), true)
    return [a,b].map(x => x.sent.at(-1).user_id)
  }
  const separate = await pair()
  assert.notEqual(...separate)
  assert.equal(a.user.replayEnabled(), true)
  assert.equal(b.user.engagementEnabled(), true)
  const link = { ...both, link: true }
  assert.equal(a.user.choice().save(link), false)
  assert.equal(a.user.choice().save(link, true), true)
  const combined = await pair()
  assert.equal(...combined)
  assert.ok(!separate.includes(combined[0]))
  assert.equal(b.user.choice().save(both), true)
  assert.deepEqual(await pair(), separate)
  for (const {sent} of [a,b]) assert.equal(new Set(sent.map(e=>e.device_id)).size, 3)
  const stale = b.user.choice()
  assert.equal(a.user.choice().save(none), true)
  assert.equal(stale.save(both,true), false)
  b.change('unrelated')
  assert.equal(b.user.choice().paired, false)
  assert.equal(stale.save(both,true), false)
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
  test(`separate installs can approve ${order.join(' then ')} without linking identities`, async () => {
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

    // A different install may opt into linking. A read must never grant
    // those extra permissions to either of these two installations.
    await api.saveConsent(2, { golf: 7, baro: 7, link: true })
    for (const app of order) {
      const { user, sent, change } = setup(devices[app], app, api)
      user.activate()
      await settle()
      assert.equal(user.choice()[app], both[app])
      assert.equal(user.choice().link, false)
      assert.equal(await user.record('test_action'), true)
      assert.equal(sent.at(-1).user_id, ids[app])
      devices[app].setItem('gm-session', 'unrelated')
      change('unrelated')
      assert.equal(await user.record('test_action'), false)
    }
    assert.equal(receipts.length, 3)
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

test('pending security rules leave the local choice usable and withdrawal immediate', async () => {
  const { user } = setup(memory(), 'golf', { readConsent: async () => { throw Error('permission-denied') } })
  user.choice().save(golfOnly, true)
  await settle()
  assert.equal(user.choice().cloud, false)
  assert.equal(await user.record('test_action'), true)
  assert.equal(user.choice().save(none), true)
  assert.equal(await user.record('test_action'), false)
})
