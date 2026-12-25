'use strict'
// The season owns the wallet. A frame keeps only a working copy and can never
// commit after the season, active dialog, or the balance it opened with changed.
window.ClubJobs = (() => {
  const permitted = () =>
    state.phase === 'plan' &&
    !creating &&
    !!state.player &&
    !$('consent-center')?.open &&
    !(usage.available() && !usage.isGuest() && window.ConsentCenter?.pending(usage))
  function link(now) {
    const day = state.clubJobs?.day
    const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10)
    const remaining = ClubGear.available(day?.date >= today ? day : null)
    return `<button data-do="clubJobs">${icon('coin', 27)}
      <span><b>아르바이트 · 미니게임</b><small>${remaining > 0 ? '오늘 ' + remaining + ' G 더 벌기' : '오늘 보상 완료 · 자유 플레이'} · 프로숍</small></span>
      ${icon('chevron', 18)}</button>`
  }
  function record(action) {
    try {
      GolfPortfolio.clubJob(usage, action)
    } catch {
      /* Analytics never gates a save. */
    }
  }
  function open(tab) {
    if (!permitted()) return
    show(
      '클럽하우스',
      `<p class="jobs-loading">클럽하우스를 열고 있어요…</p>
      <iframe id="club-jobs" title="아르바이트와 프로숍" data-amp-block hidden></iframe>`,
    )
    const frame = $('club-jobs')
    frame.dataset.tab = tab
    frame.addEventListener('load', () => {
      if (!frame.hidden || !frame.isConnected || !popup.open) return
      record('load_failed')
      popup.querySelector('.jobs-loading').textContent =
        '클럽하우스를 열지 못했어요. 연결을 확인하고 다시 열어 주세요.'
    })
    frame.src = 'assets/jobs/index.html'
  }
  function connect(child) {
    const frame = $('club-jobs')
    if (!frame || frame.contentWindow !== child || !popup.open || !permitted()) return
    const owner = state
    let previous = state.clubJobs
    let balance = state.money
    function current() {
      if (!frame.isConnected || frame.contentWindow !== child || !popup.open || !permitted()) return false
      if (staleSeason() || state !== owner || state.money !== balance || previous !== state.clubJobs) {
        popup.close()
        toast('새 기록이 있어요. 클럽하우스를 다시 열어 주세요.')
        return false
      }
      return true
    }
    const activeFrame = () => !frame.hidden && !document.hidden && frame.isConnected &&
      frame.contentWindow === child && popup.open && permitted() && state === owner &&
      state.clubJobs === previous && state.money === balance
    const viewReady = () => activeFrame() && (usage.deliveryReady() || usage.counting?.())
    // Clicks in the game belong to a separate document. Observe only this
    // same-origin frame, while its save and participation are still current.
    usage.observeClubClicks?.(frame, activeFrame)
    return {
      viewReady,
      tab: frame.dataset.tab,
      player: new URL(portrait(state.player), document.baseURI).href,
      large: document.documentElement.classList.contains('large'),
      sound: sound && effectsEnabled,
      setSound(on) {
        if (!current()) return
        if (!sound) return // Toggling a local sound must not start background music.
        changeSound('effects', on ? volume : -1)
      },
      volume: soundLevels[volume],
      balance,
      data: structuredClone(previous),
      current,
      record(action) {
        if (current()) record(action)
      },
      // Both windows must be in front. The child checks the control and
      // the host checks the same point against possible parent overlays.
      controlViewed(action, x, y) {
        if (!viewReady()) return false
        const rect = frame.getBoundingClientRect()
        if (document.elementFromPoint(rect.left + x, rect.top + y) !== frame) return false
        return GolfPortfolio.clubControlViewed(usage, action) !== false
      },
      ready() {
        if (!current()) return
        frame.hidden = false
        frame.focus()
      },
      close() {
        if (current()) popup.close()
      },
      commit(next) {
        if (!current() || !Number.isSafeInteger(next.g) || next.g < 0) return false
        const { g, sound: _local, ...data } = structuredClone(next)
        state.clubJobs = data
        state.money = g
        if (!save()) {
          state.money = balance
          if (previous == null) delete state.clubJobs
          else state.clubJobs = previous
          return false
        }
        balance = g
        previous = data
        return true
      },
    }
  }
  function detach() {
    const frame = $('club-jobs')
    if (!frame) return
    frame.remove()
    if (staleSeason()) return resumeSeason()
    if (state.phase === 'plan' && !creating) render()
  }
  return { link, open, connect, detach }
})()
