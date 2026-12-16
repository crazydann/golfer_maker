import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory, validate } from './check.mjs'

const service = 'golfer-maker'
function fixture(extra = '') {
  const source = '<button data-do="confirm">확인</button>;' + "usage.record('demo_done')" + extra
  const existing = {'app.js':{'do:confirm':1}}
  return {
    actual: inventory({'app.js': source}),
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

test('invalid properties, destinations and duplicate event names fail', () => {
  const f = fixture()
  f.events.events.push(f.events.events[0])
  f.properties.planned.push('user_email','phone','email','full_url')
  f.events.project = 'mk-demo-baro-align'
  const errors = validate(f).join()
  for (const name of ['destination','duplicate event','user_email','phone','full_url']) assert.ok(errors.includes(name))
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
