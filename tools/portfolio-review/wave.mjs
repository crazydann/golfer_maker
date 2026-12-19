// Operational QA rules, not estimates of statistical significance. Keep exact
// figures in the local dashboard. Only constant, reviewed text is copyable.
const minBase = 50
const minKeys = 10
const target = 0.10
const severe = (n,total) => total >= minBase && n >= 0.8*total
const topics = {
  early: {
    title:'리플레이 시작 전 빠른 종료',
    measure:'전체 대상 세션 중 replay_started 없이 세션 시작 3초 안에 page_exited의 unloaded가 확인된 비율',
    check:'모바일에서 캐시 유무와 느린 연결을 바꿔 첫 실행 후 바로 닫아 보세요. 시작 중 페이지가 종료되면 뒤늦은 시작 신호가 없어야 합니다. 페이지 캐시 복귀와 강제 종료를 구분하세요.'
  },
  start: {
    title:'녹화 시작 신호 공백',
    measure:'전체 대상 세션 중 올바른 연결 ID의 replay_started가 확인되지 않은 비율',
    check:'replay_unavailable과 종료 당시 replay_state를 나누고 SDK 응답 지연과 초기 실패 후 재시도를 합성 환경에서 재현하세요. 원격 표본율과 최소 녹화 길이도 확인하세요.'
  },
  upload: {
    title:'첫 화면 전송 확인 공백',
    measure:'replay_started가 있는 세션 중 같은 리플레이로 확인된 replay_snapshot_sent가 없는 비율',
    check:'짧은 방문과 장시간 방문을 나눠 전송 응답 전 탭 종료, 재시도와 확인 신호 유실을 재현하세요. 전송 성공 응답만으로 영상이 재생된다고 가정하지 마세요.'
  },
  action: {
    title:'녹화 시작 후 행동 연결 공백',
    measure:'첫 replay_started 이후 노출·조작이 있는 세션 중 그 행동에 같은 리플레이 연결 정보가 한 번도 없는 비율',
    check:'시작 전 첫 실행은 제외하고 시작 후 screen_viewed, content_viewed, control_viewed, control_activated와 골퍼 메이커의 club_job_control_viewed·club_job_action을 검사하세요. 화면 복귀와 장기 미사용 후 세션 교체를 재현하세요.'
  }
}

// Use only versions that can report the snapshot acknowledgement. Unknown
// versions stay in the descriptive dashboard, outside the QA trigger.
export function supported(index, version) {
  if (typeof version !== 'string' || !/^v?\d{1,6}([.]\d{1,6}){0,3}$/.test(version)) return false
  const [major,minor=0] = version.replace(/^v/,'').split('.').map(Number)
  return index === 0 ? major > 8 || major === 8 && minor >= 25 : major >= 63
}

export function weeklyChecks(weeks) {
  const recent = () => Array.from({length:Math.min(weeks,2)}, () => {
    const week = {}
    for (const key of Object.keys(topics)) {
      week[key] = {total:0,gap:0,positive:new Set(),negative:new Set()}
    }
    return week
  })
  const cells = Array.from({length:2}, () => ({guest:recent(),member:recent()}))
  function observe(row,state) {
    const week = cells[row.index][row.role][weeks - 1 - row.week]
    if (!week || !row.owner || state.restricted || state.invalidReplay || state.uncertainOrder) return
    function count(metric, gap) {
      const cell = week[metric]
      cell.total++
      if (gap) cell.gap++
      const keys = gap ? cell.negative : cell.positive
      if (keys.size < minKeys) keys.add(row.owner)
    }
    count('early',!!state.earlyExit)
    count('start',!state.started)
    if (!state.started) return
    count('upload',!state.snapshot)
    if (state.action) count('action',!state.linked)
  }
  function summarize(week) {
    const summary = {}
    for (const [key,c] of Object.entries(week)) {
      const sufficient = c.total >= minBase && c.positive.size >= minKeys && c.negative.size >= minKeys
      summary[key] = {total:c.total,gap:c.gap,sufficient}
    }
    return summary
  }
  function result() {
    return cells.map(app => ({guest:app.guest.map(summarize),member:app.member.map(summarize)}))
  }
  return {observe,result}
}

const goals = [
  '바로얼라인은 홈에서 시작 버튼을 본 세션 중 workout_started 비율과 운동 시작 후 같은 세션의 workout_completed 비율을 확인하세요. workout_save_failed 증가도 점검하세요.',
  '골퍼 메이커는 활성 do:trainStart 버튼을 본 세션 중 이후 training_started 비율과 수령 버튼 노출(training_ready_seen) 후 같은 세션의 training_claimed 비율을 확인하세요. 동시 훈련은 건별로 연결할 수 없습니다. season_save_failed 증가도 점검하세요.'
]
const finish = '데이터 지연과 누락을 먼저 검토하고 재현된 문제 한 가지의 수정안과 되돌릴 기준을 작성하세요. 배포 후 24시간에 오류를, 7일과 28일에 같은 기준으로 공백과 전환을 재확인하세요. 공백이 줄지 않거나 저장 오류가 늘거나 전환이 떨어지면 확대를 보류하세요. 표본이 부족하면 결론을 보류하세요. 동의 범위와 가림을 유지하고 개인 정보, 식별자, 주소, 영상과 원문을 출력하지 마세요. 실행과 배포는 담당자 검토에 맡기세요.'

// These diagnostics must stay on the operator's machine. The copyable task
// criteria suppress one-sided outages, which still merit immediate triage.
export function diagnostics(checks) {
  const rows = []
  for (const [i,app] of checks.entries()) for (const role of ['guest','member']) {
    for (const [week,summary] of app[role].entries()) {
      const label = (i ? '골퍼 메이커' : '바로얼라인') + (role === 'guest' ? ' 비회원' : ' 회원')
      const metrics = Object.entries(summary).map(([key,{total,gap}]) =>
        ({title:topics[key].title,total,gap,severe:severe(gap,total)}))
      rows.push({label,week,metrics})
    }
  }
  return rows
}

// Data defects are excluded from the comparative cohort, so check them
// separately. A broken export must not look like a healthy zero-gap week.
export function integrityAlerts(replay) {
  const warnings = []
  for (const [index, app] of replay.entries()) {
    for (const role of ['guest','member']) {
      const c = app[role]
      for (const [title,gap,total] of [
        ['세션 시작 누락',c.missingStart,c.sessions+c.missingStart],
        ['녹화 연결 ID 오류',c.invalidReplay,c.sessions],
        ['이벤트 순서 미확인',c.uncertainOrder,c.sessions]
      ]) if (severe(gap,total)) warnings.push({index,role,title,gap,total})
    }
  }
  return warnings
}

export function waveTasks({checks,linkedGuests}, demo) {
  if (demo) return []
  const tasks = []
  for (const [i,app] of checks.entries()) {
    for (const role of ['guest','member']) {
      const weeks = app[role]
      if (weeks.length !== 2) continue
      for (const [key,t] of Object.entries(topics)) {
        const pair = weeks.map(w => w[key])
        if (!pair.every(c => c.sufficient && c.gap / c.total >= target)) continue
        const label = (i ? '골퍼 메이커' : '바로얼라인') + (role === 'guest' ? ' 비회원' : ' 회원')
        const title = label + ' · ' + t.title
        const prompt = `[Wave 검토 요청] ${title}
선택한 최근 두 주를 한국 시간 월요일 시작으로 나누어 재검증하세요. ${label}의 session_started 중 ${i ? '63.0' : '8.25'} 이상 버전만 보고 주소 제한 신호와 알려진 회원 리허설은 제외하세요. 세션마다 시작 후 첫 30분을 보며 일요일 23시 30분 이후 시작, 연결 ID 오류, 순서 미확인은 제외하세요. 같은 밀리초에는 event_id로 순서를 확인하세요. 비회원은 리허설이 섞일 수 있고 guest_app의 키가 세션마다 바뀝니다. 사람 수로 해석하지 마세요.
점검 지표는 ${t.measure}입니다. 각 주에 분모 50세션 이상이고, 두 주 연속 공백이 10% 이상이었습니다. 실제 녹화 유실이나 사용자 이탈로 단정하지 마세요. 앱 실행 수와 세션 시작 수를 구분하고 재시도는 같은 세션에서 한 번만 세세요.
${t.check}
${goals[i]}
${finish}`
        tasks.push({title,measure:t.measure,values:pair.map(c => [c.gap,c.total]),prompt})
        break // One reproducible issue at a time per product and visitor type.
      }
    }
  }
  const pair = linkedGuests.slice(0,2)
  const safe = pair.length === 2 && pair.every(c => c.union >= minBase && c.both >= minKeys &&
    c.devices.every(n => n-c.both >= minKeys))
  if (safe && pair[1].both*pair[0].union - pair[0].both*pair[1].union >= target*pair[0].union*pair[1].union) {
    const title = '비회원 · 두 앱에서 관측된 임시 기기 비율 감소'
    const measure = '한 앱 이상에서 연결 중 전면 노출·조작이 관측된 임시 기기 중 두 앱 모두에서 관측된 비율'
    const prompt = `[Wave 검토 요청] ${title}
선택한 최근 두 주를 한국 시간 월요일 시작으로 나누고 각 앱에서 guest_linked로 시작한 세션의 전면 노출·조작만 발생 주에 한 번씩 세세요. screen_viewed, content_viewed, control_viewed, control_activated와 골퍼 메이커의 club_job_control_viewed, club_job_action을 사용하세요. ${measure}이 전주 대비 10%p 이상 감소했습니다. 실제 사람 수, 회원 전환율이나 앱 간 이동으로 해석하지 마세요.
먼저 양쪽 내보내기 시간대와 수신 누락을 확인하세요. 같은 브라우저의 합성 게스트로 양쪽 참여 기간이 겹칠 때만 연결되는지 검증하세요. 연결 전 활동과 회원 기록을 합치지 마세요.
${goals.join(' ')}
${finish}`
    tasks.push({title,measure,values:pair.map(c => [c.both,c.union]),prompt})
  }
  return tasks
}
