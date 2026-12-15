'use strict'

// Only the game project's public ingestion key belongs here. Unset until
// the Amplitude projects, residency and member opt-in text are approved.
const GolfPortfolio = (() => {
  const config = { projectKey: '', region: '' }
  const endpoints = {
    US: 'https://api2.amplitude.com/2/httpapi',
    EU: 'https://api.eu.amplitude.com/2/httpapi',
  }
  const allowed = new Set([
    'service_opened', 'golfer_created', 'training_claimed', 'friend_accepted',
    'match_invitation_sent', 'link_round_completed', 'online_round_completed',
  ])

  // Same UTF-8 bytes in both services. No product name, case folding or
  // browser/device identifier. This is a pseudonym, not authentication.
  async function userId(uid) {
    if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) throw Error('identity')
    const input = new TextEncoder().encode('portfolio:v1:golfer-maker-mvp:' + uid)
    const hash = await crypto.subtle.digest('SHA-256', input)
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
  }

  function create({ projectKey, region }, currentMember, env) {
    const configured = !!projectKey && Object.hasOwn(endpoints, region) &&
      env.location.origin === 'https://crazydann.github.io' &&
      env.location.pathname.startsWith('/golfer_maker/')
    const consentKey = uid => 'gm-usage-v1-' + uid
    let opened, generation = 0
    function account() {
      if (!configured) return null
      try {
        const uid = currentMember()
        return uid && env.localStorage.getItem('gm-session') === uid ? uid : null
      } catch { return null }
    }
    function permitted(uid) {
      try { return !!uid && env.localStorage.getItem(consentKey(uid)) === 'yes' }
      catch { return false }
    }
    function reset() {
      opened = null
      generation++
    }
    function setConsent(allow) {
      const uid = account()
      if (!uid) return false
      reset()
      try {
        if (allow === true) env.localStorage.setItem(consentKey(uid), 'yes')
        else env.localStorage.removeItem(consentKey(uid))
        return true
      } catch { return false }
    }

    // One allowlisted event, one destination. No SDK autocapture or page
    // context: even the URL fragment may contain a private invitation.
    async function record(name) {
      const uid = account()
      if (!permitted(uid) || !allowed.has(name) || (name === 'service_opened' && opened === uid)) return false
      const revision = generation
      try {
        if (!env.navigator.onLine) return false
        if (name === 'service_opened') opened = uid
        const id = await userId(uid)
        if (revision !== generation || account() !== uid || !permitted(uid)) return false
        const entry = {
          user_id: id, event_type: name, time: Date.now(), insert_id: crypto.randomUUID(),
          event_properties: {
            service: 'golfer-maker', schema_version: 1,
            display_mode: env.navigator.standalone || env.matchMedia('(display-mode: standalone)').matches
              ? 'standalone' : 'browser',
          },
        }
        const result = await env.fetch(endpoints[region], {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          body: JSON.stringify({ api_key: projectKey, events: [entry] }),
        })
        return result.ok
      } catch { return false } // Never queue private events across sessions.
    }
    return { available: () => !!account(), consent: () => permitted(account()), setConsent, record, reset }
  }

  function start() {
    return create(config, () => {
      const uid = MemberView.profile()?.uid
      return uid && MemberView.api()?.verifiedMember(uid) ? uid : null
    }, window)
  }
  return { start, create, userId }
})()
if (typeof module !== 'undefined') module.exports = GolfPortfolio
