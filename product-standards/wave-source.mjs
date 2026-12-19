// Build an offline reference from the exact release. No SDK start, export data,
// project ingestion key, environment secrets or test events belong in it.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { pageFor } from '../tools/replay-sdk/heatmaps.js'

const require = createRequire(import.meta.url)
const registry = require('../analytics/events.json')
const { defined, protocol } = require('../analytics/properties.json')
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
  const screens = [...product.screens].sort()
  const maps = golf ? screens : [...screens, 'routine', 'exercise_demo', 'workout_controls']
  const heatmaps = Object.fromEntries(maps.map(view => [view, pageFor(view)]).filter(([,url]) => url !== 'about:blank'))
  const events = registry.events.filter(e => e.status === 'defined').map(({ name, group, trigger, guard }) => {
    const fields = Object.keys(product.eventOptions[name] || {})
    if (['control_viewed','control_activated','opportunity_selected'].includes(name)) fields.unshift('action_id')
    return { name, group, trigger, guard, fields }
  })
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
    },
    funnels: {
      replay: ['session_started', 'replay_started', 'replay_snapshot_sent'],
      screen: ['screen_viewed','content_viewed'],
      action: ['control_viewed','control_activated'],
      account: ['auth_started','auth_finished'],
      ...(golf ? {
        first_play: ['service_opened','intro_mission_completed'],
        training: ['training_started','training_ready_seen','training_claimed'],
        repeat: ['practice_day_credited'],
        mini_game: ['club_job_control_viewed','club_job_action','club_job_started','club_job_completed'],
      } : {
        first_play: ['service_opened','workout_started','workout_completed'],
        preview: ['routine_previewed','workout_started'],
        repeat: ['workout_completed'],
      }),
    },
    interpretation: [
      '정의 목록과 실제 수신을 구분한다. SDK 노출과 제출은 실제 게시 후 별도로 확인한다.',
      '서비스와 버전, 회원 유형, 표시 방식별로 분모를 적는다. 첫 참여 직후의 실행은 entry_context=pilot_start로 한정한다.',
      '한 세션 안에서 같은 화면과 action_id, surface로 노출과 조작을 연결한다. 비활성 노출은 클릭률 분모에서 분리한다.',
      '화면을 다시 그린 횟수를 노출로 세지 않는다. 화면 이동과 각 기능의 실제 성공을 구분한다.',
      '세션 안의 순서는 time과 event_id로 확인한다. 전송 수락과 재생 가능 여부는 각각 검증한다.',
      '훈련 수령과 재방문은 세션을 넘어 확인한다. 인증 단계가 끊겼다고 게스트와 회원 기록을 강제로 합치지 않는다.',
      '두 프로젝트에서 겹친 member_linked와 guest_linked를 분리한다. 비회원은 사람 수가 아닌 임시 기기 단위로 보고한다.',
      '히트맵 주소는 집계용이다. 모바일과 데스크톱을 구분하고 좌표만으로 의도를 단정하지 않는다.',
      '근거가 부족하면 추가 측정부터 제안한다. 신호가 충분하면 하나의 가설과 변경안, 실험 지표, 보호 지표, 중단 조건을 제시한다.'
    ],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(waveSource(), null, 2))
}
