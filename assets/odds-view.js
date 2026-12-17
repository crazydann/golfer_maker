'use strict'

const OddsView = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const training = typeof module === 'undefined' ? Training : require('./training.js')
  const styles = typeof module === 'undefined' ? PlayStyles : require('./play-styles.js')
  const invite = typeof module === 'undefined' ? Invite : require('./invite.js')
  const tactics = ['안전', '과감', '주특기']

  // Compare the exact same decision twice. Keep equipment, energy, specialty and
  // personality fixed, and let the normal rules handle rounding and caps.
  function compare(s, id, day = s.roundDay ?? training.day(Date.now()), isInvite = false) {
    const log = s.journey?.training
    if (!log) return null
    const rhythm = training.rhythm(s, day)
    const skills = [id + 1, 0, 4]
      .map((index) => ({ index, ...training.form(s, index, day) }))
      .filter((skill) => skill.level)
    // An equipped style can apply even if its supporting skills play on other holes.
    const style = [false, true].some(bold => {
      const { birdie, bogey } = styles.bonus(log, id, bold)
      return birdie || bogey
    }) ? styles.chosen(log) : null
    if (!skills.length && !rhythm.bonus && !style) return null

    const chances = isInvite
      ? (golfer) => invite.card(golfer, day).odds
      : (golfer) => tactics.map((_, i) => game.odds(golfer, i)).filter(Boolean)
    const golfer = isInvite ? s : { ...s, roundDay: day }
    const base = chances({ ...golfer, journey: { ...s.journey, training: undefined } })
    const rows = chances(golfer).map((after, i) => ({
      tactic: tactics[i],
      before: base[i],
      after,
      birdie: after[0] - base[i][0],
      bogey: base[i][2] - after[2],
    }))
    const limited = rows.slice(0, 2).some((row, i) => {
      const bonus = training.bonus(s, id, i, day)
      return row.birdie < bonus.birdie || row.bogey < bonus.bogey
    })
    return { rows, rhythm, skills, style, limited }
  }

  function summary(rows, limited) {
    const effects = []
    for (const key of ['birdie', 'bogey']) {
      const gains = rows.filter((r) => r[key] > 0)
      if (!gains.length) continue
      const high = Math.max(...rows.map((r) => r[key]))
      const equal = rows.every((r) => r[key] === high)
      const scope = equal ? '' : gains.length === 1 ? gains[0].tactic + ' ' : '최대 '
      const label = key === 'birdie' ? '버디 +' : '보기 −'
      effects.push(`<span>${scope}${label}${high}%p</span>`)
    }
    return effects.join('') || (limited ? '확률 한도 도달' : '실전 감각 확인')
  }

  function applied(id, day, isInvite = false) {
    const effect = compare(state, id, day, isInvite)
    if (!effect) return ''
    const { rows, rhythm, skills, style, limited } = effect
    const cell = (from, to) => from === to ? from + '%' : `${from}% → <b>${to}%</b>`
    const lines = rows.map(({ tactic, before, after }) =>
      `<tr><th scope="row">${tactic}</th><td>${cell(before[0], after[0])}</td><td>${cell(before[2], after[2])}</td></tr>`,
    ).join('')
    const sources = skills.map(({ index, active, level, lost, power }) => {
      const name = training.skills[index].name
      const form = lost ? `<span>실전 Lv.${active}</span>` : ''
      const label = index === 0 ? '과감 · 버디 +' : index === 4 ? '보기 −' : '버디 +'
      return `<div><span>${name} Lv.${level}${form}</span><b>${power ? label + power + '%p' : '회복 필요'}</b></div>`
    }).join('')
    return `<details class="odds-effect">
      <summary><span>훈련 효과</span><strong>${summary(rows, limited)}</strong>${icon('down', 17)}</summary>
      <table>
        <caption>훈련 보너스 적용 전 → 적용 후</caption>
        <thead><tr><th>공략</th><th>버디</th><th>보기</th></tr></thead>
        <tbody>${lines}</tbody>
      </table>
      <div class="odds-sources">
        ${sources}
        ${style ? `<div><span>${style.name} ${style.rank}단계</span><b>${style.effect}${style.rank}%p</b></div>` : ''}
        ${rhythm.bonus ? `<div><span>최근 7일 중 ${rhythm.count}일 연습</span><b>버디 +${rhythm.bonus}%p</b></div>` : ''}
      </div>
      ${limited ? '<p>확률 한도를 넘는 보너스는 적용되지 않아요.</p>' : ''}
      ${skills.some((row) => row.lost) ? '<p>1분 복습으로 배운 레벨까지 감각을 회복할 수 있어요.</p>' : ''}
    </details>`
  }
  return { compare, applied }
})()
if (typeof module !== 'undefined') module.exports = OddsView
