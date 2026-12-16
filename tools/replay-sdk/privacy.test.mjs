import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanPacket, configResponse, privacyConfig } from './privacy.js'

const sentinel = 'UnapprovedValue948'
const href = 'https://example.invalid/#' + sentinel
const attrs = {
  href, style: 'background:url(' + href + ')', id: sentinel, class: 'button ' + sentinel,
  'data-id': sentinel, 'aria-label': sentinel, title: sentinel, value: sentinel,
}
const node = { id: 1, type: 2, tagName: 'a', attributes: attrs,
  childNodes: [{ type: 3, id: 2, textContent: sentinel }] }
const layout = { selectors: new Set(['.button']), css: new Map() }
const packet = (version, events) => JSON.stringify({
  version, events: events.map(([type, data]) => JSON.stringify({ type, timestamp: 1000, data })),
})

for (const version of [1, 2]) {
  test('layout, mutations, pointer events and protected streams v' + version, () => {
    const output = cleanPacket(packet(version, [
      [4, { href, width: 390, height: 844 }], [2, { node }],
      [3, { source: 0, adds: [{ node }], texts: [{ id: 2, value: sentinel }], attributes: [{ id: 1, attributes: attrs }] }],
      [3, { source: 2, type: 2, id: 1, x: 2, y: 3 }],
      [3, { source: 5, text: sentinel }], [3, { source: 9, args: [sentinel] }],
      [5, { tag: 'debug', payload: sentinel }], [6, { plugin: 'url', payload: { href } }],
    ]), layout)
    assert.ok(!output.includes(sentinel) && !output.includes('example.invalid'))
    const events = JSON.parse(output).events.map(raw => JSON.parse(raw))
    assert.deepEqual(events.map(e => e.type), [4, 2, 3, 3])
    assert.equal(events[0].data.href, 'about:blank')
    assert.deepEqual(events[1].data.node.attributes, { class: 'button' })
    assert.deepEqual(events[2].data.attributes[0].attributes, { class: 'button' })
    assert.equal(events[3].data.x, 2)
  })
}

test('remote kill, sampling, duration and blocking survive without expanding permissions', () => {
  const sampling = { capture_enabled: false, sample_rate: 0, min_session_duration_ms: 5000 }
  const config = configResponse({ configs: { sessionReplay: {
    sr_privacy_config: { blockSelector: ['.more'], defaultMaskLevel: 'light', unmaskSelector: ['*'] },
    sr_sampling_config: sampling, sr_logging_config: { network: { enabled: true } },
    sr_interaction_config: { enabled: true }, sr_semantic_config: { enabled: true },
  } } }).configs.sessionReplay
  assert.deepEqual(config.sr_sampling_config, sampling)
  assert.deepEqual(config.sr_privacy_config, { defaultMaskLevel: 'conservative', blockSelector: ['.more'] })
  for (const field of ['sr_logging_config', 'sr_interaction_config', 'sr_semantic_config']) {
    assert.ok(!(field in config))
  }
  for (const selector of ['.amp-private', '#membership', '#accountPanel', '#play', '.lvrow', '[data-interrupted]', '.xtra', '#view[data-r=stats]', 'input', 'video', 'canvas']) {
    assert.ok(privacyConfig.blockSelector.includes(selector))
  }
  assert.equal(configResponse({}), null)
})

test('unknown packet and plugins fail closed', () => {
  assert.throws(() => cleanPacket(packet(99, []), layout))
  assert.equal(cleanPacket(packet(1, [[6, { data: sentinel }]]), layout), null)
})
