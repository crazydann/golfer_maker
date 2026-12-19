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
  const names = source.events.map(e => e.name)
  assert.deepEqual(names, events.filter(e => e.status === 'defined').map(e => e.name))
  for (const name of [...Object.values(source.funnels).flat(), source.sdk_signals.guide_trigger]) {
    assert.ok(names.includes(name), name)
  }
  for (const { fields } of source.events) {
    for (const field of fields) assert.ok(field in source.event_properties, field)
  }
  const golf = source.service === 'golfer-maker'
  const base = 'https://crazydann.github.io/' + (golf ? 'golfer_maker/' : 'baro-align/')
  assert.equal(source.heatmaps.home, base)
  assert.equal(Object.keys(source.heatmaps).length, golf ? 23 : 8)
  for (const [view, url] of Object.entries(source.heatmaps)) {
    assert.equal(url, base + (view === 'home' ? '' : view))
  }
  assert.doesNotMatch(JSON.stringify(source), /[a-f0-9]{32}|@[^ ]+\.[a-z]+|AIza[A-Za-z0-9_-]+/)
})
