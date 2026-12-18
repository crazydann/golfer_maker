'use strict'

// The fitting room and the season's stats sheet read the same equipment rules.
// These modifiers apply only in the club's golf games.
const ClubGear = (() => {
  const clubs = ['드라이버', '아이언', '퍼터']
  const stats = ['평균 비거리', '핀까지 오차', '홀까지 오차']
  const unit = ['m', 'm', 'cm']
  const goods = [
    ['거리측정기', 30, 2, '핀까지 남은 거리를 더 정확하게 읽어요.'],
    ['투어 장갑', 10, 1, '손에 밀착되는 가죽이 그립의 흔들림을 줄여요.'],
    ['볼 파우치', 10, 4, '볼과 티를 손 닿는 곳에 넣어 루틴을 지켜요.'],
    ['골프 모자', 10, 3, '챙이 눈부심을 줄여 그린의 결이 더 잘 보여요.'],
    ['스파이크화', 30, 1, '경사진 티잉 구역에서 하체를 단단히 잡아줘요.'],
    ['라인 골프공', 10, 3, '공의 정렬선을 이용해 퍼팅 방향을 잡아요.'],
    ['극세사 타월', 10, 1, '젖은 그립을 닦아 스윙 중 미끄러짐을 줄여요.'],
    ['투어 캐디백', 40, 4, '클럽을 순서대로 정리해 샷 준비에 집중해요.'],
    ['편광 선글라스', 20, 3, '강한 반사광을 줄여 그린 경사를 판단해요.'],
    ['GPS 워치', 30, 2, '그린 앞뒤까지의 거리를 읽어 클럽을 골라요.'],
    ['샌드 웨지', 30, 5, '벙커에서 모래를 부드럽게 빠져나와요.'],
    ['유틸리티', 30, 5, '러프에 빠진 공을 페어웨이로 보내기 쉬워져요.'],
    ['페어웨이 우드', 40, 0, '긴 클럽으로 스윙 아크를 키워 장타력을 높여요.'],
    ['퍼터 커버', 10, 3, '페이스에 생기는 흠집을 막아 구름을 일정하게 해요.'],
    ['높이 조절 티', 10, 0, '티 높이를 일정하게 맞춰 좋은 발사각을 만들어요.'],
    ['선바이저', 10, 3, '차양 아래서 퍼팅 라인을 또렷하게 읽어요.'],
    ['스트레치 폴로', 20, 0, '어깨 회전이 편해져 백스윙이 커져요.'],
    ['방수 재킷', 20, 4, '궂은 날에도 움직임과 집중력을 유지해요.'],
    ['골프 우산', 20, 4, '이동 중 햇볕을 가려 다음 샷에 집중해요.'],
    ['서포트 벨트', 20, 1, '하체 중심을 잡아 피니시 자세를 안정시켜요.'],
    ['그린 보수기', 10, 3, '퍼팅 라인의 볼 자국을 다듬어 튀는 공을 줄여요.'],
    ['볼 마커', 10, 3, '공을 원래 자리에 놓고 라인을 정교하게 맞춰요.'],
    ['그루브 브러시', 10, 2, '클럽 홈을 깨끗하게 유지해 아이언의 스핀을 조절해요.'],
    ['보냉 물병', 10, 4, '수분을 보충해 라운드 후반에도 집중력을 지켜요.'],
    ['야디지북', 20, 2, '코스 메모를 참고해 핀 위치에 맞춰 거리를 조절해요.'],
  ]
  const traits = ['장타력', '티샷 제어', '거리 감각', '퍼팅 정밀도', '집중력', '위기 탈출']
  const perks = [
    '드라이버 비거리 증가',
    '티샷 목표 오차 감소',
    '18번 홀 아이언 오차 감소',
    '퍼팅 오차 감소',
    '아이언과 퍼팅 오차 감소',
    '벙커와 러프의 감점 완화',
  ]
  function bonus(gear = []) {
    const points = traits.map(() => 0)
    gear.forEach((piece, j) => {
      if (goods[j] && piece?.active && Number.isInteger(piece.lv) && piece.lv > 0)
        points[goods[j][2]] += 1 + piece.lv
    })
    return points
  }
  function effect(t, n) {
    const pct = (v) => Number(v.toFixed(2)) + '%'
    return [
      '+' + Number((n * 0.4).toFixed(1)) + 'm',
      '−' + pct(n * 0.6),
      '−' + pct(n * 0.6),
      '−' + pct(n * 0.5),
      '각 −' + pct(n * 0.2),
      '+' + n + '점',
    ][t]
  }
  function value(i, l, b) {
    const n = l - 1
    return [
      190 + (30 * n) / (n + 9) + 0.4 * b[0],
      (7.5 - (6 * n) / (n + 9)) * (1 - 0.006 * b[2] - 0.002 * b[4]),
      (46 - (36 * n) / (n + 8)) * (1 - 0.005 * b[3] - 0.002 * b[4]),
    ][i]
  }
  const pay = 10, workLimit = 30
  function available(day) {
    const stamps = Array.isArray(day?.done) ? day.done.filter(Boolean).length : 0
    return workLimit - (day?.earned || 0) + (3 - stamps) * pay
  }
  return { clubs, stats, unit, goods, traits, perks, effect, bonus, value, pay, workLimit, available }
})()
if (typeof module !== 'undefined') module.exports = ClubGear
