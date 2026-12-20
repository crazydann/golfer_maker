import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setImmediate as settle, setTimeout as sleep } from 'node:timers/promises'
import test from 'node:test'

// Local doubles for the official Browser SDK, its autocapture plugins and the
// Experiment client. Exercise the gate between them and the HTTP V2 request.
const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const { standardFields } = require('../vendor/amplitude/client.js')
const A = '[Amplitude] '
const path = golf ? '/golfer_maker/' : '/baro-align/'
const root = 'https://crazydann.github.io' + path
const email = 'verified+member@example.test'
const declinedKey = (golf ? 'golfer-maker' : 'baro-align') + '.analytics.v3.declined'

function fakeAnalytics() {
  const plugins = [], removed = [], optOut = [], inits = [], hooks = {}
  let destination
  const lib = {
    MemoryStorage: class {}, OfflineDisabled: null,
    createInstance: () => ({
      init(key, user, options) { inits.push({ key, user, options }); return { promise: Promise.resolve() } },
      add(plugin) {
        if (plugin.type === 'destination') destination = plugin
        else plugins.push(plugin)
        hooks[plugin.name]?.()
        return { promise: Promise.resolve() }
      },
      remove(name) { removed.push(name); return { promise: Promise.resolve() } },
      setOptOut(value) { optOut.push(value) },
    }),
    autocapturePlugin: options => ({ name: 'autocapture', options }),
    frustrationPlugin: options => ({ name: 'frustration', options }),
    webVitalsPlugin: () => ({ name: 'web-vitals' }),
    networkCapturePlugin: options => ({ name: 'network', options }),
    performancePlugin: options => ({ name: 'performance', options }),
  }
  const emit = event => destination?.execute({ insert_id: crypto.randomUUID(), library: 'amplitude-ts/2.55.1', ...event })
  return { lib, plugins, removed, optOut, inits, emit, hooks, option: name => plugins.find(p => p.name === name)?.options }
}

// The member pseudonym comes from crypto.subtle, which finishes on another
// thread. In a full parallel run that can take longer than a few turns.
async function until(check, ms = 5000) {
  const end = performance.now() + ms
  while (!check() && performance.now() < end) await sleep(1)
}

function fixture(t, { member = false, flags, replay } = {}) {
  let now = 1700000000000, frame
  t.mock.method(Date, 'now', () => now)
  const uid = member ? 'demoSharedMember01' : null
  const values = new Map(golf && member ? [['gm-session', uid]] : [])
  const sent = []
  const analytics = fakeAnalytics()
  const env = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), {
      querySelector: () => null, getElementById: () => null, hidden: false, readyState: 'complete',
      styleSheets: [{ href: root + 'style.css', cssRules: [{ selectorText: '.card > button.cta, #home' }] }],
    }),
    location: { origin: 'https://crazydann.github.io', pathname: path, search: '', hash: '' },
    navigator: { onLine: true },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(callback) { frame = callback; return 1 },
    cancelAnimationFrame() { frame = null },
    setTimeout: () => 0, clearTimeout() {},
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
    fetch: async (_, request) => {
      for (const event of JSON.parse(request.body).events) sent.push({ ...event, keepalive: request.keepalive })
      return { ok: true }
    },
    ProductAnalytics: analytics.lib,
    ...(flags && { ProductFlags: flags }),
    ...(replay && { ProductReplay: replay }),
  })
  const client = portfolio.create({ projectKey: 'test-only-' + service, region: 'US' },
    () => uid, env, () => !uid, () => email)
  return {
    env, client, sent, analytics, values,
    paint: async () => { frame?.(); await settle(); await settle() },
    advance: ms => { now += ms },
    events: type => sent.filter(e => e.event_type === type),
  }
}

test('the registry lists exactly the fields each standard event can carry', () => {
  const { automatic } = require('../analytics/events.json')
  const iso = '2026-12-19T00:00:00.000Z', metric = { value: 1, rating: 'good', delta: 1, navigationType: 'navigate' }
  const valid = {
    'Element Tag': 'button', 'Element Hierarchy': [{ tag: 'button', index: 0 }], 'Element Path': 'button#x',
    'Element ID': 'x', 'Element Class': 'y', 'Element Position Left': 1, 'Element Position Top': 1,
    'Viewport Height': 1, 'Viewport Width': 1, 'Element Click Cell': '10x10:1,1', 'Element Click Cell Min Size': 1,
    'Element Click Cell Max Per Axis': 1, 'Begin Time': iso, 'End Time': iso, Duration: 1, 'Click Count': 3,
    Clicks: [{ X: 1, Y: 1, Time: 1 }], X: 1, Y: 1, Kind: 'error', 'Line Number': 1, 'Column Number': 1,
    Filename: root + 'app.js', 'Max Page X': 1, 'Max Page Y': 1, 'Min Page Y': 1, 'Element Exposed': ['button#x'],
    LCP: metric, FCP: metric, INP: metric, CLS: metric, TTFB: metric, URL: root + 'x', 'Request Method': 'GET',
    'Request Type': 'fetch', 'Status Code': 500, 'Start Time': 1, 'Completion Time': 2, 'Request Body Size': 1,
    'Response Body Size': 1, 'Main Thread Block Source': 'long-task', 'Main Thread Block Duration': 1,
    'Main Thread Block Blocking Duration': 1, 'Main Thread Block Start Time': 1, 'Main Thread Block Render Start': 1,
    'Main Thread Block Style And Layout Start': 1, 'Main Thread Block Script Count': 1,
    'Main Thread Block Invoker Types': ['user-callback'],
  }
  const props = Object.fromEntries(Object.entries(valid).map(([k, v]) => [A + k, v]))
  const ctx = { tokens: new Set(['#x', '.y']), actions: new Set(), page: root, pageView: crypto.randomUUID(),
    title: 'T', origin: 'https://crazydann.github.io', path, text: '다시 도전' }
  assert.equal(automatic.standard.length, 11)
  for (const { name, fields } of automatic.standard) {
    assert.deepEqual(Object.keys(standardFields(name, props, ctx)), fields, name)
  }
  const page = automatic.notice.find(e => e.name === A + 'Page Viewed')
  assert.deepEqual(page.properties, automatic.standard.find(e => e.name === A + 'Page Viewed').fields)
})

test('standard fields keep structure and numbers, never text, labels, links or queries', () => {
  const ctx = { tokens: new Set(['.card', '.cta', '#home']), actions: new Set(['do:training']), page: root + 'daily',
    pageView: crypto.randomUUID(), title: service + ' · daily', origin: 'https://crazydann.github.io', path }
  const clicked = standardFields(A + 'Element Clicked', {
    [A + 'Element Tag']: 'button', [A + 'Element Text']: '홍길동 님의 기록', [A + 'Element Aria Label']: '이메일',
    [A + 'Element Path']: 'div#secret-42 > div.card:nth-of-type(2) > button.cta.user-x',
    [A + 'Element Hierarchy']: [{ tag: 'button', index: 1, indexOfType: 0, classes: ['cta', 'private-name'],
      attrs: { 'data-do': 'training', 'aria-label': 'x', title: 'name', 'aria-pressed': 'true' } }],
    [A + 'Element Class']: 'cta user-x', [A + 'Element ID']: 'friend-7', [A + 'Element Href']: 'https://x.test/?t=1',
    [A + 'Element Attributes']: { foo: 'bar' }, [A + 'Element Parent Label']: 'label', [A + 'Page URL']: 'https://x.test/?a=b',
    [A + 'Element Position Left']: 10, [A + 'Element Position Top']: 20, [A + 'Viewport Width']: 390, [A + 'Viewport Height']: 844,
  }, ctx)
  assert.deepEqual(clicked, {
    [A + 'Page URL']: root + 'daily', [A + 'Page View ID']: ctx.pageView, [A + 'Element Tag']: 'button',
    [A + 'Element Hierarchy']: [{ tag: 'button', index: 1, indexOfType: 0, classes: ['cta'], attrs: { 'data-do': 'training', 'aria-pressed': 'true' } }],
    [A + 'Element Path']: 'div > div.card:nth-of-type(2) > button.cta', [A + 'Element Class']: 'cta',
    [A + 'Element Position Left']: 10, [A + 'Element Position Top']: 20, [A + 'Viewport Height']: 844, [A + 'Viewport Width']: 390,
  })
  const net = standardFields(A + 'Network Request', { [A + 'URL']: 'https://firestore.googleapis.com/v1/projects/p/documents/users/uid1?key=k',
    [A + 'URL Query']: 'key=k', [A + 'Status Code']: 403, [A + 'Request Method']: 'POST', [A + 'Response Body']: '{"email":"x"}',
    [A + 'Request Headers']: { authorization: 'Bearer t' }, [A + 'Duration']: 120 }, ctx)
  assert.equal(net[A + 'URL'], 'https://firestore.googleapis.com')
  assert.equal(net[A + 'Status Code'], 403)
  assert.ok(!(A + 'URL Query' in net) && !(A + 'Response Body' in net) && !(A + 'Request Headers' in net))
  const error = standardFields(A + 'Error Click', { [A + 'Element Tag']: 'button', [A + 'Kind']: 'error',
    [A + 'Message']: 'TypeError: user@example.test', [A + 'Stack']: 'at x', [A + 'Filename']: root + 'app.js?v=1', [A + 'Line Number']: 3 }, ctx)
  assert.equal(error[A + 'Filename'], root + 'app.js')
  assert.ok(!(A + 'Message' in error) && !(A + 'Stack' in error))
  assert.equal(standardFields(A + 'Element Clicked', { [A + 'Element Tag']: 'BUTTON"' }, ctx), undefined)
  // v66: the public copy that the sender read at the tap, on clicks only.
  const tap = { [A + 'Element Tag']: 'button', [A + 'Element Text']: 'SDK copy' }
  assert.equal(standardFields(A + 'Element Clicked', tap, { ...ctx, text: '주간 훈련 시작' })[A + 'Element Text'], '주간 훈련 시작')
  assert.ok(!(A + 'Element Text' in standardFields(A + 'Element Changed', tap, { ...ctx, text: '주간 훈련 시작' })))
  assert.ok(!(A + 'Element Text' in standardFields(A + 'Rage Click', tap, { ...ctx, text: '주간 훈련 시작' })))
  for (const text of ['user@example.test 로 보내기', 'https://x.test', 'www.x.test', '010-1234-5678', '회원 123456',
    'a'.repeat(24), 'x'.repeat(256), ' 앞 공백', '', '줄\n바꿈', 42]) {
    assert.ok(!(A + 'Element Text' in standardFields(A + 'Element Clicked', tap, { ...ctx, text })), String(text))
  }
  assert.equal(standardFields(A + 'Element Clicked', tap, { ...ctx, text: '1,250,000 G 보유' })[A + 'Element Text'], '1,250,000 G 보유')
  assert.equal(standardFields(A + 'Web Vitals', { [A + 'Page URL']: 'x' }, ctx), undefined)
  assert.equal(standardFields('[Amplitude] Form Submitted', {}, ctx), undefined)
  const block = standardFields(A + 'Main Thread Block', { [A + 'Main Thread Block Duration']: 180,
    [A + 'Main Thread Block Source']: 'long-animation-frame', [A + 'Main Thread Block Script URLs']: ['https://x.test/a.js'],
    [A + 'Main Thread Block Invoker Types']: ['event-listener'] }, ctx)
  assert.equal(block[A + 'Main Thread Block Duration'], 180)
  assert.ok(!(A + 'Main Thread Block Script URLs' in block))
  // An exposed path that resolves inside a private area is dropped before its tokens are read.
  const zone = standardFields(A + 'Viewport Content Updated', { [A + 'Element Exposed']:
    ['div.card > button.cta', 'details#home > div > button.cta'] }, { ...ctx, hidden: p => p.startsWith('details') })
  assert.deepEqual(zone[A + 'Element Exposed'], ['div.card > button.cta'])
  // A full SDK batch (18,000 characters) can list hundreds of paths. Keep them all.
  const many = Array.from({ length: 400 }, (_, i) => `div.card:nth-of-type(${i + 1}) > button.cta`)
  assert.ok(JSON.stringify(many).length < 18000)
  const full = standardFields(A + 'Viewport Content Updated', { [A + 'Element Exposed']: many }, ctx)
  assert.deepEqual(full[A + 'Element Exposed'], many)
})

for (const member of [false, true]) {
  test(`${service} · autocapture leaves through the reviewed gate · ${member ? 'member' : 'guest'}`, async t => {
    const { client, paint, analytics, events, advance, sent } = fixture(t, { member })
    assert.ok(client.setConsent(true, true))
    client.activate()
    await paint()
    const init = analytics.inits[0].options
    assert.equal(init.identityStorage, 'none')
    assert.equal(init.fetchRemoteConfig, false)
    assert.deepEqual(analytics.removed, ['amplitude'])
    assert.deepEqual(analytics.plugins.map(p => p.name), ['autocapture', 'frustration', 'web-vitals', 'network', 'performance'])
    assert.equal(analytics.option('autocapture').visualTaggingOptions.enabled, false)
    const page = events(A + 'Page Viewed')
    assert.equal(page.length, 1)
    const opened = events('service_opened')[0]
    assert.equal(page[0].device_id, opened.device_id)
    assert.equal(page[0].session_id, opened.session_id)
    assert.equal(page[0].user_id, member ? email : undefined)
    assert.equal(page[0].event_properties[A + 'Page URL'], root)
    assert.equal(page[0].event_properties.screen_id, 'home')

    // Private areas never reach either plugin.
    const element = privateArea => ({ closest: () => privateArea ? {} : null, matches: selector => selector !== 'input,select' })
    assert.equal(analytics.option('autocapture').shouldTrackEventResolver('click', element(true)), false)
    assert.equal(analytics.option('autocapture').shouldTrackEventResolver('click', element(false)), true)
    assert.equal(analytics.option('frustration').shouldTrackEventResolver('click', element(true)), false)
    // Exposure tracking has no element hook. Its allowlist itself leaves private areas and their contents out.
    const allow = analytics.option('autocapture').cssSelectorAllowlist
    assert.ok(allow.some(s => s.startsWith('button:not(')))
    for (const selector of allow) {
      const [, own, inside] = selector.match(/^[^:]+:not\((.+)\):not\(:is\((.+)\) \*\)$/) || []
      for (const area of ['form', '.amp-private', '#consent-center', '#accountPanel', 'input[type=password]']) {
        assert.ok(own?.split(',').includes(area) && inside?.split(',').includes(area), selector + ' ' + area)
      }
    }

    await analytics.emit({ event_type: A + 'Element Clicked', time: Date.now(), event_properties: {
      [A + 'Element Tag']: 'button', [A + 'Element Text']: '비밀', [A + 'Element Path']: 'div.card > button.cta' } })
    await analytics.emit({ event_type: 'session_start', event_properties: {} })
    await settle(); await settle()
    const [clicked] = events(A + 'Element Clicked')
    assert.equal(clicked.library, 'amplitude-ts/2.55.1')
    assert.equal(clicked.event_properties[A + 'Element Path'], 'div.card > button.cta')
    assert.equal(JSON.stringify(clicked).includes('비밀'), false)
    assert.equal(events('session_start').length, 0)
    assert.equal(clicked.event_properties.identity_scope, member ? 'member_app' : 'guest_app')

    // An idle tap starts a new session through the reviewed path; it is not moved.
    const before = sent.length
    advance(31 * 60 * 1000)
    await analytics.emit({ event_type: A + 'Element Clicked', event_properties: { [A + 'Element Tag']: 'button' } })
    await settle(); await settle()
    assert.equal(events(A + 'Element Clicked').length, 1)
    assert.ok(sent.slice(before).some(e => e.event_type === 'session_started'))

    // Withdrawal opts the SDK out before anything else can leave.
    const count = sent.length
    assert.ok(client.setConsent(false))
    assert.ok(analytics.optOut.includes(true))
    await analytics.emit({ event_type: A + 'Element Clicked', event_properties: { [A + 'Element Tag']: 'button' } })
    await settle()
    assert.equal(sent.length, count)
  })
}

test(`${service} · the official cursor signal may omit properties, element events still need them`, async t => {
  const { client, paint, analytics, events } = fixture(t)
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  for (const name of ['Thrashed Cursor', 'Error Click', 'Element Clicked']) {
    await analytics.emit({ event_type: A + name, time: Date.now() })
  }
  await settle()
  assert.equal(events(A + 'Thrashed Cursor').length, 1)
  const cursor = events(A + 'Thrashed Cursor')[0].event_properties
  assert.equal(cursor[A + 'Page URL'], root)
  assert.equal(cursor[A + 'Page View ID'], events(A + 'Page Viewed')[0].event_properties[A + 'Page View ID'])
  assert.equal(events(A + 'Error Click').length, 0)
  assert.equal(events(A + 'Element Clicked').length, 0)
})

test(`${service} · switching screens while the SDK loads preserves ordered page views`, async t => {
  const { env, client, paint, analytics, events, advance } = fixture(t)
  let ready
  const pending = new Promise(resolve => { ready = resolve })
  const create = analytics.lib.createInstance
  analytics.lib.createInstance = () => ({ ...create(), init: () => ({ promise: pending }) })
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  advance(120)
  if (golf) env.document.querySelector = selector => selector === '#creator:not([hidden])' ? {} : null
  else env.document.getElementById = id => id === 'view' ? { dataset: { r: 'exercises' } } : null
  client.activate()
  await paint()
  assert.equal(events(A + 'Page Viewed').length, 0)
  assert.equal(events('screen_viewed').length, 2)
  const action_id = golf ? 'do:induction' : 'id:settingsLink'
  const click = () => client.record('control_activated', { action_id, autocapture_state: 'off' })
  await click()
  ready()
  await paint()
  client.activate()
  await paint()
  await click()
  assert.deepEqual(events('control_activated').map(e => e.event_properties.autocapture_state), ['loading', 'ready'])
  assert.equal(events(A + 'Element Clicked').length, 0, 'No synthetic SDK clicks')
  const views = type => events(type).map(e => [e.time, e.event_properties.screen_id])
  assert.deepEqual(views(A + 'Page Viewed'), views('screen_viewed'))
  assert.equal(new Set(events(A + 'Page Viewed').map(e => e.event_properties[A + 'Page View ID'])).size, 2)
})

for (const timing of ['early stop', 'late stop', 'off', 'cached', 'failure', 'withdrawal']) {
  test(`${service} · flag gate preserves only eligible SDK signals · ${timing}`, async t => {
    let ready, fail
    const wait = new Promise((resolve, reject) => { ready = resolve; fail = reject })
    const flags = { start: () => ({ ready: wait, stop() {},
      variant: () => ({ value: timing.includes('stop') ? 'on' : 'off', fallback: false }) }) }
    const { env, client, paint, analytics, events, sent } = fixture(t, { flags })
    assert.ok(client.setConsent(true, true))
    assert.ok(client.setEngagement(true))
    client.activate()
    if (timing === 'early stop') { ready(); await settle() }
    await paint()
    assert.equal(events('screen_viewed').length, 1)
    await analytics.emit({ event_type: A + 'Element Clicked', time: Date.now(), event_properties: {
      [A + 'Element Tag']: 'button', [A + 'Element Text']: 'raw-secret', [A + 'Element Attributes']: { id: 'raw-secret' },
    } })
    await settle()
    assert.equal(sent.filter(e => e.event_type.startsWith(A)).length, 0)
    if (timing === 'cached') env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
    if (timing === 'withdrawal') assert.ok(client.setConsent(false))
    if (timing === 'failure') fail(Error('unavailable'))
    else ready()
    await paint()
    client.activate()
    await paint()
    if (timing === 'cached') {
      assert.equal(events(A + 'Page Viewed').length, 0)
      assert.equal(events('$exposure').length, 0)
      env.dispatchEvent(new Event('pageshow'))
      await paint()
    }
    const allowed = ['off', 'cached', 'failure'].includes(timing) ? 1 : 0
    assert.equal(events(A + 'Page Viewed').length, allowed)
    assert.equal(events(A + 'Element Clicked').length, allowed)
    assert.equal(events('$exposure').length, ['failure', 'withdrawal'].includes(timing) ? 0 : 1)
    assert.ok(!JSON.stringify(sent).includes('raw-secret'))
  })
}

test(`${service} · reviewed deliveries bypass the SDK network wrapper`, async t => {
  const { env, client, paint, analytics, events } = fixture(t)
  // Like the real network plugin, the double wraps the page's fetch when it is added.
  let observed = 0
  analytics.hooks.network = () => {
    const under = env.fetch
    env.fetch = function (...args) { observed++; return under.apply(this, args) }
  }
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  assert.equal(events(A + 'Page Viewed').length, 1)
  await analytics.emit({ event_type: A + 'Element Clicked', time: Date.now(), event_properties: { [A + 'Element Tag']: 'button' } })
  await settle(); await settle()
  assert.equal(events(A + 'Element Clicked').length, 1)
  assert.equal(observed, 0, 'A reviewed delivery went through the SDK network wrapper')
  // A fetch replaced later by the page itself is still the one that is used.
  let replaced = 0
  const wrapped = env.fetch
  env.fetch = async (url, request) => { replaced++; return wrapped(url, request) }
  await analytics.emit({ event_type: A + 'Element Clicked', time: Date.now(), event_properties: { [A + 'Element Tag']: 'button' } })
  await settle(); await settle()
  assert.equal(events(A + 'Element Clicked').length, 2)
  assert.ok(replaced >= 1 && observed >= 1)
})

test(`${service} · hidden-time and page-end SDK rows leave with keepalive when they fit`, async t => {
  const { env, client, paint, analytics, events } = fixture(t)
  const zone = paths => ({ event_type: A + 'Viewport Content Updated', time: Date.now(),
    event_properties: { [A + 'Element Exposed']: paths } })
  const small = ['div.card > button.cta']
  const large = Array.from({ length: 120 }, (_, i) => `div.card:nth-of-type(${i + 1}) > button.cta`)
  // Like the real plugin, the double flushes from its own beforeunload
  // listener, added once the participant has joined.
  let batch = small
  analytics.hooks.autocapture = () => env.addEventListener('beforeunload', () => { analytics.emit(zone(batch)) })
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  const leave = async () => { env.dispatchEvent(new Event('beforeunload')); await settle(); await settle() }
  const zones = () => events(A + 'Viewport Content Updated').map(e => e.keepalive)
  await leave()
  assert.deepEqual(zones(), [true])
  // A batch beyond the shared 2 KiB pool still tries as a normal request.
  batch = large
  await leave()
  assert.deepEqual(zones(), [true, false])
  // A page that stays and is used again goes back to normal requests.
  env.document.dispatchEvent(new Event('click'))
  batch = small
  await analytics.emit(zone(small))
  await settle(); await settle()
  assert.deepEqual(zones(), [true, false, false])
  // Web Vitals arrive as the tab is first hidden, often just before it closes.
  env.document.hidden = true
  await analytics.emit({ event_type: A + 'Web Vitals', time: Date.now(), event_properties: {
    [A + 'LCP']: { value: 900, rating: 'good', delta: 900, navigationType: 'navigate' } } })
  await settle(); await settle()
  assert.deepEqual(events(A + 'Web Vitals').map(e => e.keepalive), [true])
  env.document.hidden = false
  // The exit row keeps its own share.
  await leave()
  env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
  await settle()
  assert.deepEqual(zones(), [true, false, false, true])
  assert.equal(events('page_exited').at(-1).keepalive, true)
})

test(`${service} · a first-visit notice continues as the participant's session after acceptance`, async t => {
  const { client, events, sent, env, advance } = fixture(t)
  const dialog = { open: true, isConnected: true }
  client.notice.start(dialog)
  client.notice.choice('stats', true)
  client.notice.choice('name', true)
  client.notice.blocked(3)
  client.notice.decide('accepted')
  await settle()
  const notice = sent.filter(e => e.event_properties.screen_id === 'pilot_notice')
  assert.deepEqual(notice.map(e => e.event_type),
    ['pilot_notice_viewed', A + 'Page Viewed', 'pilot_notice_choice_changed', 'pilot_notice_blocked_tap', 'pilot_notice_decided'])
  // Before the decision nothing identifies the browser: no user, device details or IP lookup.
  for (const e of notice) {
    assert.equal(e.user_id, undefined)
    assert.equal(e.event_properties.visitor_type, 'anonymous')
    assert.equal(e.event_properties.identity_scope, 'anonymous')
    for (const key of ['ip', 'platform', 'user_agent', 'language']) assert.ok(!(key in e), key)
  }
  assert.equal(new Set(notice.map(e => e.device_id)).size, 1)
  assert.deepEqual(notice.map(e => e.event_id), [1, 2, 3, 4, 5])
  assert.equal(notice[4].event_properties.decision, 'accepted')
  // The participation keeps the notice's device and session, and its numbering.
  advance(1000)
  assert.ok(client.setConsent(true, true))
  client.activate()
  await settle()
  const opened = events('service_opened')[0]
  assert.equal(opened.device_id, notice[0].device_id)
  assert.equal(opened.session_id, notice[0].session_id)
  assert.ok(opened.event_id > 5)
  assert.equal(opened.event_properties.visitor_type, 'guest')
  assert.equal(opened.ip, '$remote')
  assert.equal(opened.platform, 'Web')
  env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
  await settle()
  assert.equal(events('pilot_notice_exited').length, 0)
})

for (const member of [false, true]) {
  test(`${service} · a ${member ? 'member' : 'guest'} decision after 30 minutes cannot revive idle steps`, async t => {
    const { client, events, advance, sent } = fixture(t, { member })
    client.notice.start({ open: true, isConnected: true })
    client.notice.choice('age', true)
    advance(1800000)
    client.notice.decide('accepted')
    const resumedAt = Date.now()
    assert.ok(client.choice().save({ golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }, true))
    await until(() => events('service_opened').length > 0)
    const [opened] = events('service_opened')
    assert.equal(opened.session_id, resumedAt)
    const fresh = sent.filter(e => e.event_properties.screen_id === 'pilot_notice' && e.session_id === resumedAt)
    assert.deepEqual(fresh.map(e => e.event_type), ['pilot_notice_viewed', A + 'Page Viewed', 'pilot_notice_decided'])
    assert.deepEqual(fresh.map(e => e.event_id), [1, 2, 3])
    assert.ok(fresh.every(e => e.device_id === opened.device_id))
    if (member) assert.equal(events('pilot_notice_choice_changed').length, 0)
    else assert.notEqual(events('pilot_notice_choice_changed')[0].device_id, opened.device_id)
  })
}

test(`${service} · failed storage leaves the first notice able to record a later decline`, async t => {
  const { client, events, env } = fixture(t)
  const view = client.choice()
  client.notice.start({ open: true, isConnected: true })
  env.localStorage.setItem = () => { throw Error('full') }
  client.notice.decide('accepted')
  assert.equal(view.save({ golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }, true), false)
  client.notice.decide('declined')
  client.notice.stop()
  await settle()
  assert.deepEqual(events('pilot_notice_decided').map(e => e.event_properties.decision), ['accepted','declined'])
  assert.equal(events('pilot_notice_viewed').length, 1)
  assert.equal(events('service_opened').length, 0)
})

test(`${service} · a full deferred queue still ends with a decision after a failed save`, async t => {
  const { client, events, env, sent, advance } = fixture(t, { member: true })
  const view = client.choice()
  client.notice.start({ open: true, isConnected: true })
  for (let i = 0; i < 65; i++) client.notice.blocked(2)
  const value = { golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }
  const write = env.localStorage.setItem
  env.localStorage.setItem = () => { throw Error('full') }
  client.notice.decide('accepted')
  assert.equal(view.save(value, true), false)
  env.localStorage.setItem = write
  advance(1000)
  client.notice.decide('accepted')
  assert.equal(sent.length, 0)
  assert.ok(view.save(value, true))
  await until(() => events('service_opened').length > 0)
  const held = sent.filter(e => e.event_properties.screen_id === 'pilot_notice')
  assert.equal(held.length, 64)
  assert.deepEqual(held.map(e => e.event_id), Array.from({ length: 64 }, (_, i) => i + 1))
  assert.equal(held.at(-1).event_type, 'pilot_notice_decided')
  assert.equal(held.at(-1).time, Date.now())
  assert.ok(events('service_opened')[0].event_id > 64)
})

test(`${service} · a held notice recording ends for good when the page leaves its clean route`, async t => {
  const starts = [], stops = []
  const replay = {
    start(options) { starts.push(options); return Promise.resolve(true) },
    stop(match) { stops.push(match) },
    properties: () => ({}), syncPage() {}, hidden: () => false,
  }
  const { client, env, paint } = fixture(t, { replay })
  client.notice.start({ open: true, isConnected: true })
  await settle()
  await settle()
  const held = starts[0]
  assert.equal(held?.hold, true)
  assert.equal(held.allowed(), true)
  // An invitation route opens under the notice: everything held is discarded.
  env.location.hash = golf ? '#club=12345678' : '#invite=demo'
  env.dispatchEvent(new Event('hashchange'))
  await settle()
  assert.equal(held.allowed(), false)
  assert.deepEqual(stops, [{ deviceId: held.deviceId, sessionId: held.sessionId }])
  // Back on a clean route, the stopped recording stays closed. The session that
  // continues the notice records anew instead of adopting it.
  env.location.hash = ''
  env.dispatchEvent(new Event('hashchange'))
  assert.equal(held.allowed(), false)
  client.notice.decide('accepted')
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  await settle()
  const later = starts.find(options => !options.hold)
  assert.ok(later)
  assert.equal(later.deviceId, held.deviceId)
  assert.equal(held.allowed(), false)
})

test(`${service} · a first-visit notice that ends without joining discards its ID`, async t => {
  const { client, sent, values, advance } = fixture(t)
  client.notice.start({ open: true, isConnected: true })
  client.notice.decide('declined')
  client.notice.stop()
  values.set(declinedKey, '20261219-pilot-v3')
  await settle()
  const first = sent.filter(e => e.event_properties.screen_id === 'pilot_notice')
  assert.deepEqual(first.map(e => e.event_type), ['pilot_notice_viewed', A + 'Page Viewed', 'pilot_notice_decided'])
  // A later participation on the same page starts from a new ID.
  advance(1000)
  client.notice.start({ open: true, isConnected: true })
  client.notice.decide('accepted')
  assert.ok(client.setConsent(true, true))
  client.activate()
  await settle()
  const opened = sent.find(e => e.event_type === 'service_opened')
  assert.notEqual(opened.device_id, first[0].device_id)
  assert.notEqual(opened.session_id, first[0].session_id)
})

test(`${service} · members and declined browsers hold notice steps until they join`, async t => {
  const refused = fixture(t)
  refused.values.set(declinedKey, '20261219-pilot-v3')
  refused.client.notice.start({ open: true, isConnected: true })
  refused.client.notice.choice('stats', true)
  refused.client.notice.decide('declined')
  refused.client.notice.stop()
  await settle()
  assert.equal(refused.sent.length, 0)

  const member = fixture(t, { member: true })
  member.client.notice.start({ open: true, isConnected: true })
  member.client.notice.choice('stats', true)
  member.client.notice.blocked(2)
  member.client.notice.decide('accepted')
  await settle()
  assert.equal(member.sent.length, 0)
  member.advance(1000)
  assert.ok(member.client.setConsent(true, true))
  member.client.activate()
  await until(() => member.events('service_opened').length > 0)
  const opened = member.events('service_opened')[0]
  const held = member.sent.filter(e => e.event_properties.screen_id === 'pilot_notice')
  assert.deepEqual(held.map(e => e.event_type),
    ['pilot_notice_viewed', A + 'Page Viewed', 'pilot_notice_choice_changed', 'pilot_notice_blocked_tap', 'pilot_notice_decided'])
  assert.deepEqual(held.map(e => e.event_id), [1, 2, 3, 4, 5])
  for (const e of held) {
    assert.equal(e.user_id, email)
    assert.equal(e.event_properties.visitor_type, 'member')
    assert.equal(e.event_properties.identity_scope, 'member_app')
    assert.equal(e.device_id, opened.device_id)
    assert.equal(e.session_id, opened.session_id)
    assert.ok(e.time <= opened.time)
  }
  assert.ok(member.sent.indexOf(held.at(-1)) < member.sent.indexOf(opened))
  assert.ok(opened.event_id > 5)

  const exit = fixture(t)
  exit.client.notice.start({ open: true, isConnected: true })
  exit.env.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
  await settle()
  const [left] = exit.events('pilot_notice_exited')
  assert.equal(left.event_properties.page_state, 'cached')
  assert.equal(left.keepalive, true)
})

test(`${service} · flags use the assignment ID, track their own exposure and can stop autocapture`, async t => {
  const starts = [], stops = []
  const flags = { start(key, options) {
    starts.push(options)
    return { ready: Promise.resolve(), stop: () => stops.push(true),
      variant: flag => flag === 'pilot-autocapture-stop' ? { value: 'on', fallback: false } : undefined }
  } }
  const { client, paint, events, analytics } = fixture(t, { member: true, flags })
  assert.ok(client.setConsent(true, true))
  assert.ok(client.setEngagement(true))
  client.activate()
  await paint()
  await until(() => events('$exposure').length > 0)
  assert.equal(starts.length, 1)
  assert.match(starts[0].user.user_id, /^[a-f0-9]{64}$/)
  assert.notEqual(starts[0].user.user_id, email)
  assert.deepEqual(starts[0].flagKeys, ['pilot-autocapture-stop'])
  const [exposure] = events('$exposure')
  assert.deepEqual([exposure.event_properties.flag_key, exposure.event_properties.variant], ['pilot-autocapture-stop', 'on'])
  assert.equal(exposure.user_id, email)
  assert.ok(analytics.optOut.includes(true))
  assert.ok(client.setConsent(false))
  assert.equal(stops.length, 1)
})

for (const stopped of [false, true]) {
  test(service + (stopped ? ' · verified same-screen return honors a prior stop if flag lookup fails'
    : ' · verified same-screen return restores the SDK view without another visit'), async t => {
    let lookups = 0
    const flags = stopped ? { start() {
      return { ready: ++lookups === 1 ? Promise.resolve() : Promise.reject(new Error('offline')),
        variant: () => ({ value: 'on', fallback: false }), stop() {} }
    } } : undefined
    const { env, client, events, paint, analytics, advance } = fixture(t, { member: true, flags })
    let head
    client.bindConsentCloud(() => ({
      readConsent: async () => head,
      saveConsent: async (revision, value, since) => (head = { ...value, since, revision: revision + 1, time: Date.now() }),
    }))
    const grant = { golf: 0, baro: 0, link: false, [golf ? 'golf' : 'baro']: 15 }
    assert.ok(client.choice().save(grant, true))
    await settle()
    await paint()
    const [page] = events(A + 'Page Viewed')
    if (stopped) {
      assert.equal(page, undefined)
      assert.equal(events('$exposure').length, 1)
    } else assert.ok(page)
    env.document.hidden = true
    env.document.dispatchEvent(new Event('visibilitychange'))
    advance(61000)
    env.document.hidden = false
    env.document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    await paint()
    if (stopped) {
      // Deriving the flag identity uses the worker pool, which can finish
      // after the first paint. Wait for the actual lookup before counting.
      await until(() => lookups >= 2)
      await settle()
      assert.equal(lookups, 2)
      assert.equal(events('$exposure').length, 1)
      assert.equal(events('session_resumed').length, 1)
      assert.equal(events('session_started').length, 1)
      assert.equal(events(A + 'Page Viewed').length, 0)
      assert.equal(analytics.inits.length, 1)
      return
    }
    assert.equal(analytics.inits.length, 2)
    for (let i = 0; i < 3; i++) {
      await analytics.emit({ event_type: A + 'Element Clicked', time: Date.now(), event_properties: { [A + 'Element Tag']: 'button' } })
    }
    await settle()
    const clicks = events(A + 'Element Clicked')
    assert.equal(clicks.length, 3)
    assert.ok(clicks.every(e => e.event_properties[A + 'Page View ID'] === page.event_properties[A + 'Page View ID']))
    for (const name of ['screen_viewed', A + 'Page Viewed', 'session_started', 'session_resumed']) assert.equal(events(name).length, 1, name)
  })
}

for (const member of [true,false]) test(service + ' · timing starts at participation, independently of the notice · ' + member, async t => {
  let replayLink
  const replay = {
    start: async ({ deviceId, sessionId, hold, snapshotSent }) => {
      if (!hold) { replayLink = deviceId + '/' + sessionId; snapshotSent() }
      return true
    },
    properties: () => ({ [A + 'Session Replay ID']: replayLink }),
    stop: () => {},
  }
  const { client, events, paint, advance } = fixture(t, { member, replay })
  client.notice.start({ open: true, isConnected: true })
  advance(11000)
  client.notice.decide('accepted')
  assert.ok(client.setConsent(true, true))
  client.activate()
  await paint()
  for (const name of ['performance_measured', 'replay_snapshot_sent']) {
    assert.equal(events(name).length, 1, name)
    assert.equal(events(name)[0].event_properties.duration_band, 'under_1s')
    assert.equal(events(name)[0].session_id, events('pilot_notice_viewed')[0].session_id)
  }
})
