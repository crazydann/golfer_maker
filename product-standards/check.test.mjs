import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { inventory, validate } from './check.mjs'

const service = 'golfer-maker'
function fixture(extra = '', files = {}) {
  const source = '<button data-do="confirm">확인</button>;' + "usage.record('demo_done')" + extra
  const existing = {'app.js':{'do:confirm':1}}
  return {
    actual: inventory({'app.js': source, ...files}),
    events: {service, project: 'mk-demo-golfer-maker', events: [
      {name:'demo_done', status:'defined', proposedProperties:['mode'], trigger:'성공이 확인됨', guard:'취소 시 제외'}
    ]},
    properties: {defined: {service, schema_version:1, action_id:'approved_control', screen_id:'approved_screen', display_mode:['browser','standalone'],
      entry_type:['sms_link','unmarked'],visitor_type:['guest','member'],
      identity_scope:['guest_app','guest_linked','member_app','member_linked']}, planned:['mode']},
    baseline: {existing}, components: {existing: structuredClone(existing), reviewed:{}},
    changes:['app.js'], reviews:['목표','계측','보호','실험','검증'].map(k => '- ' + k + ' 예시 근거를 확인했다').join('\n').split('\n\n')
  }
}

test('unregistered control or old baseline increase fails even with a review', () => {
  assert.deepEqual(validate(fixture()), [])
  const f = fixture('<button data-do="new">')
  assert.match(validate(f).join(), /do:new inventory/)
  f.components.existing['app.js']['do:new'] = 1
  assert.match(validate(f).join(), /grandfathered/)
  delete f.components.existing['app.js']['do:new']
  f.components.reviewed['app.js'] = {'do:new':{count:1, event:'unknown'}}
  assert.match(validate(f).join(), /defined event/)
  f.components.reviewed['app.js']['do:new'].event = 'demo_done'
  assert.deepEqual(validate(f), [])
})

test('an extra unkeyed button requires review even when other buttons are known', () => {
  const f = fixture('<button>')
  assert.match(validate(f).join(), /unkeyed:button inventory/)
  f.components.reviewed['app.js'] = {'unkeyed:button':{count:1,exclude:'인증 정보 표시 기능'}}
  assert.deepEqual(validate(f), [])
})

test('a duplicate signal or sender outside the adapter fails', () => {
  for (const extra of ["usage.record('demo_done')", "usage.record('new_result')",
    'usage.record(variable)', "amplitude.track('raw')", "usage.record('demo_done', { email })"]) {
    assert.ok(validate(fixture(extra)).length, extra)
  }
})

test('public clicks use the reviewed client call and notice clicks allow only their own target', () => {
  const file = 'vendor/amplitude/client.js'
  const call = "usage.record('ui_clicked', click)"
  const f = fixture('', { [file]: call })
  const require = createRequire(import.meta.url)
  const registry = structuredClone(require('../analytics/events.json'))
  const properties = structuredClone(require('../analytics/properties.json'))
  const click = registry.events.find(e => e.name === 'ui_clicked')
  f.events.events.push(click)
  f.events.automatic = registry.automatic
  f.properties.automatic = properties.automatic
  for (const field of click.properties) f.properties.defined[field] = properties.defined[field]
  assert.deepEqual(validate(f), [])
  assert.ok(inventory({ 'app.js': call }).problems.length)
  for (const bad of [call + call, "usage.record('ui_clicked')", "usage.record('ui_clicked', { text })"]) {
    assert.ok(inventory({ [file]: bad }).problems.length)
  }
  for (const key of ['click_target', 'click_method', 'autocapture_state']) {
    f.properties.defined[key].push('unknown')
    assert.match(validate(f).join(), /property contract/)
    f.properties.defined[key].pop()
  }
  f.properties.automatic.notice.notice_target.push('delete')
  assert.match(validate(f).join(), /pilot_notice_clicked/)
  f.properties.automatic.notice.notice_target.pop()
  registry.automatic.notice.find(e => e.name === 'pilot_notice_clicked').properties.push('click_method')
  assert.match(validate(f).join(), /pilot_notice_clicked/)
})

test('match metadata is restricted to a single reviewed call and its fixed property types', () => {
  const call = "usage.record('match_hole_played', match)"
  const f = fixture(call)
  f.events.events.push({name:'match_hole_played', status:'defined', trigger:'기기 저장 완료', guard:'재시도 제외',
    properties:['mode', 'strategy', 'use_focus', 'match_rules', 'match_format'], proposedProperties:[]})
  f.properties.planned = []
  Object.assign(f.properties.defined, {mode:['link', 'online'], strategy:['safe', 'bold'],
    use_focus:[false, true], match_rules:['legacy', 'course'], match_format:['stroke', 'tactical', 'standard', 'handicap']})
  assert.deepEqual(validate(f), [])
  assert.ok(inventory({'other.js': call}).problems.length)
  assert.ok(inventory({'app.js': "usage.record('match_hole_played', { email })"}).problems.length)
  f.properties.defined.use_focus = ['false', 'true']
  f.events.events[0].properties = ['strategy']
  const errors = validate(f).join()
  assert.match(errors, /property contract/)
  assert.match(errors, /Unreviewed event properties on demo_done/)
})

test('sound settings accept only the reviewed fields and a bare failure event', () => {
  const call = "usage.record('audio_preferences_changed', { audio_channel: channel, audio_level: setting })"
  assert.deepEqual(inventory({'app.js': call}).problems, [])
  assert.ok(inventory({'other.js': call}).problems.length)
  assert.ok(inventory({'app.js': call.replace(' }', ', audio_data }')}).problems.length)
  assert.ok(inventory({'app.js': "usage.record('audio_preferences_failed', { error })"}).problems.length)
})

test('shot controls require a reviewed adjustment or cancellation without raw input', () => {
  for (const call of [
    "usage.record('shot_setup_changed', setup)",
    "usage.record('tour_setup_changed', setup)",
    "usage.record('shot_setup_cancelled', shotControl(control, method, tour))",
  ]) {
    assert.deepEqual(inventory({'app.js': call}).problems, [])
    assert.ok(inventory({'assets/field.js': call}).problems.length)
    assert.ok(inventory({'app.js': call.replace(/, .*/, ', { x, y })')}).problems.length)
    assert.ok(inventory({'app.js': call + call}).problems.length)
  }
})

test('room status and filter events require reviewed expressions and no room identifiers', () => {
  const file = 'assets/online-view.js'
  for (const call of [
    "usage.record('online_filter_selected', { room_filter: filter })",
    "usage.record('online_status_viewed', { room_status: status })",
  ]) {
    assert.deepEqual(inventory({[file]: call}).problems, [])
    assert.ok(inventory({[file]: call.replace(' }', ', token }')}).problems.length)
    assert.ok(inventory({'app.js': call}).problems.length)
  }
})

test('invalid properties, destinations and duplicate event names fail', () => {
  const f = fixture()
  f.events.events.push(f.events.events[0])
  f.properties.planned.push('user_email','phone','email','full_url','audio_buffer')
  f.events.project = 'mk-demo-baro-align'
  const errors = validate(f).join()
  for (const name of ['destination','duplicate event','user_email','phone','full_url','audio_buffer']) assert.ok(errors.includes(name))
})

test('duel and ghost settlements permit a single result category and no opponent or ledger fields', () => {
  for (const kind of ['arena', 'ghost']) {
    const call = `usage.record('${kind}_settled', { result_band: band })`
    const file = `assets/${kind}.js`
    assert.deepEqual(inventory({[file]: call}).problems, [])
    for (const extra of ['opponent', 'balance', 'score', 'payout', 'card']) {
      assert.ok(inventory({[file]: call.replace(' }', ', ' + extra + ' }')}).problems.length)
    }
    assert.ok(inventory({[file]: call + call}).problems.length)
    assert.ok(inventory({'other.js': call}).problems.length)
  }
})

test('directory actions never accept search terms, sort values or player data', () => {
  for (const name of ['golfer_directory_loaded', 'golfer_directory_empty', 'golfer_listing_offered',
    'golfer_profile_published', 'golfer_profile_hidden', 'golfer_publish_failed', 'golfer_search_applied', 'golfer_sort_changed',
    'golfer_comparison_viewed', 'golfer_quick_suggested', 'golfer_invited']) {
    const check = arg => inventory({'assets/directory.js': `usage.record('${name}'${arg})`}).problems
    assert.deepEqual(check(''), [])
    for (const extra of ['query', 'uid', 'nickname', 'order', 'stats']) {
      assert.ok(check(', { ' + extra + ' }').length)
    }
  }
})

test('tour delivery allows only a reviewed source and the declared argument', () => {
  const call = "usage.record('tour_setup_viewed', { tour_type: kind(draft) })"
  const file = 'assets/tour-view.js'
  assert.deepEqual(inventory({[file]: call}).problems, [])
  assert.ok(inventory({'other.js': call}).problems.length)
  assert.ok(inventory({[file]: "usage.record('tour_setup_viewed')"}).problems.length)
  assert.ok(inventory({[file]: call.replace('kind(draft)', 'draft')}).problems.length)
  assert.ok(inventory({[file]: call.replace('tour_setup_viewed', 'tour_invite_viewed')}).problems.length)
  assert.ok(inventory({[file]: call + call}).problems.length)
})

test('design or logic changes need a filled review, docs alone do not', () => {
  const f = fixture()
  f.changes = ['style.css']
  f.reviews = []
  assert.match(validate(f).join(), /change review/)
  f.reviews = ['- 목표 TODO']
  assert.match(validate(f).join(), /Incomplete/)
  f.changes = ['docs/guide.md']
  assert.deepEqual(validate(f), [])
})
