import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import totals from '../vendor/amplitude/totals.js'

// No network, clock waits, Firebase, or Analytics SDK. Keep both destinations
// separate even in tests: adding their values together double-counts guests.
async function browser({ app = 'golf', member = false, report = () => 200, storage = new Map(), gpc = false } = {}) {
  const listeners = new Map()
  const requests = []
  const env = {
    navigator: { onLine: true, globalPrivacyControl: gpc },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    document: { addEventListener() {}, querySelector() { return null } },
    addEventListener: (k, fn) => listeners.set(k, fn),
    MutationObserver: class { observe() {} },
    queueMicrotask,
    setTimeout: fn => fn, clearTimeout() {},
    requestAnimationFrame: fn => queueMicrotask(fn),
  }
  let eligible = true, onView, onSection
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
    const status = await report(scope)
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
    member(value) { member = value; instrument.start() },
    preference(value) { eligible = value; listeners.get('consentchange')() },
    hide() { listeners.get('pagehide')() },
  }
}

for (const app of ['golf', 'baro']) {
  test(app + ': guest first open, views, taps, exit and reload mirror the overall counts', async () => {
    const storage = new Map()
    const room = await browser({ app, storage })
    room.show()
    for (let i = 0; i < 2; i++) room.note('ui_clicked', { action_id: 'id:trialQuick', value: 'private' })
    room.note('ui_clicked', { action_id: 'private', click_target: 'other' })
    room.note('private')
    room.hide()
    room.hide()
    const guest = room.sum('guestCounters')
    assert.deepEqual(guest, room.sum('counters'))
    assert.equal(room.requests.length, 2)
    for (const key of ['event_first_open', 'screen_home', 'event_control_viewed', 'view_id_trialQuick',
      'content_today', 'reach_ui_clicked', 'action_other', 'event_page_exited']) assert.equal(guest[key], 1, key)
    assert.equal(guest.event_ui_clicked, 3)
    assert.equal(guest.action_id_trialQuick, 2)
    for (const { url, init, scope, writes } of room.requests) {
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
    assert.equal(reload.sum('guestCounters').event_page_open, 1)
    assert.equal(reload.sum('guestCounters').event_first_open, undefined)
  })
}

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
  const all = r.sum('counters')
  assert.equal(all.event_workout_started, 1)
  assert.equal(all.event_trial_to_workout, undefined)
  assert.equal(all.event_control_viewed, 2)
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
  assert.equal(member.sum('guestCounters').event_trial_to_workout, undefined)
  assert.equal(member.sum('guestCounters').event_first_open, undefined)
  assert.equal(member.sum('guestCounters').event_workout_started, 1)
})

test('guest path denial cannot interrupt existing counters or initiate retries', async () => {
  const r = await browser({ report: scope => scope === 'guestCounters' ? 403 : 200 })
  r.flush()
  await settle()
  r.flush()
  assert.equal(r.requests.length, 2)
  assert.equal(r.sum('counters').event_first_open, 1)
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
  assert.equal(r.sum('counters').event_first_open, 1)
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
    assert.equal(sum.event_first_open, 1)
    assert.equal(sum.event_workout_started, undefined)
    assert.equal(sum.event_trial_completed, undefined)
  }
})

test('concurrent keepalive bodies stay under 64 KiB and drain on hide', async () => {
  let release
  const blocked = new Promise(resolve => { release = resolve })
  const r = await browser({ report: () => blocked })
  for (let i = 0; i < 270; i++) {
    const key = 'many_' + i
    r.product.events.add(key)
    r.note(key)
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

test('club controls and areas accept only the signal-specific allowlist, without duplicating raw taps', async () => {
  const r = await browser()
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
  for (const scope of ['counters', 'guestCounters']) {
    const sum = r.sum(scope)
    assert.deepEqual(Object.fromEntries(Object.entries(sum).filter(([k]) => /^job/.test(k))),
      { jobtap_wedge_assist: 1, jobview_tap_work: 1, jobarea_fit: 1 })
    for (const name of Object.keys(options)) assert.equal(sum['event_' + name], 1)
    assert.equal(sum.event_ui_clicked, undefined)
    assert.equal(sum.event_control_viewed, undefined)
  }
  for (const request of r.requests) assert.equal(request.init.body.includes('secret'), false)
})
