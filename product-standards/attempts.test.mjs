import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const golf = require('../analytics/events.json').service === 'golfer-maker'
const portfolio = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
const events = golf ? ['training_started','training_ready_seen','training_claimed'] :
  ['workout_started','workout_resumed','workout_completed']
const field = golf ? 'training_id' : 'workout_session_id'
const detail = key => ({ [golf ? 'trainingKey' : 'workoutKey']: key, [field]: 'a'.repeat(64),
  exit_reason: 'user_aborted', message: 'private@example.test' })

function fixture(member) {
  const uid = member ? 'demoSharedMember01' : undefined
  const store = new Map(golf && uid ? [['gm-session',uid]] : [])
  const sent = []
  const handlers = {}
  function open() {
    const env = {
      location: { origin: 'https://crazydann.github.io', pathname: golf ? '/golfer_maker/' : '/baro-align/', hash:'',search:'' },
      navigator: { onLine:true },
      localStorage: {getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k)},
      fetch: async (_,req) => {sent.push(...JSON.parse(req.body).events); return {ok:true,status:200}},
      addEventListener(name,fn) { handlers[name] = fn },
      requestAnimationFrame() {return 1},
      document: {addEventListener(){}, getElementById(){return null}, querySelector: s =>
        s === (golf ? '#creator:not([hidden])' : '#play:not([hidden])') ? {} : null},
    }
    const user = portfolio.create({projectKey:'test-activity',region:'US'}, () => uid, env, () => !uid, () => 'member@example.test')
    return user
  }
  return {open, sent, handlers, last: name => sent.findLast(e => e.event_type === name)?.event_properties}
}

for (const member of [false,true]) test('one scoped attempt through a reload, no caller ID or input · ' + (member ? 'member':'guest'),async () => {
  const f = fixture(member)
  const first = f.open()
  const key = 1701234567890
  assert.equal(await first.record(events[0],detail(key)),false)
  assert.ok(first.setConsent(true))
  assert.ok(await first.record(events[0],detail(key)))
  const start = f.last(events[0])[field]
  assert.match(start,/^[a-f0-9]{64}$/)
  assert.notEqual(start,'a'.repeat(64))
  const next = f.open()
  for (const e of events.slice(1)) {
    assert.ok(await next.record(e,detail(key)),e)
    assert.equal(f.last(e)[field],start)
  }
  assert.ok(await next.record(events[0],detail(key+1)))
  assert.notEqual(f.last(events[0])[field],start)
  assert.ok(await next.record('page_exited',detail(key+1)))
  assert.equal(f.last('page_exited').exit_reason,golf ? undefined : 'backgrounded')
  assert.ok(!JSON.stringify(f.sent).includes(String(key)))
  assert.ok(!JSON.stringify(f.sent).includes('private@example.test'))
  assert.ok(next.setConsent(false))
  assert.equal(await next.record(events[0],detail(key)),false)
  assert.ok(next.setConsent(true))
  assert.ok(await next.record(events[0],detail(key)))
  assert.notEqual(f.last(events[0])[field],start)
})

test('browser errors only expose a fixed group, source and reviewed screen', async () => {
  const f = fixture(false)
  const u = f.open()
  const bad = new TypeError('Cannot read properties of null at private@example.test')
  f.handlers.error({type:'error',error:bad})
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(!f.last('client_error_observed'))
  assert.ok(u.setConsent(true))
  for (const [type,err,group] of [
    ['error',bad,'missing_value'], ['unhandledrejection',new DOMException('private@example.test','QuotaExceededError'),'storage_access'],
    ['unhandledrejection',{get name(){throw Error('secret')}},'other']
  ]) {
    f.handlers[type]({type, error:err,reason:err})
    await new Promise(resolve => setImmediate(resolve))
    const p = f.last('client_error_observed')
    assert.equal(p.error_group,group)
    assert.equal(p.error_source,type === 'error' ? 'script' : 'rejection')
    assert.equal(p.screen_id,golf?'creator':'workout')
  }
  assert.doesNotMatch(JSON.stringify(f.sent),/private@example|secret|properties of null/)
})
