// Public product counters. No SDK, auth, URL, event properties, per-person
// records or persisted queue. First/last guest day numbers stay in this browser.
'use strict'
const ProductTotals = (() => {
  const database = 'projects/golfer-maker-mvp/databases/(default)/documents'
  const endpoint = 'https://firestore.googleapis.com/v1/' + database + ':commit'
  const dayOf = ms => Math.floor((ms + 32400000) / 86400000)
  const normalize = id => id.replace(/[^a-zA-Z0-9_]/g, '_')
  const pageEvents = new Set(['service_opened', 'session_started', 'session_backgrounded', 'session_resumed',
    'page_exited', 'standalone_opened', 'screen_viewed', 'screen_exited', 'control_viewed', 'content_viewed',
    'creator_viewed', 'scroll_depth_reached'])
  const extras = new Set(['first_open', 'page_open', 'control_changed', 'scroll', 'control_disabled',
    'first_shot_after_practice', 'started_after_home', 'completed_after_home', 'started_after_creator',
    'trial_to_workout', 'age_over_three', 'depth_25', 'depth_50', 'depth_75', 'depth_100'])

  function install(win, product, app, eligible, send, isGuest = () => false) {
    const doc = win.document
    const marker = 'product.opened.' + app
    const guestDays = 'product.guestDays.' + app
    const preference = 'product.totals.off.' + app
    const reached = new Set()
    let active = false, background = false, started = false, last = 0, day, current, ageTaps = 0
    let panel, depth = 0
    let guest = false, frame, scrolled, refresh, stopStorage = false
    let dayRevision = 0
    // Each observation belongs to one bucket, even if the role changes before
    // flush or retry. Opting in to detailed analytics does not change guest status.
    const members = stream('counters')
    const guests = stream('guestCounters')
    // Separate commit so pre-retention rules cannot reject ordinary events.
    const retention = stream('guestCounters', 2)
    const allowed = () => {
      try {
        return !stopStorage && win.navigator.globalPrivacyControl !== true &&
          !win.localStorage.getItem(preference) && eligible()
      } catch { return false }
    }
    const visible = () => active && !background && !doc.hidden && allowed()
    function forgetDays() {
      dayRevision++
      try {
        if (win.localStorage.getItem(guestDays)) win.localStorage.removeItem(guestDays)
      } catch { /* No storage access. */ }
    }
    const clear = () => {
      members.discard()
      guests.discard()
      retention.discard()
      forgetDays()
      last = 0
      reached.clear()
      current = null
      ageTaps = 0
      active = false
      views?.stop()
    }
    function stream(collection, limitKiB = 29) {
      const pending = new Map()
      let timer, retry = 0, generation = 0, inFlight = 0
      function discard() {
        win.clearTimeout(timer)
        timer = null
        retry = 0
        generation++
        pending.clear()
      }
      function schedule() {
        if (timer || !pending.size || win.navigator.onLine === false) return
        timer = win.setTimeout(flush, retry || 6000)
      }
      function bump(key, amount = 1) {
        pending.set(key, (pending.get(key) || 0) + amount)
        schedule()
      }
      async function flush() {
        win.clearTimeout(timer)
        timer = null
        if (!allowed()) return clear()
        if (day !== dayOf(Date.now())) return discard()
        if (!pending.size || win.navigator.onLine === false) return

        // The browser limits *all* outstanding keepalive bodies to 64 KiB.
        // 29 + 29 + 2 KiB, including earlier requests still in flight.
        // Approved ASCII keys and paths make string length equal to byte length.
        const batch = []
        const writes = []
        let bytes = '{"writes":[]}'.length
        for (const [key, value] of [...pending].sort(([a], [b]) => a.localeCompare(b))) {
          const amount = Math.min(500, value)
          const write = JSON.stringify({
            update: { name: database + '/pilotTotals/' + app + '/days/' + day + '/' + collection + '/' + key },
            updateMask: { fieldPaths: [] },
            updateTransforms: [{ fieldPath: 'count', increment: { integerValue: String(amount) } }],
          })
          bytes += write.length + (writes.length ? 1 : 0)
          if (bytes + inFlight > limitKiB * 1024) break
          batch.push([key, amount])
          writes.push(write)
          if (value === amount) pending.delete(key)
          else pending.set(key, value - amount)
          if (writes.length === 90) break
        }
        if (!writes.length) return // An outstanding request will make room.
        const sent = generation, overflow = pending.size > 0
        const body = '{"writes":[' + writes.join(',') + ']}'
        inFlight += body.length
        try {
          const response = await send(endpoint, {
            method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
            redirect: 'error', cache: 'no-store', keepalive: true,
            headers: { 'Content-Type': 'application/json' }, body,
          })
          // Only an explicit quota rejection is safe to retry. Never associate
          // pending work with a new collection, day, or re-enabled preference.
          if (sent !== generation || !active || !allowed()) return
          if (response.ok) retry = 0
          if (response.status === 429) {
            retry = Math.min(120000, (retry || 6000) * 2)
            for (const [key, amount] of batch) bump(key, amount)
          }
        } catch { /* A blocked request must never interrupt the app. */ }
        finally {
          inFlight -= body.length
          // Drain overflow from a large burst as soon as there is room. New
          // observations alone still coalesce on the normal six-second timer.
          if (pending.size && (background || (overflow && sent === generation)) && !retry) void flush()
          else schedule()
        }
      }
      return { bump, flush, discard }
    }
    function flush() {
      void members.flush()
      void guests.flush()
      void retention.flush()
    }
    // Only a newly written first-open marker proves the acquisition day.
    // A legacy or member-only first open gives no proof of a previous guest
    // day. Establish a baseline without classifying that day as a return.
    function observeGuestDay(newBrowser = false) {
      const observed = day, revision = dayRevision
      function update() {
        if (revision !== dayRevision || day !== observed || !allowed()) return
        try {
          const raw = win.localStorage.getItem(guestDays)
          const prior = raw ? JSON.parse(raw) : null
          const known = Number.isSafeInteger(prior?.last) && prior.last > 0
          if (known && prior.last >= day) return
          const first = !raw && newBrowser ? day :
            known && Number.isSafeInteger(prior.first) && prior.first > 0 && prior.first <= prior.last ? prior.first : null
          win.localStorage.setItem(guestDays, JSON.stringify({ first, last: day }))
          if (first === day) retention.bump('guest_new_browser')
          else if (known) retention.bump('guest_returning_browser')
          if (first !== null && [1, 7, 28].includes(day - first)) retention.bump('guest_retained_d' + (day - first))
          if (background) void retention.flush()
        } catch { /* No reliable local day, so don't estimate a return. */ }
      }
      // Serialize simultaneous same-origin tabs where the Web Locks API exists.
      try {
        if (win.navigator.locks?.request) {
          void win.navigator.locks.request(guestDays, update).catch(update)
          return
        }
      } catch { /* Storage may still work in an isolated webview. */ }
      update()
    }
    function bump(key) {
      (guest ? guests : members).bump(key)
    }
    function count(prefix, id, once) {
      const key = normalize(id)
      bump(prefix + '_' + key)
      if (once && !reached.has(once + '_' + key)) {
        reached.add(once + '_' + key)
        bump(once + '_' + key)
      }
    }
    function event(name) {
      if (product.events.has(name) || extras.has(name)) count('event', name, 'reach')
    }
    function windowAt(now) {
      if (day !== dayOf(now)) {
        members.discard()
        guests.discard()
        retention.discard()
        day = dayOf(now)
        last = 0
      }
      const nextGuest = isGuest()
      if (!last || now - last >= 1800000 || now < last || nextGuest !== guest) {
        guest = nextGuest
        win.clearTimeout(scrolled)
        scrolled = null
        reached.clear()
        current = null
        views?.stop()
        ageTaps = 0
        event('session_started')
        if (guest && started) observeGuestDay()
      }
      last = now
    }
    function screen() {
      const id = product.screen(doc)
      if (!product.screens.has(id) || current === id) return
      if (current) event('screen_exited')
      current = id
      depth = 0
      count('screen', id, 'visit')
      event('screen_viewed')
      if (id === 'creator') event('creator_viewed')
    }
    const views = product.views?.observe(win, product, visible, info => {
      if (!visible() || !product.actions.has(info.action_id)) return
      windowAt(Date.now())
      count('view', info.action_id)
      event('control_viewed')
    }, info => {
      if (!visible() || !product.views.sections.includes(info.section_id)) return
      windowAt(Date.now())
      count('content', info.section_id)
      event('content_viewed')
    })
    function paint() {
      frame = null
      if (!visible() || doc.querySelector('#consent-center[open],#participation-recovery[open]')) return
      if (guest !== isGuest() || day !== dayOf(Date.now())) windowAt(Date.now())
      screen()
      if (current) views?.sync(current, refresh)
      refresh = false
    }
    function requestPaint(recheck = false) {
      if (!active || background || doc.hidden) return
      refresh ||= recheck
      if (!frame) frame = win.requestAnimationFrame(paint)
    }
    function start() {
      if (!allowed()) {
        if (active) clear()
        else if (isGuest()) forgetDays()
        return
      }
      if (doc.hidden || background) return
      if (!active || guest !== isGuest() || day !== dayOf(Date.now())) {
        active = true
        windowAt(Date.now())
        if (!started) {
          started = true
          event('page_open')
          event('service_opened')
          if (win.navigator.standalone || win.matchMedia?.('(display-mode: standalone)').matches) event('standalone_opened')
          let first = false
          try {
            if (!win.localStorage.getItem(marker)) {
              win.localStorage.setItem(marker, '1')
              first = true
              event('first_open')
            }
          } catch { /* The tab still works without a persistent first-open marker. */ }
          if (guest) observeGuestDay(first)
        }
        requestPaint(true)
      }
    }
    // Embedded club controls belong to a separate document. Only their
    // declared signals can have a breakdown, independent of raw click totals.
    const jobs = new Map([
      ['club_job_action', ['jobtap', 'job_control']],
      ['club_job_control_viewed', ['jobview', 'job_control']],
      ['club_job_viewed', ['jobarea', 'job_area']],
    ])
    function note(name, detail) {
      if (!product.events.has(name) || pageEvents.has(name) || doc.hidden || background) return
      const job = jobs.get(name)
      const value = job && detail?.[job[1]]
      if (job) {
        const keys = product.eventOptions?.[name]?.[job[1]]
        if (app !== 'golf' || typeof value !== 'string' || !Array.isArray(keys) || !keys.includes(value)) return
      }
      start()
      if (!active) return
      windowAt(Date.now())
      screen()
      event(name)
      if (job) count(job[0], value)
      if (name === 'ui_clicked') {
        const id = detail?.action_id
        count('action', product.actions.has(id) ? id : detail?.click_target === 'background' ? 'background' : 'other')
        if (detail?.click_target === 'disabled') event('control_disabled')
      }
      if (name === 'control_activated' && ['do:older','do:younger'].includes(detail?.action_id) && ++ageTaps === 4)
        event('age_over_three')
      if (name === 'workout_started' && reached.has('visit_home')) event('started_after_home')
      if (name === 'workout_started' && reached.has('reach_trial_completed')) event('trial_to_workout')
      if (name === 'workout_completed' && reached.has('reach_started_after_home')) event('completed_after_home')
      if (name === 'golfer_created' && reached.has('visit_creator')) event('started_after_creator')
      if (name === 'shot_played' && reached.has('reach_practice_started') && !reached.has('reach_first_shot_after_practice')) event('first_shot_after_practice')
    }
    function hide() {
      if (background) return
      background = true
      if (!active) return
      event('session_backgrounded')
      event('page_exited')
      flush()
    }
    function resume() {
      if (doc.hidden) return
      const wasHidden = background
      background = false
      start()
      if (!active) return
      if (wasHidden) {
        windowAt(Date.now())
        event('session_resumed')
        requestPaint(true)
      }
    }
    const observer = new win.MutationObserver(changes => {
      requestPaint(changes.some(m => m.removedNodes.length || m.attributeName === 'open' || m.attributeName === 'hidden'))
    })
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['open','hidden','inert','aria-hidden','data-r','aria-pressed','disabled','aria-disabled','data-do','data-g'] })
    win.addEventListener('resize', () => requestPaint(true))
    doc.addEventListener('transitionend', () => requestPaint(true), true)
    doc.addEventListener('animationend', () => requestPaint(true), true)
    doc.addEventListener('change', e => {
      if (e.isTrusted && visible() && e.target.matches?.('input[type=range],select,input[type=checkbox],input[type=radio]') &&
          !e.target.closest('form,.amp-private,[data-private],#membership,#accountPanel,#consent-center')) {
        windowAt(Date.now())
        event('control_changed')
      }
    }, true)
    doc.addEventListener('scroll', e => {
      if (!e.isTrusted || !visible()) return
      const el = e.target === doc ? doc.scrollingElement : e.target
      if (!el || el.closest?.('form,input,textarea,select,[contenteditable],.amp-private,[data-private],#membership,#accountPanel,#consent-center,#participation-recovery,#golf-operator')) return
      const overlay = doc.querySelector('dialog[open],#sheet:not([hidden]),#play:not([hidden]),#golf:not([hidden])')
      if (overlay && !overlay.contains(el)) return
      if (!scrolled) { windowAt(Date.now()); screen(); event('scroll') }
      win.clearTimeout(scrolled)
      scrolled = win.setTimeout(() => { scrolled = null; requestPaint(true) }, 200)
      const max = el.scrollHeight - el.clientHeight
      if (!(max > 1 && el.clientHeight > 0 && el.scrollTop > 0)) return
      const next = product.views?.panel?.(doc)
      if (next !== panel) { panel = next; depth = 0 }
      const pct = Math.floor((el.scrollTop + 1) * 100 / max)
      while (depth < 100 && depth + 25 <= pct) {
        depth += 25
        event('scroll_depth_reached')
        event('depth_' + depth)
      }
    }, {capture:true, passive:true})
    win.addEventListener('pagehide', hide)
    win.addEventListener('pageshow', resume)
    win.addEventListener('consentchange', start)
    win.addEventListener('storage', start)
    win.addEventListener('online', flush)
    doc.addEventListener('visibilitychange', () => doc.hidden ? hide() : resume())
    doc.addEventListener('change', e => {
      if (!e.isTrusted || !e.target.matches?.('[data-product-totals]')) return
      try {
        if (e.target.checked) win.localStorage.removeItem(preference)
        else win.localStorage.setItem(preference, '1')
      } catch { stopStorage = true }
      start()
      e.target.checked = allowed()
    }, true)
    win.queueMicrotask(start)
    return { note, start, allowed, flush, control(el, info) {
      if (visible()) { windowAt(Date.now()); screen(); views?.tap(el, info, current) }
    } }
  }
  return { install }
})()
if (typeof window !== 'undefined') window.ProductTotals = ProductTotals
if (typeof module !== 'undefined') module.exports = ProductTotals
