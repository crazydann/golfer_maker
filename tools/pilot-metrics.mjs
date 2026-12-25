// Refresh both app allowlists together. The apps are sibling checkouts.
// node tools/pilot-metrics.mjs --write [path/to/baro-align]
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rules = resolve(root, 'firestore.rules')
const extras = [
  'first_open', 'page_open', 'control_changed', 'scroll', 'control_disabled',
  'first_shot_after_practice', 'started_after_home', 'completed_after_home',
  'started_after_creator', 'trial_to_workout', 'age_over_three', 'depth_25', 'depth_50', 'depth_75', 'depth_100',
]

function portfolio(filename) {
  const module = {}
  const local = createRequire(filename)
  // Get static descriptors without starting a page, account or analytics.
  runInNewContext(readFileSync(filename, 'utf8'), {
    module,
    require(id) {
      if (id.endsWith('/amplitude/client.js')) return { create: product => product }
      if (id === './control-views.js') return local(id)
      throw new Error('Check portfolio dependency ' + id)
    },
  }, { filename })
  return module.exports.create()
}

export function metrics(app, baro = resolve(root, '../baro-align')) {
  const product = portfolio(app === 'golf'
    ? resolve(root, 'assets/portfolio.js')
    : resolve(baro, 'vendor/account/portfolio.js'))
  return {
    'event|reach': [...product.events, ...extras],
    'screen|visit': [...product.screens],
    'action|view': [...product.actions, 'other', 'background'],
    content: product.views.sections,
    guest: ['new_browser','returning_browser','retained_d1','retained_d7','retained_d28'],
    ...(app === 'golf' && {
      'jobtap|jobview': product.eventOptions.club_job_action.job_control,
      jobarea: product.eventOptions.club_job_viewed.job_area,
    }),
  }
}

export function metricFunction(app, groups) {
  const tests = []
  for (const [prefix, ids] of Object.entries(groups)) {
    const values = [...new Set(ids)].map(id => id.replace(/[^a-zA-Z0-9_]/g, '_')).sort()
    if (!values.length || values.includes('') || values.length !== new Set(values).size) {
      throw new Error('Empty or ambiguous ' + app + ' ' + prefix)
    }
    // Keep every alternative literal. A broad pattern could admit arbitrary
    // document IDs including free text, user identifiers or stale tokens.
    let chunk = []
    for (const value of values) {
      chunk.push(value)
      if (chunk.join('|').length >= 200 || value === values.at(-1)) {
        tests.push("metric.matches('^(" + prefix + ")_(" + chunk.join('|') + ")$')")
        chunk = []
      }
    }
  }
  return '      function ' + app + 'Metric() {\n        return ' + tests.join('\n          || ') + ';\n      }'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = '--check', baro] = process.argv.slice(2)
  if (!['--write', '--check'].includes(mode)) throw new Error('Expected --write or --check')
  const before = readFileSync(rules, 'utf8')
  const marker = /(      \/\/ BEGIN generated metrics.*\n)[\s\S]*?(      \/\/ END generated metrics)/
  if (!marker.test(before)) throw new Error('Missing pilot counter block')
  const generated = ['golf', 'baro'].map(app => metricFunction(app, metrics(app, baro))).join('\n')
  const after = before.replace(marker, (_, start, end) => start + generated + '\n' + end)
  if (mode === '--write') writeFileSync(rules, after)
  else if (before !== after) throw new Error('Run node tools/pilot-metrics.mjs --write')
}
