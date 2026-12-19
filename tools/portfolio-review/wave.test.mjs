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
