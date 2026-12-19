import { createReadStream, existsSync } from 'node:fs'
import { lstat, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { StringDecoder } from 'node:string_decoder'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'
import { aggregate, apps, memberId, period } from './aggregate.mjs'
import { render } from './report.mjs'

const usage = `node tools/portfolio-review/review.mjs --demo --out 파일.html
node tools/portfolio-review/review.mjs --baro 경로 --golf 경로 (--rehearsals 파일 | --no-rehearsals) --out 파일.html [--solo 파일] [--weeks 4] [--end YYYY-MM-DD]
날짜는 한국 시간 기준으로 이미 지난 일요일입니다. 원본, 가명 목록과 새 보고서는 Git 저장소 밖에 두세요.`

// Keep exports, private cohort lists and generated files out of checkouts.
async function privatePath(input) {
  let path = await realpath(input)
  while (path !== dirname(path)) {
    const git = join(path, '.git')
    if (existsSync(join(git, 'HEAD')) || (existsSync(git) && (await lstat(git)).isFile()))
      throw Error('Checkout path')
    path = dirname(path)
  }
}

async function members(path) {
  await privatePath(path)
  if (!(await lstat(path)).isFile()) throw Error('Expected a file')
  const ids = (await readFile(path, 'utf8')).trim().split(/\r?\n/)
  if (!ids.every(memberId)) throw Error('Expected linked member keys')
  return ids
}

async function readEvents(path, add) {
  const stats = await lstat(path)
  if (stats.isDirectory()) {
    const entries = await readdir(path, {withFileTypes:true})
    if (entries.some(entry => entry.name === '.git')) throw Error('Nested checkout')
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      if (entry.isDirectory() || /\.(jsonl?|ndjson)(\.gz)?$/i.test(entry.name))
        await readEvents(join(path, entry.name), add)
    }
    return
  }
  if (!stats.isFile()) throw Error('Expected a file')
  const streams = [createReadStream(path)]
  if (/\.gz$/i.test(path)) streams.push(createGunzip())
  await pipeline(...streams, async source => {
    // Stream JSONL exports even when their extension is .json. Small JSON
    // arrays and single formatted records are also supported for QA.
    const decoder = new StringDecoder()
    let pending = '', document
    for await (const chunk of source) {
      pending += decoder.write(chunk)
      if (document === undefined && pending.trimStart()) {
        pending = pending.trimStart()
        if (pending.startsWith('[')) document = true
        else if (pending.includes('\n')) document = pending.split('\n', 1)[0].trim() === '{'
      }
      if (document === false) {
        const lines = pending.split('\n')
        pending = lines.pop()
        for (const line of lines) if (line.trim()) add(JSON.parse(line))
      }
      if (pending.length > 16 * 1024 * 1024) throw Error('Use NDJSON')
    }
    pending += decoder.end()
    if (pending.trim()) {
      const data = JSON.parse(pending)
      if (Array.isArray(data)) data.forEach(add)
      else add(data)
    }
  })
}

function demo() {
  const range = period('2026-12-13', 4, Date.UTC(2026, 11, 14))
  const key = c => c.charCodeAt(0).toString(16).repeat(32)
  const report = aggregate(range, new Set([key('R')]), key('C'))
  const weeks = [
    ['ABCDEF', 'CDEGHI', 'ABCD', 'DGHI'],
    ['ABCDEFG', 'CDEFGHI', 'ABDE', 'CDGH'],
    ['ABCDEFGH', 'CDEFGHIJ', 'ABCDG', 'CGHIJ'],
    ['ABCDEFGH', 'DEFGHIJK', 'ABCDEF', 'EFHIJ']
  ]
  let n = 0
  weeks.forEach((week, w) => {
    for (const [i, list] of week.entries()) {
      const index = i % 2, app = apps[index]
      for (const c of list + 'R') {
        report.add(index, {
          time: (range.start + w * 7 + c.charCodeAt(0) % 6) * 86_400_000,
          event_type: i < 2 ? 'service_opened' : app.core,
          event_properties: {service:app.service, identity_scope:'member_linked'},
          user_id: key(c), insert_id: 'demo-' + ++n
        })
      }
    }
  })
  // Demonstrate normal, restricted and very short sessions independently
  // from the original member cohorts and without any production data.
  for (const [index,app] of apps.entries()) {
    for (const variant of ['guest','member','short','restricted']) {
      const member = variant === 'member'
      const scope = member ? 'member_app' : variant === 'guest' ? 'guest_linked' : 'guest_app'
      const device = '00000000-0000-4000-8000-' + variant.charCodeAt(0).toString().padStart(12,'0')
      const session = (range.start + 23) * 86_400_000 + index * 60_000
      const add = (name,delay,properties) => report.add(index,{
        event_type:name, device_id:device, session_id:session, time:session+delay,
        user_id:member ? key('A') : null, insert_id:'demo-' + ++n,
        event_properties:{service:app.service, identity_scope:scope, visitor_type:member ? 'member' : 'guest', ...properties}
      })
      add('session_started',0)
      if (variant === 'short') add('page_exited',200,{page_state:'unloaded',replay_state:'starting'})
      else if (variant === 'restricted') add('replay_unavailable',500,{replay_state:'restricted'})
      else {
        const link = {'[Amplitude] Session Replay ID':device+'/'+session}
        add('replay_started',500,link)
        add('control_activated',900,link)
        add('replay_snapshot_sent',1500,link)
      }
    }
  }
  return report.result()
}

async function fromExports(args) {
  if (!args.baro || !args.golf || Boolean(args.rehearsals) === Boolean(args['no-rehearsals']))
    throw Error('Source or rehearsal options')
  const range = period(args.end, Number(args.weeks ?? 4))
  const rehearsals = new Set(args.rehearsals ? await members(args.rehearsals) : [])
  const solo = args.solo ? await members(args.solo) : []
  if (solo.length > 1) throw Error('Expected one member')
  const report = aggregate(range, rehearsals, solo[0])
  for (const [index, path] of [args.baro, args.golf].entries()) {
    await privatePath(path)
    let matched = false
    await readEvents(path, event => {
      if (event?.event_properties?.service === apps[index].service) matched = true
      report.add(index, event)
    })
    if (!matched) throw Error('No source data')
  }
  return report.result()
}

async function run() {
  const string = {type:'string'}, bool = {type:'boolean'}
  const {values:args} = parseArgs({options:{
    demo:bool, baro:string, golf:string, rehearsals:string, 'no-rehearsals':bool,
    solo:string, weeks:string, end:string, out:string, help:bool
  }})
  if (args.help) return console.log(usage)
  if (args.demo && Object.keys(args).length !== 2) throw Error('Demo flags')
  if (!args.out?.endsWith('.html')) throw Error('Expected an HTML path')
  await privatePath(dirname(args.out))
  const report = args.demo ? demo() : await fromExports(args)
  await writeFile(args.out, render(report, args.demo), {flag:'wx', mode:0o600})
  console.log('주간 분석 보고서를 새 파일에 저장했습니다.')
}

run().catch(() => {
  // Parsing and I/O exceptions can contain an entire private row or filename.
  console.error('분석 실패. 입력 경로와 프로젝트, 자료 형식, 기간과 새 파일 이름을 확인하세요.\n' + usage)
  process.exitCode = 1
})
