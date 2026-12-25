'use strict'

// The smallest reporting unit is an approved action in a placement, never
// a label, row number, player, score, input value, or invitation.
const GolfViews = (() => {
  const sections = new Map([
    ['.club-hero', 'today'], ['.club-details #profile', 'golfer'],
    ['.club-choices', 'activities'], ['.club-events', 'play_together'],
    ['.club-list', 'practice'], ['.club-links', 'more'],
    // Public surfaces only. Prefer compact, visible sub-sections over a
    // scrolling container that can never fit on a phone.
    ['#signup-guide .signup-cover', 'signup_intro'], ['#signup-guide ol', 'signup_steps'],
    ['#creator .scouting', 'player_preview'], ['#creator .builder .section-top', 'player_builder'],
    ['#creator .look-control', 'player_look'], ['#creator .customize > summary', 'player_traits'],
    ['#creator .start-buttons', 'player_start'], ['#creator .try-player', 'player_trial'],
    ['.induction-options', 'first_week'],
    ['#popup .dialog-head', 'dialog_header'], ['.task-first', 'task_recommendation'],
    ['.task-later', 'task_upcoming'], ['.schedule-tabs', 'schedule_tabs'],
    ['.day-strip', 'daily_picker'], ['.timeline .life-entry', 'daily_timeline'],
    ['#schedule .focus', 'weekly_focus'], ['#schedule .cards', 'weekly_plan'],
    ['#schedule .forecast', 'weekly_forecast'], ['.life-goals', 'activity_goals'],
    ['.ps-condition', 'player_condition'], ['.ps-drills', 'player_drills'],
    ['.ps-ratings', 'player_skills'], ['.ps-effect', 'player_equipment'],
    ['.training-rhythm', 'training_rhythm'], ['.training-picks', 'training_picker'],
    ['.training-focus', 'training_progress'], ['.training-action', 'training_action'],
    ['.training-road', 'training_roadmap'], ['.style-card', 'play_styles'],
    ['.growth-heading', 'growth'], ['.record-menu', 'records'],
    ['.preferences > :first-child', 'preferences'], ['.sound-panel', 'sound_options'],
    ['.game-guide > :first-child', 'game_guide'], ['.week-result', 'weekly_result'],
    ['.season-card', 'season_summary'], ['.story-cover', 'story_cover'],
    ['.dream-tasks', 'story_goals'], ['.trip-tabs', 'trip_options'],
    ['.studio-tools', 'swing_controls'], ['.retake-control', 'retake_controls'],
    ['.near-play', 'near_controls'], ['.near-result', 'near_result'],
    ['.approach-controls', 'shot_controls'], ['#approach-bag', 'shot_bag'],
    ['#shot-result', 'shot_result'], ['.shot-tabs', 'shot_book'],
    ['.putt-controls', 'putt_controls'], ['#putt-result', 'putt_result'],
    ['.fd-options', 'duel_options'], ['.fd-outcome', 'duel_result'],
    ['.tv-cover', 'tour_course'], ['.tv-choices', 'tour_options'],
    ['.tv-styles', 'tour_specialties'], ['.tp-map', 'tour_map'],
    ['.tp-options', 'tour_shot_options'], ['.tp-step', 'tour_adjustment'],
    ['.tr-nav', 'review_navigation'], ['.tr-coach', 'review_advice'],
    ['.lounge-grid', 'lounge_options'], ['.lounge-actions', 'rival_options'],
    ['.social-cover', 'friends_overview'], ['.social-inbox', 'friends_inbox'],
    ['.social-heading', 'friends_list'], ['.social-options', 'friends_options'],
    ['.rival-compare', 'friend_comparison'], ['.gd-switch', 'directory_sort'],
    ['.gd-match-intro', 'directory_intro'], ['.gd-person', 'golfer_card'],
    ['.ar-cover', 'arena_overview'], ['.ar-options', 'arena_options'],
    ['.ar-sheet', 'arena_rewards'], ['.ar-board thead', 'arena_standings'],
    ['.match-hero', 'online_intro'], ['.match-filters', 'online_filters'],
    ['.online-status', 'online_status'], ['.online-seats', 'online_players'],
    ['.friend-courses', 'friendly_courses'], ['.friend-formats', 'friendly_formats'],
    ['.friend-plan', 'friendly_strategy'], ['.relay-hero', 'relay_intro'],
    ['.invite-course', 'daily_course'], ['.invite-board', 'daily_board'],
    ['.cup-standings', 'club_standings'], ['#club-jobs', 'club_activities'],
  ])
  const controls = 'button,a,summary,input,select,[role=button]'
  const surfaces = [...sections.keys()].join(',')
  const candidates = controls + ',' + surfaces
  const blocked = '.amp-private,form,[data-private],[inert],[hidden],#membership,#consent-center,#participation-recovery,#golf-operator'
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

  // Semantic milestones and generic impressions use the same visibility
  // check. IntersectionObserver alone cannot see a covering dialog or bar.
  function visible(env, entry) {
    const el = entry.target, rect = entry.intersectionRect
    if (!entry.isIntersecting || entry.intersectionRatio < .5 || !rect.width || !rect.height) return false
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const css = env.getComputedStyle(el)
    if (css.visibility !== 'visible' || css.opacity === '0') return false
    const hit = env.document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    // A disabled control may itself have pointer-events:none.
    return !!hit && (el.contains(hit) || (el.matches(':disabled,[aria-disabled=true]') && hit.contains(el)))
  }

  function observe(env, product, allowed, report, content) {
    const doc = env.document
    if (!env.IntersectionObserver || !doc?.elementFromPoint) return
    const tracked = new Map()
    const seen = new Set()
    const stepSeen = new Set()
    let scope, view, phase, step
    // The 18-hole round and several dialog flows reuse the same screen
    // across steps. Count each return to a step, even for identical buttons.
    const phases = {
      tour_play: ['.tp-tee', '.tp-arrival', '.tp-read', '.tp-result'],
      friends: ['.friend-hub', '#friend-plan', '#friend-tee[data-hole="1"]',
        '#friend-tee[data-hole="2"]', '#friend-tee[data-hole="3"]', '#friend-board', '.friend-copy'],
      social: ['#social-list', '#social-result', '#social-url', '.social-danger', '.social-cover'],
    }
    const panel = (id, root) => phases[id]?.find(selector => root.querySelector(selector))
    // Only the changing part gets a fresh set of slots. A different lesson
    // or attempt doesn't expose the stationary header or skill picker again.
    const regions = {
      online_round: '#friend-tee',
      training: '.training-focus,.training-action',
      near: '.near-play,.near-result,.field-utility',
      trial_near: '.near-play,.near-result,.field-utility',
      trip_near: '.near-play,.near-result,.field-utility',
      shot: '.field-bottom,.field-utility',
      putt: '.field-bottom,.field-utility',
      field_duel: '.fd-options,.fd-outcome',
    }
    function stepOf(id, root) {
      if (id === 'online_round') return root.querySelector('#friend-tee')?.dataset.hole
      if (id === 'training') {
        const plan = root.querySelector('.training-plan')
        if (!plan) return
        const status = plan.querySelector('.training-earned') ? 'earned'
          : plan.querySelector('[data-do=trainClaim]:disabled') ? 'running'
          : plan.querySelector('[data-do=trainClaim]') ? 'ready' : 'plan'
        return plan.dataset.index + '/' + status
      }
      if (id === 'shot') return root.querySelector('#approach-bag:not([hidden])') ? 'bag'
        : !!root.querySelector('#shot-result:not([hidden])')
      if (id === 'near' || id === 'trip_near' || id === 'trial_near') return !!root.querySelector('.near-result:not([hidden])')
      if (id === 'putt') return !!root.querySelector('#putt-result:not([hidden])')
      if (id === 'field_duel') return !!root.querySelector('.fd-outcome')
    }
    // A list may contain several copies of one approved button. Locally
    // distinguish its slots without reading or sending row IDs or contents.
    // A redraw of the same slot is not a new exposure.
    function expose(info, slot = 0, history = seen) {
      const key = JSON.stringify(info) + '/' + slot
      if (history.has(key)) return
      history.add(key)
      if (info.section_id) content(info)
      else report(info)
    }
    const currentScope = () => doc.querySelector('#consent-center[open],#participation-recovery[open]') ||
      doc.querySelector('dialog[open]') || doc
    function active() {
      return !doc.hidden && allowed() && product.screen(doc) === view && currentScope() === scope &&
        panel(view, scope) === phase && stepOf(view, scope) === step
    }
    const observer = new env.IntersectionObserver(entries => {
      if (!active()) return
      for (const e of entries) {
        const el = e.target
        const item = tracked.get(el)
        if (!item || !el.isConnected || el.closest(blocked) || !visible(env, e)) continue
        if (el.matches(controls)) {
          const info = describe(el, product)
          if (info) expose(info, item.slot, item.history)
        }
        if (item.section) expose({ section_id: item.section }, item.sectionSlot, item.history)
        item.done = true
      }
    }, { threshold: [.5] })
    function stop() {
      observer.disconnect()
      tracked.clear()
      seen.clear()
      stepSeen.clear()
      view = scope = phase = step = null
    }
    function sync(id, refresh = false) {
      const root = currentScope()
      const nextPhase = panel(id, root)
      if (id !== view || root !== scope || phase !== nextPhase) stop()
      if (root !== doc && root.matches(blocked)) return
      view = id
      scope = root
      phase = nextPhase
      const nextStep = stepOf(id, root)
      if (step !== nextStep) stepSeen.clear()
      step = nextStep
      const rows = new Map()
      function nextSlot(group) {
        if (!group) return 0
        const slot = rows.get(group) || 0
        rows.set(group, slot + 1)
        return slot
      }
      for (const el of tracked.keys()) {
        if (el.isConnected && root.contains(el) && !el.closest(blocked) && el.matches(candidates)) continue
        tracked.delete(el)
        observer.unobserve(el)
      }
      for (const el of root.querySelectorAll(candidates)) {
        if (el.closest(blocked)) continue
        const info = el.matches(controls) && describe(el, product)
        let section
        if (el.matches(surfaces)) {
          for (const [selector, name] of sections) {
            if (el.matches(selector)) { section = name; break }
          }
        }
        if (!info && !section) continue
        const slot = nextSlot(info && info.surface + '/' + info.action_id)
        const sectionSlot = nextSlot(section)
        const changing = regions[id] && el.closest(regions[id])
        const signature = JSON.stringify([info, slot, section, sectionSlot, changing ? step : null])
        const previous = tracked.get(el)
        if (previous?.signature === signature && (!refresh || previous.done)) continue
        if (previous) observer.unobserve(el)
        tracked.set(el, { signature, slot, section, sectionSlot, history: changing ? stepSeen : seen, done: false })
        observer.observe(el)
      }
    }
    function tap(el, info, id) {
      if (doc.hidden || !allowed() || !el.isConnected || el.closest(blocked)) return
      if (view !== id || currentScope() !== scope || !tracked.has(el) ||
          panel(view, scope) !== phase || stepOf(view, scope) !== step) sync(id)
      const item = tracked.get(el)
      if (active() && scope.contains(el)) expose(info, item?.slot, item?.history)
    }
    return { sync, tap, stop }
  }
  return { observe, visible, describe, placements, sections: [...sections.values()] }
})()
if (typeof module !== 'undefined') module.exports = GolfViews
