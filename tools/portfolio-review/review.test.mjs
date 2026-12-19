import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { aggregate, apps, memberKey, period } from './aggregate.mjs'
import { brief } from './brief.mjs'

const person = 'a'.repeat(64), demo = 'd'.repeat(64)
const latest = period('2025-01-05', 2, Date.parse('2025-01-05T15:00Z'))
function event(app, id, key, changes) {
  return {
    app:apps[app].project, event_time:'2025-01-01 14:00:00.000000',
    event_type:apps[app].core, $insert_id:key, user_id:id,
    event_properties:{ service:apps[app].service, identity_scope:'member_linked' }, ...changes
  }
}

test('Only complete KST weeks, including Monday midnight and the year boundary', () => {
  assert.deepEqual(period(undefined, 2, Date.parse('2025-01-05T15:00Z')), latest)
  assert.throws(() => period('2025-01-05', 2, Date.parse('2025-01-05T14:59:59Z')))
  assert.throws(() => period('2025-01-04'))
  assert.throws(() => period('2025-01-05', 0))
  const report = aggregate(latest, new Set(), person)
  const add = (n, event_time) => report.add(0, event(0, person, n, {event_time}))
  add('a', '2024-12-29 14:59:59.999999')
  add('b', '2024-12-29 15:00:00')
  add('c', '2024-12-30T00:00:00+09:00')
  add('d', '2025-01-05T14:59:59Z')
  add('e', '2025-01-05 15:00:00')
  add('f', '2024-11-31 15:00:00')
  const {testers,quality} = report.result()
  assert.equal(testers[0].monday, '2024-12-30')
  assert.equal(testers[0].sunday, '2025-01-05')
  assert.equal(testers[0].core.days[0], 2)
  assert.equal(testers[1].core.days[0], 1)
  assert.equal(quality[0].invalid, 1)
  assert.equal(quality[0].outside, 1)
})

test('Separate scopes, projects, weeks, rehearsals, known failures and deduplicated actions', () => {
  const report = aggregate(latest, new Set([demo]), person)
  report.add(0, event(0, person, 'key'))
  report.add(0, event(0, demo, 'rehearsal'))
  report.add(1, event(1, person, 'key'))
  report.add(1, event(1, person, 'key'))
  report.add(1, event(1, person, 'v2', {time:Date.parse('2025-01-03T00:00Z'), event_time:null}))
  report.add(1, event(1, person, 'fail', {event_type:'tour_save_failed'}))
  report.add(1, event(1, person, 'fail', {event_type:'tour_save_failed'}))
  report.add(1, event(1, person, 'plan', {event_type:'operation_failed'}))
  report.add(1, event(1, person, 'open', {event_type:'service_opened'}))
  report.add(0, event(0, demo, 'invalid-project', {app:934186}))
  report.add(0, event(0, 'admin@@example.invalid', 'invalid-id'))
  report.add(0, event(0, person, null))
  for (const identity_scope of ['member_app','guest_linked','guest_app',undefined]) {
    report.add(0, event(0, person, 'guest', {event_properties:{service:'baro-align',identity_scope}}))
  }
  const {testers:[w],rehearsals:[r],quality} = report.result()
  assert.deepEqual(w.core, {both:1, union:1, members:[1,1], days:[1,2], soloDays:[1,2]})
  assert.deepEqual(w.failures, [0,1])
  assert.equal(w.open.union, 1)
  assert.equal(w.open.both, 0)
  assert.deepEqual(r.core.members, [1,0])
  assert.deepEqual(r.core.soloDays, [0,0])
  assert.equal(quality[0].invalid, 3)
  assert.equal(quality[0].unlinked, 4)
  assert.deepEqual(report.result().local, [{member:1,guest:1},{member:0,guest:0}])
  assert.equal(quality[1].duplicate, 2)
  assert.equal(JSON.stringify(report.result()).includes(person), false)
})

test('Linked email IDs use exact local keys and stay separate from historical member IDs', () => {
  const address = 'Tester+review@example.invalid', id = memberKey(address)
  assert.match(id, /^[a-f0-9]{64}$/)
  assert.notEqual(memberKey(address.toLowerCase()), id)
  assert.equal(memberKey(person), person)
  for (const invalid of [undefined, 1, {}, 'a@b', 'ab c@d.e', address + '\n', 'a'.repeat(251)+'@b.c'])
    assert.equal(memberKey(invalid), undefined)
  const report = aggregate(latest, new Set([id]), id)
  for (const index of [0,1]) {
    report.add(index, event(index, address, 'member'))
    report.add(index, event(index, person, 'legacy'))
    for (const identity_scope of ['member_app','guest_app','guest_linked']) {
      const row = event(index, address, identity_scope)
      row.event_properties.identity_scope = identity_scope
      report.add(index, row)
    }
    const guest = event(index, address, 'wrong-type')
    guest.event_properties.visitor_type = 'guest'
    report.add(index, guest)
  }
  const result = report.result()
  assert.deepEqual(result.rehearsals[0].core, {both:1, union:1, members:[1,1], days:[1,1], soloDays:[1,1]})
  assert.equal(result.testers[0].core.both, 1)
  for (const q of result.quality)
    assert.deepEqual(q, { duplicate:0, invalid:1, outside:0, unlinked:3, included:2 })
  for (const value of [address,id,person]) assert.equal(JSON.stringify(result).includes(value), false)
})

function runTest(t) {
  const dir = mkdtempSync(join(tmpdir(), 'weekly-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const invoke = (...args) => spawnSync(process.execPath, ['review.mjs', ...args], {
    cwd:new URL('.', import.meta.url), encoding:'utf8'
  })
  return {dir,invoke}
}

test('Read a JSON array and compressed NDJSON privately, without rendering identifiers or input text', t => {
  const {dir,invoke} = runTest(t)
  const output = join(dir, 'review.html')
  const baro = join(dir, 'baro.json'), golf = join(dir, 'golf')
  const secret = '<script>alert(42)</script>'
  mkdirSync(golf)
  const address = 'private@example.invalid'
  const row = event(1, address, 'redacted-key', {private:secret})
  writeFileSync(join(golf, 'records.json.gz'), gzipSync([row,row].map(r => JSON.stringify(r)).join('\n')))
  writeFileSync(baro, JSON.stringify([event(0,address,'baro'),event(0,demo,'rehearsal')], null, 2))
  writeFileSync(join(dir, 'solo'), memberKey(address))
  writeFileSync(join(dir, 'rehearsal'), demo)
  const args = ['--baro', baro, '--golf', golf, '--rehearsals', join(dir, 'rehearsal'),
    '--solo', join(dir,'solo'), '--out', output, '--end', '2025-01-05']
  const result = invoke(...args)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(statSync(output).mode & 0o077, 0)
  const html = readFileSync(output, 'utf8')
  assert.match(html,/4주 중 1주에 두 앱 모두 관측/)
  assert.match(html,/중복 제외<\/th><td>0<\/td><td>1/)
  assert.match(html,/default-src 'none'/)
  for (const privateValue of [address, memberKey(address), demo, 'redacted-key', dir, secret, '<script']) {
    assert.equal((html + result.stderr + result.stdout).includes(privateValue), false)
  }
  assert.equal(invoke(...args).status, 1)
  assert.equal(readFileSync(output, 'utf8'), html)
  writeFileSync(baro, '{"bad":"' + secret)
  const invalid = invoke(...args, '--out', join(dir, 'new.html'))
  assert.equal(invalid.status, 1)
  assert.equal((invalid.stderr+invalid.stdout).includes(secret), false)
  writeFileSync(baro, JSON.stringify([event(0,address,'baro')]))
  writeFileSync(join(dir, 'solo'), address)
  const unsafe = invoke(...args, '--out', join(dir,'unsafe.html'))
  assert.equal(unsafe.status, 1)
  assert.equal((unsafe.stderr+unsafe.stdout).includes(address), false)
})

test('Demo stays synthetic, outputs both modes, and refuses paths inside Git checkouts', t => {
  const {dir,invoke} = runTest(t)
  const output = join(dir, 'sample.html')
  assert.equal(invoke('--demo', '--out', output).status, 0)
  const html = readFileSync(output, 'utf8')
  assert.match(html,/가상 자료/)
  assert.match(html,/비회원 · 두 앱에 참여한 임시 기기/)
  assert.match(html,/리플레이 시작과 행동 연결/)
  assert.match(html,/바로얼라인 · 비회원<\/th><td>3<\/td><td>1<\/td><td>33.3%<\/td><td>1/)
  assert.doesNotMatch(html,/00000000-0000-4000-8000/)
  assert.match(html,/9명 중<\/small> 2명/)
  assert.match(html,/11명 중<\/small> 5명/)
  const notes = Array.from(html.matchAll(/<textarea readonly[^>]*>([\s\S]*?)<\/textarea>/g), match => match[1])
  assert.equal(notes.length, 8)
  for (const note of notes) {
    assert.match(note, /집계 수치가 없는/)
    assert.doesNotMatch(note, /[0-9]|관찰 표|실패 신호가/)
  }
  assert.match(html,/4주 중 3주에 두 앱 모두 관측/)
  assert.match(html,/4주 중 1주에 두 앱 모두 관측/)
  assert.equal(invoke('--demo', '--out', join(dir,'extra.html'), '--baro', output).status, 1)
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, '.git','HEAD'), 'test')
  assert.equal(invoke('--demo', '--out', join(dir,'blocked.html')).status, 1)
})

test('AI and Wave drafts use selected metrics, coarse disjoint groups and no individual data', () => {
  const row = (a,b,c) => ({
    private:person, failures:[81,82], monday:'2025-01-06',
    core:{members:[a+b,b+c], both:b, soloDays:[3,4]},
    open:{members:[99,99], both:2}
  })
  const large = [row(13,25,37), row(10,11,12)]
  const draft = brief(large, 'core', 'testers')
  assert.ok(draft.include)
  for (const text of [draft.ai, draft.wave]) {
    assert.match(text, /마지막 주 관측 규모는 바로얼라인만 10–19명, 양쪽 20–29명, 골퍼 메이커만 30–39명/)
    assert.match(text, /전주 관측 규모는 바로얼라인만 10–19명, 양쪽 10–19명, 골퍼 메이커만 10–19명/)
    assert.match(text, /practice_day_credited/)
    assert.doesNotMatch(text, /2025|13명|25명|37명|81|82|[a-f]{64}|service_opened/)
  }
  assert.match(draft.wave, /검증 계획/)
  assert.match(draft.ai, /원인, 실험 효과를 추정하지 마세요/)
  assert.match(brief(large, 'open', 'testers').ai, /service_opened/)
  for (const withheld of [
    brief(large, 'core', 'rehearsals'),
    brief(large, 'core', 'testers', true),
    brief(large, 'open', 'testers'),
    brief(large.slice(0,1), 'core', 'testers'),
    brief([row(9,40,50), large[1]], 'core', 'testers'),
    brief([large[0], row(14,99,1)], 'core', 'testers')
  ]) {
    assert.equal(withheld.include, false)
    assert.doesNotMatch(withheld.ai + withheld.wave, /[0-9]|관측 규모/)
  }
})

const device = '11111111-2222-4333-8444-555555555555'
const sid = Date.parse('2025-01-01T12:00:00Z')
const marker = '[Amplitude] Session Replay ID'
function signal(index, name, session=sid, delay=0, scope='guest_linked', properties={}) {
  const role = scope.split('_')[0]
  return {
    app:apps[index].project, device_id:device, session_id:session, time:session+delay,
    user_id:role === 'member' ? person : null, event_type:name,
    event_properties:{service:apps[index].service,identity_scope:scope,visitor_type:role,...properties}
  }
}

test('Weekly linked guest counts use only both-app temporary scope without exporting identities', () => {
  const report = aggregate(latest, new Set())
  const start = 'session_started'
  // A session start alone is not evidence of foreground use. The first
  // observed activity in the two apps is in reverse order from their starts.
  report.add(1,signal(1,'club_job_action',sid+200,20))
  report.add(0,signal(0,'screen_viewed',sid,500))
  report.add(0,signal(0,'control_activated',sid-7*86_400_000,100))
  report.add(0,signal(0,start,sid+800))
  report.add(1,signal(1,start,sid+200))
  report.add(0,signal(0,start,sid))
  report.add(0,signal(0,start,sid))
  report.add(0,signal(0,start,sid-7*86_400_000))
  report.add(1,signal(1,start,sid-7*86_400_000,0,'guest_app'))
  report.add(1,signal(1,start,sid-7*86_400_000,0,'member_linked'))
  report.add(1,signal(0,start,sid-7*86_400_000))
  report.add(1,{...signal(1,start),device_id:'invalid'})
  report.add(1,{...signal(1,start),user_id:person})
  report.add(1,signal(1,start,sid,0,'guest_linked',{visitor_type:'member'}))
  const result = report.result()
  assert.deepEqual(result.linkedGuests,[
    {devices:[1,1],union:1,both:1,first:[0,1],tied:0},
    {devices:[1,0],union:1,both:0,first:[0,0],tied:0}
  ])
  assert.equal(result.replay[0].guest.sessions,3)
  assert.equal(result.replay[1].guest.sessions,2)
  assert.equal(result.replay[1].member.sessions,1)
  assert.equal(result.replay[1].invalid,3)
  assert.equal(result.testers[0].open.union,0)
  for (const secret of [person,device,String(sid)]) assert.ok(!JSON.stringify(result).includes(secret))
})

test('Replay starts and action coverage stay independent across retries, scopes, and early exits', () => {
  const report = aggregate(latest,new Set())
  const add = (name,offset,delay=0,extra={},scope='guest_app') =>
    report.add(0,signal(0,name,sid+offset,delay,scope,extra))
  const link = {[marker]:device+'/'+sid}
  add('replay_snapshot_sent',0,2500,link)
  add('replay_snapshot_sent',0,2500,link)
  add('replay_snapshot_sent',1,2600,link) // mismatched session must not count
  add('control_activated',0,2000,link)
  add('replay_started',0,1200,link)
  add('replay_started',0,1200,link)
  add('replay_unavailable',0,500,{replay_state:'unavailable'})
  add('session_started',0)
  add('session_started',1)
  add('control_activated',1,300,link) // wrong session
  add('page_exited',1,3000,{page_state:'unloaded',replay_state:'starting'})
  add('session_started',2)
  add('page_exited',2,900,{page_state:'cached',replay_state:'starting'})
  add('replay_unavailable',2,10,{replay_state:'restricted'})
  add('replay_started',2,2000,{},'member_app') // no member start
  add('replay_started',2,2000,{},'guest_linked') // no linked start
  add('session_started',3)
  add('session_started',4)
  add('replay_snapshot_sent',4,2300,{[marker]:device+'/'+(sid+4)})
  add('page_exited',3,3001,{page_state:'unloaded',replay_state:'starting'})
  add('screen_viewed',3,100,{[marker]:device+'/'+(sid+3)})
  const { replay:[baro] } = report.result()
  assert.deepEqual(baro.guest, {
    sessions:5, started:1, snapshots:2, linked:1, failed:1, recovered:1,
    invalidReplay:1, uncertainOrder:0, censored:0,
    earlyExit:1, exitStarting:2, restricted:1, missingStart:1
  })
  assert.equal(baro.member.sessions,0)
  assert.equal(baro.member.missingStart,1)
})
