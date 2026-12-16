// Local-only draft until both the selected purposes and the separate transfer
// decision are confirmed. Never report choices, declines or dialog controls.
'use strict'
window.ConsentCenter = (() => {
  const names = { golf: '골퍼 메이커', baro: '바로얼라인' }
  const rows = [
    ['stats', 1, '이용 통계', '화면 이동, 조작과 활동 결과'],
    ['replay', 2, '세션 리플레이', '화면 배치와 터치 흐름'],
    ['engage', 4, '실험·가이드·설문', '실험 반응과 선택형 답변'],
  ]
  const policy = 'vendor/amplitude/privacy.html'
  const anchor = (part, title) => `<a href="${policy}#${part}" target="_blank" rel="noopener noreferrer">${title}</a>`
  const links = () => `<span class="cc-links amp-private">${anchor('terms','이용약관')} · ${anchor('privacy','개인정보 처리방침')}</span>`
  const pending = usage => !!usage?.choice?.()?.pending
  const blank = () => ({ golf: 0, baro: 0, link: false })
  const pick = (a, b) => ({ golf: a, baro: b, link: false })
  const none = val => !(val.golf || val.baro)
  const button = (id, label) => `<button type="button" data-consent="${id}">${label}</button>`
  let modal
  function decline(usage) {
    const draft = usage?.choice?.()
    if (!draft) return false
    // A first-visit dismissal is local to this app, even for a shared member.
    const value = pick(draft.golf, draft.baro)
    value[draft.here] = 0
    return draft.save(value, false)
  }
  function open(usage) {
    if (modal?.open) return
    const view = usage?.choice?.()
    if (!view) return
    // Start the read early. Saving a reduction or dismissal never waits for it.
    const ready = Promise.race([view.prepare?.(), new Promise(resolve => setTimeout(resolve, 3500))])
    const draft = { golf: view.golf, baro: view.baro, link: view.link }
    if (view.legacy) draft[view.here] = view.legacy
    const apps = view.paired ? ['golf', 'baro'] : [view.here]
    const allowed = () => view.paired && !!(draft.golf && draft.baro)
    const el = modal = document.createElement('dialog')
    el.id = 'consent-center'
    el.className = 'amp-private'
    el.setAttribute('aria-labelledby','cc-title')
    const title = view.paired ? '두 앱의 분석 참여' : '이용 통계 공유'
    const intro = view.guest ? '이 탭에서만 적용돼요. 로그인하거나 탭을 닫으면 공유가 끝나요.' :
      view.paired ? '앱별로 선택하세요. 같은 계정이라도 이용 기록 연결은 따로 선택해요.' :
      '이 앱에서 사용할 항목을 고르세요. 이 브라우저에서 같은 계정으로 두 앱에 가입하면 함께 관리할 수 있어요.'
    const saved = !view.pending && view.time ? `<p class="cc-state">${new Date(view.time).toLocaleDateString('ko-KR')} 선택 · ${view.guest ? '현재 탭' : view.cloud ? '계정 동기화됨' : '이 기기에 적용 · 계정 동기화 대기'}</p>` : ''
    const receipt = view.delivered === null ? '' : `<p class="cc-state" data-consent="delivery">최근 이벤트 전송 · ${view.delivered ? '서버 응답 성공' : '응답 확인 실패'}</p>`
    el.innerHTML = `<div class="cc-wrap">
      <div class="cc-top"><h2 id="cc-title">${title}</h2><button type="button" data-consent="close" aria-label="참여 설정 닫기" autofocus>×</button></div>
      <section data-pane="choice">
        <p>${intro}</p>
        ${view.legacy ? '<p class="cc-state">기존에 선택한 항목만 표시했어요. 새 국외 이전 안내를 확인하고 동의하기 전까지 전송하지 않아요.</p>' : saved}
        ${view.stoppedOnSync ? '<p class="cc-state">계정과 동기화하면서 공유가 꺼졌어요. 다시 참여하려면 항목을 선택해 주세요.</p>' : ''}
        ${receipt}
        ${usage.experimentNeedsReload?.() ? '<p data-consent="reload">웹 실험을 다시 적용하려면 새로고침해 주세요.</p>' : ''}
        <div class="cc-all"><strong>모두 선택 사항이에요</strong>${button('all','전체 선택')}</div>
        <div class="cc-grid ${view.paired ? 'cc-two' : ''}">
          <span>공유 항목</span>${apps.map(a=>`<span>${names[a]}</span>`).join('')}
          ${rows.map(([code,,label,desc])=>`<div><strong>${label}</strong><p>${desc}</p></div>`+
            apps.map(a=>`<label><input type="checkbox" data-choice="${a}:${code}" aria-label="${names[a]} ${label}"></label>`).join('')).join('')}
        </div>
        ${view.paired ? '<label class="cc-check"><span><strong>두 앱의 이용 기록 연결</strong><p>두 앱의 통계를 켠 경우에만 공통 분석 ID로 이후 활동을 함께 살펴봐요.</p></span><input type="checkbox" data-choice="link"></label>' : ''}
        <p>통계를 끄면 그 앱의 나머지 분석도 꺼져요. 공유하지 않아도 서비스를 이용할 수 있어요.</p>
        ${links()}
      </section>
      <section data-pane="review" hidden>
        <h3>미국 Amplitude로 전송</h3>
        <p data-scope></p>
        <dl>
          <dt>수령처와 국가</dt><dd><strong>Amplitude, Inc. · 미국</strong><br>privacy@amplitude.com</dd>
          <dt>보내는 정보와 목적</dt><dd data-fields></dd>
          <dt>보유·이용 기간</dt><dd><strong data-duration></strong> · 철회 시 지체 없이 파기 등 필요한 조치를 해요.</dd>
          <dt>이전 시기와 방법</dt><dd>동의한 뒤 앱 이용 중 암호화된 통신으로 전송해요. 과거 행동은 보내지 않아요.</dd>
          <dt>거부와 철회</dt><dd>아래 거절 버튼을 누르면 표시된 앱의 분석을 꺼요. 설정에서 언제든 철회할 수 있고 서비스 이용에는 제한이 없어요.</dd>
        </dl>
        ${anchor('transfer','국외 이전 약관과 문의처')}
        <label class="cc-check"><input type="checkbox" data-consent="age"><span>만 14세 이상입니다.</span></label>
        <label class="cc-check"><input type="checkbox" data-consent="overseas"><span>위 정보의 미국 이전에 동의합니다. (선택)</span></label>
        ${button('back','‹ 항목 수정')}
      </section>
      <p class="cc-error" role="alert" hidden></p>
      <div class="cc-actions">${button('decline','공유 안 함')}${button('next','국외 이전 안내')}${button('accept','선택 항목 동의')}</div>
    </div>`
    const get = id => el.querySelector('[data-consent="' + id + '"]')
    const choices = el.querySelector('[data-pane=choice]'), review = el.querySelector('[data-pane=review]')
    const tick = key => el.querySelector('[data-choice="' + key + '"]')
    function check() {
      get('accept').disabled = !get('age').checked || !get('overseas').checked
    }
    function paint() {
      if (!allowed()) draft.link = false
      if (view.paired) {
        tick('link').checked = draft.link
        tick('link').disabled = !allowed()
      }
      for (const a of apps) for (const [code,flag] of rows) {
        const box = tick(a + ':' + code)
        box.checked = !!(draft[a] & flag)
        box.disabled = flag !== 1 && !draft[a]
      }
      get('all').textContent = apps.every(a=>draft[a]===7) ? '전체 해제' : '전체 선택'
      get('decline').textContent = view.paired && (view.golf || view.baro) ? '두 앱 모두 끄기' :
        view.golf || view.baro ? '모두 끄기' : '공유 안 함'
      const reduction = !view.legacy && !view.pending && (view.golf || view.baro) &&
        !apps.some(a=>draft[a] & ~view[a]) && (!draft.link || view.link)
      get('next').disabled = none(draft)
      get('next').textContent = reduction ? '변경 저장' : '국외 이전 안내'
      get('next').onclick = () => {
        if (none(draft)) return
        if (reduction) return submit(draft, false)
        const flags = draft.golf | draft.baro
        el.querySelector('[data-scope]').textContent = apps.filter(a=>draft[a]).map(a=>names[a]+ ' · '+
          rows.filter(([,flag])=>draft[a]&flag).map(([, ,label])=>label).join(', ')).join(' / ')
        const text = [
          (view.guest ? '임시 기기·세션 ID' : '앱별 분석용 회원 ID, 임시 기기·세션 ID') +
          ', 회원 여부, 실행 방식(문자용 링크 구분 포함), 시각, 화면과 버튼, 훈련·운동의 이용 결과로 흐름을 분석해요. 수신 서버에 접속 IP가 보일 수 있어요.',
          flags & 2 ? '개선이 필요한 화면을 찾기 위해 글자를 가린 화면 배치와 터치 흐름을 재생해요. 허용된 세션의 100%가 대상이에요.' : '',
          flags & 4 ? '실험 버전, 안내 노출, 선택형 설문 응답으로 효과를 비교해요.' : '',
          draft.link ? '두 앱의 이용 흐름을 공통 분석 ID로 연결해요.' : '',
        ]
        el.querySelector('[data-fields]').textContent = text.filter(Boolean).join(' ')
        el.querySelector('[data-duration]').textContent = '분석 이벤트 최대 1년' + (flags & 2 ? ', 리플레이 최대 30일' : '')
        pane(true)
      }
    }
    function pane(second) {
      choices.hidden = second
      review.hidden = !second
      get('accept').hidden = !second
      get('next').hidden = second
      get('age').checked = get('overseas').checked = false
      check()
      el.scrollTop = 0
      if (el.open) get('close').focus({preventScroll:true})
    }
    function submit(value, confirmed) {
      if (view.save(value, confirmed)) return el.close()
      const warning = el.querySelector('.cc-error')
      warning.hidden = false
      warning.textContent = '계정이나 설정이 바뀌었거나 저장할 수 없어요. 닫은 뒤 다시 확인해 주세요.'
      warning.scrollIntoView({block:'center'})
    }
    for (const a of apps) for (const [code, flag] of rows) {
      const box = tick(a + ':' + code)
      box.onchange = () => {
        if (flag === 1 && !box.checked) draft[a] = 0
        else if (box.checked) draft[a] |= flag
        else draft[a] &= ~flag
        paint()
      }
    }
    if (view.paired) tick('link').onchange = () => { draft.link = allowed() && tick('link').checked; paint() }
    get('all').onclick = () => {
      const all = apps.every(a=>draft[a]===7)
      for (const a of apps) draft[a] = all ? 0 : 7
      paint()
    }
    get('back').onclick = () => pane(false)
    get('age').onchange = get('overseas').onchange = check
    get('accept').onclick = async () => {
      if (review.hidden || !get('age').checked || !get('overseas').checked) return
      const decision = { ...draft }
      get('accept').disabled = true
      get('accept').textContent = '설정 확인 중…'
      await ready
      if (!el.open) return
      get('accept').textContent = '선택 항목 동의'
      check()
      if (!review.hidden && !get('accept').disabled && JSON.stringify(decision) === JSON.stringify(draft))
        submit(decision, true)
    }
    get('decline').onclick = () => submit(blank(),false)
    get('close').onclick = () => el.close()
    el.addEventListener('close', () => {
      el.remove()
      if (modal === el) modal = null
      usage.activate()
    }, {once:true})
    paint()
    pane(false)
    document.body.append(el)
    el.showModal()
  }
  return { open, pending, decline, links }
})()
