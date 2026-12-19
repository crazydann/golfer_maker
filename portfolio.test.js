'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const portfolio = require('./assets/portfolio.js')
const uid = 'demoSharedMember01'
const verified = 'verified+player@example.test'
const expected = '8b23d8c5374605f8229100d40884c5d040b3440fba42b298965cee27af847fa1'
const project = { projectKey: 'only-this-game', region: 'US' }

function fixture(settings = project, origin = 'https://crazydann.github.io') {
  const entries = new Map([['gm-session', uid]])
  const sent = []
  const env = {
    location: { origin, pathname: '/golfer_maker/', hash: '#match=do-not-share' },
    navigator: { onLine: true },
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: key => entries.get(key),
      setItem: (key, value) => entries.set(key, value),
      removeItem: key => entries.delete(key),
    },
    fetch: async (url, request) => {
      sent.push({ url, ...request, body: JSON.parse(request.body) })
      return { ok: true }
    },
  }
  const auth = { current: uid }
  return { client: portfolio.create(settings, () => auth.current, env, undefined, id => id === auth.current ? verified : null), auth, entries, sent, env }
}

test('the legacy pseudonym matches the shared UTF-8 vector and rejects an email as UID', async () => {
  assert.equal(await portfolio.userId(uid), expected)
  assert.notEqual(await portfolio.userId(uid.toLowerCase()), expected)
  await assert.rejects(portfolio.userId('private@example.test'))
  await assert.rejects(portfolio.userId(null))
})

test('unconfigured, development, guest, unconsented and stale profiles send nothing', async () => {
  for (const f of [fixture({ ...project, projectKey: '' }), fixture(project, 'http://localhost'),
    fixture({ ...project, region: 'unknown' })]) {
    assert.equal(f.client.available(), false)
    assert.equal(f.client.setConsent(true), false)
    assert.equal(await f.client.record('golfer_created'), false)
    assert.deepEqual(f.sent, [])
  }
  const { client, auth, sent } = fixture()
  assert.equal(await client.record('service_opened'), false)
  auth.current = null
  assert.equal(client.available(), false)
  auth.current = 'anotherMember'
  assert.equal(client.setConsent(true), false)
  assert.deepEqual(sent, [])
})

test('member delivery pauses when the settings UI or only the active receipt becomes unreadable', async () => {
  for (const fault of ['controls', 'storage']) {
    const { client, env, sent, entries } = fixture({ ...project, participationSessionKey: 'gm-session' })
    const controls = { open() {}, pending() {}, links() {} }
    const get = env.localStorage.getItem
    env.ConsentCenter = controls
    env.navigator.onLine = false
    assert.ok(client.choice().save({ golf: 15, baro: 0, link: false }, true))
    assert.ok(client.localParticipation(uid))
    env.navigator.onLine = true
    assert.ok(await client.record('training_claimed'))
    const receipt = 'portfolio.choice.v3.' + uid
    const saved = entries.get(receipt)
    const pending = client.record('training_claimed')
    if (fault === 'controls') env.ConsentCenter = undefined
    else env.localStorage.getItem = key => {
      if (key === receipt) throw new Error('unavailable')
      return get(key)
    }
    assert.equal(client.participationIssue(), fault)
    assert.equal(await pending, false)
    assert.equal(client.localParticipation(uid), false)
    assert.equal(client.deliveryReady() || client.replayEnabled() || client.engagementEnabled(), false)
    assert.equal(client.choice(), null)
    env.ConsentCenter = controls
    env.localStorage.getItem = get
    assert.equal(await client.record('training_claimed'), false, 'recovery requires a fresh page')
    assert.equal(sent.length, 1)
    assert.equal(entries.get(receipt), saved)
  }
})

test('one destination, one foreground event and only allowlisted non-personal properties', async () => {
  const { client, sent, env } = fixture()
  assert.equal(client.setConsent(true), true)
  assert.equal(sent.length, 0)
  await client.record('service_opened')
  await client.record('service_opened')
  await client.record('unknown_event')
  env.navigator.standalone = true
  await client.record('training_claimed', { email: 'x@y.test', room: env.location.hash })
  assert.equal(sent.length, 2)
  const delivery = sent[1]
  assert.equal(delivery.url, 'https://api2.amplitude.com/2/httpapi')
  assert.equal(delivery.credentials, 'omit')
  assert.equal(delivery.referrerPolicy, 'no-referrer')
  assert.equal(delivery.body.api_key, project.projectKey)
  assert.equal(delivery.body.events.length, 1)
  const event = delivery.body.events[0]
  assert.equal(event.user_id, verified)
  assert.equal(event.event_type, 'training_claimed')
  assert.deepEqual(event.event_properties, { service: 'golfer-maker', schema_version: 1, display_mode: 'standalone',
    entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app' })
  assert.notEqual(event.insert_id, sent[0].body.events[0].insert_id)
  assert.match(event.device_id, /^[a-f0-9-]{36}$/)
  assert.equal(event.device_id, sent[0].body.events[0].device_id)
  assert.equal(event.session_id, sent[0].body.events[0].time)
  assert.doesNotMatch(JSON.stringify(sent), /demoSharedMember01|x@y|do-not-share|#match/)
})

test('directory impressions and outcomes exclude signup controls, disclosure choices and player details', async () => {
  const { client, env, sent } = fixture()
  const events = ['golfer_listing_offered', 'golfer_directory_empty', 'golfer_profile_published',
    'golfer_profile_hidden', 'golfer_publish_failed']
  const details = { nickname: '비공개', uid, listed: true, basic: true, count: 2, stats: false, ghost: null }
  for (const event of events) assert.equal(await client.record(event, details), false)
  assert.equal(client.setConsent(true), true)
  env.document = { querySelector: () => null }
  for (const id of ['id:member-listing', 'id:golf-query', 'do:golfListMe:' + uid]) {
    assert.equal(await client.record('control_activated', id), false)
  }
  for (const event of events) assert.equal(await client.record(event, details), true)
  assert.equal(sent.length, events.length)
  for (const { body } of sent) {
    assert.deepEqual(body.events[0].event_properties, { service: 'golfer-maker', schema_version: 1,
      display_mode: 'browser', screen_id: 'home', entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app' })
  }
})

test('saved match choices are fixed options captured at action time and excluded from other events', async () => {
  const { client, sent } = fixture()
  const hole = 'match_hole_played'
  const legacy = { mode: 'link', strategy: 'safe', use_focus: false, match_rules: 'legacy', match_format: 'stroke' }
  const options = { mode: 'online', strategy: 'bold', use_focus: true, match_rules: 'course', match_format: 'tactical' }
  assert.equal(await client.record(hole, options), false)
  assert.equal(client.setConsent(true), true)
  const privateValues = { name: '골퍼', score: -1, room: '#match=private', level: 35 }
  const details = { ...legacy, ...privateValues }
  const first = client.record(hole, details)
  Object.assign(details, options)
  assert.equal(await first, true)
  assert.equal(await client.record(hole, details), true)
  assert.equal(await client.record(hole, { mode: 'raw@private', strategy: ['safe'],
    match_rules: { toJSON: () => 'legacy' }, use_focus: 'true' }), true)
  assert.equal(await client.record(hole, Object.create(legacy)), true)
  assert.equal(await client.record('online_round_completed', details), true)
  const result = { mode: 'link', result_band: 'win', match_rules: 'course', match_format: 'tactical' }
  assert.equal(await client.record('match_result_viewed', { ...details, ...result }), true)
  assert.equal(await client.record('match_result_viewed', { result_band: '73:68', match_format: '#private' }), true)
  const shared = { service: 'golfer-maker', schema_version: 1, display_mode: 'browser',
    entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app' }
  assert.deepEqual(sent.map(r => r.body.events[0].event_properties), [
    { ...shared, ...legacy }, { ...shared, ...options }, shared, shared, shared,
    { ...shared, ...result }, shared,
  ])
  assert.equal(client.setConsent(false), true)
  assert.equal(await client.record(hole, details), false)
  assert.equal(sent.length, 7)
})

test('club games share the consent gate and send only reviewed actions and settled changes', async () => {
  const { client, sent, env } = fixture()
  const signal = action => portfolio.clubJob(client, action)
  assert.equal(await signal('work_view'), false)
  assert.equal(await portfolio.clubControlViewed(client, 'tap_item'), false)
  assert.equal(client.setConsent(true), true)
  for (const invalid of [null, 42, ['tap_fit'], { toString: () => 'gear_bought' },
    'job_0_complete', 'job_6_paid', 'job_1_paid:100', 'tap_abc@example.test', 'private_view',
    'putt_42', 'club_3_upgrade', 'caddie_used#token', 'tap_reset', 'constructor']) {
    assert.equal(await signal(invalid), false)
    assert.equal(await portfolio.clubControlViewed(client, invalid), false)
  }
  assert.equal(sent.length, 0)
  const { defined } = require('./analytics/properties.json')
  const shared = { service: 'golfer-maker', schema_version: 1, display_mode: 'browser',
    entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app' }
  async function check(action, event, props = {}) {
    const before = sent.length
    assert.equal(await signal(action), true, action)
    assert.equal(sent.length, before + 1)
    const entry = sent.at(-1).body.events[0]
    assert.equal(entry.event_type, event)
    assert.deepEqual(entry.event_properties, { ...shared, ...props })
  }
  for (const job_area of defined.job_area) await check(job_area + '_view', 'club_job_viewed', { job_area })
  for (const job_control of defined.job_control) await check(job_control, 'club_job_action', { job_control })
  for (const job_control of defined.job_control) {
    assert.equal(await portfolio.clubControlViewed(client, job_control), true)
    const [entry] = sent.at(-1).body.events
    assert.equal(entry.event_type, 'club_job_control_viewed')
    assert.deepEqual(entry.event_properties, { ...shared, job_control })
  }
  for (const [i, job_kind] of defined.job_kind.entries()) {
    const prefix = 'job_' + i + '_'
    await check(prefix + 'start', 'club_job_started', { job_kind })
    await check(prefix + 'exit', 'club_job_cancelled', { job_kind })
    for (const job_reward of defined.job_reward) {
      await check(prefix + job_reward, 'club_job_completed', { job_kind, job_reward })
    }
  }
  for (const signal of ['drive_land', 'putt_sunk', 'putt_missed', 'hole_water', 'hole_bunker', 'hole_miss', 'hole_green']) {
    await check(signal, 'club_job_feedback', { job_kind: signal.split('_')[0] })
  }
  for (const caddie_change of defined.caddie_change) {
    await check('caddie_' + caddie_change, 'club_caddie_changed', { caddie_change })
  }
  for (const equipment_change of defined.equipment_change) {
    const actions = equipment_change === 'club_upgraded'
      ? ['club_0_upgrade', 'club_1_upgrade', 'club_2_upgrade'] : [equipment_change]
    for (const action of actions) await check(action, 'club_equipment_changed', { equipment_change })
  }
  await check('load_failed', 'club_job_load_failed')
  await check('save_failed', 'club_job_save_failed')
  const forged = { job_reward: '10G', job_kind: 'private', job_control: 'tap_back',
    score: 42, level: 10, balance: 100, equipment_change: 'gear_bought', email: 'private@example.test' }
  assert.equal(await client.record('club_job_completed', forged), true)
  assert.deepEqual(sent.at(-1).body.events[0].event_properties, shared)
  const before = sent.length
  env.navigator.onLine = false
  assert.equal(await signal('job_3_paid'), false)
  env.navigator.onLine = true
  const pending = signal('job_3_paid')
  client.setConsent(false)
  assert.equal(await pending, false)
  assert.equal(await signal('tap_store'), false)
  assert.equal(sent.length, before)
})

test('sound settings, online matches and tours send only approved categories and drop malformed or inherited fields', async () => {
  const { client, sent } = fixture()
  client.setConsent(true)
  const events = [
    ['shot_setup_changed', 'shot_stage', ['approach', 'putt']],
    ['tour_setup_changed', 'shot_stage', ['tour_approach', 'tour_putt']],
    ['shot_setup_cancelled', 'shot_stage', ['approach', 'putt', 'tour_approach', 'tour_putt']],
    ['shot_setup_cancelled', 'control_type', ['aim', 'power']],
    ['shot_setup_cancelled', 'gesture_type', ['drag', 'slider']],
    ...['shot_setup_changed', 'tour_setup_changed'].flatMap(name => [
      [name, 'gesture_type', ['button', 'drag', 'slider', 'keyboard']],
      [name, 'control_type', ['aim', 'power', 'club', 'shape', 'reset']],
      [name, 'adjustment_reversed', [false, true]],
    ]),
    ['audio_preferences_changed', 'audio_channel', ['master', 'music', 'effects']],
    ['audio_preferences_changed', 'audio_level', ['off', 'on', 'low', 'medium', 'high']],
    ['online_filter_selected', 'room_filter', ['all', 'playing', 'waiting', 'finished']],
    ['online_status_viewed', 'room_status', ['playing', 'waiting', 'finished', 'syncing', 'inviting']],
    ...['tour_setup_viewed', 'tour_round_started', 'tour_round_completed'].map(name =>
      [name, 'tour_type', ['career', 'daily', 'friendly', 'duel', 'weekly', 'ghost']]),
    ['ghost_settled', 'result_band', ['win', 'loss', 'tie']],
    ['arena_settled', 'result_band', ['win', 'loss', 'tie']],
    ['tour_round_resumed', 'half', ['front', 'back']],
    ['tour_round_exited', 'half', ['front', 'back']],
    ['tour_hole_completed', 'hole_index', Array.from({ length: 18 }, (_, i) => i + 1)],
    ['tour_shot_played', 'shot_route', ['safe', 'attack', 'none']],
    ['tour_hole_completed', 'half', ['front', 'back']],
    ['tour_shot_played', 'par', [3, 4, 5]],
    ['tour_putt_played', 'putt_mode', ['direct', 'auto']],
    ['tour_comparison_viewed', 'result_band', ['win', 'loss', 'tie']],
  ]
  const shared = { service: 'golfer-maker', schema_version: 1, display_mode: 'browser',
    entry_type: 'unmarked', visitor_type: 'member', identity_scope: 'member_app' }
  for (const [event, key, allowed] of events) {
    for (const value of [...allowed, 0, 19, '4', 'private-value', [allowed[0]], { toJSON: () => allowed[0] }]) {
      const detail = { tour_type: 'career', putt_mode: 'direct', result_band: 'win', seed: 999, [key]: value }
      assert.equal(await client.record(event, detail), true)
      assert.deepEqual(sent.at(-1).body.events[0].event_properties,
        allowed.includes(value) ? { ...shared, [key]: value } : shared)
    }
    assert.equal(await client.record(event, Object.create({ [key]: allowed[0] })), true)
    assert.deepEqual(sent.at(-1).body.events[0].event_properties, shared)
  }
})

test('revocation, sign-out and account changes cancel pending events without carrying consent', async () => {
  const { client, entries, sent, auth } = fixture()
  client.setConsent(true)
  const during = client.record('link_round_completed')
  client.setConsent(false)
  assert.equal(await during, false)
  client.setConsent(true)
  const signedOut = client.record('online_round_completed')
  client.reset()
  assert.equal(await signedOut, false)
  const switched = client.record('friend_accepted')
  auth.current = 'newAccount'
  entries.set('gm-session', auth.current)
  assert.equal(await switched, false)
  assert.equal(client.consent(), false)
  await client.record('service_opened')
  assert.deepEqual(sent, [])
})

test('offline play, inaccessible storage and transport failure never interrupt gameplay', async () => {
  const { client, sent, env } = fixture({ ...project, region: 'EU' })
  client.setConsent(true)
  env.navigator.onLine = false
  assert.equal(await client.record('match_invitation_sent'), false)
  env.navigator.onLine = true
  assert.equal(await client.record('golfer_created'), true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://api.eu.amplitude.com/2/httpapi')
  env.fetch = () => { throw Error('offline') }
  assert.equal(await client.record('friend_accepted'), false)
  env.localStorage.getItem = () => { throw Error('storage') }
  assert.equal(await client.record('training_claimed'), false)
})
