'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const script = readFileSync(require.resolve('./vendor/auto-update.js'), 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))

function browser(online = true) {
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { querySelector: () => null })
  const sw = new EventTarget()
  const navigator = { serviceWorker: sw, onLine: online }
  const app = { window, document, navigator, sw, now: 0, reloads: 0, checks: 0, idle: true }
  runInNewContext(script, {
    window, document, navigator,
    performance: { now: () => app.now },
    setInterval: fn => { app.poll = fn },
    setTimeout: fn => { app.retry = fn },
    clearTimeout: () => { app.retry = null },
    location: { reload: () => app.reloads++ },
  })
  sw.controller = { postMessage() {} }
  const registration = { update: async () => { app.checks++; await app.request?.() } }
  window.AppUpdates.watch({
    version: 10, reply: 'ready', probe: 'verify', idle: () => app.idle,
    status: info => { app.status = info }, register: async () => registration,
  })
  app.reply = (version, ready = true, source = sw.controller) => sw.dispatchEvent(
    Object.assign(new Event('message'), { data: { type: 'ready', version, ready }, source }))
  return app
}

test('launch checks immediately and accepts only a newer complete release from the controller once', async () => {
  const app = browser()
  await tick()
  assert.equal(app.checks, 1)
  const old = app.sw.controller
  app.sw.controller = { postMessage() {} }
  app.sw.dispatchEvent(new Event('controllerchange'))
  app.reply(11, true, old)
  app.reply(10)
  app.reply(11, false)
  assert.equal(app.status.next, null)
  assert.equal(app.reloads, 0)
  app.reply(11)
  app.reply(11)
  assert.equal(app.reloads, 1)
})

test('offline launch and hidden tabs defer, then every actual return checks again', async () => {
  const app = browser(false)
  await tick()
  assert.equal(app.checks, 0)
  app.navigator.onLine = true
  app.window.dispatchEvent(new Event('online'))
  await tick()
  app.document.hidden = true
  app.document.dispatchEvent(new Event('visibilitychange'))
  app.reply(11)
  assert.equal(app.reloads, 0)
  assert.equal(app.checks, 1)
  app.document.hidden = false
  app.document.dispatchEvent(new Event('visibilitychange'))
  await tick()
  app.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  await tick()
  assert.equal(app.checks, 3)
  app.idle = false
  app.reply(11)
  assert.equal(app.status.next, 11)
  assert.equal(app.reloads, 0)
  app.idle = true
  app.retry()
  assert.equal(app.reloads, 1)
})

test('periodic updates still require a quiet screen and never reload from a replaced worker', async () => {
  const app = browser()
  await tick()
  await app.poll()
  app.document.dispatchEvent(new Event('input'))
  app.reply(11)
  assert.equal(app.reloads, 0)
  app.now += 5100
  app.sw.controller = { postMessage() {} }
  app.retry()
  assert.equal(app.reloads, 0)
  app.reply(12)
  assert.equal(app.reloads, 1)
})

test('return signals during an interrupted check queue a single follow-up', async () => {
  const app = browser()
  let interrupt
  app.request = () => new Promise((_, reject) => { interrupt = reject })
  await tick()
  app.window.dispatchEvent(new Event('online'))
  app.document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(app.checks, 1)
  app.request = null
  interrupt(Error('offline'))
  await tick()
  assert.equal(app.checks, 2)
  assert.equal(app.reloads, 0)
})

test('a foreground release held by a dialog waits between consecutive taps after resume', async () => {
  const app = browser()
  await tick()
  app.idle = false
  app.document.dispatchEvent(new Event('visibilitychange'))
  app.reply(11)
  app.now = 7500
  app.document.dispatchEvent(new Event('pointerup'))
  app.idle = true
  app.retry()
  assert.equal(app.reloads, 0)
  app.now += 4900
  app.document.dispatchEvent(new Event('keydown'))
  app.now += 300
  app.retry()
  assert.equal(app.reloads, 0)
  app.now += 5000
  app.retry()
  assert.equal(app.reloads, 1)
})
