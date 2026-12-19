import { supported, weeklyChecks } from './wave.mjs'
import { createHmac, randomBytes } from 'node:crypto'

// A background tab can initialize an SDK. Require evidence from the UI before
// including a linked guest in either the numerator or the denominator.
const foreground = new Set([
  'screen_viewed', 'control_viewed', 'control_activated', 'content_viewed',
  'club_job_control_viewed', 'club_job_action'
])
export const sessionSignals = new Set([
  'session_started', 'replay_started', 'replay_snapshot_sent', 'replay_unavailable',
  'session_backgrounded', 'page_exited', 'service_opened', ...foreground
])
const replayField = '[Amplitude] Session Replay ID'
const device = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const horizon = 30 * 60 * 1000
const weekMs = 7 * 86400000
const empty = () => ({
  sessions:0, started:0, snapshots:0, linked:0, restricted:0, failed:0, recovered:0,
  earlyExit:0, exitStarting:0, missingStart:0, invalidReplay:0, uncertainOrder:0, censored:0
})

// Do not infer ordering from export order. Without a sequence, simultaneous
// signals cannot prove a conversion. Duplicate sends never add a second count.
const compare = (a,b) => a.time - b.time || (a.seq && b.seq ? a.seq - b.seq : 0)
function summarize(row, until, onVisible) {
  const { start } = row
  const state = {}
  let first, last, failed, snapshot, action, linked
  for (const e of row.signals) {
    if (e.time >= until) continue
    const after = compare(e,start)
    if (after <= 0) { state.uncertainOrder = true; continue }
    if (e.visible) onVisible?.(e)
    if (e.restricted) state.restricted = true
    if (e.invalid) { state.invalidReplay = true; continue }
    if (e.name === 'replay_started') {
      if (!first || compare(e,first) < 0) first = e
      if (!last || compare(e,last) > 0) last = e
    } else if (e.name === 'replay_snapshot_sent') {
      if (!snapshot || compare(e,snapshot) > 0) snapshot = e
    } else if (e.failed) {
      if (!failed || compare(e,failed) < 0) failed = e
    } else if (e.unloaded) {
      state.exitStarting ||= e.starting
      state.quickExit ||= e.time - start.time <= 3000
    } else if (e.visible) {
      if (!action || compare(e,action) > 0) action = e
      if (e.linked && (!linked || compare(e,linked) > 0)) linked = e
    }
  }
  if (first && snapshot && compare(snapshot,first) <= 0) state.uncertainOrder = true
  if (first && action && compare(action,first) === 0) state.uncertainOrder = true
  state.started = !!first
  state.snapshot = !!snapshot && (!first || compare(snapshot,first) > 0)
  state.failed = !!failed
  state.recovered = !!(failed && last && compare(last,failed) > 0)
  state.earlyExit = state.quickExit && !first
  state.action = !!(first && action && compare(action,first) > 0)
  state.linked = !!(first && linked && compare(linked,first) > 0)
  return state
}

function overlap(devices) {
  const counts = {union:devices.size, devices:[0,0], both:0, first:[0,0], tied:0}
  for (const [baro,golf] of devices.values()) {
    if (Number.isFinite(baro)) counts.devices[0]++
    if (Number.isFinite(golf)) counts.devices[1]++
    if (!Number.isFinite(baro) || !Number.isFinite(golf)) continue
    counts.both++
    if (baro === golf) counts.tied++
    else counts.first[baro < golf ? 0 : 1]++
  }
  return counts
}

// Only retain timing and signal flags. Never hold raw rows, text, addresses,
// identities, or a cross-project key for a device outside guest_linked.
export function coverage(weeks, rehearsals, from) {
  const secret = randomBytes(32)
  const hash = value => createHmac('sha256', secret).update(value).digest('hex')
  const sessions = new Map()
  const invalidStarts = [0,0]

  function add(index, event, week, time, member) {
    const { device_id:id, session_id:sid, event_type:name, event_properties:p } = event
    const { visitor_type:role, identity_scope:scope } = p
    if (typeof id !== 'string' || !device.test(id) || !Number.isSafeInteger(sid) || sid <= 0 ||
        !['member','guest'].includes(role) || ![role+'_linked',role+'_app'].includes(scope) ||
        (role === 'guest' ? event.user_id != null : !member)) {
      if (name === 'session_started') invalidStarts[index]++
      return
    }
    if (!index && name.startsWith('club_job_')) return
    const key = hash([index,scope,id,sid,member].join('/'))
    let row = sessions.get(key)
    if (!row) sessions.set(key, row = {index,role,signals:[]})
    const seq = Number.isSafeInteger(event.event_id) && event.event_id > 0 ? event.event_id : null
    if (name === 'session_started') {
      if (row.start && compare({time,seq},row.start) >= 0) return
      row.start = {time,seq}
      row.week = week
      row.owner = supported(index,event.app_version ?? event.version_name) && !rehearsals.has(member)
        ? hash([index,role,member || id].join('/')) : null
      if (scope === 'guest_linked') row.guest = hash(id)
      return
    }
    const linked = p[replayField] === id + '/' + sid
    const lifecycle = name === 'session_backgrounded' || name === 'page_exited' || name === 'replay_unavailable'
    const required = name === 'replay_started' || name === 'replay_snapshot_sent'
    const visible = foreground.has(name)
    if (!required && !visible && !lifecycle) return
    row.signals.push({name, time, seq, week, linked, visible,
      invalid: !linked && (required || p[replayField] != null),
      restricted: lifecycle && p.replay_state === 'restricted',
      failed: name === 'replay_unavailable' && p.replay_state === 'unavailable',
      unloaded: name === 'page_exited' && p.page_state === 'unloaded',
      starting: p.replay_state === 'starting'})
  }

  function result() {
    const checks = weeklyChecks(weeks)
    const guests = Array.from({length:weeks}, () => new Map())
    const replay = invalidStarts.map(invalid => ({invalid,guest:empty(),member:empty()}))
    for (const row of sessions.values()) {
      const channel = replay[row.index][row.role]
      if (!row.start) { channel.missingStart++; continue }
      const state = summarize(row, Infinity, e => {
        if (!row.guest) return
        const devices = guests[e.week]
        const pair = devices.get(row.guest) || [Infinity,Infinity]
        pair[row.index] = Math.min(e.time,pair[row.index])
        devices.set(row.guest,pair)
      })
      channel.sessions++
      for (const field of ['started','linked','earlyExit','exitStarting','restricted','failed',
                           'recovered','invalidReplay','uncertainOrder']) if (state[field]) channel[field]++
      if (state.snapshot) channel.snapshots++
      // The latest week has no observations beyond Sunday in the export.
      // Use identical follow-up and exclusions for every comparison week.
      const until = row.start.time + horizon
      if (until > from + (row.week + 1) * weekMs) { channel.censored++; continue }
      checks.observe(row,summarize(row,until))
    }
    return { replay, linkedGuests:guests.map(overlap).reverse(), checks:checks.result() }
  }
  return { add,result }
}
