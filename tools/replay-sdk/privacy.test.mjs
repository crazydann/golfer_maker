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

test('tour and group controls show the same generic label across private records and choices', () => {
  for (const [action, caption] of Object.entries({
    tourStyle: '주특기', tourAim: '조준', tourPutt: '퍼트', tourReviewMotion: '궤적 재생',
    tourReviewTrain: '추천 훈련', tourDNA: '골프 DNA', clubMission: '협동 미션',
  })) {
    for (const value of ['1', sentinel]) {
      const control = { ...node, tagName: 'button', attributes: {
        ...attrs, 'data-do': action, 'data-n': value, 'data-card': sentinel,
      } }
      const output = cleanPacket(packet(2, [[2, { node: control }]]), layout)
      const clean = JSON.parse(JSON.parse(output).events[0]).data.node
      assert.deepEqual(clean.attributes, { class: 'button' })
      assert.equal(clean.childNodes[0].textContent, caption)
      assert.ok(!output.includes(sentinel))
    }
  }
})

test('gameplay reconstructs fixed controls without copying on-screen text, parameters or later edits', () => {
  const control = (id, action, pick) => ({
    id, type: 2, tagName: 'button', childNodes: [],
    attributes: { ...attrs, 'data-do': action, 'data-n': pick, 'aria-pressed': 'true', 'aria-busy': sentinel },
  })
  const text = id => ({ id, type: 3, textContent: sentinel })
  const shot = control(3, 'fieldStrike', sentinel)
  shot.childNodes.push(text(4), text(5))
  const view = { id: 1, type: 2, tagName: 'div', attributes: {}, childNodes: [shot] }
  const mutation = {
    source: 0, adds: [
      { parentId: 1, node: control(6, 'friendPlay', '0') },
      { parentId: 6, node: { id: 7, type: 2, tagName: 'span', attributes: {} } },
      { parentId: 7, node: text(8) },
      { parentId: 1, node: control(9, 'onlinePlay', sentinel) },
      { parentId: 9, node: text(10) },
      { parentId: 1, node: control(11, '__proto__', '1') },
      { parentId: 11, node: text(12) },
      { parentId: 1, node: control(13, 'memberBenefits', sentinel) },
      { parentId: 13, node: text(14) },
    ],
    attributes: [{ id: 3, attributes: { 'aria-pressed': 'false', 'aria-expanded': sentinel } }],
    texts: [{ id: 4, value: sentinel }],
  }
  const output = cleanPacket(packet(2, [[2, { node: view }], [3, mutation]]), layout)
  assert.ok(!output.includes(sentinel) && !output.includes('fieldStrike') && !output.includes('friendPlay'))
  const [tree, change] = JSON.parse(output).events.map(e => JSON.parse(e).data)
  assert.equal(tree.node.childNodes[0].childNodes[0].textContent, '샷 치기')
  assert.match(tree.node.childNodes[0].childNodes[1].textContent, /^\*+$/)
  assert.deepEqual(tree.node.childNodes[0].attributes, { class: 'button', 'aria-pressed': 'true' })
  assert.deepEqual(change.attributes[0].attributes, { 'aria-pressed': 'false' })
  assert.equal(change.adds[2].node.textContent, '안전')
  assert.equal(change.adds[8].node.textContent, '회원 혜택')
  for (const area of ['#online-live', '.friend-room', '.friend-player', '.friend-table', '.friend-details', '.friend-team'])
    assert.ok(privacyConfig.blockSelector.includes(area))
  for (const id of [4, 6]) assert.match(change.adds[id].node.textContent, /^\*+$/)
  assert.match(change.texts[0].value, /^\*+$/)
  assert.ok(privacyConfig.blockSelector.includes('#friendly:not([data-replay-game])'))
})
