'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')
const install = require('./assets/guest-entry.js')
const flush = () => new Promise(resolve => setImmediate(resolve))
const slot = 'gm.guest-entry.v1'

function start(values = new Map(), record = async () => true) {
  let online = true, guest = true, allow = true, end = Date.now() + 60000
  const usage = {
    consent: () => allow,
    isGuest: () => guest,
    deliveryReady: () => allow && online,
    choice: () => ({here: 'golf', guest, pending: !allow, expiresAt: end}),
  }
  const calls = [], retries = []
  const document = Object.assign(new EventTarget(), {hidden:false})
  const browser = Object.assign(new EventTarget(), {
    document, crypto:{ randomUUID },
    localStorage: {getItem:k => values.get(k), setItem:(k,v) => values.set(k,v), removeItem:k => values.delete(k)},
    setTimeout(job) { retries.push(job) }, clearTimeout() {},
  })
  const resume = install(usage, browser, async () => ({
    async recordVisit(key, valid) {
      calls.push(key)
      return record(key, valid)
    }
  }))
  return {
    calls, values, retries, resume, accept:usage.startGuestEntry, browser,
    offline() { online = false }, connect() { online = true; browser.dispatchEvent(new Event('online')) },
    login() { guest = false }, withdraw() { allow = false }, expire() { end = Date.now() - 1 },
    expiry(next) { end = next }, end:() => end,
  }
}

test('an old participation, an unaccepted draft and a signed in user cannot silently register guest visits', async () => {
  const old = start()
  await old.resume()
  old.connect()
  const draft = start(), member = start()
  draft.withdraw()
  member.login()
  for (const a of [draft, member]) a.accept()
  await flush()
  for (const a of [old, draft, member]) {
    assert.equal(a.calls.length, 0)
    assert.equal(a.values.size, 0)
  }
})

test('one visit survives multiple entry points and reloads, with no identifier left after acknowledgment', async () => {
  const a = start()
  a.accept()
  a.accept()
  a.connect()
  await flush()
  assert.equal(a.calls.length, 1)
  assert.match(a.calls[0], /^[a-f0-9]{32}$/)
  assert.deepEqual(JSON.parse(a.values.get(slot)), {end:a.end()})
  const reload = start(a.values)
  reload.expiry(a.end())
  await reload.resume()
  assert.equal(reload.calls.length, 0)
  reload.expire()
  await reload.resume()
  assert.equal(a.values.size, 0)
  reload.expiry(Date.now() + 60000)
  reload.accept()
  await flush()
  assert.equal(reload.calls.length, 1)
  assert.notEqual(reload.calls[0], a.calls[0])
})

test('recovering after offline play, a lost reply, or a second tab uses the same non-analytics key', async () => {
  const a = start(new Map(), async () => { throw Error('lost reply') })
  a.offline()
  a.accept()
  assert.equal(a.calls.length, 0)
  const b = start(a.values)
  b.expiry(a.end())
  a.connect()
  await flush()
  await b.resume()
  assert.equal(b.calls.length, 1)
  assert.equal(b.calls[0], a.calls[0])
  await a.retries[0]()
  assert.equal(a.calls.length, 1)
})

test('expiry, withdrawal and account switching cancel pending registration and retries', async () => {
  for (const stop of ['expire', 'withdraw', 'login']) {
    let check, finish
    const a = start(new Map(), (_, valid) => {
      check = valid
      return new Promise(resolve => { finish = resolve })
    })
    a.accept()
    await flush()
    assert.equal(check(), true)
    a[stop]()
    a.browser.dispatchEvent(new Event('consentchange'))
    assert.equal(check(), false)
    finish(true)
    await flush()
    assert.equal(a.values.size, 0)
    assert.equal(a.retries.length, 0)
  }
})
