'use strict'

// The smallest reporting unit is an approved action in a placement, never
// a label, row number, player, score, input value, or invitation.
const GolfViews = (() => {
  const sections = new Map([
    ['.club-hero', 'today'], ['.club-details #profile', 'golfer'],
    ['.club-choices', 'activities'], ['.club-events', 'play_together'],
    ['.club-list', 'practice'], ['.club-links', 'more'],
  ])
  const controls = 'button,a,summary,input,select,[role=button]'
  const candidates = [controls, ...sections.keys()].join(',')
  const blocked = '.amp-private,form,[data-private],#membership,#consent-center,#participation-recovery,#golf-operator'
  const placements = {
    surface: ['home_primary', 'home_other', 'navigation', 'dialog', 'screen'],
    has_dot: [false, true], control_state: ['enabled', 'disabled'],
    season_origin: ['restored', 'new'], intro_state: ['complete', 'incomplete'],
  }
  function describe(el, product) {
    if (!el || el.closest(blocked)) return
    const action_id = product.action(el)
    if (!product.actions.has(action_id)) return
    const primary = el.matches('.club-home .club-main')
    const surface = primary ? 'home_primary' : el.closest('dialog') ? 'dialog' :
      el.closest('nav') ? 'navigation' : el.closest('.club-home') ? 'home_other' : 'screen'
    const context = { action_id, surface, has_dot: !!el.querySelector('i.bang'),
      control_state: el.matches(':disabled,[aria-disabled=true]') ? 'disabled' : 'enabled' }
    if (primary) {
      const hero = el.closest('.club-hero')
      context.season_origin = hero?.dataset.origin
      context.intro_state = hero?.dataset.intro
    }
    return context
  }

  function observe(env, product, allowed, report, content) {
    const doc = env.document
    if (!env.IntersectionObserver || !doc?.elementFromPoint) return
    const tracked = new Map()
    const seen = new Set()
    let scope, view
    // A replacement DOM node for the same action (timers and rerenders)
    // is not another exposure. Count it again after navigation or returning.
    function expose(info) {
      const key = JSON.stringify(info)
      if (seen.has(key)) return
      seen.add(key)
      if (info.section_id) content(info)
      else report(info)
    }
    function active() {
      return !doc.hidden && allowed() && product.screen(doc) === view &&
        (doc.querySelector('dialog[open]') || doc) === scope
    }
    function visible(el, rect) {
      const css = env.getComputedStyle(el)
      if (css.visibility !== 'visible' || css.opacity === '0') return false
      const hit = doc.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      // Disabled controls may have pointer-events:none. Do not count controls
      // behind another dialog, a floating bar, or the device keyboard.
      return !!hit && (el.contains(hit) || (el.disabled && hit.contains(el)))
    }
    const observer = new env.IntersectionObserver(entries => {
      if (!active()) return
      for (const e of entries) {
        const el = e.target
        if (!tracked.has(el) || !el.isConnected || !e.isIntersecting || e.intersectionRatio < .5 ||
            !e.intersectionRect.width || !e.intersectionRect.height || !visible(el, e.intersectionRect)) continue
        if (el.matches(controls)) {
          const info = describe(el, product)
          if (info) expose(info)
        } else if (!el.closest(blocked)) {
          for (const [selector, section_id] of sections) if (el.matches(selector)) expose({ section_id })
        }
      }
    }, { threshold: [.5] })
    function stop() {
      observer.disconnect()
      tracked.clear()
      seen.clear()
      view = scope = null
    }
    function sync(id) {
      const root = doc.querySelector('dialog[open]') || doc
      if (id !== view || root !== scope) stop()
      if (root !== doc && root.matches(blocked)) return
      view = id
      scope = root
      for (const el of tracked.keys()) {
        if (el.isConnected && root.contains(el)) continue
        tracked.delete(el)
        observer.unobserve(el)
      }
      for (const el of root.querySelectorAll(candidates)) {
        const signature = [el.disabled, el.getAttribute('aria-disabled'), el.dataset.do,
          !!el.querySelector('i.bang'), el.hidden].join('/')
        if (tracked.get(el) === signature || el.closest(blocked)) continue
        if (tracked.has(el)) observer.unobserve(el)
        tracked.set(el, signature)
        observer.observe(el)
      }
    }
    function tap(el, info, id) {
      if (doc.hidden || !allowed() || !el.isConnected) return
      if (view !== id) sync(id)
      if (active() && scope.contains(el)) expose(info)
    }
    return { sync, tap, stop }
  }
  return { observe, describe, placements, sections: [...sections.values()] }
})()
if (typeof module !== 'undefined') module.exports = GolfViews
