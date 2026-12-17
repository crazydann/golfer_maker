'use strict'

const ShotBook = (() => {
  const S = Golf.signature
  const available = (day) => !(state.signature?.savedOn >= day)
  const metres = (n) => Math.abs(n).toFixed(1) + ' m'
  const training = (p) =>
    p.training.map((id) => (g.activities[id] || g.life.actions[id]).name).join(' 또는 ')
  const contour = (id) => {
    const x = id === 'draw' ? 51 : id === 'fade' ? -5 : 23
    return `<svg class="shot-symbol" viewBox="0 0 46 46" fill="none" aria-hidden="true">
      <path d="M4 35Q23 42 42 35" stroke="currentColor" stroke-opacity=".4" stroke-width="1.5"/>
      <path d="M23 37Q${x} 20 23 8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="23" cy="8" r="4" fill="currentColor"/><circle cx="23" cy="37" r="2.7" fill="currentColor"/>
    </svg>`
  }
  function home(day) {
    const p = S.profile(state)
    const ready = available(day)
    const title = p ? p.title : '필드 연습'
    const detail = p
      ? `Lv. ${p.level} · ${ready ? '오늘의 도전' : '기록 완료'}`
      : '어프로치부터 퍼팅까지'
    return `<button class="shot-link" data-do="signature">
      ${contour(p?.id || 'draw')}
      <span><b>${title}</b><small>${detail}</small></span>
      ${icon('chevron', 18)}</button>`
  }
  function progress(p) {
    if (!p.next)
      return `<div class="shot-progress mastered">${icon('medal', 21)}최고 단계 달성 · 기록 ${p.count}일</div>`
    const [days, n] = p.next
    const metric = (text, value, goal) => `<span>${text} <b>${Math.min(value, goal)} / ${goal}</b>
      <i><i style="width:${100 * Math.min(1, value / goal)}%"></i></i></span>`
    return `<div class="shot-progress">
      <strong>Lv. ${p.level + 1} 조건</strong>
      ${metric('기록일', p.count, days)}
      ${n ? metric('훈련', p.sessions, n) : ''}
    </div>
    <small>${n ? (p.sessions >= n ? '훈련 조건을 채웠어요. ' + (days - p.count) + '일 더 기록해 보세요.' : training(p) + '을 일정에서 완료하세요.') : '핀 3 m 안에 붙이고 오늘의 샷으로 기록하세요.'}</small>`
  }
  function history(s, id) {
    const plays = s.signature.rounds.filter((r) => r.id === id)
    return plays
      .map(
        (
          r,
        ) => `<button class="shot-history" data-amp-block data-do="highlight" data-n="${r.week}" data-day="${graduates.indexOf(s)}">
      ${icon('play', 17)}
      <span>${g.tour[g.tourIndex(r)].name} · ${r.index + 1}H</span>
      <b>${['버디', '파', '보기'][r.score + 1]} · 다시 보기</b></button>`,
      )
      .join('')
  }
  function card(s, p, full = false) {
    return `<div class="shot-card" data-private>
      <div class="shot-card-main">${contour(p.id)}
        <span><small>${s.player?.name || '한여름'} · ${p.name} Lv. ${p.level}</small>
        <b>${p.title}</b></span>
      </div>
      <div class="shot-achievements">
        <span>첫 기록<b>${p.firstDay == null ? p.week + '주차' : g.life.dateInfo(p.firstDay).md}</b></span>
        <span>기록일<b>${p.count}일</b></span>
        <span>핀까지 최단<b>${metres(p.best)}</b></span>
      </div>
      ${full ? progress(p) : ''}
    </div>`
  }
  const tabs = (selected) => `<div class="shot-tabs" data-amp-block role="group" aria-label="구질 선택">
    ${S.types.map((t) => `<button type="button" data-shape="${t.id}" aria-pressed="${selected === t.id}">${contour(t.id)}${t.name}</button>`).join('')}
    </div>`
  function notes(id = state.signature?.active || 'draw', notice = '', putt) {
    const p = S.profile(state, id)
    const active = id === state.signature?.active
    show(
      '나의 샷 노트',
      `<section class="shot-book">
      ${notice ? `<b class="shot-message" data-private role="status">${notice}</b>` : ''}
      ${putt ? '<button id="recorded-putt" class="primary full">이어서 퍼팅하기</button>' : ''}
      ${tabs(id)}
      ${p.level ? card(state, p, true) : `<div class="shot-card" data-private>${p.flight}.${progress(p)}</div>`}
      <p data-private>${p.tactic} · 파${g.holes[p.hole].par}에 유리해요.<br>대회마다 주특기 샷을 한 번 쓸 수 있어요.</p>
      ${
        p.level
          ? `<form class="shot-name">
        <input aria-label="샷 이름" value="${p.nickname}" maxlength="10" placeholder="샷 이름 짓기 · 10자 이내" autocomplete="off">
        <button>이름 저장</button></form>`
          : ''
      }
      ${p.level && !active ? `<button id="shot-equip" data-amp-block class="primary">${p.name}를 주특기로 선택</button>` : ''}
      ${active ? `<button class="secondary full" data-do="preview" data-n="${p.hole}">${icon('play', 18)} 주특기 스윙 보기</button>` : ''}
      <button class="${active || !p.level ? 'primary' : 'secondary'} full" id="shot-retry" data-amp-block data-task="signature">${icon('wind', 22)} ${p.name} 연습하기</button>
      ${p.level ? history(state, p.id) : ''}
      <small>하루 한 구질만 기록할 수 있어요. 한국 시간 자정에 바람이 바뀌면 다시 기록할 수 있어요.</small>
      </section>`,
    )
    if (putt) $('recorded-putt').onclick = putt
    for (const button of popup.querySelectorAll('[data-shape]'))
      button.onclick = () => notes(button.dataset.shape)
    $('shot-retry').onclick = () => practice(id)
    if (!p.level) return
    const form = popup.querySelector('.shot-name')
    form.onsubmit = (e) => {
      e.preventDefault()
      if (staleSeason()) return location.reload()
      if (!S.rename(state, id, form.querySelector('input').value))
        return toast('한글, 영문, 숫자와 공백만 사용할 수 있어요.')
      save()
      render()
      notes(id, '샷 이름을 저장했어요.')
    }
    if (!active)
      $('shot-equip').onclick = () => {
        if (staleSeason()) return location.reload()
        if (S.equip(state, id)) {
          save()
          render()
          notes(id, '주특기를 바꿨어요.')
        }
      }
  }

  function practice(id = state.signature?.active || 'draw') {
    Approach.open(id, notes, contour)
  }

  function tournament() {
    const p = S.profile(state)
    if (!p?.level) return ''
    const used = S.used(state)
    if (used) return result(state)
    const [birdie, par, bogey] = g.odds(state, 2)
    const fit = p.hole === g.holeId(state)
    return `<button class="option signature-option" data-do="shot" data-n="2">
      ${contour(p.id)}<span><b>${p.title} · Lv. ${p.level}</b>
      <small>${p.nickname ? p.name + ' · ' : ''}대회 1회 · ${fit ? '이 홀에 유리' : p.tactic}</small>
      버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</span></button>`
  }
  function result(s) {
    const r = S.used(s)
    if (!r) return ''
    return `<div class="shot-result">${contour(r.id)}<span>${S.profile(s, r.id).title} 사용 · ${r.index + 1}H ${['버디', '파', '보기'][r.score + 1]}</span></div>`
  }
  function season(s) {
    const p = S.profile(s)
    if (!p?.level) return ''
    return (
      card(s, p) +
      S.types
        .map((t) => {
          const other = S.profile(s, t.id)
          if (!other.level) return ''
          const detail =
            other.id === p.id
              ? ''
              : `<div class="shot-history">${other.title}<b>Lv. ${other.level} · ${metres(other.best)}</b></div>`
          return detail + history(s, t.id)
        })
        .join('')
    )
  }
  function trainingNote(s) {
    const p = S.profile(s)
    if (!p?.level) return ''
    return `<div class="shot-result">${contour(p.id)}<span>${p.title} · Lv. ${p.level}
      <small>${p.next ? `${training(p)} · ${p.sessions}회 완료` : '최고 단계 달성'}</small></span></div>`
  }
  return {
    home,
    tournament,
    result,
    season,
    trainingNote,
    actions: {
      signature: () => practice(),
      shotBook: () => notes(),
    },
  }
})()
