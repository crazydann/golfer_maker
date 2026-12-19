import { cleanInteraction, pageFor, urlPlugin } from './heatmaps.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanPacket, configResponse, heldPolicy, privacyConfig, sameAsHeld, textHidden } from './privacy.js'

const sentinel = 'UnapprovedValue948'
const href = 'https://example.invalid/#' + sentinel
const attrs = {
  href, style: 'background:url(' + href + ')', id: sentinel, class: 'button ' + sentinel,
  'data-id': sentinel, 'data-match': sentinel, 'aria-label': sentinel, title: sentinel, value: sentinel,
}
const text = (id, textContent) => ({ type: 3, id, textContent })
const control = (id, type, value) => ({ type: 2, id, tagName: 'input', attributes: { type, value } })
const surface = () => ({ selectors: new Set(['.button']), css: new Map() })
const packet = (version, events) => JSON.stringify({
  version, events: events.map(([type, data]) => JSON.stringify({ type, timestamp: 1000, data })),
})
const frames = output => JSON.parse(output).events.map(raw => JSON.parse(raw))
const remote = sr_privacy_config => configResponse({ configs: { sessionReplay: { sr_privacy_config } } })
  .configs.sessionReplay.sr_privacy_config

test('Light works before configuration, with partial configuration and after an explicit Light response', () => {
  assert.equal(privacyConfig.defaultMaskLevel, 'light')
  for (const value of [undefined, {}, { defaultMaskLevel: 'light' }, { defaultMaskLevel: 'invalid' }])
    assert.equal(remote(value).defaultMaskLevel, 'light')
  for (const level of ['medium', 'conservative'])
    assert.equal(remote({ defaultMaskLevel: level }).defaultMaskLevel, level)
  assert.equal(configResponse({}), null)
  assert.equal(privacyConfig.maskAttributes, undefined)
  assert.equal(privacyConfig.unmaskSelector, undefined)
  for (const selector of ['*', 'input', 'textarea', 'select', 'form', 'svg', '#creator',
    '#friendly:not([data-replay-game])', '[role=status]']) {
    assert.ok(!privacyConfig.maskSelector.includes(selector))
    assert.ok(!privacyConfig.blockSelector.includes(selector))
  }
  for (const selector of ['input[type="password"]', 'input[autocomplete^="cc-"]',
    'input[type="email"]', 'input[type="tel"]', 'input[autocomplete~="one-time-code" i]',
    'input[name*="token" i]', 'input[id*="otp" i]', '#golfer-name', '#friend-input'])
    assert.ok(privacyConfig.maskSelector.includes(selector))
  // The third notice records the participation dialog itself, which shows fixed copy only.
  assert.ok(!privacyConfig.blockSelector.some(selector => selector.includes('#consent-center') && !selector.includes(':not(')))
  for (const area of ['.amp-private:not(#consent-center)', '[data-private]', '#membership', '.social-cover', '.social-medallion', '#online-live',
    '.friend-room', '.friend-player', '.friend-table', '.player-label', '.gate-title', '.shot-link b', 'video', 'canvas'])
    assert.ok(privacyConfig.blockSelector.includes(area))
})

test('remote kill, sampling, duration, targeting and additional masks cannot override local blocks', () => {
  const sampling = { capture_enabled: false, sample_rate: 0, min_session_duration_ms: 5000 }
  const config = configResponse({ configs: { sessionReplay: {
    sr_privacy_config: { blockSelector: ['.more'], maskSelector: ['.more', '#membership', '.extra'],
      maskAttributes: ['aria-label'], defaultMaskLevel: 'light', unmaskSelector: ['*'] },
    sr_sampling_config: sampling, sr_targeting_config: { a: 1 }, sr_logging_config: { network: { enabled: true } },
    sr_interaction_config: { enabled: true }, sr_semantic_config: { enabled: true },
  } } }).configs.sessionReplay
  assert.deepEqual(config, {
    sr_sampling_config: sampling, sr_targeting_config: { a: 1 },
    sr_privacy_config: { defaultMaskLevel: 'light', blockSelector: ['.more'],
      maskSelector: ['.extra'], maskAttributes: ['aria-label'] },
  })
})

for (const version of [1, 2]) {
  test('public captions and edits remain readable while metadata and private streams stay out v' + version, () => {
    const node = { id: 1, type: 2, tagName: 'button', attributes: { ...attrs, 'data-do': 'tourPutt' },
      childNodes: [text(2, '이대로 퍼트하기'), text(3, '****'), text(4, '목록 ' + href)] }
    const output = cleanPacket(packet(version, [
      [4, { href, width: 390, height: 844 }], [2, { node }],
      [3, { source: 0, adds: [{ node: text(5, '전반 완료') }],
        texts: [{ id: 2, value: '후반 시작' }, { id: 4, value: 'token=' + sentinel }],
        attributes: [{ id: 1, attributes: { ...attrs, 'aria-pressed': 'false' } }] }],
      [3, { source: 2, type: 2, id: 1, x: 2, y: 3 }],
      [3, { source: 5, text: sentinel }], [3, { source: 9, args: [sentinel] }],
      [5, { tag: 'debug', payload: sentinel }], [6, { plugin: 'url', payload: { href } }],
    ]), surface())
    assert.ok(!output.includes(sentinel) && !output.includes('example.invalid') && !output.includes('tourPutt'))
    const events = frames(output)
    assert.deepEqual(events.map(e => e.type), [4, 2, 3, 3])
    assert.equal(events[0].data.href, 'about:blank')
    assert.deepEqual(events[1].data.node.attributes, { class: 'button' })
    assert.deepEqual(events[1].data.node.childNodes.map(n => n.textContent), ['이대로 퍼트하기', '****', '목록 ***'])
    assert.equal(events[2].data.adds[0].node.textContent, '전반 완료')
    assert.equal(events[2].data.texts[0].value, '후반 시작')
    assert.deepEqual(events[2].data.attributes[0].attributes, { class: 'button', 'aria-pressed': 'false' })
    assert.equal(events[3].data.x, 2)
  })
}

test('public slider and switch state survive across batches and are forgotten on removal or type change', () => {
  const layout = surface()
  const send = (...events) => cleanPacket(packet(2, events), layout)
  const edit = (id, value) => [3, { id, source: 5, text: value, isChecked: true, extra: sentinel }]
  const add = (adds = [], attributes = [], removes = []) => [3, { source: 0, adds, attributes, removes, texts: [] }]
  const data = send([2, { node: { type: 0, id: 0, childNodes: [
    control(1, 'range', '37'), control(2, 'password', sentinel), control(3, 'checkbox', sentinel),
  ] } }], add([{ node: control(4, 'range', '42') }]), edit(1, '64'), edit(2, '39441'), edit(3, sentinel))
  assert.ok(!data.includes(sentinel) && !data.includes('39441'))
  assert.equal(frames(data)[0].data.node.childNodes[0].attributes.value, '37')
  assert.equal(frames(data)[1].data.adds[0].node.attributes.value, '42')
  assert.equal(frames(data)[2].data.text, '64')
  assert.equal(frames(data)[3].data.isChecked, true)
  assert.equal(frames(data)[3].data.text, '')
  assert.equal(send(edit(5, '23'), edit(1, sentinel), edit(2, '234234')), null)
  assert.equal(frames(send(edit(1, '27.9')))[0].data.text, '27.9')
  send(add([], [{ id: 1, attributes: { type: 'tel' } }], [{ id: 4 }]))
  assert.equal(send(edit(1, '234'), edit(4, '456')), null)
  send([2, { node: control(5, 'password', sentinel) }])
  assert.equal(send(edit(3, '89')), null)
})

test('unknown packet and plugins fail closed', () => {
  assert.throws(() => cleanPacket(packet(99, []), surface()))
  assert.equal(cleanPacket(packet(1, [[6, { data: sentinel }]]), surface()), null)
})

test('heatmap collection requires an explicit remote grant and keeps timestamp precision', () => {
  const enabled = flag => configResponse({ configs: { sessionReplay: {
    sr_interaction_config: { enabled: flag, batch: true, ugcFilterRules: [sentinel], trackEveryNms: 1 },
    sr_logging_config: { enabled: true }, sr_semantic_config: { enabled: true },
  } } }).configs.sessionReplay
  for (const flag of [false, 'true', 1, undefined]) assert.equal(enabled(flag).sr_interaction_config, undefined)
  assert.deepEqual(enabled(true).sr_interaction_config, { enabled: true, batch: false })
  assert.equal(enabled(true).sr_logging_config, undefined)
  assert.equal(enabled(true).sr_semantic_config, undefined)
})

test('replay markers contain only fixed reporting URLs and safe display dimensions', () => {
  const home = 'https://crazydann.github.io/golfer_maker/'
  assert.equal(pageFor('home'), home)
  for (const view of 'daily weekly tasks training tour_hub tour_setup tour_play online_list arena_hub arena_setup golf_directory friends clubhouse shot putt near trip_near lesson play_styles swing_studio shop guide activity story'.split(' ')) {
    assert.equal(pageFor(view), home + view)
    assert.equal(pageFor(view + '?id=' + sentinel), 'about:blank')
  }
  for (const id of [null, '#home', 'account', 'creator', 'workout', 'stats', 'settings', '__proto__', sentinel])
    assert.equal(pageFor(id), 'about:blank')
  const marker = url => [6, { plugin: urlPlugin, payload: { type: 'url-change-event', href: url,
    title: sentinel, viewportWidth: 390, viewportHeight: 844, id: sentinel } }]
  const raw = packet(1, [[4, { href: home, width: 390, height: 844, title: sentinel }],
    marker(home), marker(home + '?code=' + sentinel), marker(href), marker(home + '#home'),
    [6, { plugin: 'amplitude/other', payload: { href: home } }]])
  const clean = cleanPacket(raw, { heatmaps: true })
  assert.ok(!clean.includes(sentinel) && !clean.includes('example.invalid'))
  const values = JSON.parse(clean).events.map(e => JSON.parse(e).data)
  assert.deepEqual(values[0], { href: home, width: 390, height: 844 })
  assert.deepEqual(values.slice(1).map(e => e.payload.href), [home, 'about:blank', 'about:blank', 'about:blank'])
  assert.equal(JSON.parse(cleanPacket(raw, {})).events.length, 1)
})

test('click and scroll packets reject unreviewed fields, arbitrary selectors and private pages', () => {
  const surface = { selectors: new Set(['.button', '#start']) }
  const base = { type: 'click', pageUrl: pageFor('home'), viewportWidth: 390, viewportHeight: 844,
    timestamp: 1700000000123, count: 1, x: 34, y: 321, selector: '#start > .button:nth-child(2) svg' }
  const send = (fields, scroll) => cleanInteraction(JSON.stringify({ version: 1, events: [
    { ...base, ...fields, title: sentinel, extra: href },
  ] }), surface, scroll)
  assert.deepEqual(JSON.parse(send({})).events, [base])
  for (const selector of ['#' + sentinel, '.' + sentinel, '[href="' + href + '"]', 'a:hover', 'input', 'button#id', 'button:nth-child(4242424242424242)']) {
    assert.equal(JSON.parse(send({ selector })).events[0].selector, undefined)
  }
  for (const fields of [{ pageUrl: href }, { pageUrl: 'about:blank' }, { pageUrl: base.pageUrl + '#x' },
    { type: 'network' }, { count: 2 }, { x: -1 }, { y: sentinel }, { viewportHeight: null }, { timestamp: href }])
    assert.equal(send(fields), null)
  const swipe = { type: 'scroll', maxScrollX: 0, maxScrollY: 100, maxScrollWidth: 390, maxScrollHeight: 944 }
  assert.equal(send(swipe), null)
  assert.equal(send({}, true), null)
  assert.equal(send({ ...swipe, maxScrollY: sentinel }, true), null)
  const scroll = JSON.parse(send(swipe, true)).events[0]
  assert.equal(scroll.maxScrollY, 100)
  assert.ok(!('selector' in scroll || 'x' in scroll || 'title' in scroll || 'extra' in scroll))
  assert.equal(cleanInteraction(JSON.stringify({ version: 99, events: [base] }), surface), null)
})

test('a held notice recording is kept only under the policy it recorded with', () => {
  // The project's current settings: full capture, heatmaps, local masking.
  const project = { configs: { sessionReplay: {
    sr_interaction_config: { batch: false, enabled: true },
    sr_privacy_config: { maskAttributes: [], maskSelector: [], blockSelector: [], unmaskSelector: [],
      defaultMaskLevel: 'light', urlMaskLevels: [] },
    sr_sampling_config: { sample_rate: 1, capture_enabled: true },
  } } }
  // What the recorder receives: undefined settings do not survive the JSON response.
  assert.deepEqual(JSON.parse(JSON.stringify(configResponse(heldPolicy()))), heldPolicy())
  assert.ok(sameAsHeld(configResponse(project)) && sameAsHeld(heldPolicy()))
  const change = (key, value) => {
    const copy = structuredClone(project)
    Object.assign(copy.configs.sessionReplay[key], value)
    return sameAsHeld(configResponse(copy))
  }
  for (const [key, value] of [
    ['sr_sampling_config', { capture_enabled: false }], ['sr_sampling_config', { sample_rate: 0.5 }],
    ['sr_sampling_config', { min_session_duration_ms: 5000 }], ['sr_sampling_config', { capture_enabled_mobile: true }],
    ['sr_interaction_config', { enabled: false }], ['sr_privacy_config', { defaultMaskLevel: 'medium' }],
    ['sr_privacy_config', { blockSelector: ['.remote-block'] }], ['sr_privacy_config', { maskSelector: ['.remote-mask'] }],
    ['sr_privacy_config', { maskAttributes: ['title'] }],
  ]) assert.equal(change(key, value), false, JSON.stringify(value))
  const targeted = structuredClone(project)
  targeted.configs.sessionReplay.sr_targeting_config = { key: 'sr_targeting_config', variants: {} }
  assert.equal(sameAsHeld(configResponse(targeted)), false)
  for (const value of [null, undefined, {}, { configs: {} }]) assert.equal(sameAsHeld(value && configResponse(value)), false)
  // Local masking still applies to a held recording.
  assert.equal(heldPolicy().configs.sessionReplay.sr_privacy_config.defaultMaskLevel, privacyConfig.defaultMaskLevel)
})

test('Element Text is read only where a replay under the project settings shows text', () => {
  const settings = sr_privacy_config => configResponse({ configs: { sessionReplay: { sr_privacy_config } } })
    .configs.sessionReplay.sr_privacy_config
  // closest() matches the listed selectors and, like a browser, throws on one it cannot read.
  const element = (...applies) => ({
    closest(selectors) {
      const list = selectors.split(',')
      if (list.some(selector => selector.includes('[['))) throw new SyntaxError('unreadable selector')
      return list.some(selector => applies.includes(selector)) ? {} : null
    },
  })
  const plain = element()
  for (const project of [undefined, settings({}), settings({ defaultMaskLevel: 'light' }), settings({ defaultMaskLevel: 'medium' })])
    assert.equal(textHidden(plain, project), false)
  assert.equal(textHidden(plain, settings({ defaultMaskLevel: 'conservative' })), true)
  for (const local of ['[data-amp-block]', '.amp-mask', 'input', 'textarea', '[contenteditable]', '[data-private]',
    'input[type="password"]'])
    assert.equal(textHidden(element(local), settings({})), true, local)
  assert.equal(textHidden(element('.remote-mask'), undefined), false)
  assert.equal(textHidden(element('.remote-mask'), settings({ maskSelector: ['.remote-mask'] })), true)
  assert.equal(textHidden(element('.remote-block'), settings({ blockSelector: '.remote-block' })), true)
  assert.equal(textHidden(element('.public'), settings({ maskSelector: ['.remote-mask'], blockSelector: ['.remote-block'] })), false)
  // An unreadable project selector hides the text rather than reveal it.
  assert.equal(textHidden(plain, settings({ maskSelector: ['a[[b'] })), true)
  assert.equal(textHidden(null, settings({})), true)
})
