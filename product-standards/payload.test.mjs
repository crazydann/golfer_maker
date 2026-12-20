import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { service, events } = require('../analytics/events.json')
const { protocol: { app_version } } = require('../analytics/properties.json')
assert.match(app_version, /^\d+(?:\.\d+)+$/)
assert.ok(['golfer-maker', 'baro-align'].includes(service))
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const uid = 'demoSharedMember01'
const userId = 'verified+member@example.test'
const projectKey = 'test-only-' + service
// v66: device, browser and language come from the browser; Amplitude looks up the IP.
const agent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

// Exercise both apps' real senders against the registry, never against a live project.
const destinations = [['US', 'api2.amplitude.com'], ['EU', 'api.eu.amplitude.com']]
for (const [region, host, visitor] of destinations.flatMap(target =>
  ['guest', 'member'].map(role => [...target, role]))) {
  const guest = visitor === 'guest'
  test(`${service} · ${region} · ${visitor} · 이벤트 목록과 실제 전송 범위 일치`, async t => {
    const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected network') })
    const calls = []
    const values = new Map(golf && !guest ? [['gm-session', uid]] : [])
    const display = region === 'US' ? 'browser' : 'standalone'
    const location = {
      origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/',
      hash: '#match=private-invite', search: '?code=private-code',
    }
    const env = {
      location, navigator: { onLine: true, standalone: display === 'standalone', userAgent: agent, language: 'ko-KR' },
      matchMedia: () => ({ matches: false }),
      localStorage: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
      },
      fetch: async (url, request) => { calls.push({ url, request }); return { ok: true } },
    }
    const client = portfolio.create({ projectKey, region }, () => guest ? undefined : uid, env, () => guest,
      id => id === uid ? userId : null)
    const screen_id = golf ? 'creator' : 'home'
    const action_id = golf ? 'do:induction' : 'id:settingsLink'
    env.document = {
      querySelector: selector => selector.startsWith('#creator'),
      getElementById: () => null,
    }
    const defined = events.filter(e => e.status === 'defined').map(e => e.name)
    assert.ok(defined.includes('service_opened'))
    const click = region === 'US' ? { click_target: 'button', click_method: 'touch', action_id } :
      { click_target: 'background', click_method: 'mouse' }
    // Replay and transition states use capture.py. Marketing eligibility
    // requires a live guide bridge and cannot use the public record API.
    const restricted = new Set(['replay_started', 'replay_snapshot_sent', 'screen_exited', 'survey_response_delivery'])
    restricted.add(golf ? 'pilot_training_home_viewed' : 'pilot_first_login_home_viewed')
    for (const name of restricted) assert.ok(defined.includes(name), name)
    for (const name of defined) assert.equal(await client.record(name), false, name)
    assert.equal(await client.record('ui_clicked', click), false)
    assert.equal(client.setConsent(true), true)
    assert.equal(await client.record('first_login_home_viewed'), false)
    const ids = new Set()
    for (const name of defined) {
      // Each reviewed event may publish only its own approved subset.
      const audio = { audio_channel: 'music', audio_level: 'low' }
      const match = { mode: 'online', strategy: 'bold', use_focus: true, match_rules: 'course', match_format: 'standard' }
      const result = { mode: 'online', result_band: 'tie', match_rules: 'course', match_format: 'standard' }
      const tour = { tour_type: 'daily', putt_mode: 'direct', par: 4, half: 'back', hole_index: 13, shot_route: 'attack' }
      const room = { room_filter: 'finished', room_status: 'inviting' }
      const setup = { control_type: 'aim', gesture_type: 'drag',
        shot_stage: name === 'tour_setup_changed' ? 'tour_approach' : 'putt' }
      const toggle = { setting_id: golf ? 'large_text' : 'voice', option_id: 'on' }
      const outcome = name === 'auth_finished' ? 'cancelled' : 'succeeded'
      const privateData = { ...toggle, job_control: 'tap_work', depth_pct: 50, metric_id: 'first_screen', duration_band: 'under_1s',
        notice_target: 'accept', click_target: 'link', click_method: 'auxiliary', text: 'private-label',
        decision: 'dismissed', intent: 'email_login', outcome, ...setup, adjustment_reversed: true, x: 49, y: 23, power: 4, ...audio, ...room, uid, email: 'private@example.test', ...location, ...match, ...result, ...tour,
        aim: 5, score: 3, specialty: 1, nickname: 'private-member', seed: 1024,
        opponent: uid, wins: 12, rank: 3, balance: 940, payout: 20, stamina: 80,
        query: 'private-search', form: 'WDL', ghost: { scores: [4, 3, 4] }, order: 'private-order',
        // A caller cannot fabricate a fresh pilot start, even on service_opened.
        entry_context: 'pilot_start' }
      if (restricted.has(name)) {
        assert.equal(await client.record(name, privateData), false)
        continue
      }
      const control = ['control_activated', 'control_viewed', 'opportunity_selected'].includes(name)
      const placement = golf ? { surface: 'home_primary', has_dot: true, control_state: 'enabled',
        season_origin: 'restored', intro_state: 'incomplete' } : { surface: 'home_primary', control_state: 'enabled' }
      const detail = control ? { action_id, ...placement } :
        name === 'ui_clicked' ? click :
        name === 'page_exited' ? { page_state: 'cached', replay_state: 'restricted' } :
        name === 'session_backgrounded' || name === 'replay_unavailable' ? { replay_state: 'restricted' } :
        name === 'content_viewed' ? { section_id: 'today' } : {}
      if (control) assert.equal(await client.record(name, privateData), false)
      assert.equal(await client.record(name, { ...privateData, ...detail, autocapture_state: 'ready' }), true, name)
      assert.equal(calls.length, ids.size + 1, name)
      const { url, request } = calls.at(-1)
      assert.equal(url, 'https://' + host + '/2/httpapi')
      assert.equal(request.credentials, 'omit')
      assert.equal(request.referrerPolicy, 'no-referrer')
      assert.doesNotMatch(JSON.stringify(request), /demoSharedMember01|private-|private@|github\.io/)
      assert.ok(!JSON.stringify({ ...request, body: undefined }).includes(userId), 'No email in request metadata')
      const body = JSON.parse(request.body)
      const { time, insert_id, session_id, device_id } = body.events[0]
      assert.match(device_id, /^[a-f0-9-]{36}$/)
      assert.equal(device_id, JSON.parse(calls[0].request.body).events[0].device_id)
      assert.equal(session_id, JSON.parse(calls[0].request.body).events[0].time)
      assert.ok(Number.isSafeInteger(time) && time > 0)
      assert.match(insert_id, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/)
      ids.add(insert_id)
      assert.deepEqual(body, { api_key: projectKey, events: [{
        event_type: name, event_id: ids.size, ...(!guest && { user_id: userId }), time, insert_id, session_id, device_id, app_version,
        platform: 'Web', ip: '$remote', user_agent: agent, language: 'ko-KR',
        event_properties: { service, schema_version: 1, display_mode: display,
          entry_type: 'unmarked', visitor_type: visitor, identity_scope: visitor + '_app',
          ...(name === 'setting_changed' && toggle),
          ...(golf && ['club_job_control_viewed', 'club_job_action'].includes(name) && { job_control: 'tap_work' }),
          ...(name === 'scroll_depth_reached' && { depth_pct: 50 }),
          ...(name === 'performance_measured' && { metric_id: 'first_screen', duration_band: 'under_1s' }),
          ...(golf && name === 'install_prompt_resolved' && { decision: 'dismissed' }),
          ...(name === 'auth_started' && { intent: 'email_login' }),
          ...(['auth_finished', 'password_reset_requested', 'nickname_checked',
            'weekly_check_finished', 'schedule_change_finished', 'reminder_change_finished'].includes(name) && { outcome }),
          ...(golf && name === 'audio_preferences_changed' && audio),
          ...(golf && ['shot_setup_changed', 'tour_setup_changed'].includes(name) && { ...setup, adjustment_reversed: true }),
          ...(golf && name === 'shot_setup_cancelled' && setup),
          ...(golf && name === 'online_filter_selected' && { room_filter: room.room_filter }),
          ...(golf && name === 'online_status_viewed' && { room_status: room.room_status }),
          ...(golf && name === 'match_hole_played' && match),
          ...(golf && name === 'match_result_viewed' && result),
          ...(golf && ['tour_setup_viewed', 'tour_round_started', 'tour_round_completed'].includes(name) &&
            { tour_type: tour.tour_type }),
          ...(golf && ['tour_shot_played', 'tour_putt_played', 'tour_hole_completed', 'tour_round_exited', 'tour_round_resumed'].includes(name) &&
            { half: tour.half, hole_index: tour.hole_index }),
          ...(golf && name === 'tour_shot_played' && { par: tour.par, shot_route: tour.shot_route }),
          ...(golf && name === 'tour_putt_played' && { putt_mode: tour.putt_mode }),
          ...(golf && ['tour_comparison_viewed', 'arena_settled', 'ghost_settled'].includes(name) && { result_band: result.result_band }),
          screen_id, ...detail,
          ...(['control_activated', 'ui_clicked'].includes(name) && { autocapture_state: 'off' }) },
      }] })
    }
    for (const detail of [{ click_target: 'button' }, { click_method: 'keyboard' },
      { ...click, click_target: 'private-label' }, { ...click, click_method: 'private-method' },
      { ...click, action_id: 'private-action' }, { ...click, click_target: ['button'] }]) {
      assert.equal(await client.record('ui_clicked', detail), false)
    }
    assert.equal(await client.record('pilot_notice_clicked', { notice_target: 'accept' }), false)
    for (const { name, status } of events) {
      if (status !== 'defined') assert.equal(await client.record(name), false, name)
    }
    assert.ok(!JSON.stringify([...values]).includes(userId), 'No email in the active analytics grant')
    assert.equal(await client.record('unknown_event'), false)
    assert.equal(client.setConsent(false), true)
    assert.equal(await client.record('ui_clicked', click), false)
    for (const name of defined) assert.equal(await client.record(name), false, name)
    assert.equal(ids.size, defined.length - restricted.size)
    assert.equal(calls.length, defined.length - restricted.size)
    assert.ok(!JSON.stringify([...values]).includes(userId), 'No analytics storage of email')
    assert.equal(network.mock.callCount(), 0)
  })
}
