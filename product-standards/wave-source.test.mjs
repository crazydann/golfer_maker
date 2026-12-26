import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { waveSource } from './wave-source.mjs'

const require = createRequire(import.meta.url)
const { events } = require('../analytics/events.json')
test('Wave source follows live definitions, public heatmap keys and funnel events', () => {
  const client = require('../vendor/amplitude/client.js')
  const create = client.create
  const source = waveSource()
  assert.equal(client.create, create)
  const taps = source.events.find(e => e.name === 'control_activated')
  assert.deepEqual(taps.options.autocapture_state, ['loading', 'ready', 'off'])
  assert.ok(source.interpretation.some(line => line.includes('autocapture_state')))
  const names = source.events.map(e => e.name)
  assert.deepEqual(names, events.filter(e => e.status === 'defined').map(e => e.name))
  for (const name of [...Object.values(source.funnels).flat(), source.sdk_signals.guide_trigger, source.sdk_signals.survey_delivery]) {
    assert.ok(names.includes(name), name)
  }
  for (const { fields } of source.events) {
    for (const field of fields) assert.ok(field in source.event_properties, field)
  }
  const golf = source.service === 'golfer-maker'
  const base = 'https://crazydann.github.io/' + (golf ? 'golfer_maker/' : 'baro-align/')
  assert.equal(source.heatmaps.home, base)
  assert.equal(Object.keys(source.heatmaps).length, golf ? 26 : 10)
  if (golf) {
    assert.equal(source.heatmaps.lesson, base + 'lesson')
    assert.equal(source.heatmaps.trial_near, base + 'trial_near')
    assert.equal(source.heatmaps.near, base + 'near')
    assert.equal(source.heatmaps.trip_near, base + 'trip_near')
  }
  for (const [view, url] of Object.entries(source.heatmaps)) {
    assert.equal(url, base + (view === 'home' ? '' : view))
  }
  assert.doesNotMatch(JSON.stringify(source), /[a-f0-9]{32}|@[^ ]+\.[a-z]+|AIza[A-Za-z0-9_-]+/)
})

test('Wave lists automatic SDK signals, the anonymous notice and flags apart from app events', () => {
  const source = waveSource()
  const { automatic } = require('../analytics/events.json')
  const names = source.events.map(e => e.name)
  assert.deepEqual(source.sdk_signals.autocapture.map(e => e.name), automatic.standard.map(e => e.name))
  for (const { name, fields } of source.sdk_signals.autocapture) {
    assert.match(name, /^\[Amplitude\] /)
    assert.ok(!names.includes(name), name)
    assert.ok(fields.length && fields.every(f => f.startsWith('[Amplitude] ')), name)
  }
  const notice = source.anonymous_notice.events.map(e => e.name)
  assert.deepEqual(notice, automatic.notice.map(e => e.name))
  assert.deepEqual(source.anonymous_notice.funnel, ['pilot_notice_viewed','pilot_notice_decided'])
  assert.match(source.anonymous_notice.scope, /visitor_type=anonymous/)
  assert.ok(source.interpretation.some(line => line.includes('service_opened(entry_context=pilot_start)') &&
    line.includes('device_id·session_id')))
  for (const name of source.anonymous_notice.funnel) assert.ok(notice.includes(name), name)
  assert.ok(!Object.values(source.funnels).flat().some(name => notice.includes(name)))
  assert.ok(source.sdk_signals.flags.includes('pilot-autocapture-stop'))
  assert.ok(source.interpretation.some(line => line.includes('anonymous') && line.includes('동의율')))
})

test('Wave limits property values to the per-event adapter contract', () => {
  const source = waveSource()
  const options = name => source.events.find(e => e.name === name).options
  assert.deepEqual(options('replay_unavailable').replay_state,['restricted','unavailable'])
  assert.ok(options('session_backgrounded').replay_state.includes('starting'))
  assert.deepEqual(options('password_reset_requested').outcome,['failed','succeeded'])
  for (const row of source.events) {
    assert.deepEqual(row.fields.filter(f => f !== 'action_id'),Object.keys(row.options))
    for (const [field,values] of Object.entries(row.options)) {
      if (values === 'attempt_digest') {
        assert.equal(field, source.service === 'golfer-maker' ? 'training_id' : 'workout_session_id')
        assert.equal(source.event_properties[field], 'attempt_digest')
        continue
      }
      assert.ok(values.length && values.every(v => source.event_properties[field].includes(v)), row.name + '.' + field)
    }
  }
})

test('Wave distinguishes optional registered actions from required click classifications and notice targets', () => {
  const source = waveSource()
  const click = source.events.find(e => e.name === 'ui_clicked')
  assert.deepEqual(click.required_fields, ['click_target', 'click_method', 'autocapture_state'])
  assert.deepEqual(click.optional_fields, ['action_id'])
  assert.deepEqual(click.fields, [...click.optional_fields, ...click.required_fields])
  for (const field of click.required_fields) assert.deepEqual(click.options[field], source.event_properties[field])
  assert.deepEqual(source.funnels.click, ['screen_viewed','ui_clicked'])
  assert.deepEqual(source.funnels.action, ['control_viewed','control_activated'])
  const notice = source.anonymous_notice.events.find(e => e.name === 'pilot_notice_clicked')
  assert.deepEqual(notice.properties, ['notice_target'])
  assert.deepEqual(notice.options, { notice_target: require('../analytics/properties.json').automatic.notice.notice_target })
  assert.ok(!('notice_target' in source.event_properties))
  assert.match(source.anonymous_notice.scope, /pilot_notice_clicked/)
  assert.ok(source.interpretation.some(line => line.includes('ui_clicked') &&
    line.includes('control_activated') && line.includes('[Amplitude] Element Clicked')))
})

test('Wave rejects unreviewed click classifications in either scope', () => {
  const { defined, automatic } = require('../analytics/properties.json')
  defined.click_method.push('unknown')
  try {
    assert.throws(waveSource, /release adapter for ui_clicked/)
  } finally {
    defined.click_method.pop()
  }
  automatic.notice.notice_target.push('unknown')
  try {
    assert.throws(waveSource, /pilot_notice_clicked/)
  } finally {
    automatic.notice.notice_target.pop()
  }
})

test('Wave separates participation boundaries, activation, visible actions and SDK signals', () => {
  const s = waveSource()
  assert.deepEqual(Object.keys(s.funnels), Object.keys(s.funnel_scope))
  assert.deepEqual(s.funnels.account_attempt,['auth_screen_viewed','auth_started'])
  assert.ok(!Object.values(s.funnels).flat().includes('auth_finished'))
  for (const row of s.account_observations) {
    const event = s.events.find(e => e.name === row.event)
    assert.ok(event)
    for (const value of row.outcome || []) assert.ok(event.options.outcome.includes(value))
    if (row.visitor_type === 'guest') assert.ok(!row.outcome.includes('succeeded'))
  }
  assert.match(s.funnel_scope.repeat,/회원/)
  assert.ok(s.interpretation.some(line => line.includes('$impression') && line.includes('control_viewed')))
  assert.ok(s.interpretation.some(line => line.includes('Guide Viewed') && line.includes('Survey Submitted')))
  if (s.service === 'golfer-maker') {
    assert.deepEqual(s.funnels.training_claim,['training_ready_seen','training_claimed'])
    assert.ok(s.actions.includes('do:trainStart'))
    assert.match(s.funnel_scope.training_claim,/training_ref/)
  }
})

test('Wave uses guest-only daily sums separately from human counts and browser funnels', () => {
  const source = waveSource()
  const report = source.server_aggregate
  assert.equal(report.event, 'guest_daily_metric')
  assert.equal(report.measure, 'SUM(metric_count)')
  assert.deepEqual(report.production_filter, { traffic_class: 'production', service: source.service })
  assert.deepEqual(report.fields.slice().sort(), ['day_kst', 'metric_count', 'metric_group', 'metric_key',
    'metric_name', 'service', 'traffic_class'])
  assert.deepEqual(report.dimensions, ['service', 'day_kst', 'metric_key'])
  assert.ok(!source.events.some(row => row.name === report.event))
  for (const group of ['jobtap', 'jobview', 'jobarea']) {
    assert.equal(Object.hasOwn(report.groups, group), source.service === 'golfer-maker')
  }
  assert.ok(!Object.values(source.funnels).flat().includes(report.event))
  const actions = source.actions.map(id => id.replace(/[^a-zA-Z0-9_]/g, '_'))
  for (const key of [...report.examples, ...Object.values(report.ratios).flat()]) {
    const [group, ...name] = key.split('_')
    assert.ok(report.groups[group], key)
    if (['action', 'view'].includes(group)) assert.ok(actions.includes(name.join('_')), key)
    if (group === 'screen') assert.ok(source.screens.includes(name.join('_')), key)
  }
  assert.ok(report.interpretation.some(line => line.includes('traffic_class=qa')))
})

test('Wave keeps exact-day anonymous browser cohorts outside SDK user paths', () => {
  const source = waveSource()
  const report = source.guest_retention
  assert.equal(report.basis, 'Asia/Seoul')
  assert.equal(report.cohort, 'guest_new_browser')
  assert.equal(report.returning, 'guest_returning_browser')
  assert.deepEqual(report.days, { 1: 'guest_retained_d1', 7: 'guest_retained_d7', 28: 'guest_retained_d28' })
  assert.ok(source.server_aggregate.groups.guest)
  assert.ok(report.rules.some(line => line.includes('D+n')))
  assert.ok(!source.events.some(row => row.name === report.cohort))
})

test('Wave takes a daily maximum for live guest counts and never mixes them into browser funnels', () => {
  const source = waveSource()
  const live = source.server_live
  const daily = source.server_aggregate
  assert.equal(live.event, 'guest_live_metric')
  assert.equal(live.measure, 'MAX(metric_count)')
  assert.equal(live.service, source.service)
  assert.deepEqual(live.production_filter, daily.production_filter)
  assert.deepEqual(live.dimensions, daily.dimensions)
  assert.deepEqual(live.fields, [...daily.fields, 'as_of_kst'])
  assert.ok(live.interpretation.some(line => line.includes('as_of_kst')))
  assert.ok(live.interpretation.some(line => line.includes(daily.event)))
  assert.ok(!source.events.some(row => row.name === live.event))
  assert.ok(!Object.values(source.funnels).flat().includes(live.event))
})
