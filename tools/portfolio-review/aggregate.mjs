import { createHash } from 'node:crypto'
import { coverage, sessionSignals } from './coverage.mjs'

// Only the small set of signals below contributes to the report. Never forward
// an event, an arbitrary property/name, or a member key to the HTML renderer.
export const apps = [
  { project: 934187, service: 'baro-align', name: '바로얼라인', core: 'workout_completed',
    failures: ['cloud_save_failed', 'workout_save_failed', 'backup_failed', 'calendar_export_failed'] },
  { project: 934186, service: 'golfer-maker', name: '골퍼 메이커', core: 'practice_day_credited',
    failures: ['cloud_save_failed', 'tour_load_failed', 'tour_save_failed', 'relay_save_failed',
      'field_save_failed', 'season_save_failed', 'practice_load_failed', 'share_failed',
      'friend_relation_failed', 'match_entry_failed', 'match_invitation_failed', 'score_sync_failed'] }
]

export const memberId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)

function validAddress(id) {
  return typeof id === 'string' && id.length >= 5 && id.length <= 254 &&
    !/[\s\x00-\x1f\x7f]/.test(id) && /^[^@]+@[^@.]+(?:\.[^@.]+)+$/.test(id)
}

// Retain historical keys. For pilot v2 use the exact HTTP V2 identity, but
// keep addresses out of membership sets, cohort files and rendered output.
export function memberKey(id) {
  if (memberId(id)) return id
  if (!validAddress(id)) return
  return createHash('sha256').update('portfolio-review:email:v2:').update(id).digest('hex')
}

const DAY = 86_400_000
const KST = 9 * 3_600_000
const dayOf = ms => Math.floor((ms + KST) / DAY)
const iso = day => new Date(day * DAY).toISOString().slice(0, 10)

export function period(end, weeks = 4, now = Date.now()) {
  const today = dayOf(now)
  const sunday = today - (new Date(today * DAY).getUTCDay() || 7)
  const last = end === undefined ? sunday : Date.parse(end + 'T00:00:00Z') / DAY
  if (!Number.isInteger(last) || last > sunday || (last - sunday) % 7 || (end !== undefined && end !== iso(last)))
    throw Error('Expected a completed Sunday')
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) throw Error('Expected 1-12 weeks')
  return { start: last + 1 - weeks * 7, weeks }
}

// Amplitude exports use UTC by default and may have microseconds. The raw
// HTTP V2 request instead has an integer epoch time in milliseconds.
function eventTime({event_time, time}) {
  if (event_time == null) return Number.isSafeInteger(time) ? time : NaN
  if (typeof event_time !== 'string') return NaN
  const parts = /^(\d{4}-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d:[0-5]\d)(\.\d{1,6})?(Z|[+-]\d\d:\d\d)?$/.exec(event_time)
  if (!parts) return NaN
  const [,date,hour,rest,fraction='',zone='Z'] = parts
  const midnight = Date.parse(date+'T00:00:00Z')
  if (!Number.isFinite(midnight) || iso(midnight / DAY) !== date) return NaN
  return Date.parse(date+'T'+hour+':'+rest+fraction.slice(0, 4)+zone)
}

function appBucket() {
  return { ids: new Set(), days: new Set(), soloDays: new Set() }
}

function chartWeek() {
  return { open: apps.map(appBucket), core: apps.map(appBucket), failures:[0,0] }
}

export function aggregate({start, weeks}, rehearsals, solo) {
  const signals = coverage(weeks, rehearsals)
  const groups = { testers: Array.from({length:weeks}, chartWeek), rehearsals: Array.from({length:weeks}, chartWeek) }
  const quality = apps.map(() => ({ duplicate: 0, invalid: 0, outside: 0, unlinked: 0, included: 0 }))
  // App-only members and guests contribute to an independent day count.
  // Do not read even the device or member ID for this supplementary view.
  const local = apps.map(() => ({ member:new Set(), guest:new Set() }))
  const seen = apps.map(() => new Set())
  function add(index, event) {
    const app = apps[index], q = quality[index]
    const p = event?.event_properties
    const name = event?.event_type
    const failure = app.failures.includes(name)
    const primary = name === 'service_opened' || name === app.core || failure
    if (!primary && !sessionSignals.has(name)) return
    if (p?.service !== app.service || [event.app, event.app_id].some(v => v != null && v !== app.project && v !== String(app.project))) {
      if (primary) q.invalid++
      return
    }
    const time = eventTime(event), day = dayOf(time), w = Math.floor((day - start) / 7)
    if (!Number.isInteger(w) || w < 0 || w >= weeks) {
      if (primary) q[Number.isInteger(w) ? 'outside' : 'invalid']++
      return
    }
    if (sessionSignals.has(name)) {
      const valid = memberId(event.user_id) || validAddress(event.user_id)
      const owner = name === 'session_started' && p.visitor_type === 'member' ? memberKey(event.user_id) : null
      signals.add(index, event, w, time, valid, owner)
    }
    if (!primary) return
    if (p.identity_scope !== 'member_linked') {
      q.unlinked++
      if (name === app.core) {
        if (p.identity_scope === 'member_app') local[index].member.add(day)
        if (p.identity_scope === 'guest_app' || p.identity_scope === 'guest_linked') local[index].guest.add(day)
      }
      return
    }
    const id = memberKey(event.user_id)
    const key = event.$insert_id ?? event.insert_id ?? event.uuid
    if (!id || (p.visitor_type != null && p.visitor_type !== 'member') ||
        typeof key !== 'string' || !key.trim() || key.length > 128) return void q.invalid++
    if (seen[index].has(key)) return void q.duplicate++
    seen[index].add(key)
    q.included++
    const group = rehearsals.has(id) ? groups.rehearsals : groups.testers
    if (failure) {
      group[w].failures[index]++
      return
    }
    const bucket = group[w][name === 'service_opened' ? 'open' : 'core'][index]
    bucket.ids.add(id)
    bucket.days.add(day)
    if (solo === id) bucket.soloDays.add(day)
  }
  function summarize(pair) {
    const [baro, golf] = pair
    let both = 0
    for (const id of baro.ids) if (golf.ids.has(id)) both++
    return {
      both, union: baro.ids.size + golf.ids.size - both,
      members: pair.map(b => b.ids.size), days: pair.map(b => b.days.size),
      soloDays: pair.map(b => b.soloDays.size)
    }
  }
  function rows(group) {
    return group.map(({open,core,failures}, i) => ({
      monday: iso(start + i * 7), sunday: iso(start + i * 7 + 6),
      open: summarize(open), core: summarize(core), failures
    })).reverse()
  }
  return { add, result: () => ({
    testers: rows(groups.testers), rehearsals: rows(groups.rehearsals), quality,
    ...signals.result(),
    local: local.map(a => ({member:a.member.size, guest:a.guest.size})),
    soloGroup: !solo ? null : rehearsals.has(solo) ? 'rehearsals' : 'testers'
  }) }
}
