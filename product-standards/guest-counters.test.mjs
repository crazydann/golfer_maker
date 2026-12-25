import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import totals from '../vendor/amplitude/totals.js'

// No network, clock waits, Firebase, or Analytics SDK. Assert the destination
// for every observation, including attempts rejected by the mock transport.
async function browser({ app = 'golf', member = false, report = () => 200, storage = new Map(),
  gpc = false, eligible = true, locks } = {}) {
  const listeners = new Map()
  const requests = []
  const env = {
    navigator: { onLine: true, globalPrivacyControl: gpc, locks },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    document: { addEventListener() {}, querySelector() { return null } },
    addEventListener: (k, fn) => listeners.set(k, fn),
    MutationObserver: class { observe() {} },
    queueMicrotask,
    setTimeout: fn => fn, clearTimeout() {},
    requestAnimationFrame: fn => queueMicrotask(fn),
  }
  let onView, onSection
  const product = {
    screen: () => 'home', screens: new Set(['home']),
    events: new Set(['ui_clicked', 'control_viewed', 'content_viewed', 'screen_viewed', 'session_started',
      'service_opened', 'session_backgrounded', 'page_exited', 'trial_completed', 'workout_started', 'workout_completed']),
    actions: new Set(['id:trialQuick']),
    views: {
      sections: ['today'],
      observe(win, product, visible, view, section) {
        onView = view
        onSection = section
        return { sync() {}, stop() {} }
      },
    },
  }
  const send = async (url, init) => {
    const { writes } = JSON.parse(init.body)
    const scope = writes[0].update.name.split('/').at(-2)
    requests.push({ url, init, scope, writes })
    const status = await report(scope, writes.map(w => w.update.name.split('/').at(-1)))
    return { ok: status === 200, status }
  }
  const instrument = totals.install(env, product, app, () => eligible, send, () => !member)
  await settle()
  function sum(scope) {
    const result = {}
    for (const r of requests.filter(r => r.scope === scope)) {
      for (const w of r.writes) {
        const key = w.update.name.split('/').at(-1)
        result[key] = (result[key] || 0) + Number(w.updateTransforms[0].increment.integerValue)
      }
    }
    return result
  }
  return {
    product, requests, sum, ...instrument,
    show: () => { onView({ action_id: 'id:trialQuick' }); onSection({ section_id: 'today' }) },
    online(value) { env.navigator.onLine = value; if (value) listeners.get('online')() },
    member(value) { member = value; instrument.start() },
    preference(value) { eligible = value; listeners.get('consentchange')() },
    hide() { listeners.get('pagehide')() },
    resume() { listeners.get('pageshow')() },
  }
}

function guestOnly(room, retention = {}) {
  const guest = room.sum('guestCounters')
  assert.deepEqual(room.sum('counters'), {})
  assert.deepEqual(Object.fromEntries(Object.entries(guest).filter(([k]) => k.startsWith('guest_'))), retention)
  assert.equal(guest.event_page_open, 1)
  return guest
}

for (const app of ['golf', 'baro']) {
  test(app + ': first open, views, taps, exit and reload write only to the current role', async () => {
    const storage = new Map()
    const room = await browser({ app, storage })
    const member = await browser({ app, member: true })
    for (const visitor of [room, member]) {
      visitor.show()
      for (let i = 0; i < 2; i++) visitor.note('ui_clicked', { action_id: 'id:trialQuick', value: 'private' })
      visitor.note('ui_clicked', { action_id: 'private', click_target: 'other' })
      visitor.note('private')
      visitor.hide()
      visitor.hide()
    }
    const guest = guestOnly(room, { guest_new_browser: 1 })
    assert.deepEqual(member.sum('guestCounters'), {})
    assert.deepEqual(guest, { ...member.sum('counters'), guest_new_browser: 1 })
    assert.equal(room.requests.length, 2)
    assert.equal(member.requests.length, 1)
    for (const key of ['event_first_open', 'screen_home', 'event_control_viewed', 'view_id_trialQuick',
      'content_today', 'reach_ui_clicked', 'action_other', 'event_page_exited']) assert.equal(guest[key], 1, key)
    assert.equal(guest.event_ui_clicked, 3)
    assert.equal(guest.action_id_trialQuick, 2)
    for (const { url, init, scope, writes } of [...room.requests, ...member.requests]) {
      assert.equal(url, 'https://firestore.googleapis.com/v1/projects/golfer-maker-mvp/databases/(default)/documents:commit')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.referrerPolicy, 'no-referrer')
      assert.deepEqual(init.headers, { 'Content-Type': 'application/json' })
      assert.equal(init.keepalive, true)
      assert.equal(init.body.includes('private'), false)
      for (const w of writes) assert.ok(w.update.name.includes('/' + scope + '/'))
    }
    const reload = await browser({ app, storage })
    reload.hide()
    assert.equal(guestOnly(reload).event_first_open, undefined)
    assert.equal(reload.requests.length, 1)
  })

  test(app + ': exact guest return days use only first and last local KST days, not visit IDs', async t => {
    const storage = new Map()
    const first = Date.parse('2026-12-01T23:59:59+09:00')
    let now = first
    t.mock.method(Date, 'now', () => now)
    const days = 'product.guestDays.' + app
    const origin = Math.floor((first + 32400000) / 86400000)
    for (const offset of [0, 1, 2, 6, 7, 8, 27, 28, 29]) {
      now = offset ? first + 1000 + (offset - 1) * 86400000 : first
      const r = await browser({ app, storage })
      r.hide()
      const wanted = offset === 0 ? { guest_new_browser: 1 } : { guest_returning_browser: 1 }
      if ([1,7,28].includes(offset)) wanted['guest_retained_d' + offset] = 1
      guestOnly(r, wanted)
      assert.deepEqual(JSON.parse(storage.get(days)), { first: origin, last: origin + offset })
      const reload = await browser({ app, storage })
      reload.hide()
      guestOnly(reload)
    }
    assert.deepEqual([...storage.keys()].sort(), [days, 'product.opened.' + app])
  })
}

test('legacy first-open marker never starts a new cohort, app keys are independent', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const storage = new Map([['product.opened.golf', '1']])
  for (let i = 0; i < 2; i++) {
    const legacy = await browser({ storage })
    legacy.hide()
    guestOnly(legacy, i === 0 ? {} : { guest_returning_browser: 1 })
    assert.equal(JSON.parse(storage.get('product.guestDays.golf')).first, null)
    now += 86400000
  }
  const other = await browser({ storage, app: 'baro' })
  other.hide()
  assert.equal(other.sum('guestCounters').guest_new_browser, 1)
})

test('resume and foreground interaction on a new day each account for that day only once', async t => {
  let now = Date.parse('2026-12-01T23:59:59+09:00')
  t.mock.method(Date, 'now', () => now)
  const r = await browser()
  r.hide()
  now += 1000
  r.resume()
  r.hide()
  r.resume()
  r.flush()
  now += 6 * 86400000
  r.note('trial_completed')
  r.hide()
  assert.equal(r.sum('guestCounters').guest_new_browser, 1)
  assert.equal(r.sum('guestCounters').guest_returning_browser, 2)
  assert.equal(r.sum('guestCounters').guest_retained_d1, 1)
  assert.equal(r.sum('guestCounters').guest_retained_d7, 1)
})

test('an older rule can reject just the retention batch, leaving normal events intact', async () => {
  const denied = []
  const r = await browser({ report: (scope, keys) => {
    if (!keys.some(k => k.startsWith('guest_'))) return 200
    denied.push([scope, keys])
    return 403
  } })
  r.flush()
  await settle()
  r.flush()
  assert.deepEqual(denied, [['guestCounters', ['guest_new_browser']]])
  guestOnly(r, { guest_new_browser: 1 })
  assert.equal(r.requests.length, 2)
})

test('same-day tabs share a local day lock and opting out cancels a pending lock', async () => {
  const storage = new Map()
  const waiting = []
  const locks = { request: (name, fn) => new Promise(resolve => waiting.push(() => resolve(fn()))) }
  const first = await browser({ storage, locks })
  const second = await browser({ storage, locks })
  first.hide()
  waiting.shift()()
  waiting.shift()()
  second.hide()
  assert.equal(first.sum('guestCounters').guest_new_browser, 1)
  guestOnly(second)
  const stopped = await browser({ storage, locks })
  stopped.preference(false)
  waiting.shift()()
  stopped.hide()
  assert.ok(!storage.has('product.guestDays.golf'))
  assert.deepEqual(stopped.requests, [])
})

test('no day history or retention calls for members, GPC, stop preference or decline', async () => {
  for (const options of [{member:true}, {gpc:true}, {eligible:false}, {stop:true}]) {
    const storage = new Map(options.stop ? [['product.totals.off.golf', '1']] : [])
    const r = await browser({ storage, ...options })
    r.hide()
    assert.deepEqual(r.sum('guestCounters'), {})
    assert.ok(!storage.has('product.guestDays.golf'))
  }
  const storage = new Map()
  const r = await browser({ storage })
  assert.ok(storage.has('product.guestDays.golf'))
  r.preference(false)
  assert.ok(!storage.has('product.guestDays.golf'))
  r.flush()
  assert.deepEqual(r.requests, [])
  r.preference(true)
  r.hide()
  assert.deepEqual(r.sum('counters'), {})
  assert.deepEqual(r.sum('guestCounters'), {event_session_started: 1, reach_session_started: 1,
    event_session_backgrounded: 1, reach_session_backgrounded: 1, event_page_exited: 1, reach_page_exited: 1})
  assert.equal(JSON.parse(storage.get('product.guestDays.golf')).first, null)
})

test('switching roles cannot move pending counts, exposures or prior funnel steps', async () => {
  const r = await browser()
  r.show()
  r.note('trial_completed')
  r.member(true)
  r.show()
  r.note('workout_started')
  r.note('workout_completed')
  r.flush()
  const guest = r.sum('guestCounters')
  const signedIn = r.sum('counters')
  assert.equal(signedIn.event_workout_started, 1)
  assert.equal(signedIn.event_trial_to_workout, undefined)
  assert.equal(signedIn.event_control_viewed, 1)
  assert.equal(signedIn.event_trial_completed, undefined)
  assert.equal(signedIn.event_first_open, undefined)
  assert.equal(guest.event_control_viewed, 1)
  assert.equal(guest.event_trial_completed, 1)
  assert.equal(guest.event_workout_started, undefined)
  assert.equal(guest.event_workout_completed, undefined)

  const member = await browser({ member: true })
  member.note('trial_completed')
  member.flush()
  assert.deepEqual(member.sum('guestCounters'), {})
  member.member(false)
  member.note('workout_started')
  member.hide()
  assert.equal(member.sum('counters').event_workout_started, undefined)
  assert.equal(member.sum('counters').event_trial_completed, 1)
  assert.equal(member.sum('guestCounters').event_trial_to_workout, undefined)
  assert.equal(member.sum('guestCounters').event_first_open, undefined)
  assert.equal(member.sum('guestCounters').event_workout_started, 1)
  assert.equal(member.sum('guestCounters').guest_new_browser, undefined)
  assert.equal(member.sum('guestCounters').guest_returning_browser, undefined)
})

test('guest path denial never falls back to member counters or initiates retries', async () => {
  const r = await browser({ report: scope => scope === 'guestCounters' ? 403 : 200 })
  r.flush()
  await settle()
  r.flush()
  assert.equal(r.requests.length, 2)
  assert.equal(guestOnly(r, { guest_new_browser: 1 }).event_first_open, 1)
})

test('only the rejected path retries after 429, even after a role change', async () => {
  let reject = true
  const r = await browser({ report: scope => reject && scope === 'guestCounters' ? 429 : 200 })
  r.flush()
  await settle()
  reject = false
  r.member(true)
  r.note('trial_completed')
  r.hide()
  assert.equal(r.sum('counters').event_first_open, undefined)
  assert.equal(r.sum('counters').event_trial_completed, 1)
  assert.equal(r.sum('guestCounters').event_first_open, 2) // one failed request, one retry
  assert.equal(r.sum('guestCounters').event_trial_completed, undefined)
})

test('opt-out cancels pending and late retries on both paths, GPC blocks both', async () => {
  const off = await browser({ gpc: true })
  off.note('workout_started')
  off.hide()
  assert.deepEqual(off.requests, [])
  let release
  const blocked = new Promise(resolve => { release = resolve })
  const r = await browser({ report: () => blocked })
  r.member(true)
  r.note('ui_clicked')
  r.flush()
  r.note('workout_started')
  r.preference(false)
  r.note('trial_completed')
  r.preference(true)
  release(429)
  await settle()
  r.flush()
  for (const scope of ['counters', 'guestCounters']) {
    const sum = r.sum(scope)
    assert.equal(sum.event_first_open, scope === 'guestCounters' ? 1 : undefined)
    assert.equal(sum.event_ui_clicked, scope === 'counters' ? 1 : undefined)
    assert.equal(sum.event_workout_started, undefined)
    assert.equal(sum.event_trial_completed, undefined)
  }
})

test('reconnecting after a role change sends each queued observation only to its original bucket', async () => {
  const r = await browser()
  r.online(false)
  r.show()
  r.note('ui_clicked', { action_id: 'id:trialQuick' })
  r.flush()
  r.member(true)
  r.note('workout_started')
  r.flush()
  assert.deepEqual(r.requests, [])
  r.online(true)
  await settle()
  r.flush()
  assert.equal(r.sum('guestCounters').action_id_trialQuick, 1)
  assert.equal(r.sum('guestCounters').event_control_viewed, 1)
  assert.equal(r.sum('guestCounters').event_workout_started, undefined)
  assert.equal(r.sum('counters').event_workout_started, 1)
  assert.equal(r.sum('counters').event_ui_clicked, undefined)
  assert.equal(r.sum('counters').event_control_viewed, undefined)
})

test('a foreground flush drains a burst beyond both Firestore batch and increment limits', async () => {
  const r = await browser()
  for (let i = 0; i < 120; i++) {
    const key = 'button_' + i
    r.product.actions.add(key)
    r.note('ui_clicked', { action_id: key })
  }
  for (let i = 0; i < 501; i++) r.note('ui_clicked', { action_id: 'id:trialQuick' })
  r.flush()
  await settle()
  const totals = guestOnly(r, { guest_new_browser: 1 })
  assert.equal(totals.event_ui_clicked, 621)
  assert.equal(totals.action_id_trialQuick, 501)
  assert.equal(totals.reach_ui_clicked, 1)
  for (let i = 0; i < 120; i++) assert.equal(totals['action_button_' + i], 1)
  for (const { writes } of r.requests) {
    assert.ok(writes.length <= 90)
    for (const write of writes) assert.ok(Number(write.updateTransforms[0].increment.integerValue) <= 500)
  }
})

test('concurrent keepalive bodies stay under 64 KiB and drain on hide', async () => {
  let release
  const blocked = new Promise(resolve => { release = resolve })
  const r = await browser({ report: () => blocked })
  for (const member of [false, true]) {
    r.member(member)
    for (let i = 0; i < 270; i++) {
      const key = 'many_' + i
      r.product.events.add(key)
      r.note(key)
    }
  }
  r.flush()
  r.hide()
  assert.ok(r.requests.reduce((n, req) => n + Buffer.byteLength(req.init.body), 0) <= 65536)
  release(200)
  await settle()
  for (const scope of ['counters', 'guestCounters']) {
    for (const req of r.requests.filter(req => req.scope === scope)) assert.ok(req.writes.length <= 90)
    const sum = r.sum(scope)
    for (let i = 0; i < 270; i++) assert.equal(sum['event_many_' + i], 1)
  }
})

for (const member of [false, true]) test('club controls and areas use only their own allowlist, member=' + member, async () => {
  const r = await browser({ member })
  const options = r.product.eventOptions = {
    club_job_action: { job_control: ['wedge_assist'] },
    club_job_control_viewed: { job_control: ['tap_work'] },
    club_job_viewed: { job_area: ['fit'] },
  }
  for (const name of Object.keys(options)) r.product.events.add(name)
  r.note('club_job_action', { job_control: 'wedge_assist' })
  r.note('club_job_control_viewed', { job_control: 'tap_work' })
  r.note('club_job_viewed', { job_area: 'fit' })
  for (const name of Object.keys(options)) {
    r.note(name, { job_control: 'secret', job_area: 'secret' })
    r.note(name, { job_control: 'wedge-assist', job_area: ['fit'] })
    r.note(name)
  }
  r.note('club_job_action', { job_control: 'tap_work' })
  r.note('club_job_control_viewed', { job_area: 'fit' })
  r.hide()
  assert.deepEqual(r.sum(member ? 'guestCounters' : 'counters'), {})
  const sum = r.sum(member ? 'counters' : 'guestCounters')
  assert.deepEqual(Object.fromEntries(Object.entries(sum).filter(([k]) => /^job/.test(k))),
    { jobtap_wedge_assist: 1, jobview_tap_work: 1, jobarea_fit: 1 })
  for (const name of Object.keys(options)) assert.equal(sum['event_' + name], 1)
  assert.equal(sum.event_ui_clicked, undefined)
  assert.equal(sum.event_control_viewed, undefined)
  for (const request of r.requests) assert.equal(request.init.body.includes('secret'), false)
})
