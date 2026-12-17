// The copyable text is a separate projection, never a dump of the dashboard.
// Check disjoint cells together so a small intersection or remainder cannot
// be recovered by subtracting totals. This is a local display rule only.
const bandSize = 10
const inBand = count => {
  const min = Math.floor(count / bandSize) * bandSize
  return min + '–' + (min + bandSize - 1) + '명'
}

export function cells({members, both}) {
  return [members[0] - both, both, members[1] - both]
}

export function brief(rows, mode, group, demo) {
  const weekly = rows.slice(0, 2).map(w => cells(w[mode]))
  const include = !demo && group === 'testers' && weekly.length === 2 &&
    weekly.flat().every(n => Number.isSafeInteger(n) && n >= bandSize)
  const observation = include
    ? weekly.map((values, i) => (i ? '전주' : '마지막 주') + ' 관측 규모는 바로얼라인만 ' +
        inBand(values[0]) + ', 양쪽 ' + inBand(values[1]) + ', 골퍼 메이커만 ' + inBand(values[2]) + '입니다.').join('\n')
    : '집계 수치가 없는 검토용 문안입니다. 결과 해석을 보류하고 검증 계획만 작성하세요.'
  const core = mode === 'core'
  const name = core ? '핵심 행동' : '앱 실행'
  const signal = core
    ? '바로얼라인은 전체 운동 기록 저장(workout_completed), 골퍼 메이커는 그날 첫 연습 인정(practice_day_credited)을 봅니다.'
    : '각 앱에서 참여 확인 후 수신한 서비스 시작(service_opened)을 봅니다. 같은 페이지를 다시 그린 횟수와 구분합니다.'
  const context = `${group === 'testers' ? '초대 테스터' : '리허설'} · ${name} · 한국 시간 월요일 시작
${signal}
두 앱 모두 참여한 시점의 회원 행동만 셉니다. 분모는 한 앱 이상에서 해당 행동이 관측된 주간 고유 회원 ID 수입니다.
${observation}`
  const ai = `이번 주 제품 회고를 준비합니다.
${context}
어떤 점부터 확인해야 할까요? 제공된 문안만 사용하세요. 관측 범위와 불확실성을 나누고, 각 앱에서 따로 검증할 질문과 다음 주의 확인 방법을 제시하세요. 원자료나 개인 기록을 조회하지 마세요. 구간에서 정확한 값이나 증감률을 복원하지 마세요. 두 앱의 동시 이용에서 이동 경로나 원인, 실험 효과를 추정하지 마세요.`
  const wave = `[검토 초안] ${core ? '활동을 마친 뒤 다음 행동을 찾기 쉬운지 확인' : '홈에서 첫 행동을 찾기 쉬운지 확인'}
${context}
확인할 가설
${core ? '기존 기록 또는 훈련 결과 화면에서 완료 상태를 분명하게 안내하면 다음 활동을 시작하기 쉬울 수 있습니다.'
    : '기존 홈의 주 버튼 문구가 실제 동작을 구체적으로 설명하면 첫 행동을 선택하기 쉬울 수 있습니다.'}
검증 계획
먼저 합성 계정으로 각 앱의 화면 노출과 결과 저장을 확인합니다. 불편을 재현한 앱에서 문구 하나만 후보로 고릅니다. 새 메뉴나 앱 간 링크는 추가하지 않습니다.
판단 기준
${core ? '결과 안내를 실제로 본 회원 중 다음 주에 같은 앱에서 핵심 행동이 관측된 비율을 비교합니다.'
    : '홈에서 버튼을 실제로 본 회원 중 같은 세션에서 바로얼라인은 운동 시작, 골퍼 메이커는 훈련 시작이 관측된 비율을 각각 비교합니다.'}
노출 측정과 저장 실패 여부를 먼저 확인합니다. 수신 공백이나 부족한 표본이 있으면 결론을 보류합니다. 결과와 배포 여부는 담당자가 별도로 검토합니다.`
  return { include, ai, wave }
}
