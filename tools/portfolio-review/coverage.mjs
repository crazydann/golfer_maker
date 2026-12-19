import { supported, weeklyChecks } from './wave.mjs'
import { createHmac, randomBytes } from 'node:crypto'

export const sessionSignals = new Set([
  'session_started', 'replay_started', 'replay_snapshot_sent', 'replay_unavailable', 'page_exited',
  'service_opened', 'screen_viewed', 'control_viewed', 'control_activated', 'content_viewed'
])
const replayField = '[Amplitude] Session Replay ID'
const device = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const empty = () => ({
  sessions:0, started:0, snapshots:0, linked:0, restricted:0, failed:0, recovered:0,
  earlyExit:0, exitStarting:0, missingStart:0
})

// Independent of the member cohorts. Keep only per-run keys in the working
// sets. Never connect unlinked guests across projects, even on an ID collision.
export function coverage(weeks, rehearsals) {
  const secret = randomBytes(32)
  const hash = value => createHmac('sha256', secret).update(value).digest('hex')
  const sessions = new Map()
  const guests = Array.from({length:weeks}, () => new Map())
  const invalidStarts = [0,0]

  function add(index, event, week, time, validMember, member) {
    const { device_id:id, session_id:sid, event_type:name, event_properties:p } = event
    const { visitor_type:role, identity_scope:scope } = p
    if (typeof id !== 'string' || !device.test(id) || !Number.isSafeInteger(sid) || sid <= 0 ||
        !['member','guest'].includes(role) || ![role+'_linked',role+'_app'].includes(scope) ||
        (role === 'guest' ? event.user_id != null : !validMember)) {
      if (name === 'session_started') invalidStarts[index]++
      return
    }
    const key = hash([index,scope,id,sid].join('/'))
    let row = sessions.get(key)
    if (!row) sessions.set(key, row = {index,role})
    if (name === 'session_started') {
      if (row.start != null && time >= row.start) return
      row.start = time
      row.week = week
      row.owner = supported(index,event.app_version ?? event.version_name) && !rehearsals.has(member)
        ? hash([index,role,member || id].join('/')) : null
      if (scope === 'guest_linked') {
        const key = hash(id)
        const pair = guests[week].get(key) || [Infinity,Infinity]
        pair[index] = Math.min(time,pair[index])
        guests[week].set(key,pair)
      }
    } else if (name === 'replay_started') {
      row.firstStarted = Math.min(row.firstStarted ?? Infinity, time)
      row.started = Math.max(row.started ?? -Infinity, time)
    } else if (name === 'replay_unavailable') {
      if (p.replay_state === 'restricted') row.restricted = true
      if (p.replay_state === 'unavailable') row.failed = Math.min(row.failed ?? Infinity, time)
    } else if (name === 'page_exited') {
      if (p.replay_state === 'restricted') row.restricted = true
      if (p.page_state === 'unloaded') {
        row.exit = Math.min(row.exit ?? Infinity, time)
        if (p.replay_state === 'starting') row.exitStarting = true
      }
    } else {
      const linked = p[replayField] === id + '/' + sid
      if (name === 'replay_snapshot_sent') {
        if (linked) row.snapshot = true
        return
      }
      if (linked) row.linked = true
      if (name !== 'service_opened') {
        row.lastAction = Math.max(row.lastAction ?? -Infinity,time)
        if (linked) row.lastLinked = Math.max(row.lastLinked ?? -Infinity,time)
      }
    }
  }

  function result() {
    const checks = weeklyChecks(weeks)
    const replay = invalidStarts.map(invalid => ({invalid,guest:empty(),member:empty()}))
    // The export can be unordered. Count sessions, not retries or every
    // repeated replay_started after a navigation/restoration.
    for (const row of sessions.values()) {
      const channel = replay[row.index][row.role]
      if (row.start == null) { channel.missingStart++; continue }
      checks.observe(row)
      channel.sessions++
      if (row.started != null) channel.started++
      if (row.snapshot) channel.snapshots++
      if (row.linked) channel.linked++
      if (row.restricted) channel.restricted++
      if (row.failed != null) channel.failed++
      if (row.failed != null && row.started != null && row.failed <= row.started) channel.recovered++
      if (row.exitStarting) channel.exitStarting++
      if (row.exit >= row.start && row.exit - row.start <= 3000 && row.started == null) channel.earlyExit++
    }
    const linkedGuests = guests.map(devices => {
      const counts = { union:devices.size, devices:[0,0], both:0, first:[0,0], tied:0 }
      for (const [baro,golf] of devices.values()) {
        if (Number.isFinite(baro)) counts.devices[0]++
        if (Number.isFinite(golf)) counts.devices[1]++
        if (!Number.isFinite(baro) || !Number.isFinite(golf)) continue
        counts.both++
        if (baro === golf) counts.tied++
        else counts.first[baro < golf ? 0 : 1]++
      }
      return counts
    }).reverse()
    return { replay, linkedGuests, checks:checks.result() }
  }
  return { add,result }
}
