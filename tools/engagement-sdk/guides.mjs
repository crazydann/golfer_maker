// The SDK's integration events and its HTTPS requests are separate data paths.
// Build both from approved fields. In particular, a submission can also be sent
// directly to /responses, even if its analytics event was already sanitized.
const prefix = '[Guides-Surveys] '
const native = /^(?:Engagement Booted|(?:Guide|Survey) (?:Viewed|Completed|Engaged|Dismissed|Rage Closed|Snoozed|Step Completed|Step Skipped)|Survey (?:Submitted|Abandoned)|Guide (?:Tooltip Icon Viewed|Checklist Expand State Changed)|Error(?:: Pin Target Not Found)?)$/
const integer = n => Number.isSafeInteger(n) && n >= 0
const uuid = s => typeof s === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s)
const key = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(s)
const bool = v => typeof v === 'boolean'
const object = v => v && typeof v === 'object' && !Array.isArray(v)
const rating = n => integer(n) && n <= 10
const closedChoices = new Set(['yes', 'no', '예', '아니요'])
// Accept a list selection, never a typed string, even if it looks numeric.
const choice = v => Array.isArray(v) && v.length === 1 && closedChoices.has(v[0])
const fields = {
  Key: key, 'Variant ID': v => integer(v) || key(v), 'Step ID': integer,
  'Question UUID': uuid, 'Lifecycle UUID': uuid, 'Step Index': integer,
  'Action Index': integer, 'History Version': integer,
  Version: v => v === '1', 'Is Last Step': bool, 'Was Completed Via CTA': bool,
}

export function guideEvent(event) {
  const type = event?.event_type
  if (typeof type !== 'string' || !type.startsWith(prefix) || !native.test(type.slice(prefix.length))) return
  const props = event.event_properties || {}
  if (props[prefix + 'Is From Test Mode'] || props[prefix + 'Is From Debug Mode']) return
  const clean = {}
  for (const [name, valid] of Object.entries(fields)) {
    const id = prefix + name
    if (valid(props[id])) clean[id] = props[id]
  }
  // Never copy page data, SDK init/boot arguments, prompts, labels or comments.
  if (type === prefix + 'Survey Submitted' && !props[prefix + 'Survey Response Other']) {
    const value = props[prefix + 'Survey Response']
    if (rating(value)) {
      clean[prefix + 'Survey Response'] = value
      clean[prefix + 'Survey Response Number'] = value
    } else if (choice(value)) {
      clean[prefix + 'Survey Response'] = clean[prefix + 'Survey Response Array'] = [value[0]]
    }
  }
  return { event_type: type, event_properties: clean }
}

function surveyBody(data) {
  if (data?.isFromTestMode || data?.isFromDebugMode || !Array.isArray(data?.responses) || data.responses.length !== 1) return
  const { lifecycleId, nudgeStepId, blockId, response } = data.responses[0]
  const v = response?.value
  if (!uuid(lifecycleId) || !uuid(blockId) || !integer(nudgeStepId) || response?.otherText || !(rating(v) || choice(v))) return
  return {
    responses: [{ lifecycleId, nudgeStepId, blockId,
      response: { value: v, stringResponse: rating(v) ? String(v) : [v[0]], otherText: null } }],
    isFromTestMode: false, isFromDebugMode: false,
  }
}

// Progress across steps and frequency limits. No response or context belongs
// in this store. Reject rows still marked with a previous session or device.
const time = n => n === -1 || integer(n)
const numbers = a => Array.isArray(a) && a.every(integer)
const progressFields = {
  type: v => ['survey', 'tour', 'banner', 'tooltip', 'checklist', 'guide', '__unknown__'].includes(v),
  formFactor: v => ['modal', 'checklist', 'popover', 'banner', 'pin', 'tooltip', 'card', ''].includes(v),
  activelifeCycleUuid: v => v === '' || uuid(v),
  activatedTs: numbers, dismissedTs: numbers, completedTs: numbers,
  isDismissed: bool, isCompleted: bool, isChecklistExpanded: bool,
  lastSeenTs: time, lastUpdatedTs: time, snoozedUntilTs: time,
  currentStep: integer, stepIndexStack: numbers, tagIds: numbers,
}
const numericKey = id => /^\d{1,15}$/.test(id)

function stateBody(data, deviceId, sessionId) {
  if (!object(data?.nudgeInteractions)) return
  const nudgeInteractions = {}
  for (const [id, row] of Object.entries(data.nudgeInteractions)) {
    if (!numericKey(id) || !object(row) || !object(row.steps)) return
    if (row.lastSeenDeviceId && row.lastSeenDeviceId !== deviceId) return
    if (row.lastSeenSessionId != null && ![-1, sessionId].includes(row.lastSeenSessionId)) return
    const state = { lastSeenDeviceId: row.lastSeenDeviceId || '', lastSeenSessionId: row.lastSeenSessionId ?? -1, steps: {} }
    for (const [name, valid] of Object.entries(progressFields)) {
      if (!Object.hasOwn(row, name)) continue
      if (!valid(row[name])) return
      state[name] = row[name]
    }
    for (const [step, value] of Object.entries(row.steps)) {
      if (!numericKey(step) || !time(value?.completedTs)) return
      state.steps[step] = { completedTs: value.completedTs }
    }
    nudgeInteractions[id] = state
  }
  if (Object.keys(nudgeInteractions).length) return { nudgeInteractions }
}

const denied = () => new Response(null, { status: 403 })
const api = 'https://gs.amplitude.com/sdk/v1/'
const reads = new Set(['config', 'config?locale=ko-KR', 'resource_center', 'decide', 'state'])

export async function guideRequest(request, { allowed, signal, deviceId, userId, projectKey, sessionId, surveyDelivery }, fetcher = fetch) {
  const active = () => !signal?.aborted && !request?.signal?.aborted && allowed() === true
  let headers, body, path
  try {
    if (!active() || !uuid(deviceId) || !integer(sessionId)) return denied()
    if (typeof projectKey !== 'string' || !/^[a-f0-9]{32}$/.test(projectKey)) return denied()
    if (userId != null && (typeof userId !== 'string' || !/^[a-f0-9]{64}$/.test(userId))) return denied()
    if (typeof request.url !== 'string' || !request.url.startsWith(api)) return denied()
    path = request.url.slice(api.length)
    if (request.method === 'GET') {
      if (!reads.has(path) || request.body != null) return denied()
    } else if (request.method === 'POST' && (path === 'responses' || path === 'state')) {
      if (typeof request.body !== 'string') return denied()
      const data = JSON.parse(request.body)
      const payload = path === 'responses' ? surveyBody(data) : stateBody(data, deviceId, sessionId)
      if (!payload) return denied()
      body = JSON.stringify(payload)
    } else return denied()

    const given = new Headers(request.headers)
    const auth = 'Api-Key ' + projectKey
    if (given.get('Authorization') !== auth) return denied()
    headers = { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' }
    if (path === 'decide' || path === 'state' || path === 'responses') {
      const raw = given.get('X-Amp-User')
      if (!raw) return denied()
      const identity = JSON.parse(atob(raw.replaceAll('-', '+').replaceAll('_', '/')))
      if (identity?.device_id !== deviceId || (identity.user_id ?? null) !== (userId ?? null)) return denied()
      headers['X-Amp-User'] = btoa(JSON.stringify({ device_id: deviceId, user_id: userId ?? undefined }))
    }
  } catch { return denied() }

  // The SDK may have a request timeout as well as the app's consent signal.
  const combined = signal && request.signal && AbortSignal.any
    ? AbortSignal.any([signal, request.signal]) : signal || request.signal
  if (!active()) return denied()
  // Native Survey Submitted reports an action. Report HTTP acceptance only
  // for a validated /responses attempt, with no IDs, answer or error detail.
  // Preserve the SDK's original result and never retry a submission here.
  let result
  try {
    result = await fetcher(api + path, {
      method: request.method, headers, body, signal: combined, keepalive: request.keepalive === true,
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    })
    return active() ? result : denied()
  } finally {
    if (path === 'responses' && active() && surveyDelivery) {
      try { Promise.resolve(surveyDelivery(result?.ok ? 'succeeded' : 'failed')).catch(() => {}) }
      catch { /* Telemetry cannot cause the SDK to repeat the submission. */ }
    }
  }
}
