'use strict'
const GolfPortfolio = (() => {
  const client = typeof module === 'undefined' ? ProductUsage : require('../vendor/amplitude/client.js')
  // Public SDK ingestion key, mk-demo-golfer-maker (934186).
  const config = { projectKey: 'da419d99c2ebd6c415ee694048de5b20', region: 'US' }
  const menus = {
    '#player-stats': 'player_stats',
    '#golf-directory': 'golf_directory', '#golf-profile': 'golf_profile', '#golf-publication': 'golf_publication',
    '#lounge-rivals': 'lounge_rivals', '#ghost-hub': 'ghost_hub', '#ghost-board': 'ghost_board',
    '#arena-hub': 'arena_hub', '#arena-setup': 'arena_setup',
    '#arena-detail': 'arena_detail', '#arena-inbox': 'arena_inbox',
    '#club-jobs': 'club_jobs',
    '#signup-guide.external': 'signup_guide_external', '#signup-guide': 'signup_guide',
    '#member-credentials [autocomplete=new-password]': 'email_signup',
    '#member-credentials [autocomplete=current-password]': 'email_login',
    '#member-credentials': 'email_recovery', '#membership .gate-help': 'external_browser_help',
    '#membership': 'membership', '#social': 'social', '#online-room': 'online_round', '#online-list': 'online_list',
    '#field-duel': 'field_duel', '#relay': 'relay', '#club-round': 'club_round',
    '#club-mission': 'club_mission', '#club-group': 'club_group', '#clubhouse': 'clubhouse',
    '#tour-review': 'tour_review', '#tour-dna': 'tour_dna', '#tour-play': 'tour_play',
    '#tour-setup': 'tour_setup', '#tour-board': 'tour_board', '#tour-invite': 'tour_invite',
    '#tour-share': 'tour_share', '#tour-hub': 'tour_hub',
    '#play-styles': 'play_styles',
    '#friendly': 'friends', '#training': 'training', '.induction': 'induction',
    '#today-tasks': 'tasks', '.record-menu': 'records', '.growth-heading': 'growth',
    '.bio': 'player', '.preferences': 'settings', '.pin-grid': 'markers',
    '.game-guide': 'guide', '#shot-hit': 'shot', '#putt-hit': 'putt',
    // Same green controls, but a trial has no season until the player accepts.
    '.trial-green #near-hit': 'trial_near', '.closest:not(.daily-pin) #near-hit': 'trip_near', '#near-hit': 'near',
    '.lesson-option': 'lesson', '#swing-play': 'swing', '.studio': 'swing_studio', '.retake': 'retake',
    '[data-do=buy]': 'shop',
    '[data-do=roll]': 'tournament', '[data-do=choice]': 'choice',
    '[data-do=pickLife]': 'activity', '[data-do=storyPage]': 'story',
  }
  // Older game controls have local handlers instead of data-do. Label the
  // control only, never the displayed age, swing position, text or shot value.
  const localControls = [
    ['.look-scale > button', 'ui:lookPreset'],
    ['.moments > button', 'ui:swingMoment'],
    ['button.studio-play', 'ui:studioPlay'],
    ['button.studio-rate', 'ui:studioRate'],
    ['button.studio-layer', 'ui:studioLayer'],
    ['button.studio-back', 'ui:studioBack'],
    ['.studio-stops > button', 'ui:studioMoment'],
    ['.studio-player > input[type=range]', 'ui:studioSeek'],
    ['button.retake-back', 'ui:retakeBack'],
    ['button.retake-swap', 'ui:retakeSwap'],
    ['.retake-control > button', 'ui:retakeAdjust'],
    ['button.retake-shot', 'ui:retakeShot'],
    ['button.near-putt', 'ui:nearPutt'],
    ['button.field-skip', 'ui:fieldSkip'],
  ]
  const progress = { half: ['front', 'back'], hole_index: Array.from({ length: 18 }, (_, i) => i + 1) }
  const tourType = { tour_type: ['career', 'daily', 'friendly', 'duel', 'weekly', 'ghost'] }
  const jobs = { job_kind: ['picker', 'wedge', 'cafe', 'drive', 'putt', 'hole'] }
  const jobAreas = ['work', 'golf', 'fit', 'store', 'log', 'play', 'result', 'up', 'item']
  const jobControls = [
    'tap_work', 'tap_golf', 'tap_fit', 'tap_store', 'tap_log', 'tap_start', 'tap_again', 'tap_back',
    'tap_exit', 'tap_accept', 'tap_cancel', 'tap_sound', 'tap_effects', 'tap_rates', 'tap_select',
    'tap_finish', 'tap_trial', 'tap_buy', 'tap_category', 'tap_item', 'tap_preview', 'tap_equip',
    'tap_purchase', 'tap_skin', 'caddie_requested',
    'picker_add', 'picker_remove', 'picker_swap', 'picker_undo', 'picker_start',
    'wedge_swipe', 'wedge_tap', 'wedge_assist', 'wedge_polish',
    'cafe_add', 'cafe_remove', 'cafe_retry', 'cafe_serve',
    'drive_power', 'drive_nudge', 'drive_aim', 'drive_next', 'drive_review', 'drive_hit',
    'putt_line', 'putt_length', 'putt_hit', 'hole_aim', 'hole_club', 'hole_shot',
  ]
  const equipmentChanges = [
    'club_upgraded', 'gear_bought', 'gear_upgraded', 'gear_equipped', 'gear_unequipped',
    'skin_bought', 'skin_applied',
  ]
  const adjustment = {
    control_type: ['aim', 'power', 'club', 'shape', 'reset'],
    gesture_type: ['button', 'drag', 'slider', 'keyboard'],
    adjustment_reversed: [false, true],
  }
  // A stale index during an upgrade may not load the new optional helper.
  const views = typeof module !== 'undefined' ? require('./control-views.js') :
    typeof GolfViews !== 'undefined' ? GolfViews : null
  const replayStates = ['ready', 'starting', 'restricted', 'unavailable', 'off']
  const product = {
    version: '71.6',
    views,
    service: 'golfer-maker', path: '/golfer_maker/',
    // Official Browser SDK autocapture and reviewed feature flag keys.
    autocapture: true,
    flags: new Set(['pilot-autocapture-stop']),
    marketingEvent: 'pilot_training_home_viewed',
    eventOptions: {
      client_error_observed: { error_group: ['storage_access', 'missing_value', 'type', 'reference', 'network', 'abort', 'syntax', 'other'], error_source: ['script', 'rejection'] },
      training_started: { training_id: 'attempt_digest' },
      training_ready_seen: { training_id: 'attempt_digest' },
      training_claimed: { training_id: 'attempt_digest' },
      scroll_depth_reached: { depth_pct: [25, 50, 75, 100] },
      performance_measured: { metric_id: ['first_screen'], duration_band: ['under_1s', '1_to_3s', '3_to_10s', '10s_plus'] },
      replay_snapshot_sent: { duration_band: ['under_1s', '1_to_3s', '3_to_10s', '10s_plus'] },
      service_opened: { entry_context: ['pilot_start'] },
      control_viewed: views?.placements,
      control_activated: { ...views?.placements, autocapture_state: ['loading', 'ready', 'off'] },
      ui_clicked: {
        click_target: ['button', 'link', 'summary', 'input', 'select', 'label', 'canvas', 'media', 'background', 'other', 'disabled'],
        click_method: ['mouse', 'touch', 'pen', 'keyboard', 'other', 'auxiliary'],
        autocapture_state: ['loading', 'ready', 'off'],
      },
      opportunity_selected: views?.placements,
      content_viewed: { section_id: views?.sections || [] },
      session_backgrounded: { replay_state: replayStates },
      page_exited: { replay_state: replayStates, page_state: ['cached', 'unloaded', 'hidden'] },
      replay_unavailable: { replay_state: ['restricted', 'unavailable'] },
      setting_changed: { setting_id: ['large_text', 'auto_swing'], option_id: ['on', 'off'] },
      install_prompt_resolved: { decision: ['accepted', 'dismissed', 'failed'] },
      auth_started: { intent: ['google', 'email_login', 'email_signup'] },
      auth_finished: { outcome: ['cancelled', 'failed', 'succeeded'] },
      survey_response_delivery: { outcome: ['failed', 'succeeded'] },
      password_reset_requested: { outcome: ['failed', 'succeeded'] },
      nickname_checked: { outcome: ['failed', 'succeeded'] },
      ghost_settled: { result_band: ['win', 'tie', 'loss'] },
      arena_settled: { result_band: ['win', 'tie', 'loss'] },
      club_job_viewed: { job_area: jobAreas },
      club_job_control_viewed: { job_control: jobControls },
      club_job_action: { job_control: jobControls },
      club_job_feedback: { job_kind: ['drive', 'putt', 'hole'] },
      club_job_started: jobs,
      club_job_cancelled: jobs,
      club_job_completed: { ...jobs, job_reward: ['paid', 'free'] },
      club_caddie_changed: { caddie_change: ['earned', 'used'] },
      club_equipment_changed: { equipment_change: equipmentChanges },
      shot_setup_changed: { ...adjustment, shot_stage: ['approach', 'putt'] },
      tour_setup_changed: { ...adjustment, shot_stage: ['tour_approach', 'tour_putt'] },
      shot_setup_cancelled: {
        shot_stage: ['approach', 'putt', 'tour_approach', 'tour_putt'],
        control_type: ['aim', 'power'], gesture_type: ['drag', 'slider'],
      },
      audio_preferences_changed: {
        audio_channel: ['master', 'music', 'effects'],
        audio_level: ['off', 'on', 'low', 'medium', 'high'],
      },
      tour_setup_viewed: tourType,
      tour_round_started: tourType,
      tour_round_completed: tourType,
      tour_round_exited: progress,
      tour_round_resumed: progress,
      tour_hole_completed: progress,
      tour_shot_played: { ...progress, par: [3, 4, 5], shot_route: ['safe', 'attack', 'none'] },
      tour_putt_played: { ...progress, putt_mode: ['direct', 'auto'] },
      tour_comparison_viewed: { result_band: ['win', 'tie', 'loss'] },
      online_filter_selected: { room_filter: ['all', 'playing', 'waiting', 'finished'] },
      online_status_viewed: { room_status: ['playing', 'waiting', 'finished', 'syncing', 'inviting'] },
      match_hole_played: {
        mode: ['link', 'online'], strategy: ['safe', 'bold'],
        use_focus: [false, true], match_rules: ['legacy', 'course'],
        match_format: ['stroke', 'tactical', 'standard', 'handicap'],
      },
      match_result_viewed: {
        mode: ['link', 'online'], result_band: ['win', 'tie', 'loss'], match_rules: ['legacy', 'course'],
        match_format: ['stroke', 'tactical', 'standard', 'handicap'],
      },
    },
    events: new Set(`service_opened replay_started session_started
      control_viewed ui_clicked content_viewed scroll_depth_reached performance_measured replay_snapshot_sent survey_response_delivery session_backgrounded page_exited replay_unavailable
      player_stats_viewed activity_previewed
      friend_pin_changed friend_pin_save_failed friend_filter_selected friend_comparison_viewed
      golfer_directory_loaded golfer_directory_empty golfer_directory_failed duel_roster_listed duel_roster_failed golfer_history_listed golfer_history_failed visitor_page_loaded visitor_page_failed golfer_search_applied golfer_sort_changed
      golfer_listing_offered
      golfer_profile_published golfer_profile_hidden golfer_publish_failed golfer_quick_suggested golfer_comparison_viewed golfer_invited
      ghost_hub_viewed ghost_result_viewed ghost_settled ghost_reward_claimed ghost_save_failed
      arena_reserved arena_refunded arena_settled weekly_reward_claimed arena_save_failed
      arena_invited arena_matched arena_declined arena_cancelled arena_score_sent arena_sync_failed arena_stats_shared arena_stats_hidden
      club_job_viewed club_job_control_viewed club_job_action club_job_feedback club_job_started club_job_completed club_job_cancelled
      club_caddie_changed club_equipment_changed club_job_load_failed club_job_save_failed
      audio_preferences_changed audio_preferences_failed
      pilot_training_home_viewed match_turn_viewed rivalry_turn_viewed match_turn_rematch_sent session_resumed screen_viewed control_activated
      setting_changed setting_save_failed install_prompt_viewed install_prompt_resolved
      standalone_opened signup_guide_viewed signup_guide_started signup_guide_dismissed
      auth_screen_viewed auth_started auth_finished guest_season_link_requested member_card_viewed cloud_save_failed cloud_save_started
      password_reset_requested nickname_checked nickname_changed nickname_change_failed
      invitation_preference_saved invitation_preference_failed logout_requested operation_failed interaction_blocked
      cloud_save_finished restore_finished guest_match_warning_viewed guest_match_login_continued
      guest_match_login_cancelled creator_viewed golfer_option_changed coaching_step_completed
      coaching_plan_chosen golfer_created intro_mission_completed intro_reward_claimed opportunity_selected
      schedule_changed schedule_slot_completed daily_lesson_answered daily_hole_completed daily_series_completed
      training_started training_ready_seen training_claimed skill_level_changed form_recovery_offered
      field_practice_credited play_style_advanced play_styles_viewed play_style_selected play_style_blocked
      training_clock_blocked form_restored practice_day_credited growth_reviewed practice_started shot_setup_changed tour_setup_changed shot_setup_cancelled shot_played
      shot_result_viewed practice_retried signature_saved signature_used swing_viewed swing_playback_changed
      favorite_changed shop_offer_viewed gear_purchased marker_equipped story_decision_applied focus_selected
      journey_completed tournament_entered hole_completed tournament_completed season_completed
      next_season_started friend_link_prepared share_finished invite_opened friend_search_finished
      friend_request_sent friend_request_seen friend_accepted friendship_confirmed friend_relation_changed
      match_created match_invitation_sent match_invite_viewed match_joined match_hole_played link_round_completed
      rematch_started rivalry_viewed clubhouse_viewed club_group_viewed club_round_viewed
      club_mission_viewed club_mission_achieved_viewed
      tour_lobby_viewed tour_setup_viewed tour_specialty_selected tour_invite_created tour_invite_viewed
      tour_invite_accepted tour_invite_declined tour_invite_rejected tour_entry_blocked tour_load_failed tour_save_failed
      tour_round_started tour_round_resumed tour_round_exited tour_round_completed tour_result_viewed tour_comparison_viewed
      tour_shot_played tour_read_opened tour_putt_played tour_hole_completed
      tour_review_viewed tour_trajectory_replayed tour_training_opened tour_dna_viewed
      match_setup_viewed match_plan_submitted match_result_viewed membership_offer_viewed membership_offer_opened
      membership_created signup_completed membership_activated
      relay_started relay_shot_saved relay_completed relay_loan_created relay_link_accepted relay_save_failed
      relay_lobby_viewed relay_link_rejected relay_link_declined
      daily_challenge_started daily_challenge_completed decisive_shot_played club_notes_viewed
      field_save_failed field_snapshot_saved field_session_started field_session_cancelled
      online_filter_selected online_status_viewed online_round_completed score_sync_finished leaderboard_viewed golfer_creation_cancelled season_save_failed
      practice_load_failed share_cancelled share_failed friend_relation_failed link_round_created
      link_round_joined match_entry_failed match_save_failed match_invitation_failed score_sync_failed screen_exited
      client_error_observed`.split(/\s+/)),
    actions: new Set(`data:aim data:club data:quick-club data:step data:retake data:shape do:abandon do:album do:answer do:applyPreset do:auto do:autoSwing
      do:playerStats do:statsPreview do:toSlot do:socialPin do:socialFilter do:socialRecent
      do:loungeRivals do:arenaInbox do:golfQuick do:golfBrowse do:golfGhosts do:golfPublish do:golfSort
      do:golfPlayer do:golfContact do:golfFind do:golfRefresh do:golfVisits do:golfVisitsMore do:golfMore do:golfClear do:golfInvite do:golfAdd do:golfPlayGhost do:golfSave do:golfHide
      do:golfBack do:golfRetry do:golfNext do:golfListMe do:golfNotNow id:golf-share-stats id:golf-share-ghost
      do:ghostHub do:ghostResume do:ghostBoard
      do:memberGuideStart do:memberGuideLater do:trialShot do:customizePlayer id:trial-start
      do:member do:arenaHub do:arenaFriend do:arenaShareStats do:arenaPublic do:arenaWeekly do:arenaJoin do:arenaDetail
      do:arenaConfirm do:arenaCancel do:arenaDecline do:arenaPlay do:arenaSubmit do:arenaReview do:arenaRanks
      do:clubJobs do:clubStore
      do:begin do:bestShot do:buy do:cancel do:checkInfo do:choice do:choosePreset do:clear do:close do:coach do:conclude
      do:confirm do:dayReport do:dayTab do:dreams do:edit do:editFavorite do:equip do:filmYear do:friendCopy
      do:friendDelete do:friendFocus do:friendJoin do:friendMerge do:friendPaste do:friendPlay do:friendRead
      do:friendRemove do:friendRoom do:friendSend do:friendShare do:friendStart do:friends do:gateCopy
      do:clubhouse do:clubGroup do:clubRound do:clubMission do:socialClub do:socialRelay do:socialResume
      do:tourHub do:tourScorecard do:tourDetails do:tourSetup do:tourStyle do:tourStart do:tourResume do:tourBoard do:tourShare do:tourCopy
      do:tourAccept do:tourDecline do:tourReview do:tourDNA do:tourSend
      do:tourRoute do:tourClub do:tourShape do:tourAim do:tourStrike do:tourRead do:tourLine do:tourPace do:tourPutt do:tourNext
      do:tourReviewHole do:tourReviewStage do:tourReviewMotion do:tourReviewTrain
      do:friendSetup do:friendCourse do:friendDuel do:friendPlan do:friendPlanFocus do:friendSubmit do:memberBenefits
      do:relay do:relayNew do:relayPlay do:relayResume do:relayNext do:relayShare do:relayCopy
      do:relayPaste do:relayRead do:relayAccept do:relayDecline
      do:fieldDuel do:fieldDaily do:fieldClub do:fieldShape do:fieldAim do:fieldStrike do:fieldRetry
      do:fieldConfirm do:fieldNotes do:fieldSnapshot do:fieldReturn do:fieldCourse do:fieldExit do:fieldCopy
      do:gateLater do:growth do:guide do:highlight do:home do:induction do:inductionBack do:inductionClear
      do:inductionConfirm do:inductionPick do:install do:invite do:invitePlay do:inviteRoster do:journey do:lesson
      do:lifeDone do:lifeSlot do:lifeStart do:manageLife do:markers do:menuBack do:moveWorkout do:near do:newYear
      do:musicVolume do:older do:online do:onlineCreate do:onlineDelete do:onlineFilter do:onlineFocus do:onlineInvite do:onlineJoin
      do:onlinePlay do:onlineReject do:onlineRemove do:onlineRoom do:onlineShare do:pickDream do:pickLife
      do:player do:practice do:preview do:proceed do:putt do:records do:repairSlot do:replay do:replayFavorite
      do:reset do:rest do:restart do:roll do:saveLook do:schedule do:select do:selectDay do:set do:settings
      do:shop do:shot do:shotBook do:signature do:skillPick do:skip do:sleepHours do:social do:socialAccept
      do:socialAdd do:socialBack do:socialBlock do:socialConfirm do:socialCopy do:socialDecline do:socialDelete
      do:socialFind do:socialJoin do:socialMore do:socialNative do:socialPass do:socialPlayer do:socialRefresh
      do:socialRequest do:socialRoom do:socialSend do:socialShare do:socialShareRoom do:sound do:step do:storyPage
      do:storyPlay do:storyReplay do:studio do:talk do:task do:textSize do:todayTab do:todayTasks do:toggleFavorite do:tour
      do:trainClaim do:trainNext do:trainStart do:trainStyles do:trainStylePick do:training do:travel do:tripShot do:update do:volume do:weekTab
      do:yearOffer do:younger id:golfer-age id:near-aim id:near-hit id:near-less id:near-mode id:near-more
      id:near-skip id:putt-aim id:putt-back id:putt-hit id:putt-next id:putt-power id:putt-record id:putt-reset id:putt-restart
      id:putt-retry id:putt-tip id:recorded-putt id:retake-range id:shot-again id:shot-aim id:shot-bag id:shot-equip
      id:shot-hit id:shot-notes id:shot-putt id:shot-ready id:shot-register id:shot-reset id:shot-retry id:swing-compare
      id:swing-play id:swing-slow id:swing-time id:golfer-look id:saved-look id:shot-analysis summary`
      .split(/\s+/).concat(localControls.map(([, id]) => id))),
    screens: new Set([...Object.values(menus), 'dialog', 'home', 'creator', 'daily', 'weekly']),
    safePage: location => !location.hash,
    screen(doc) {
      const modal = doc.querySelector('#popup[open]')
      if (modal) return menus[Object.keys(menus).find(selector => modal.querySelector(selector))] || 'dialog'
      if (doc.querySelector('#creator:not([hidden])')) return 'creator'
      if (doc.querySelector('.schedule-tabs [data-do=dayTab][aria-pressed=true]')) return 'daily'
      if (doc.querySelector('.schedule-tabs [data-do=weekTab][aria-pressed=true]')) return 'weekly'
      return 'home'
    },
    action(el) {
      if (el.closest('#membership,#golf-operator')) return
      // The entry button also appears in the player dialog after .bio.
      // Login navigation reuses this ID inside #membership and stays private.
      if (el.closest('#member-intro')) return el.dataset.do === 'member' ? 'do:member' : undefined
      if (el.dataset.do === 'member' && !el.closest('.preferences,#arena-hub,#ghost-hub,#golf-directory,#lounge-rivals') &&
          !el.matches('.bio ~ button')) return
      if (el.dataset.do) return 'do:' + el.dataset.do
      if (el.id === 'shot-left' || el.id === 'shot-right') return 'data:aim'
      if (el.id && product.actions.has('id:' + el.id)) return 'id:' + el.id
      if (el.matches('summary')) return 'summary'
      if (el.hasAttribute('data-quick-club')) return 'data:quick-club'
      for (const [selector, id] of localControls) if (el.matches(selector)) return id
      return Object.keys(el.dataset).map(k => 'data:' + k).find(k => product.actions.has(k))
    },
  }
  // The embedded games cannot bubble taps to the parent document. Map their
  // fixed signals here, using the same consent and delivery path as the host.
  function clubControlViewed(usage, action) {
    if (!jobControls.includes(action)) return false
    return usage.record('club_job_control_viewed', { job_control: action })
  }
  function clubJob(usage, action) {
    if (typeof action !== 'string' || action.length > 32) return false
    if (jobControls.includes(action)) return usage.record('club_job_action', { job_control: action })
    const area = action.endsWith('_view') && action.slice(0, -5)
    if (jobAreas.includes(area)) return usage.record('club_job_viewed', { job_area: area })
    const round = /^job_([0-5])_(start|paid|free|exit)$/.exec(action)
    if (round) {
      const kind = jobs.job_kind[round[1]]
      if (round[2] === 'start') return usage.record('club_job_started', { job_kind: kind })
      if (round[2] === 'exit') return usage.record('club_job_cancelled', { job_kind: kind })
      return usage.record('club_job_completed', { job_kind: kind, job_reward: round[2] })
    }
    if (/^(drive_land|putt_(sunk|missed)|hole_(green|water|bunker|miss))$/.test(action)) {
      return usage.record('club_job_feedback', { job_kind: action.split('_')[0] })
    }
    if (action === 'caddie_earned' || action === 'caddie_used') {
      return usage.record('club_caddie_changed', { caddie_change: action.slice(7) })
    }
    const change = /^club_[0-2]_upgrade$/.test(action) ? 'club_upgraded' : action
    if (equipmentChanges.includes(change)) return usage.record('club_equipment_changed', { equipment_change: change })
    if (action === 'load_failed') return usage.record('club_job_load_failed')
    if (action === 'save_failed') return usage.record('club_job_save_failed')
    return false
  }
  function create(settings, currentMember, env, guestReady, verifiedEmail) {
    return client.create(product, settings, currentMember, env, guestReady, verifiedEmail)
  }
  function start() {
    const currentMember = () => {
      const uid = MemberView.profile()?.uid
      return uid && MemberView.api()?.verifiedMember(uid) ? uid : null
    }
    const guestReady = () => MemberView.isGuest() && !localStorage.getItem('gm-session')
    const verifiedEmail = uid => MemberView.profile()?.uid === uid ? MemberView.api()?.verifiedEmail(uid) : null
    return create({ ...config, participationSessionKey: 'gm-session' }, currentMember, window, guestReady, verifiedEmail)
  }
  return { version: product.version, start, create, clubJob, clubControlViewed, describe: el => views ? views.describe(el, product) : product.action(el), userId: client.userId, config }
})()
if (typeof module !== 'undefined') module.exports = GolfPortfolio
