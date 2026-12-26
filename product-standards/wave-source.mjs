// Build an offline reference from the exact release. No SDK start, export data,
// project ingestion key, environment secrets or test events belong in it.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { pageFor } from '../tools/replay-sdk/heatmaps.js'
import { reviewedNoticeClick } from './check.mjs'

const require = createRequire(import.meta.url)
const registry = require('../analytics/events.json')
const { defined, protocol, automatic } = require('../analytics/properties.json')
const golf = registry.service === 'golfer-maker'

function readAdapter() {
  const client = require('../vendor/amplitude/client.js')
  const adapter = require(golf ? '../assets/portfolio.js' : '../vendor/account/portfolio.js')
  // Inspect the contract handed to the client instead of making an active client.
  const create = client.create
  try {
    client.create = product => product
    return adapter.create({})
  } finally {
    client.create = create
  }
}

export function waveSource() {
  const product = readAdapter()
  const screens = [...product.screens, ...(product.detailedScreens || [])].sort()
  const maps = golf ? screens : [...screens, 'routine', 'exercise_demo', 'workout_controls']
  const heatmaps = Object.fromEntries(maps.map(view => [view, pageFor(view)]).filter(([,url]) => url !== 'about:blank'))
  const events = registry.events.filter(e => e.status === 'defined').map(({ name, group, trigger, guard, properties = [] }) => {
    const options = product.eventOptions[name] || {}
    const fields = Object.keys(options)
    if (properties.length !== fields.length || fields.some(key => !properties.includes(key) ||
        (defined[key] === 'attempt_digest' ? options[key] !== 'attempt_digest' :
          !Array.isArray(defined[key]) || !Array.isArray(options[key]) || !options[key].length ||
          !options[key].every(value => defined[key].includes(value))) ||
        (name === 'ui_clicked' && JSON.stringify(options[key]) !== JSON.stringify(defined[key])))) {
      throw Error('Wave properties do not match the release adapter for ' + name)
    }
    if (name === 'ui_clicked') {
      return { name, group, trigger, guard, fields: ['action_id', ...fields], options,
        required_fields: fields, optional_fields: ['action_id'] }
    }
    if (['control_viewed','control_activated','opportunity_selected'].includes(name)) fields.unshift('action_id')
    return { name, group, trigger, guard, fields, options }
  })
  if (!reviewedNoticeClick(registry.automatic.notice, automatic.notice)) throw Error('Unreviewed pilot_notice_clicked contract')
  const notice = registry.automatic.notice.map(({ name, trigger, properties, guard }) => {
    if (name === '[Amplitude] Page Viewed') return { name, trigger, properties, guard }
    const options = Object.fromEntries(properties.map(key => {
      const values = automatic.notice[key]
      if (!Array.isArray(values) || !values.length) throw Error('Missing notice options for ' + name + '.' + key)
      return [key, values]
    }))
    return { name, trigger, properties, guard, options }
  })
  // Keep ordered steps distinct from observations that cannot share a session.
  if (product.version !== protocol.app_version || events.length !== product.events.size ||
      events.some(e => !product.events.has(e.name))) throw Error('Wave source does not match the release adapter')
  const paths = {
    replay: [['session_started','replay_started','replay_snapshot_sent'],
      '같은 프로젝트·참여 범위·기기·세션에서 시작한 세션을 분모로 삼는다. 녹화 시작과 첫 전체 화면 전송은 같은 세션의 Replay ID가 일치해야 한다. 시작 신호가 빠진 전송 확인은 따로 센다.'],
    screen: [['screen_viewed','content_viewed'],
      '같은 화면 방문에서 section_id별로 센다. 구역 노출로 안쪽 버튼의 노출을 추정하지 않는다.'],
    click: [['screen_viewed','ui_clicked'],
      '같은 세션의 같은 화면 방문 중 공개 영역을 한 번이라도 누른 비율이다. click_target과 click_method로 나누고 배경과 비활성 요소를 포함한다. 등록된 조작 실행과 성공은 별도로 확인한다.'],
    action: [['control_viewed','control_activated'],
      '같은 세션에서 screen_id와 action_id를 맞춘다. 첫 노출 뒤 위치와 상태가 바뀔 수 있으므로 surface와 control_state를 조인 조건으로 쓰지 않는다. 노출 후 한 번 이상 조작한 세션 비율로 비교한다.'],
    account_attempt: [['auth_screen_viewed','auth_started'],
      '참여 중인 게스트의 로그인 안내에서 시도까지 같은 세션만 센다. 외부 브라우저 전환과 회원 세션은 연결하지 않는다.'],
    repeat: [[golf ? 'practice_day_credited' : 'workout_completed'],
      '회원의 앱별 첫 관측일을 기준으로 한국 시간의 다른 날에 같은 행동이 있었는지 본다. 관측 기간이 끝난 코호트만 비교하고 게스트는 장기 재방문 분모에서 제외한다.'],
    ...(golf ? {
      first_play: [['service_opened','intro_mission_completed'],
        '같은 세션에서 입문 과제 하나 이상을 달성한 비율이다. 과제 완료 건수와 보상 수령을 구분한다.'],
      training_start: [['control_viewed','control_activated','training_started'],
        '같은 세션에서 활성 do:trainStart 노출과 조작 뒤 훈련 예약이 저장된 비율이다.'],
      training_claim: [['training_ready_seen','training_claimed'],
        '수령 버튼을 본 세션 중 이후 같은 세션에 수령한 비율이다. 여러 종목을 동시에 훈련할 수 있고 training_ref가 없어 같은 훈련의 예약과 수령을 연결할 수 없다.'],
      mini_game_action: [['club_job_control_viewed','club_job_action'],
        '동일 세션의 같은 job_control로 비교한다. 비활성 노출도 포함하므로 일반 활성 버튼 클릭률과 구분한다.'],
      mini_game: [['club_job_started','club_job_completed'],
        '같은 세션과 job_kind 안에서 정산 저장 성공을 센다. 중단 및 저장 실패와 구분하고 개별 판을 식별할 수 없는 재시도는 세션 단위로 본다.'],
    } : {
      first_play: [['service_opened','workout_started','workout_completed'],
        '같은 세션 안에서 운동 시작과 전체 운동 저장까지 본다. 이어하기, 부분 저장과 저장 실패는 분리한다.'],
      preview: [['routine_previewed','workout_started'],
        '루틴 상세를 본 세션 중 같은 세션에서 이후 운동을 시작한 비율이다.'],
    }),
  }
  const guestReport = {
    service: registry.service,
    fields: ['service', 'day_kst', 'metric_key', 'metric_group', 'metric_name', 'metric_count', 'traffic_class'],
    production_filter: { traffic_class: 'production', service: registry.service },
    dimensions: ['service', 'day_kst', 'metric_key'],
  }
  return {
    source: 'release_contract_only', service: registry.service, project: registry.project,
    project_id: golf ? 934186 : 934187, app_version: protocol.app_version,
    event_properties: defined, screens, actions: [...product.actions].sort(),
    common: ['service','schema_version','display_mode','entry_type','visitor_type','identity_scope'],
    conditional: ['screen_id','[Amplitude] Session Replay ID'],
    events, heatmaps,
    sdk_signals: {
      web_experiment: ['$impression', '$exposure'],
      guide_prefix: '[Guides-Surveys] ',
      guide_trigger: product.marketingEvent,
      survey_delivery: 'survey_response_delivery',
      // Official Browser SDK autocapture, rebuilt field by field before HTTP V2.
      autocapture: registry.automatic.standard.map(({ name, trigger, fields }) => ({ name, trigger, fields })),
      autocapture_excluded: registry.automatic.excluded_fields,
      flags: [...(product.flags || [])].sort(),
    },
    // Server totals stay outside browser events, journeys, funnels and Replay.
    server_live: {
      ...guestReport,
      event: 'guest_live_metric',
      fields: [...guestReport.fields, 'as_of_kst'],
      measure: 'MAX(metric_count)',
      interpretation: [
        '한국 시간 오늘의 비회원 누계다. 항목과 예시는 server_aggregate와 같다. traffic_class=production에서 서비스·day_kst·metric_key별 최댓값을 구한다.',
        'as_of_kst는 집계 기준 시각(YYYY-MM-DDTHH:MM+09:00)이다. 같은 날 두 시점까지의 최댓값 차이로 증가량을 본다. 실행 지연이나 수신 공백을 0으로 처리하지 않는다.',
        '당일 누계를 서로 더하거나 guest_daily_metric, 상세 참여 이벤트, 전체 합계와 더하지 않는다. 마감일은 guest_daily_metric으로 확인한다.',
        '개인별 방문, 행동 시각, 순서, 재방문, 세션이나 전환 경로를 추론하지 않는다. 집계용 기기를 사용자 통계에서 제외한다.',
      ],
    },
    server_aggregate: {
      ...guestReport,
      event: 'guest_daily_metric',
      measure: 'SUM(metric_count)',
      groups: {
        event: '행동 발생 횟수',
        reach: '행동을 한 번 이상 기록한 탭 이용 구간 수',
        screen: '화면 진입 횟수',
        visit: '화면이 열린 탭 이용 구간 수',
        view: '등록된 조작 요소 노출 횟수',
        action: '클릭 횟수. 배경과 미분류 탭도 포함한다.',
        content: '콘텐츠 영역 노출 횟수',
        guest: '앱별 비회원 브라우저의 첫 이용일과 재방문일 집계. 같은 날 반복 실행을 제외한다.',
        ...(golf ? {
          jobtap: '미니게임의 등록된 조작 횟수. club_job_action과 중복되므로 합산하지 않는다.',
          jobview: '미니게임의 등록된 조작 요소 노출 횟수',
          jobarea: '미니게임의 화면 영역 노출 횟수',
        } : {}),
      },
      examples: ['event_first_open', 'event_page_open', 'event_ui_clicked', 'event_control_viewed',
        'event_content_viewed', 'event_page_exited', ...(golf
          ? ['screen_creator', 'view_do_trialShot', 'action_do_trialShot', 'event_shot_played',
            'jobtap_tap_start', 'jobview_tap_start', 'jobarea_play']
          : ['screen_home', 'view_id_trialQuick', 'action_id_trialQuick', 'event_trial_completed'])],
      ratios: golf
        ? { shot_per_viewing_interval: ['reach_shot_played', 'reach_screen_viewed'],
          shot_after_practice: ['reach_first_shot_after_practice', 'reach_practice_started'] }
        : { trial_completion: ['reach_trial_completed', 'reach_trial_started'],
          workout_after_trial: ['reach_trial_to_workout', 'reach_trial_completed'] },
      interpretation: [
        '한국 시간으로 마감된 날의 비회원 합계다. metric_key는 metric_group과 metric_name을 밑줄로 잇는다. 조작 ID의 기호는 밑줄로 바꾼다.',
        '운영 자료에서 traffic_class=qa를 제외한다. 행 수, 기기 수, 사용자 수, 세션 수를 행동 횟수로 쓰지 않는다. 앱별 공통 집계용 기기를 사용자 통계에서 제외한다.',
        '비율은 같은 날짜 범위에서 두 키의 합계를 각각 구해 앞의 값을 뒤의 값으로 나눈다. 분모가 없거나 수신이 확인되지 않으면 계산하지 않는다.',
        'first_open은 이 브라우저 저장 공간의 첫 실행 표식이다. 개인을 연결하거나 비회원 재방문을 추론하지 않는다. 회원 포함 전체 합계 및 상세 참여 이벤트와 합산하지 않는다.',
      ],
    },
    guest_retention: {
      basis: 'Asia/Seoul',
      cohort: 'guest_new_browser',
      returning: 'guest_returning_browser',
      days: { 1: 'guest_retained_d1', 7: 'guest_retained_d7', 28: 'guest_retained_d28' },
      rules: [
        '운영 마감일 집계에서 앱별 D+n일의 guest_retained_dn을 D일의 guest_new_browser로 나눈다. 같은 날짜끼리 나누지 않는다.',
        '시작일과 복귀일 모두 집계가 정상인 완전한 날짜만 사용한다. 누락과 미경과, 분모 0은 계산에서 제외한다.',
        '기존 이용자는 최초 날짜를 알 수 없어 분모에서 제외한다. 로그인 전환, 브라우저 변경, 저장소 초기화로 동일인이 다르게 집계될 수 있다.',
        '상세 참여자의 리텐션은 visitor_type=guest, identity_scope=guest_app을 양쪽에 적용해 session_started로 따로 본다. 앱별 난수는 최대 30일간 유지된다.',
        '전체 집계와 상세 참여군은 겹친다. 합계에서 개선 대상을 찾고 참여군의 경로와 동의한 세션 리플레이에서 원인 가설을 확인한다.',
      ],
    },
    // Retain legacy dashboards' schema. No default guest identifiers.
    daily_totals: {
      source: 'Google Cloud Firestore · golfer_maker/tools/pilot_totals.py',
      denominator: 'reach_screen_viewed',
      metrics: golf ? ['visit_creator', 'reach_started_after_creator', 'reach_age_over_three', 'reach_practice_started', 'reach_first_shot_after_practice', 'reach_shot_played']
        : ['visit_home', 'reach_trial_started', 'reach_trial_completed', 'reach_trial_to_workout', 'reach_started_after_home', 'reach_completed_after_home'],
      scope: '한국 날짜별 횟수와 탭 내 최초 도달 합계다. 운영자 전체 합계는 2026-12-26 전환일을 제외한다. 이후 비회원과 회원의 별도 집계를 합치며 비회원 재방문 전용 지표는 제외한다. 상세 분석 참여자도 포함하므로 Amplitude 원시 이벤트 수와 합산하지 않는다. 개인별 방문·재방문 지표로 사용할 수 없다.',
    },
    anonymous_notice: {
      events: notice,
      funnel: ['pilot_notice_viewed', 'pilot_notice_decided'],
      scope: '과거 visitor_type=anonymous 자료용이다. 골퍼 71.0, 바로 8.35부터 기본 이용자에게 안내를 띄우지 않는다. pilot_notice_clicked와 결정은 자발적 참여가 확인된 세션에서만 해석하고 거절률을 추정하지 않는다.',
    },
    funnels: Object.fromEntries(Object.entries(paths).map(([key,[events]]) => [key, events])),
    funnel_scope: Object.fromEntries(Object.entries(paths).map(([key,[,scope]]) => [key, scope])),
    account_observations: [
      {event:'auth_finished', visitor_type:'guest', outcome:['failed','cancelled'], meaning:'게스트 상태에서 확인한 실패와 취소'},
      {event:'auth_finished', visitor_type:'member', outcome:['succeeded'], meaning:'서버에서 참여를 확인한 기존 회원의 직접 로그인 성공'},
      {event:'signup_completed', visitor_type:'member', meaning:'서비스 신규 가입과 참여가 확인됨. 기존 회원 로그인 및 재방문 제외'},
      {event:'membership_activated', visitor_type:'member', meaning:'앱별 신규 회원 활성화 조건 도달'},
    ],
    interpretation: [
      '일반 비회원은 service·day_kst·metric_key별 traffic_class=production에서 당일 guest_live_metric은 MAX(metric_count), 마감 guest_daily_metric은 SUM(metric_count)로 본다. 두 이벤트와 자동 점검을 SDK 사용자·세션·리플레이 분석에서 제외한다.',
      golf ? 'training_id는 한 훈련 회차에만 쓰는 값이다. 시작·준비 확인·수령을 같은 회차로 묶는다. swing·swing_studio의 screen_exited 뒤 다음 연습을 본다.' :
        'workout_session_id는 한 운동 회차에만 쓰는 값이다. workout_result는 결과 화면이다. exit_reason=backgrounded는 복귀할 수 있어 포기로 세지 않는다. user_aborted만 직접 중단이다.',
      '골퍼 메이커 70.0과 바로얼라인 8.32부터 control_viewed는 세션·screen_id·action_id당 최초 1회다. surface, control_state, has_dot은 최초 노출 상태만 나타낸다. 가입 완료는 signup_completed로 측정하며 membership_activated와 합산하지 않는다.',
      '골퍼 메이커 70.0과 바로얼라인 8.33부터 page_exited는 숨김과 pagehide 중 첫 신호로 센다. hidden에는 다른 앱으로 잠시 이동한 경우도 포함되므로 종료 확정으로 보지 않는다. 바로얼라인 8.32까지는 pagehide만 집계한다.',
      '골퍼 메이커 70.0과 바로얼라인 8.32부터 ui_clicked의 click_method에 700ms 이내 입력과 주 입력 장치 종류를 사용한다. 사용자 기종이나 터치 비율의 변화를 이전 버전과 구분한다.',
      '골퍼 메이커 69.0과 바로얼라인 8.31부터 호환용 마우스 클릭보다 직전 손가락과 펜 입력을 우선한다. click_method의 변화를 버전별로 나누고, 브라우저만으로 실제 입력 장치를 추정하지 않는다.',
      '같은 버전에서 replay_started 이후 첫 전체 화면 전송 실패로 replay_unavailable이 올 수 있다. 세션별 replay_snapshot_sent와 복구 여부를 확인하고 실제 재생까지 따로 검증한다.',
      '골퍼 메이커 68.0과 바로얼라인 8.30부터 참여 후 공개 영역의 클릭 수는 ui_clicked로 센다. 등록된 조작에만 action_id가 있다. control_activated나 [Amplitude] Element Clicked와 합산하지 않는다. 공식 클릭은 autocapture_state=ready인 구간에서만 대조한다. 참여 전 안내의 pilot_notice_clicked는 분리한다.',
      '골퍼 메이커 67.0과 바로얼라인 8.29부터 control_activated의 autocapture_state를 구분한다. loading은 SDK나 플래그 확인 중, ready는 준비 완료, off는 중지 또는 사용 불가다. 전체 조작은 자체 이벤트에서 보고 공식 클릭과의 비교는 ready 구간에서만 한다. 두 신호를 합산하지 않는다.',
      '이 버전부터 첫 화면과 첫 전체 화면 수신 시간은 참여 시작 이후만 측정한다. 안내를 읽는 시간이 포함된 이전 버전과 섞지 않는다. Replay ID와 replay_started는 실제 재생 성공의 근거로 쓰지 않는다.',
      '각 이벤트의 options가 개별 속성의 허용값이다. 공통 목록 전체를 모든 이벤트에 적용하지 않는다. action_id와 screen_id는 actions와 screens를 확인한다.',
      '프로젝트·앱 버전·회원 유형·표시 방식별로 실제 수신된 분모와 제외 건수를 적는다. pilot_start는 첫 단계 service_opened에만 걸며 참여 전 접속이나 동의율을 추정하지 않는다.',
      'service_opened는 참여가 확인된 실행이다. 장기 미사용 후 같은 페이지에서 session_started만 다시 발생할 수 있다. 첫 화면 시간은 참여 세션 시작부터 측정한다.',
      '골퍼 메이커 66.0·바로얼라인 8.28부터 처음 방문한 비회원은 같은 device_id·session_id에서 안내 뒤에 service_opened(entry_context=pilot_start)가 확인될 때만 실제 참여 시작으로 연결한다. pilot_notice_decided의 accepted는 버튼을 누른 사실이다. 30분 이상 아무 동작이 없으면 앞선 안내와 새 세션을 연결하지 않는다.',
      '세션 단위 순서는 발생 시각과 event_id로 확인한다. 중복 재시도와 주 경계, 지연 도착을 확인하고 순서를 알 수 없으면 별도 표시한다.',
      '리플레이 시작 전의 행동 연결 공백은 따로 본다. session_backgrounded·page_exited·replay_unavailable의 제한 상태와 시작 실패 후 복구를 구분한다. 응답 대기 중 종료하면 확인이 빠질 수 있다. 전송 수락과 실제 재생을 따로 검증한다.',
      '화면 재렌더를 추가 노출로 세지 않는다. 조작으로 확인한 노출도 있어 조작률만으로 주목도를 판단하지 않는다. 스크롤할 필요가 없는 화면을 이탈로 세지 않는다.',
      '게스트와 회원의 인증 전후 기록을 결합하지 않는다. 시도에서 실패를 빼거나 auth_finished 전체를 성공으로 간주해 가입률을 추정하지 않는다.',
      '두 프로젝트의 해당 이벤트에서 각각 member_linked가 확인된 회원만 연결한다. v66부터 guest_app은 앱별 기기 키를 철회·만료 전까지 최대 30일 유지하고 회원은 세션마다 새 기기 키를 쓴다. guest_linked는 양쪽 앱의 비회원 참여가 겹치는 동안만 유지하는 공통 임시 키다. 실제 인원으로 환산하지 않는다.',
      '비회원 교차 이용은 양쪽에서 guest_linked로 세션 시작 후 실제 전면 노출이나 조작이 확인된 경우만 센다. 첫 신호 순서가 앱 간 이동을 입증하지 않는다.',
      '히트맵 주소는 집계용이다. 모바일과 데스크톱을 구분하고 좌표만으로 의도를 단정하지 않는다. 보호 영역과 지원되지 않는 화면은 제외한다.',
      'Web Experiment의 $impression은 변경 적용 신호다. $exposure와 합산하지 말고 실험 키·flag_key·variant를 확인한다. 실제 가시 노출은 해당 요소의 control_viewed 또는 content_viewed와 별도로 검증한다.',
      'G&S의 guide_trigger는 표시 기회다. [Guides-Surveys] Guide Viewed와 Survey Viewed를 실제 표시 기준으로 삼고 Survey Submitted와 Survey Completed, 닫기를 구분한다. 게시 여부와 권한을 먼저 확인한다.',
      'survey_response_delivery는 허용된 응답 요청의 HTTP 성공·실패다. 설문별 키가 없으므로 특정 캠페인의 응답 저장률이나 개별 제출의 처리 결과로 해석하지 않는다.',
      '주간 리플레이 점검은 한국 시간 월요일 시작으로 세션 시작 후 첫 30분을 비교한다. 매주 마지막 30분 안의 시작, 주소 제한, 연결 오류와 순서 미확인, 알려진 회원 리허설을 제외한다. 로컬 점검과 전체 기간 표의 분모는 다르다.',
      'screen_id=pilot_notice에서 visitor_type=anonymous인 안내의 device_id를 실제 인원으로 환산하지 않는다. 회원과 이전 거절·철회 기록이 있는 브라우저의 안내 단계는 참여할 때만 원래 시각으로 전송된다. 이 보류분은 안내 결정 비율의 분자와 분모에서 모두 제외한다. 전체 방문자의 동의율은 이 자료로 알 수 없다.',
      '[Amplitude]로 시작하는 표준 이벤트는 공식 SDK 자동 수집이다. Element Clicked는 control_activated와 같은 탭을 함께 기록할 수 있으므로 합산하지 않는다. Page URL은 화면별 가상 주소다. Rage·Dead·Error Click과 Network Request, Main Thread Block, Web Vitals로 마찰과 품질을 보고 control_activated·완료 이벤트로 결과를 확인한다.',
      '관측된 공백과 실제 장애를 구분한다. 근거가 부족하면 추가 점검을 제안한다. 근거가 충분하면 가설, 변경안, 성공 및 부작용 지표와 중단 조건을 제시한다. 개인정보와 원문은 출력하지 않는다.'
    ],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(waveSource(), null, 2))
}
