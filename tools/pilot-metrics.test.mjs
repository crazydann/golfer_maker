import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { metricFunction, metrics } from './pilot-metrics.mjs'

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
const scope = rules.split('match /pilotTotals/{app}/days/{day}/{bucket}/{metric} {')[1].split('\n    }')[0]

test('public counters allow only bounded increments to the current KST day', () => {
  assert.deepEqual(scope.match(/allow [^;]+;/g), [
    'allow list: if exportReader();',
    'allow create: if dailyIncrement(0);',
    'allow update: if dailyIncrement(resource.data.count);',
  ])
  assert.ok(scope.includes("bucket in ['counters', 'guestCounters']"))
  assert.ok(scope.includes("!metric.matches('^guest_.*') || bucket == 'guestCounters'"))
  assert.ok(scope.includes("pilotOperators/wave).data.uid == request.auth.uid"))
  assert.ok(scope.includes('day == string(int((request.time.toMillis() + 32400000) / 86400000))'))
  assert.ok(scope.includes("data.keys().hasOnly(['count']) && data.count is int"))
  assert.ok(scope.includes('data.count > previous && data.count <= previous + 500'))
  assert.ok(scope.includes("(app == 'golf' && golfMetric()) || (app == 'baro' && baroMetric())"))
})

for (const app of ['golf', 'baro']) {
  test(app + ' accepts only exact predeclared counter names', () => {
    const generated = scope.split('function ' + app + 'Metric() {')[1].split('}')[0]
    const allowed = [...generated.matchAll(/metric\.matches\('([^']+)'\)/g)].map(m => new RegExp(m[1]))
    const accepts = key => allowed.some(rule => rule.test(key))
    for (const key of ['event_first_open', 'reach_page_open', 'action_background', 'view_other',
      'visit_home', 'screen_home', 'content_today', 'event_control_changed', 'reach_control_disabled']) {
      assert.ok(accepts(key), key)
    }
    for (const key of ['event_', 'event_page_open_suffix', 'screen_123', 'extra_view_other',
      'view_other_email', 'action_somebody@example.test', 'event_document/id', 'event_first_open\n']) {
      assert.ok(!accepts(key), key)
    }
    for (const key of ['new_browser','returning_browser','retained_d1','retained_d7','retained_d28']) {
      assert.equal(accepts('guest_' + key), true)
    }
    assert.equal(accepts('guest_retained_d12'), false)
    assert.equal(accepts('guest_device_123'), false)
    assert.equal(accepts('screen_golf_directory'), app === 'golf')
    assert.equal(accepts('screen_exercises'), app === 'baro')
    assert.equal(accepts('jobtap_drive_hit'), app === 'golf')
    assert.equal(accepts('jobview_tap_work'), app === 'golf')
    assert.equal(accepts('jobarea_store'), app === 'golf')
    assert.equal(accepts('jobtap_arbitrary'), false)
    // The CI release checkout contains only golfer_maker. Validate both
    // descriptors together when developing with the sibling app.
    if (app === 'baro' && !existsSync(new URL('../../baro-align/vendor/account/portfolio.js', import.meta.url))) return
    const groups = metrics(app)
    assert.ok(scope.includes(metricFunction(app, groups)), 'Run node tools/pilot-metrics.mjs --write')
    for (const [kinds, names] of Object.entries(groups)) {
      for (const kind of kinds.split('|')) {
        for (const name of names) {
          const key = kind + '_' + name.replace(/[^a-zA-Z0-9_]/g, '_')
          assert.ok(accepts(key), key)
        }
      }
    }
  })
}
