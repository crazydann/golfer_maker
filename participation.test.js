'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const portfolio = require('./assets/portfolio.js')
const script = name => fs.readFileSync(path.join(__dirname, 'assets', name + '.js'), 'utf8')

// Use the real guest receipt without any network access. The Firebase login
// and modal are local stand-ins, with a separate lifecycle for each.
function fixture() {
  const store = new Map(), books = []
  const localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  }
  const window = new EventTarget(), document = new EventTarget(), popup = new EventTarget()
  const notice = { open: false }
  window.ConsentCenter = {
    links: () => '', pending: usage => usage.choice()?.pending,
    open: () => { notice.open = true },
  }
  document.querySelectorAll = () => []
  popup.querySelector = selector => selector === '[data-do=memberRegister]' ? {} : null
  const backend = {
    ready: async () => null, login: async () => 'demo', getProfile: async () => null,
    errorText: error => { throw error },
  }
  const env = { localStorage, navigator: { onLine: false },
    location: { origin: 'https://crazydann.github.io', pathname: '/golfer_maker/' } }
  const usage = portfolio.create(portfolio.config, () => null, env, () => view.isGuest())
  const view = vm.runInNewContext(script('member-view')
    .replaceAll("import('./members-api.js')", 'backend') + '\nMemberView', {
    backend, window, document, popup, usage, localStorage,
    $: id => id === 'consent-center' ? notice : id === 'member-season' ? null : new EventTarget(),
    show: (_, html) => { popup.open = true; popup.html = html },
    hasSeason: false, InviteGate: { inApp: () => false },
    guestSeason: 'season', saveKey: 'season', FriendlyView: { useAccount(...args) { books.push(args) } },
    CloudSeason: { recover: () => false },
    GolferDirectory: { paintOffer() {} },
    OnlineSync: { configured: () => true, seats: () => 0, memberKey: uid => 'rooms-' + uid,
      useAccount() {}, migrateSeats() {}, recoverGuest() {} },
  })
  usage.bindConsentCloud(() => null)
  const join = () => usage.choice().save({ golf: 15, baro: 0, link: false }, true)
  assert.ok(join())
  view.listen()
  return { window, popup, notice, usage, view, backend, store, join, books }
}

for (const step of ['member-name', 'email-verification']) {
  test('leaving ' + step + ' resumes local play without granting detailed analytics', async () => {
    const { view, usage, backend, popup, notice, join } = fixture()
    if (step === 'email-verification') backend.pendingEmail = () => 'pending@example.test'
    await view.open()
    await view.actions.memberLogin()
    assert.match(popup.html, new RegExp('id="' + step + '"'))
    assert.equal(usage.available(), false)
    assert.equal(notice.open, false)
    popup.open = false
    popup.dispatchEvent(new Event('close'))
    assert.equal(view.profile(), undefined)
    assert.equal(usage.isGuest(), true)
    assert.equal(notice.open, false)
    assert.equal(usage.consent(), false)
    assert.ok(join())
    assert.equal(usage.consent(), true)
  })
}

test('guest outcomes cover provider cancellation or failure without error text or later profile failures', async () => {
  const { view, usage, backend } = fixture()
  const events = []
  usage.record = (...args) => events.push(args)
  backend.errorText = () => '다시 시도'
  for (const code of ['auth/popup-closed-by-user', 'auth/network-request-failed', null]) {
    backend.login = async () => {
      if (!code) return 'demo'
      throw Object.assign(Error('private@example.test'), { code })
    }
    backend.getProfile = async () => { throw Error('offline') }
    await view.open()
    await view.actions.memberLogin()
  }
  assert.deepEqual(events.filter(([name]) => name === 'auth_started').map(([, data]) => data.intent),
    ['google', 'google', 'google'])
  assert.deepEqual(JSON.parse(JSON.stringify(events.filter(([name]) => name === 'auth_finished'))), [
    ['auth_finished', { outcome: 'cancelled' }],
    ['auth_finished', { outcome: 'failed' }],
  ])
})

test('guest authentication outcomes do not cross withdrawal or a replaced grant', async () => {
  const { view, usage, backend, store } = fixture()
  const events = []
  usage.record = (...args) => events.push(args)
  backend.errorText = () => '다시 시도'
  let fail
  backend.login = () => new Promise((_, reject) => { fail = reject })
  await view.open()
  const auth = view.actions.memberLogin()
  const previous = JSON.parse(store.get('portfolio.guest.v5'))
  store.set('portfolio.guest.v5', JSON.stringify({ ...previous, time: previous.time - 1,
    until: { golf: previous.until.golf - 1 } }))
  assert.ok(usage.consent())
  fail(Error('offline'))
  await auth
  const retry = view.actions.memberLogin()
  usage.clearGuest()
  fail(Error('offline'))
  await retry
  assert.equal(events.filter(([name]) => name === 'auth_started').length, 2)
  assert.equal(events.filter(([name]) => name === 'auth_finished').length, 0)
})

test('closing login keeps the original grant only until authentication succeeds', async () => {
  const { view, usage, backend, popup, notice } = fixture()
  let finish
  backend.login = () => new Promise(resolve => { finish = resolve })
  await view.open()
  const login = view.actions.memberLogin()
  popup.open = false
  popup.dispatchEvent(new Event('close'))
  assert.equal(notice.open, false)
  assert.ok(usage.consent())
  finish('demo')
  await login
  assert.ok(!notice.open && usage.isGuest())
  assert.equal(usage.consent(), false)
})

test('a removed guest grant disables detailed tracking while keeping local play open', () => {
  const { window, popup, notice, store, usage, join } = fixture()
  popup.open = true
  const attempt = () => window.dispatchEvent(new Event('click', { cancelable: true }))
  assert.ok(attempt(), 'a valid local receipt allows offline play')
  store.clear()
  assert.ok(attempt())
  assert.equal(usage.consent(), false)
  assert.equal(notice.open, false)
  for (const type of ['consentchange', 'pageshow']) {
    notice.open = false
    window.dispatchEvent(new Event(type))
    assert.equal(notice.open, false)
    assert.equal(popup.open, true)
  }
  assert.ok(join())
  notice.open = false
  assert.ok(attempt())
})

test('offline owners need a current local member decision without enabling any sender', async () => {
  const { backend, store, usage, view, window, popup } = fixture()
  backend.localAccount = async () => 'demo'
  backend.sameAccount = uid => uid === 'demo'
  store.set('gm-session', 'demo')
  await view.prepare(() => {})
  assert.equal(view.localOwner(), 'demo')
  const attempt = () => window.dispatchEvent(new Event('click', { cancelable: true }))
  assert.equal(attempt(), false, 'a guest grant does not cover the owner')
  assert.match(popup.html, /memberRetry/)
  assert.match(popup.html, /memberLogout/)
  const receipt = { golf: 15, baro: 0, link: false, version: '20261219-pilot-v3', time: Date.now(),
    projects: { golf: 'US:' + portfolio.config.projectKey }, revision: 1, age: true, overseas: true }
  store.set('portfolio.choice.v3.other', JSON.stringify(receipt))
  for (const change of [{ golf: 0 }, { overseas: false }, { version: 'old' }, { since: { golf: 1 } }]) {
    store.set('portfolio.choice.v3.demo', JSON.stringify({ ...receipt, ...change }))
    assert.equal(attempt(), false)
  }
  store.set('portfolio.choice.v3.demo', JSON.stringify(receipt))
  assert.ok(attempt())
  assert.equal(usage.available(), false)
  assert.equal(usage.choice(), null)
  assert.equal(usage.consent() || usage.deliveryReady() || usage.replayEnabled() || usage.engagementEnabled(), false)
  backend.sameAccount = () => false
  assert.equal(attempt(), false)
})

test('a bare session or interrupted login without a transfer choice leaves guest records intact', async () => {
  for (const id of ['demo', JSON.stringify({ uid: 'demo', source: null })]) {
    const { backend, store, view, books } = fixture()
    backend.localAccount = async () => 'demo'
    backend.sameAccount = uid => uid === 'demo'
    store.set('gm-session', id)
    store.set('season', 'guest')
    await view.prepare(() => {})
    assert.equal(view.localOwner(), 'demo')
    assert.equal(store.get('gm-session'), 'demo')
    assert.equal(store.get('season'), 'guest')
    assert.equal(store.has('season-demo'), false)
    assert.deepEqual(books, [['demo', false]])
  }
})

test('an interrupted v53 migration after logout cleans only the identical legacy season', async () => {
  for (const matching of [true, false]) {
    const { store, view, books, popup } = fixture()
    const base = JSON.stringify({ uid: 'demo', rev: 1 })
    store.set('gm-season-sync', base)
    store.set('gm-season-sync-demo', base)
    store.set('season-demo', 'private')
    store.set('season', matching ? 'private' : 'other')
    let started = false
    await view.prepare(() => { started = true })
    assert.equal(started, matching)
    assert.equal(store.get('season-demo'), 'private')
    assert.equal(store.get('season'), matching ? undefined : 'other')
    assert.equal(store.has('gm-season-sync'), !matching)
    assert.equal(store.has('gm-session'), false)
    if (matching) assert.deepEqual(books, [['demo', false], [null]])
    else assert.match(popup.html, /memberRetry/)
  }
})

test('pending transfers refuse a changed guest save or a foreign revision', async () => {
  const source = JSON.stringify({ game: { week: 3 } })
  for (const foreign of [false, true]) {
    const { backend, store, view, popup } = fixture()
    backend.localAccount = async () => 'demo'
    backend.sameAccount = uid => uid === 'demo'
    store.set('gm-session', JSON.stringify({ uid: 'demo', source }))
    store.set('season', foreign ? source : 'different')
    if (foreign) store.set('gm-season-sync-demo', JSON.stringify({ uid: 'other', rev: 1 }))
    const before = new Map(store)
    let started = false
    await view.prepare(() => { started = true })
    assert.equal(started, false)
    assert.equal(view.localOwner(), null)
    assert.match(popup.html, /memberRetry/)
    assert.deepEqual(store, before)
  }
})

test('the listing milestone stays eligible while awaiting confirmation, never after dismissal', async () => {
  let ready = false, watch, visible = false
  const card = { querySelectorAll: () => [], querySelector: () => ({}), remove: () => { visible = false } }
  const host = { insertAdjacentHTML() { visible = true } }
  const directory = vm.runInNewContext(script('directory')
    .replace("import('./arena-api.js')", 'backend') + '\nGolferDirectory', {
    backend: { touchDirectory: async () => false }, MemberView: { profile: () => ({ uid: 'demo' }) },
    localStorage: { getItem() {}, setItem() {} }, popup: { open: false },
    document: { querySelector: () => host }, $: id => id === 'golfer-offer' && visible ? card : null,
    usage: { deliveryReady: () => ready },
    observeMilestone: (_, key, report, active) => { watch = active },
  })
  await directory.activate('demo', false, false)
  assert.equal(watch, undefined)
  ready = true
  directory.paintOffer()
  assert.ok(watch())
  ready = false
  assert.equal(watch(), false)
  directory.actions.golfNotNow()
  ready = true
  assert.equal(watch(), false)
})
