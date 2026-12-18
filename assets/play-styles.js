'use strict'

const PlayStyles = (() => {
  // Indices are part of the golfer's save. Each skill supports two different styles.
  const styles = [
    { source: 'near', label: '니어핀', name: '핀 공략', pair: [0, 2], effect: '파4 버디 +', hole: 1 },
    { source: 'putt', label: '퍼팅', name: '그린 리딩', pair: [2, 3], effect: '파3 버디 +', hole: 2 },
    { source: 'shot', label: '샷 기록', name: '장타 승부', pair: [0, 1], effect: '파5 버디 +', hole: 0 },
    { source: 'lesson', label: '오늘의 한 수·원포인트 레슨', name: '위기 탈출', pair: [1, 4], effect: '과감한 공략 보기 −', aggressive: true },
    { source: 'hole', label: '하루 한 홀', name: '코스 운영', pair: [3, 4], effect: '안전한 공략 버디 +', aggressive: false },
  ]
  const targets = [
    [1, 5],
    [7, 10],
    [21, 20],
    [50, 35],
    [100, 50],
  ]

  function current(log, today) {
    return !!log && Number.isSafeInteger(today) && today >= 0 &&
      today >= (log.field?.last ?? 0) && today >= (log.style?.day ?? 0) &&
      today >= (log.days?.at(-1) ?? 0)
  }

  // Multiple activities can advance their own styles on one Korean date.
  // Their shared contribution to promotion requirements is still one day.
  function record(log, source, today) {
    if (!current(log, today) || !styles.some(style => style.source === source)) return false
    const field = (log.field ??= { count: 0 })
    const tracks = (field.tracks ??= {})
    const track = tracks[source]
    if (track?.last >= today) return false
    tracks[source] = { count: (track?.count ?? 0) + 1, last: today }
    if (field.last !== today) {
      field.last = today
      field.count = (field.count ?? 0) + 1
    }
    return true
  }

  function profile(log, index, today) {
    if (!Number.isInteger(index) || !styles[index]) return null
    const { source, label, name, pair, effect } = styles[index]
    const count = log?.field?.tracks[source]?.count ?? 0
    const level = Math.max(...pair.map(i => log?.skills?.[i]?.level ?? 0))
    const rank = targets.filter(([days, skill]) => count >= days && level >= skill).length
    const [nextDays, nextLevel] = targets[rank] ?? [null, null]
    const selected = index === log?.style?.index && rank > 0
    const canSelect = rank > 0 && !selected && current(log, today) && today !== log.style?.day
    return {
      index, source, label, name, pair: [...pair], rank, count, level,
      nextDays, nextLevel, selected, canSelect, effect,
    }
  }

  function list(log, today) {
    return styles.map((_, index) => profile(log, index, today))
  }

  function select(log, index, today) {
    if (!profile(log, index, today)?.canSelect) return false
    log.style = { index, day: today }
    return true
  }

  function chosen(log) {
    const style = profile(log, log?.style?.index)
    return style?.selected ? style : null
  }

  // The 18-hole tour freezes only the equipped style and rank. On a par
  // three it has no route choice, so neither tactical style applies there.
  function match(style, holeId, aggressive) {
    const rule = style && styles[style.index]
    if (!rule || !Number.isInteger(holeId) || holeId < 0 || holeId > 2) return null
    if (rule.hole !== holeId && (rule.aggressive == null || rule.aggressive !== aggressive)) return null
    return { name: rule.name, birdie: rule.aggressive ? 0 : style.rank, bogey: rule.aggressive ? style.rank : 0 }
  }

  function bonus(log, holeId, aggressive) {
    const effect = match(chosen(log), holeId, Boolean(aggressive))
    return { birdie: effect?.birdie ?? 0, bogey: effect?.bogey ?? 0 }
  }

  return { record, select, list, chosen, match, bonus }
})()
if (typeof module !== 'undefined') module.exports = PlayStyles
