import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, apps, memberKey, period } from './aggregate.mjs'
import { render } from './report.mjs'
import { supported, waveTasks } from './wave.mjs'

const range = period('2025-01-05', 2, Date.parse('2025-01-05T15:00Z'))
const replayField = '[Amplitude] Session Replay ID'
const privateText = 'https://private.invalid/path'
const email = n => 'synthetic-'+n+'@example.invalid'
const device = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0')

// Run the whole export path with shuffled event order and duplicate starts.
function reports(topic, {index=0,role='guest',total=50,gaps=[10,10],omit=[],sameOwner=false,
                          version=index ? '63.0' : '8.25',rehearsals=[]} = {}) {
  const report = aggregate(range,new Set(rehearsals.map(n => memberKey(email(n)))))
  for (let w=0; w<2; w++) {
    for (let n=0; n<total; n++) {
      const owner = sameOwner ? 0 : n
      const id = role === 'guest' ? device(owner) : device(n)
      const sid = (range.start+w*7+1)*86_400_000 + n*10000
      const link = {[replayField]:id+'/'+sid}
      const gap = n < gaps[w]
      const event = (name,delay=0,props={}) => report.add(index, {
        app:apps[index].project, time:sid+delay, session_id:sid, event_type:name,
        device_id:id, user_id:role==='member' ? email(owner) : undefined, app_version:version,
        event_properties:{service:apps[index].service, visitor_type:role, identity_scope:role+'_app',
          text:privateText, ...props}
      })
      if (omit.includes(n)) event('replay_unavailable',20,{replay_state:'restricted'})
      if (gap && topic === 'early') event('page_exited',2100,{page_state:'unloaded'})
      if (!gap || topic==='upload' || topic==='action') {
        if (!gap || topic!=='upload') event('replay_snapshot_sent',900,link)
        event('control_viewed',700,gap && topic==='action' ? {} : link)
        event('screen_viewed',10,link) // Before the SDK start. Cannot mask an action gap.
        event('replay_started',400,link)
      }
      event('session_started')
      event('session_started')
    }
  }
  return report.result()
}

test('Wave drafts separate app and visitor types and never copy evidence or identities', () => {
  for (const [topic,index,role,label] of [
    ['early',0,'guest','바로얼라인 비회원 · 리플레이 시작 전 빠른 종료'],
    ['start',1,'member','골퍼 메이커 회원 · 녹화 시작 신호 공백'],
    ['upload',0,'member','바로얼라인 회원 · 첫 화면 전송 확인 공백'],
    ['action',1,'guest','골퍼 메이커 비회원 · 녹화 시작 후 행동 연결 공백']
  ]) {
    const report = reports(topic,{index,role,gaps:[11,12]})
    const tasks = waveTasks(report,false)
    assert.equal(tasks.length,1)
    const [task] = tasks
    assert.equal(task.title,label)
    assert.deepEqual(task.values,[[12,50],[11,50]])
    assert.match(task.prompt,index ? /training_claimed/ : /workout_completed/)
    assert.match(task.prompt,/되돌릴 기준/)
    const page = render(report,false)
    assert.ok(page.includes(task.prompt))
    assert.ok(page.includes('마지막 주 12/50 · 전주 11/50'))
    assert.doesNotMatch(task.prompt,/12\/50|11\/50|93418[67]/)
    assert.deepEqual(waveTasks(report,true),[])
    for (const hidden of [email(12),memberKey(email(12)),privateText,device(0)]) {
      assert.ok(!(page+JSON.stringify(report)).includes(hidden))
    }
  }
})

test('Wave tasks require two complete weeks with sufficient evidence and supported versions', () => {
  assert.equal(supported(0,'8.9'),false)
  assert.equal(supported(1,'v62.99'),false)
  assert.equal(supported(0,'8.25.1'),true)
  for (const options of [
    {total:49}, {gaps:[10,9]}, {total:101,gaps:[10,10]}, {gaps:[43,43]},
    {sameOwner:true}, {sameOwner:true,role:'member'}, {role:'member',rehearsals:[0]},
    {omit:[0]}, {version:'8.24'}, {version:'not-reviewed'}, {version:null},
  ]) assert.deepEqual(waveTasks(reports('upload',options),false),[])
})

test('Guest overlap flags only material observed declines with large enough disjoint groups', () => {
  const week = (a,b,c) => ({devices:[a+b,b+c],both:b,union:a+b+c})
  const tasks = (...linkedGuests) => waveTasks({checks:[],linkedGuests},false)
  const before=week(15,20,15), after=week(15,15,20)
  const [item] = tasks(after,before)
  assert.match(item.prompt,/guest_linked/)
  assert.deepEqual(item.values,[[15,50],[20,50]])
  assert.deepEqual(tasks(before,after),[])
  assert.deepEqual(tasks(week(15,16,19),before),[])
  assert.deepEqual(tasks(week(19,9,22),before),[])
  assert.deepEqual(tasks(week(9,11,30),before),[])
  assert.deepEqual(tasks(after),[])
})

test('A total outage stays visible locally when copyable tasks are suppressed', () => {
  for (const topic of ['start','upload','action']) {
    const report = reports(topic,{gaps:[50,50]})
    assert.deepEqual(waveTasks(report,false),[])
    const page = render(report,false)
    assert.match(page,/즉시 점검이 필요합니다/)
    assert.match(page,/50\/50/)
    assert.doesNotMatch(page,/\[Wave 검토 요청\]/)
  }
  assert.doesNotMatch(render(reports('start',{gaps:[0,0]}),false),/즉시 점검이 필요합니다/)
})

function session(report, sid, index = 0, role = 'guest', scope = role + '_app') {
  const id = device(7)
  const link = {[replayField]:id+'/'+sid}
  function send(event_type, delay, event_id, detail={}, user_id) {
    report.add(index,{event_type, event_id, time:sid+delay, device_id:id, session_id:sid,
      user_id, app_version:index ? '63.0' : '8.25',
      event_properties:{service:apps[index].service,visitor_type:role,identity_scope:scope,...detail}})
  }
  return {send,link}
}
const end = Date.parse('2025-01-05T15:00Z')

test('First 30 minutes are observable in both weeks, tail and restricted sessions stay outside QA', () => {
  const report = aggregate(range,new Set())
  for (const edge of [end,end-7*86400000]) {
    const boundary = session(report,edge-100)
    boundary.send('session_started',0,1)
    boundary.send('replay_started',101,2,boundary.link)
    const ok = session(report,edge-1800000)
    ok.send('session_started',0,1)
    ok.send('replay_started',1000,2,ok.link)
    ok.send('replay_snapshot_sent',1500,3,ok.link)
    const hidden = session(report,edge-1900000)
    hidden.send('session_started',0,1)
    hidden.send('session_backgrounded',90,2,{replay_state:'restricted'})
    const long = session(report,edge-3600000)
    long.send('session_started',0,1)
    long.send('replay_started',1800000,2,long.link)
  }
  const {replay,checks} = report.result()
  assert.equal(replay[0].guest.censored,2)
  assert.equal(replay[0].guest.restricted,2)
  for (const week of checks[0].guest) {
    assert.deepEqual(week.start,{total:2,gap:1,sufficient:false})
    assert.deepEqual(week.upload,{total:1,gap:0,sufficient:false})
    assert.equal(week.action.total,0)
  }
})

test('Check both Replay IDs, tie-break by event_id and distinguish a missing start from impossible order', () => {
  const report = aggregate(range,new Set())
  for (let i=0;i<6;i++) {
    const {send,link} = session(report,end-3600000-i)
    send('session_started',0,1)
    send('replay_snapshot_sent',100,i===2 ? 2 : i===3 ? undefined : 4,link)
    if (i===4) continue
    send('replay_started',100,3,i===0 ? {} : i===1 ? {[replayField]:'wrong'} : link)
    send('control_viewed',100,5,{})
    send('control_activated',100,2,link)
  }
  const {replay,checks} = report.result()
  assert.equal(replay[0].guest.invalidReplay,2)
  assert.equal(replay[0].guest.uncertainOrder,2)
  assert.equal(replay[0].guest.started,3)
  assert.equal(replay[0].guest.snapshots,4)
  const week = checks[0].guest[0]
  assert.equal(week.start.total,2)
  assert.equal(week.start.gap,1)
  assert.equal(week.upload.total,1)
  assert.equal(week.upload.gap,0)
  assert.equal(week.action.total,1)
  assert.equal(week.action.gap,1)
})

test('A different member cannot provide Replay evidence for a matching session key', () => {
  const report = aggregate(range,new Set())
  const {send,link} = session(report,end-3600000,0,'member')
  send('session_started',0,1,{},email(1))
  send('replay_started',200,2,link,email(2))
  assert.equal(report.result().replay[0].member.started,0)
  assert.equal(report.result().replay[0].member.missingStart,1)
})

test('Guest overlap needs linked foreground use after a start and uses the actual activity week', () => {
  const report = aggregate(range,new Set())
  const edge = end-7*86400000
  const a = session(report,edge-200,0,'guest','guest_linked')
  const b = session(report,edge-100,1,'guest','guest_linked')
  for (const {send,link} of [a,b]) {
    send('session_started',0,1)
    send('service_opened',5,2)
    send('replay_started',10,3,link)
  }
  assert.ok(report.result().linkedGuests.every(w => w.union===0))
  b.send('club_job_control_viewed',200,4,b.link)
  a.send('screen_viewed',400,4,a.link)
  a.send('control_activated',400,5,a.link)
  const [recent,previous]=report.result().linkedGuests
  assert.equal(previous.union,0)
  assert.equal(recent.both,1)
  assert.deepEqual(recent.first,[0,1])
})

test('An export with broken replay identifiers shows a local integrity warning even without eligible checks', () => {
  const report = aggregate(range,new Set())
  for (let n=0;n<50;n++) {
    const {send} = session(report,end-3600000-n)
    send('session_started',0,1)
    send('replay_started',100,2,{[replayField]:'invalid-id'})
  }
  const data = report.result()
  assert.equal(data.checks[0].guest[0].start.total,0)
  assert.deepEqual(waveTasks(data,false),[])
  assert.match(render(data,false),/전체 기간 · 녹화 연결 ID 오류 50\/50/)
  assert.doesNotMatch(render(data,false),/invalid-id/)
})
