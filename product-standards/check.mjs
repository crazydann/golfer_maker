// Run at the product repository root. Reads source only, never runs application code.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { scanControls } from './control-scan.mjs'

const read = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(read(path))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
const paths = (...args) => git(...args).split('\0').filter(Boolean)
const isProduct = path => !/^(?:product-standards|tools|tests?|preview|docs|analytics|\.github|node_modules)\//.test(path)
  && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(path) && /\.(?:[cm]?[jt]sx?|html?|css|webmanifest|vue|svelte|rules)$/.test(path)
const eventPattern = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/
const sensitive = /(?:^|_)(?:uid|email|phone|password|address|token|secret|url|href|referrer|nickname|name|text|query(?!_type$)|cookie|ip|camera|image|audio|pose|health|latitude|longitude|coordinates|birthdate|age|gender|body|raw)(?:_|$)/
const narrative = x => typeof x === 'string' && x.trim().length >= 4

// Review the exact source expressions as well as the HTTP event contract.
// A second argument at any other delivery site must fail the check.
const payloads = {
  'vendor/amplitude/client.js': {
    client_error_observed: '{ error_group, error_source }',
    survey_response_delivery: '{ outcome }',
    scroll_depth_reached: '{ depth_pct: step }',
    replay_snapshot_sent: '{ duration_band: duration(s) }',
    performance_measured: "{ metric_id: 'first_screen', duration_band: duration(s) }",
    control_viewed: 'control', control_activated: 'control', content_viewed: 'section',
    ui_clicked: 'click',
    session_backgrounded: 'status', page_exited: 'status', replay_unavailable: '{ replay_state: reason }',
  },
  'assets/portfolio.js': {
    club_job_viewed: '{ job_area: area }',
    club_job_control_viewed: '{ job_control: action }',
    club_job_action: '{ job_control: action }',
    club_job_feedback: "{ job_kind: action.split('_')[0] }",
    club_job_started: '{ job_kind: kind }',
    club_job_cancelled: '{ job_kind: kind }',
    club_job_completed: '{ job_kind: kind, job_reward: round[2] }',
    club_caddie_changed: '{ caddie_change: action.slice(7) }',
    club_equipment_changed: '{ equipment_change: change }',
  },
  'pwa.js': { install_prompt_resolved: '{ decision }' },
  'assets/training-view.js': {
    training_started: 'trainingContext(draft.journey.training.jobs.at(-1))',
    training_ready_seen: 'trainingContext(job)',
    training_claimed: 'trainingContext(rows[result.index].job)',
  },
  'app.js': {
    workout_started: '{ workoutKey: P.t0 }', workout_resumed: '{ workoutKey: P.t0 }',
    workout_save_failed: '{ finished: !entry.partial && !entry.cut }',
    weekly_check_finished: '{ outcome }', schedule_change_finished: '{ outcome }', reminder_change_finished: '{ outcome }',
    opportunity_selected: 'control',
    setting_changed: '{ setting_id: setting, option_id: option }',
    shot_setup_changed: 'setup', tour_setup_changed: 'setup',
    shot_setup_cancelled: 'shotControl(control, method, tour)',
    match_hole_played: 'match', match_result_viewed: 'result',
    audio_preferences_changed: '{ audio_channel: channel, audio_level: setting }',
  },
  'assets/member-view.js': {
    auth_started: '{ intent }', auth_finished: '{ outcome }',
    password_reset_requested: '{ outcome }', nickname_checked: '{ outcome }',
  },
  'vendor/account/account.js': {
    auth_started: '{ intent }', auth_finished: '{ outcome }',
    password_reset_requested: '{ outcome }',
  },
  'assets/online-view.js': {
    online_filter_selected: '{ room_filter: filter }',
    online_status_viewed: '{ room_status: status }',
  },
  'assets/arena.js': {
    arena_settled: '{ result_band: band }',
  },
  'assets/ghost.js': {
    ghost_settled: '{ result_band: band }',
  },
  'assets/tour-play.js': {
    tour_shot_played: '{ ...progress(), par: active.course.par, shot_route: route }',
    tour_putt_played: '{ ...progress(), putt_mode: mode }',
    tour_hole_completed: 'progress()',
  },
  'assets/tour-view.js': {
    tour_setup_viewed: '{ tour_type: kind(draft) }',
    tour_round_started: '{ tour_type: kind(draft) }',
    tour_round_completed: '{ tour_type: kind({ daily: active.round.daily, other: active.other, arena: active.arena }) }',
    tour_round_resumed: 'progress()',
    tour_round_exited: 'progress()',
    tour_comparison_viewed: '{ result_band: band }',
  },
}

const needsPayload = new Set(Object.values(payloads).flatMap(calls => Object.keys(calls)))

// Notice taps have a separate, much smaller contract even if sent after joining.
// Check the same values before publishing the offline Wave reference.
export function reviewedNoticeClick(notice = [], options) {
  const clicks = notice.filter(e => e.name === 'pilot_notice_clicked')
  const targets = ['terms', 'stats', 'replay', 'engage', 'marketing', 'link', 'age', 'overseas', 'all',
    'accept', 'decline', 'details', 'policy', 'transfer', 'background', 'other']
  return clicks.length === 1 && narrative(clicks[0].trigger) && narrative(clicks[0].guard) &&
    JSON.stringify(clicks[0].properties) === '["notice_target"]' &&
    JSON.stringify(options?.notice_target) === JSON.stringify(targets)
}

// Source counts are for detecting changes, never estimates of users or interactions.
export function inventory(files) {
  const controls = {}, calls = new Map(), problems = []
  for (const [file, source] of Object.entries(files)) {
    if (!isProduct(file) || /^vendor\/amplitude\/(?:replay|analytics|flags)\.js$/.test(file) || /(?:^|\/)firebase-sdk\.js$|^vendor\/mediapipe\/|\.(css|webmanifest|rules)$/.test(file)) continue
    const counts = {}
    for (const id of scanControls(source)) counts[id] = (counts[id] || 0) + 1
    if (Object.keys(counts).length) controls[file] = counts
    let delivery = source
    const reviewed = new Set()
    for (const [event, expression] of Object.entries(payloads[file] || {})) {
      const call = `usage.record('${event}', ${expression})`
      if (delivery.includes(call)) reviewed.add(event)
      delivery = delivery.replace(call, `usage.record('${event}')`)
    }
    for (const hit of delivery.matchAll(/\busage\s*\.\s*record\s*\(\s*(?:['"]([a-z0-9_]+)['"]\s*\))?/g)) {
      if (!hit[1] || (needsPayload.has(hit[1]) && !reviewed.has(hit[1])))
        problems.push(file + ': use a literal event name and a reviewed payload')
      else calls.set(hit[1], (calls.get(hit[1]) || 0) + 1)
    }
    if (/\b(?:amplitude|analytics)\s*\.\s*(?:track|identify|logEvent|setUserId)\s*\(/.test(source))
      problems.push(file + ': keep telemetry in the approved adapter and test its payload')
  }
  return {controls, calls, problems}
}

export function validate({events, properties, components, actual, baseline, changes, reviews}) {
  const errors = [...actual.problems]
  const check = (ok, message) => { if (!ok) errors.push(message) }
  const {service, project} = events
  check(['golfer-maker','baro-align'].includes(service) && project === 'mk-demo-' + service, 'Wrong destination')
  const defined = properties.defined
  // screen_id and action_id have separate common allowlists.
  const golf = service === 'golfer-maker'
  const placement = golf ? ['surface', 'has_dot', 'control_state', 'season_origin', 'intro_state'] :
    ['surface', 'control_state']
  const views = {
    client_error_observed: ['error_group', 'error_source'],
    service_opened: ['entry_context'],
    scroll_depth_reached: ['depth_pct'], performance_measured: ['metric_id', 'duration_band'],
    survey_response_delivery: ['outcome'], replay_snapshot_sent: ['duration_band'],
    setting_changed: ['setting_id', 'option_id'],
    auth_started: ['intent'], auth_finished: ['outcome'], password_reset_requested: ['outcome'],
    control_viewed: placement, control_activated: [...placement, 'autocapture_state'],
    ui_clicked: ['click_target', 'click_method', 'autocapture_state'],
    content_viewed: ['section_id'], replay_unavailable: ['replay_state'],
    session_backgrounded: ['replay_state'], page_exited: ['replay_state', 'page_state'],
  }
  const contracts = golf ? {
    ...views, opportunity_selected: placement,
    training_started: ['training_id'],
    training_ready_seen: ['training_id'],
    training_claimed: ['training_id'],
    install_prompt_resolved: ['decision'], nickname_checked: ['outcome'],
    club_job_viewed: ['job_area'], club_job_action: ['job_control'], club_job_control_viewed: ['job_control'], club_job_feedback: ['job_kind'],
    club_job_started: ['job_kind'], club_job_cancelled: ['job_kind'], club_job_completed: ['job_kind', 'job_reward'],
    club_caddie_changed: ['caddie_change'], club_equipment_changed: ['equipment_change'],
    shot_setup_changed: ['shot_stage', 'control_type', 'gesture_type', 'adjustment_reversed'],
    tour_setup_changed: ['shot_stage', 'control_type', 'gesture_type', 'adjustment_reversed'],
    shot_setup_cancelled: ['shot_stage', 'control_type', 'gesture_type'],
    audio_preferences_changed: ['audio_channel', 'audio_level'],
    online_filter_selected: ['room_filter'], online_status_viewed: ['room_status'],
    arena_settled: ['result_band'], ghost_settled: ['result_band'],
    match_hole_played: ['mode', 'strategy', 'use_focus', 'match_rules', 'match_format'],
    match_result_viewed: ['mode', 'result_band', 'match_rules', 'match_format'],
    tour_setup_viewed: ['tour_type'], tour_round_started: ['tour_type'], tour_round_completed: ['tour_type'],
    tour_round_resumed: ['half', 'hole_index'], tour_round_exited: ['half', 'hole_index'], tour_hole_completed: ['half', 'hole_index'],
    tour_shot_played: ['half', 'hole_index', 'par', 'shot_route'], tour_putt_played: ['half', 'hole_index', 'putt_mode'], tour_comparison_viewed: ['result_band'],
  } : {
    ...views, weekly_check_finished: ['outcome'], schedule_change_finished: ['outcome'], reminder_change_finished: ['outcome'],
    workout_started: ['workout_session_id'],
    workout_resumed: ['workout_session_id'],
    workout_completed: ['workout_session_id'],
    workout_result_viewed: ['workout_session_id'],
    workout_exit_selected: ['workout_session_id'],
    workout_partial_saved: ['workout_session_id'],
    workout_save_failed: ['workout_session_id'],
    screen_viewed: ['workout_session_id'],
    session_resumed: ['workout_session_id'],
    screen_exited: ['workout_session_id', 'exit_reason'],
    session_backgrounded: ['replay_state', 'workout_session_id', 'exit_reason'],
    page_exited: ['replay_state', 'page_state', 'workout_session_id', 'exit_reason'],
  }
  const allowed = {
    error_group: ['storage_access', 'missing_value', 'type', 'reference', 'network', 'abort', 'syntax', 'other'],
    error_source: ['script', 'rejection'],
    exit_reason: ['completed', 'user_aborted', 'backgrounded'],
    training_id: 'attempt_digest',
    workout_session_id: 'attempt_digest',
    entry_context: ['pilot_start'],
    surface: ['home_primary', 'home_other', 'navigation', 'dialog', 'screen'],
    autocapture_state: ['loading', 'ready', 'off'],
    click_target: ['button', 'link', 'summary', 'input', 'select', 'label', 'canvas', 'media', 'background', 'other', 'disabled'],
    click_method: ['mouse', 'touch', 'pen', 'keyboard', 'other', 'auxiliary'],
    has_dot: [false, true], control_state: ['enabled', 'disabled'],
    season_origin: ['restored', 'new'], intro_state: ['complete', 'incomplete'],
    section_id: golf ? [
      'today', 'golfer', 'activities', 'play_together', 'practice',
      'more', 'signup_intro', 'signup_steps', 'player_preview', 'player_builder',
      'player_look', 'player_traits', 'player_start', 'player_trial', 'first_week', 'dialog_header',
      'task_recommendation', 'task_upcoming', 'schedule_tabs', 'daily_picker', 'daily_timeline',
      'weekly_focus', 'weekly_plan', 'weekly_forecast', 'activity_goals', 'player_condition',
      'player_drills', 'player_skills', 'player_equipment', 'training_rhythm', 'training_picker',
      'training_progress', 'training_action', 'training_roadmap', 'play_styles', 'growth',
      'records', 'preferences', 'sound_options', 'game_guide', 'weekly_result',
      'season_summary', 'story_cover', 'story_goals', 'trip_options', 'swing_controls',
      'retake_controls', 'near_controls', 'near_result', 'shot_controls', 'shot_bag',
      'shot_result', 'shot_book', 'putt_controls', 'putt_result', 'duel_options',
      'duel_result', 'tour_course', 'tour_options', 'tour_specialties', 'tour_map',
      'tour_shot_options', 'tour_adjustment', 'review_navigation', 'review_advice', 'lounge_options',
      'rival_options', 'friends_overview', 'friends_inbox', 'friends_list', 'friends_options',
      'friend_comparison', 'directory_sort', 'directory_intro', 'golfer_card', 'arena_overview',
      'arena_options', 'arena_rewards', 'arena_standings', 'online_intro', 'online_filters',
      'online_status', 'online_players', 'friendly_courses', 'friendly_formats', 'friendly_strategy',
      'relay_intro', 'daily_course', 'daily_board', 'club_standings', 'club_activities',
    ] : [
      'today', 'routine_preview', 'workout_options', 'weekly_overview', 'exercise_library',
      'library_filters', 'app_notice', 'routine_summary', 'routine_tip', 'preview_tile',
      'resume_prompt', 'library_tile', 'library_empty', 'routine_details', 'routine_step',
      'routine_reasons', 'exercise_demo', 'demo_options', 'demo_instructions', 'trial_demo', 'trial_timer', 'trial_plan', 'camera_check',
      'schedule', 'weekly_check', 'progress_chart', 'monthly_report', 'progress_map',
      'training_calendar', 'settings_header', 'profile_options', 'audio_options', 'backup_options',
      'workout_header', 'workout_timer', 'workout_instructions', 'rest_guide', 'workout_feedback',
      'workout_summary', 'result_details', 'tour_dialog', 'golfer_selection', 'outfit_preview',
      'outfit_choices', 'tour_profile', 'tour_course', 'tour_competition', 'tour_challenge',
      'club_offer', 'hole_intro', 'course_map', 'swing_preview', 'swing_gauge',
      'shot_notice', 'hole_result', 'tour_result', 'competition_result', 'scorecard',
      'caddie',
    ],
    replay_state: ['ready', 'starting', 'restricted', 'unavailable', 'off'],
    page_state: ['cached', 'unloaded', 'hidden'],
    depth_pct: [25, 50, 75, 100], metric_id: ['first_screen'],
    duration_band: ['under_1s', '1_to_3s', '3_to_10s', '10s_plus'],
    setting_id: golf ? ['large_text', 'auto_swing'] : ['sound', 'voice', 'camera', 'voice_source', 'tour_sound'],
    option_id: golf ? ['on', 'off'] : ['on', 'off', 'changed'],
    decision: ['accepted', 'dismissed', 'failed'],
    intent: ['google', 'email_login', 'email_signup'], outcome: ['cancelled', 'failed', 'succeeded'],
    job_area: ['work', 'golf', 'fit', 'store', 'log', 'play', 'result', 'up', 'item'],
    job_kind: ['picker', 'wedge', 'cafe', 'drive', 'putt', 'hole'],
    job_reward: ['paid', 'free'],
    job_control: [
      'tap_work', 'tap_golf', 'tap_fit', 'tap_store', 'tap_log', 'tap_start', 'tap_again', 'tap_back',
      'tap_exit', 'tap_accept', 'tap_cancel', 'tap_sound', 'tap_effects', 'tap_rates', 'tap_select',
      'tap_finish', 'tap_trial', 'tap_buy', 'tap_category', 'tap_item', 'tap_preview', 'tap_equip',
      'tap_purchase', 'tap_skin', 'caddie_requested',
      'picker_add', 'picker_remove', 'picker_swap', 'picker_undo', 'picker_start',
      'wedge_swipe', 'wedge_tap', 'wedge_assist', 'wedge_polish',
      'cafe_add', 'cafe_remove', 'cafe_retry', 'cafe_serve',
      'drive_power', 'drive_nudge', 'drive_aim', 'drive_next', 'drive_review', 'drive_hit',
      'putt_line', 'putt_length', 'putt_hit', 'hole_aim', 'hole_club', 'hole_shot',
    ],
    caddie_change: ['earned', 'used'],
    equipment_change: ['club_upgraded', 'gear_bought', 'gear_upgraded', 'gear_equipped', 'gear_unequipped',
      'skin_bought', 'skin_applied'],
    shot_stage: ['approach', 'putt', 'tour_approach', 'tour_putt'],
    control_type: ['aim', 'power', 'club', 'shape', 'reset'],
    gesture_type: ['button', 'drag', 'slider', 'keyboard'],
    adjustment_reversed: [false, true],
    audio_channel: ['master', 'music', 'effects'], audio_level: ['off', 'on', 'low', 'medium', 'high'],
    room_filter: ['all', 'playing', 'waiting', 'finished'],
    room_status: ['playing', 'waiting', 'finished', 'syncing', 'inviting'],
    mode: ['link', 'online'], strategy: ['safe', 'bold'],
    use_focus: [false, true], match_rules: ['legacy', 'course'], result_band: ['win', 'tie', 'loss'],
    match_format: ['stroke', 'tactical', 'standard', 'handicap'],
    tour_type: ['career', 'daily', 'friendly', 'duel', 'weekly', 'ghost'], putt_mode: ['direct', 'auto'], par: [3, 4, 5], half: ['front', 'back'],
    hole_index: Array.from({ length: 18 }, (_, i) => i + 1), shot_route: ['safe', 'attack', 'none'],
  }
  const options = new Set(events.events.filter(e => e.status === 'defined').flatMap(e => contracts[e.name] || []))
  const common = ['action_id','display_mode','entry_type','identity_scope','schema_version','screen_id','service','visitor_type']
  check(defined.service === service && defined.schema_version === 1 &&
    Object.keys(defined).sort().join() === [...common, ...options].sort().join() &&
    [...options].every(key => JSON.stringify(defined[key]) === JSON.stringify(allowed[key])) &&
    JSON.stringify(defined.entry_type) === '["sms_link","unmarked"]' &&
    JSON.stringify(defined.identity_scope) === '["guest_app","guest_linked","member_app","member_linked"]' &&
    JSON.stringify(defined.visitor_type) === '["guest","member"]' &&
    defined.action_id === 'approved_control' && defined.screen_id === 'approved_screen' &&
    JSON.stringify(defined.display_mode) === '["browser","standalone"]', 'Update the runtime property contract and payload tests')
  const propSet = new Set(Object.keys(defined))
  for (const prop of properties.planned) {
    check(eventPattern.test(prop) && !sensitive.test(prop) && !propSet.has(prop), 'Unsafe or duplicate property: ' + prop)
    propSet.add(prop)
  }

  const names = new Set(), active = new Set()
  for (const item of events.events) {
    const {name, status, proposedProperties: props} = item
    check(eventPattern.test(name) && !names.has(name), 'Invalid or duplicate event: ' + name)
    names.add(name)
    check(narrative(item.trigger) && narrative(item.guard) && ['defined','planned'].includes(status), 'Missing event contract: ' + name)
    const expected = contracts[name] || []
    check(JSON.stringify(item.properties ?? []) === JSON.stringify(expected), 'Unreviewed event properties on ' + name)
    check(new Set(props).size === props.length && props.every(p => propSet.has(p)), 'Unknown or duplicate property on ' + name)
    if (status === 'defined') {
      active.add(name)
      check(actual.calls.get(name) === 1, 'Expected exactly one delivery site for ' + name)
    }
  }
  for (const name of actual.calls.keys()) check(active.has(name), 'Undeclared delivery: ' + name)

  if (active.has('ui_clicked') || events.automatic || properties.automatic) {
    const notice = events.automatic?.notice ?? []
    check(active.has('ui_clicked') && !names.has('pilot_notice_clicked') &&
      !notice.some(e => e.name === 'ui_clicked'), 'Keep ui_clicked and pilot_notice_clicked in their own scopes')
    check(reviewedNoticeClick(notice, properties.automatic?.notice), 'Unreviewed pilot_notice_clicked contract')
  }

  const {existing, reviewed} = components
  const all = new Set([...Object.keys(existing), ...Object.keys(reviewed), ...Object.keys(actual.controls)])
  for (const path of all) {
    const old = existing[path] || {}, mapped = reviewed[path] || {}, found = actual.controls[path] || {}
    for (const key of new Set([...Object.keys(old), ...Object.keys(mapped), ...Object.keys(found)])) {
      const id = path + ' ' + key
      const n = old[key] ?? 0, entry = mapped[key]
      check(Number.isInteger(n) && n >= 0, id + ' invalid count')
      if (baseline) check(n <= (baseline.existing[path]?.[key] ?? 0), id + ' cannot be grandfathered')
      if (entry !== undefined) {
        const tracked = active.has(entry.event) && !key.startsWith('unkeyed:') && !('exclude' in entry)
        const excluded = narrative(entry.exclude) && !('event' in entry)
        check(Number.isInteger(entry.count) && entry.count > 0 && (tracked || excluded),
          id + ' requires a defined event or an explicit exclusion reason')
      }
      check(n + (entry?.count ?? 0) === found[key], id + ' inventory changed, update analytics/components.json')
    }
  }
  if (changes.some(p => isProduct(p) || /^analytics\/(events|properties|components)\.json$/.test(p)) && baseline) {
    check(reviews.length > 0, 'Add a change review in analytics/reviews/ using product-standards/review-template.md')
    for (const review of reviews) {
      for (const key of ['목표','계측','보호','실험','검증']) {
        const line = review.split('\n').find(l => l.startsWith('- ' + key + ' '))
        check(line && narrative(line.slice(key.length + 3)) && !line.includes('TODO'), 'Incomplete review: ' + key)
      }
    }
  }
  return errors
}

function run(args) {
  const untracked = paths('ls-files','--others','--exclude-standard','-z')
  const sources = [...paths('ls-files','--cached','-z'), ...untracked].filter(p => isProduct(p) && existsSync(p) && lstatSync(p).isFile()).sort()
  const actual = inventory(Object.fromEntries(sources.map(p => [p, read(p)])))
  if (args[0] === '--inventory') return console.log(JSON.stringify(actual.controls, null, 2))
  if (args.length && (args[0] !== '--base' || args.length !== 2)) throw Error('Usage: node product-standards/check.mjs [--base REF | --inventory]')
  const events = json('analytics/events.json'), properties = json('analytics/properties.json'), components = json('analytics/components.json')
  let changes = [], reviews = [], baseline
  if (args[1]) {
    const base = git('rev-parse', '--verify', '--end-of-options', args[1] + '^{commit}').trim()
    changes = [...paths('diff','--no-renames','--name-only','-z',base,'--'), ...untracked]
    if (git('ls-tree',base,'--','analytics/components.json')) {
      baseline = JSON.parse(git('show',base+':analytics/components.json'))
      reviews = changes.filter(p => /^analytics\/reviews\/(?!README\.md$)[\w.-]+\.md$/.test(p) && existsSync(p)).map(read)
    }
  }
  for (const [file, expected] of [['AGENTS.md', 'product-standards/POLICY.md'], ['CLAUDE.md','@AGENTS.md'], ['CLAUDE.md','@product-standards/POLICY.md']]) {
    if (!read(file).includes(expected)) throw Error('Missing policy import: ' + file)
  }
  for (const file of ['product-standards/POLICY.md','product-standards/review-template.md','docs/tracking-plan.md']) {
    if (!narrative(read(file))) throw Error('Missing policy: ' + file)
  }
  const errors = validate({events, properties, components, actual, baseline, changes, reviews})
  const summary = [events.service, actual.calls.size + ' defined events', Object.keys(actual.controls).length + ' UI sources',
    args[1] ? changes.filter(isProduct).length + ' changed product files' : 'snapshot only', reviews.length + ' review notes']
  console.log(summary.join(' · '))
  for (const message of errors.slice(0,30)) console.error('- ' + message)
  if (errors.length) throw Error(errors.length + ' analytics checks failed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(process.argv.slice(2))
