'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync(require.resolve('./assets/members-api.js'), 'utf8')
  .replace(/^import \{[^}]+\} from '[^']+'$/gm, '').replace(/^export /gm, '')

// Room creation time is private. Simulate the server rechecking its rule on
// each listener registration, independently of the age of the invitation.
function fixture() {
  const auth = { currentUser: {uid: 'member', emailVerified: true} }
  const room = 'a'.repeat(32)
  const values = []
  let notify, reject, timer, listeners = 0
  const watch = vm.runInNewContext(source + "\naccount = 'member'; watchPreview", {
    service: () => ({ auth }),
    doc(_, path, collection, id) {
      assert.deepEqual([path, collection, id], ['services/golfer-maker', 'roomInvites', room])
    },
    onSnapshot(_, options, next, error) {
      assert.equal(++listeners, 1)
      notify = (count, metadata = {}) => next({metadata, data: () => ({course: 21, count})})
      reject = error
      let open = true
      return () => {
        if (open) listeners--
        open = false
      }
    },
    setTimeout(cb, ms) {
      assert.equal(ms, 60000)
      timer = cb
    },
    clearTimeout() { timer = null },
  })
  const stop = watch(room, preview => values.push(preview?.count ?? null))
  return {
    auth, stop, values,
    snapshot: (...args) => notify(...args),
    expired: () => reject({code: 'permission-denied'}),
    renew() { const cb = timer; timer = null; cb() },
    active: () => !!timer || !!listeners,
  }
}

test('A room expiring without a document change is rechecked by the server and hidden', () => {
  const f = fixture()
  f.snapshot(1, {fromCache: true})
  f.snapshot(1, {hasPendingWrites: true})
  assert.deepEqual(f.values, [])
  f.snapshot(2)
  f.renew()
  f.expired()
  assert.deepEqual(f.values, [2, null])
  assert.equal(f.active(), false)
})

test('A full room, a user change or pausing stops all invitation reads', () => {
  for (const reason of ['full', 'user', 'pause']) {
    const f = fixture()
    f.snapshot(1)
    if (reason === 'full') f.snapshot(4)
    if (reason === 'user') {
      f.auth.currentUser = null
      f.snapshot(2)
    }
    if (reason === 'pause') f.stop()
    f.snapshot(3)
    assert.deepEqual(f.values, reason === 'full' ? [1, 4] : reason === 'user' ? [1, null] : [1])
    assert.equal(f.active(), false)
  }
})
