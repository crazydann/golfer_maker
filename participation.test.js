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
  const store = new Map()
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
    $: id => id === 'consent-center' ? notice : new EventTarget(),
    show: (_, html) => { popup.open = true; popup.html = html },
    hasSeason: false, InviteGate: { inApp: () => false },
    guestSeason: 'season', saveKey: 'season', FriendlyView: { useAccount() {} }, CloudSeason: { recover: () => false },
    GolferDirectory: { paintOffer() {} },
    OnlineSync: { configured: () => true, seats: () => 0, memberKey: uid => 'rooms-' + uid },
  })
  usage.bindConsentCloud(() => null)
  const join = () => usage.choice().save({ golf: 15, baro: 0, link: false }, true)
  assert.ok(join())
  view.listen()
  return { window, popup, notice, usage, view, backend, store, join }
}

for (const step of ['member-name', 'email-verification']) {
  test('leaving ' + step + ' requires a fresh guest grant without enrolling the account', async () => {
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
    assert.equal(notice.open, true)
    assert.equal(usage.consent(), false)
    assert.ok(join())
    assert.equal(usage.consent(), true)
  })
}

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
  assert.ok(notice.open && usage.isGuest())
  assert.equal(usage.consent(), false)
})

test('withdrawal blocks actions in an open dialog even before the storage notification', () => {
  const { window, popup, notice, store, join } = fixture()
  popup.open = true
  const attempt = () => window.dispatchEvent(new Event('click', { cancelable: true }))
  assert.ok(attempt(), 'a valid local receipt allows offline play')
  store.clear()
  assert.equal(attempt(), false)
  assert.equal(notice.open, true)
  for (const type of ['consentchange', 'pageshow']) {
    notice.open = false
    window.dispatchEvent(new Event(type))
    assert.equal(notice.open, true)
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
  const receipt = { golf: 15, baro: 0, link: false, version: '20261217-pilot-v2', time: Date.now(),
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
