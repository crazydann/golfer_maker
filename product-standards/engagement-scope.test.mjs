import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const { service } = require('../analytics/events.json')
const golf = service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const pathname = golf ? '/golfer_maker/' : '/baro-align/'
const previewKey = golf ? 'gm_training_copy_v1' : 'ba_camera_copy_v1'
const preview = '?PREVIEW=true&' + previewKey + '=treatment'
const editor = '?VISUAL_EDITOR=true'
const viewed = '[Guides-Surveys] Guide Viewed'

// Route real portfolio.screen() and the reviewed HTTP V2 sender through local
// SDK doubles. Each fixture is a new document with a fresh guest receipt.
async function fixture({ search = '', opener = null, hash = '', frame, consent = true } = {}) {
  let bridge, render, surface = 'home', protectedSelector
  const values = new Map(), calls = [], sent = []
  const modal = { querySelector: selector => selector === surface }
  const location = { origin: 'https://crazydann.github.io', pathname, search, hash }
  const env = {
    location, opener, navigator: { onLine: true },
    ...(frame && { frameElement: { id: 'amp-device-iframe' }, parent: { location: { origin: frame }, opener: {} } }),
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(fn) { render = fn; return 1 },
    cancelAnimationFrame() {},
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
    fetch: async (_, req) => { sent.push(...JSON.parse(req.body).events); return { ok: true } },
    ProductEngagement: { start(options) {
      bridge = options
      return { ready: true, visible() {}, forward(event, guides) { calls.push({ event, guides }) } }
    } },
  }
  const client = portfolio.create({ projectKey: 'test-only', region: 'US' }, () => null, env, () => true)
  env.document = {
    querySelector(selector) {
      if (protectedSelector && selector.includes(protectedSelector)) return {}
      if (golf && selector === '#popup[open]' && surface !== 'home') return modal
      if (!golf && selector === '#golf:not([hidden])' && surface === 'tour') return modal
      if (!golf && selector === '#play:not([hidden])' && surface === 'workout') return {}
      if (!golf && selector === '#sheet:not([hidden])' && surface === 'account') return modal
      return null
    },
    getElementById: id => id === 'accountPanel' && surface === 'account' ? {} : null,
  }
  async function show(id, area) {
    surface = id
    protectedSelector = area
    client.activate()
    render?.()
    await settle()
  }
  if (consent) assert.ok(client.choice().save({ golf: golf ? 15 : 0, baro: golf ? 0 : 15, link: false }, true))
  await show('home')
  return { bridge, calls, sent, location, client, show }
}

test('gameplay enables native Web signals while guide triggers remain on their original screens', async () => {
  const { bridge, calls, sent, show } = await fixture()
  assert.ok(bridge.guidesAllowed())
  for (const [selector, id] of (golf ? [['#putt-hit', 'putt'], ['#tour-play', 'tour_play']] :
    [['workout', 'workout'], ['tour', 'tour']])) {
    await show(selector)
    assert.equal(bridge.screen(), id)
    assert.ok(bridge.allowed())
    assert.equal(bridge.guidesAllowed(), false)
    bridge.emit({ event_type: '$exposure', event_properties: { flag_key: previewKey, variant: 'A' } })
    bridge.emit({ event_type: '$exposure', event_properties: { flag_key: 'pilot-autocapture-stop', variant: 'on' } })
    bridge.emit({ event_type: viewed, event_properties: {} })
    bridge.surveyDelivery('succeeded')
    await settle()
    assert.deepEqual(sent.filter(e => e.event_type === '$exposure' && e.event_properties.screen_id === id)
      .map(e => e.event_properties.flag_key), [previewKey])
    assert.ok(!sent.some(e => [viewed, 'survey_response_delivery'].includes(e.event_type)))
    await show('home')
    assert.ok(bridge.guidesAllowed())
    assert.ok(calls.some(c => c.event.event_type === 'screen_exited' && c.event.event_properties.screen_id === id && c.guides === false))
  }
})

test('account, consent, payment and raw camera screens cannot approve SDK signals', async () => {
  const { bridge, sent, show, client } = await fixture()
  for (const [id, protector] of [[golf ? '#membership' : 'account'], ['home', '#consent-center[open]'],
    ['home', 'input[autocomplete^="cc-"'], ['home', 'input[type="password"]'],
    ...(!golf ? [['workout', '#camBox:not([hidden])'], ['home', '#checkVideo']] : [])]) {
    await show(id, protector)
    assert.equal(bridge.allowed(), false)
    assert.equal(bridge.guidesAllowed(), false)
    bridge.emit({ event_type: '$impression', event_properties: { flag_key: previewKey, variant: 'A' } })
  }
  await show('home')
  assert.ok(!sent.some(e => e.event_type === '$impression'))
  assert.ok(bridge.allowed())
  client.setConsent(false)
  assert.equal(bridge.allowed(), false)
})

test('only an approved tool URL can retain an editor opener after SDK cleanup', async () => {
  for (const setup of [{ search: editor, opener: {} }, { search: preview }, { search: preview, opener: {} },
    { search: preview + '&' + (golf ? 'gm_' : 'ba_') + 'next_copy_v2=B' },
    { search: editor, frame: 'https://crazydann.github.io' }]) {
    const { bridge, location } = await fixture(setup)
    assert.ok(bridge.allowed())
    assert.equal(bridge.guidesAllowed(), false)
    location.pathname = '/other-project/'
    assert.equal(bridge.allowed(), false)
    location.pathname = pathname
    location.search = ''
    assert.ok(bridge.allowed())
    assert.equal(bridge.guidesAllowed(), false)
    location.search = '?token=private'
    assert.equal(bridge.allowed(), false)
  }
  for (const setup of [{ opener: {} }, { search: editor }, { search: editor, opener: { closed: true } },
    { search: editor, frame: 'https://example.org' }, { search: editor, opener: {}, consent: false },
    { search: editor + '&token=private', opener: {} }, { search: preview + '&token=private' },
    { search: '?PREVIEW=true&unreviewed=admin' }, { search: preview + '=other' },
    { search: '?PREVIEW=true&' + (golf ? 'ba_' : 'gm_') + 'other=A' }, { search: preview, hash: '#invitation' }]) {
    assert.equal((await fixture(setup)).bridge, undefined)
  }
})
