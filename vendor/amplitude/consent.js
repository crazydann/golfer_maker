// Keep the draft private. A new grant needs deliberate purpose, age and transfer
// choices. A withdrawal never waits for the account read or grants another app.
'use strict'
window.ConsentCenter = (() => {
  const names = { golf: '골퍼 메이커', baro: '바로얼라인' }
  const options = [
    ['replay', 2, '세션 리플레이', '선택한 앱의 모든 대상 세션에서 글자를 가린 화면 배치와 터치 흐름을 재현해 불편한 점을 찾아요.'],
    ['engage', 4, '실험·가이드·설문', '실험 버전, 안내 이용과 선택형 답변으로 화면과 안내 효과를 비교해요.'],
  ]
  const anchor = (part, title) => `<a href="vendor/amplitude/privacy.html#${part}" target="_blank" rel="noopener noreferrer">${title}</a>`
  const links = () => `<span class="cc-links amp-private">${anchor('terms','이용약관')} · ${anchor('privacy','개인정보 처리방침')}</span>`
  const pending = usage => !!usage?.choice?.()?.pending
  const button = (id, label) => `<button type="button" data-consent="${id}">${label}</button>`
  const currentOff = view => ({ golf: view.golf, baro: view.baro, [view.here]: 0, link: false })
  let modal

  function decline(usage) {
    const view = usage?.choice?.()
    return !!view && view.save(currentOff(view), false)
  }

  function open(usage) {
    if (modal?.open) return
    const view = usage?.choice?.()
    if (!view) return
    const { here, guest, paired } = view
    const peer = here === 'golf' ? 'baro' : 'golf'
    const apps = paired ? [here, peer] : [here]
    const fresh = guest && view.pending
    // Binary scope shortcuts only apply to an empty draft. With an existing
    // grant, each app is independent, including when opening the second app.
    const shortcuts = guest && paired && !view.golf && !view.baro
    const draft = { golf: view.golf, baro: view.baro, link: view.link }
    const canLink = () => paired && !!(draft.golf && draft.baro)
    const extendsScope = () => apps.some(a => draft[a] & ~view[a]) || (draft.link && !view.link)
    const changed = () => apps.some(a => draft[a] !== view[a]) || draft.link !== view.link
    const ready = Promise.race([view.prepare?.(), new Promise(resolve => setTimeout(resolve, 3500))])
    const el = modal = document.createElement('dialog')
    el.id = 'consent-center'
    if (fresh) el.dataset.firstVisit = ''
    el.className = 'amp-private cc-' + here
    el.setAttribute('aria-labelledby', 'cc-title')

    const title = fresh ? '가입 없이 바로 시작해요' : '이용 통계 공유'
    const intro = fresh && view[peer] ? `${names[peer]}에서는 이미 공유 중이에요. ${names[here]}도 추가할 수 있어요.` :
      shortcuts ? `골퍼 메이커와 바로얼라인의 개선을 도와주세요. 공유하지 않아도 이용할 수 있어요.` :
      '앱별로 공유 항목을 선택하세요. 공유하지 않아도 이용할 수 있어요.'
    const saved = !guest && !view.pending && view.time ? `<p class="cc-state">${new Date(view.time).toLocaleDateString('ko-KR')} 선택 · ${view.cloud ? '계정 동기화됨' : '이 기기에 적용 · 계정 동기화 대기'}</p>` : ''
    const expiry = guest && view.expiresAt ? new Date(view.expiresAt).toLocaleString('ko-KR', {
      month:'numeric', day:'numeric', hour:'numeric', minute:'2-digit',
    }) + '까지' : '최대 24시간'
    const appChoice = (key, title) => `<label>
      <input type="${shortcuts ? 'radio' : 'checkbox'}" name="cc-scope" data-choice="${key}">${title}
    </label>`
    const linkTip = guest ? '공통 임시 ID로 두 앱의 이용 흐름을 함께 봐요.' :
      '공통 분석 ID로 이후 두 앱의 이용 흐름을 함께 봐요.'
    const skip = view[here] ? '이 앱 공유 끄기' : fresh ? '공유 없이 시작' : '이 앱 공유 안 함'
    el.innerHTML = `<div class="cc-wrap">
      <div class="cc-top"><h2 id="cc-title">${title}</h2><button type="button" data-consent="close" aria-label="참여 설정 닫기" autofocus>×</button></div>
      <p>${intro}</p>
      ${view.legacy ? '<p class="cc-state">이전 버전의 공유 설정은 적용되지 않아요. 원하는 항목을 새로 선택해 주세요.</p>' : saved}
      ${view.stoppedOnSync ? '<p class="cc-state">계정과 동기화하면서 공유가 꺼졌어요. 다시 참여하려면 항목을 선택해 주세요.</p>' : ''}
      ${view.delivered == null ? '' : `<p class="cc-state" data-consent="delivery">최근 이벤트 전송 · ${view.delivered ? '서버 응답 성공' : '응답 확인 실패'}</p>`}
      ${usage.experimentNeedsReload?.() ? '<p class="cc-state" data-consent="reload">웹 실험을 다시 적용하려면 새로고침해 주세요.</p>' : ''}
      <fieldset>
        <legend>통계를 공유할 앱 <small>선택</small></legend>
        <div class="cc-pair">${shortcuts ? appChoice(here + ':stats','이 앱만') + appChoice('both','두 앱 모두') :
          apps.map(a => appChoice(a + ':stats', names[a])).join('')}</div>
        ${paired ? `<label class="cc-line"><input type="checkbox" data-choice="link"><span>두 앱의 이용 기록 연결<small data-hint></small></span></label>` : ''}
        <details class="cc-options"${(view.golf | view.baro) & 6 ? ' open' : ''}>
          <summary data-consent="options">리플레이·실험·설문 선택</summary>
          <p>앱을 선택하면 추가로 켤 수 있어요. 통계를 끄면 해당 앱의 추가 항목과 기록 연결도 꺼져요.</p>
          ${options.map(([code,,label,desc]) => `<strong>${label}</strong><p>${desc}</p>
            <div class="cc-pair">${apps.map(a => `<label><input type="checkbox" data-choice="${a}:${code}" aria-label="${names[a]} ${label}">${names[a]}</label>`).join('')}</div>`).join('')}
        </details>
      </fieldset>
      <section class="cc-transfer">
        <strong>미국 Amplitude, Inc.에 전송</strong>
        <p>화면 이동·조작·활동 결과와 ${guest ? '임시 ID' : '분석용 회원 ID'}로 불편한 점을 찾아요. 동의 후 이용 중 암호화해 보내요.</p>
        <p data-duration>이용 통계 최대 1년 · 리플레이 최대 30일</p>
        <details><summary>전송 항목과 철회 방법</summary>
          <p>선택한 앱, 회원 여부와 두 앱의 연결 여부, 실행 방식(문자 링크 구분 포함), 기기·세션 ID, 시각, 화면과 버튼, 훈련·운동의 진행과 결과를 보내요. 서버에 접속 IP와 브라우저 정보가 전달될 수 있어요.</p>
          <p>${guest ? '비회원의 선택은 같은 브라우저에서 최대 24시간 적용돼요. 로그인하면 비회원 공유가 끝나요.' : '공유 항목은 현재 계정에 적용돼요.'} 이미 보낸 기록의 보관 기간은 별개예요.</p>
          <p>설정에서 언제든 철회할 수 있어요. 거절하거나 철회해도 기능 이용에 제한이 없어요. 이전 문의는 privacy@amplitude.com으로 보내 주세요.</p>
          ${anchor('transfer','국외 이전 약관과 문의처')}
          ${links()}
        </details>
      </section>
      <div class="cc-confirm">
        <label class="cc-line"><input type="checkbox" data-consent="age"><span>만 14세 이상입니다.</span></label>
        <label class="cc-line"><input type="checkbox" data-consent="overseas"><span>위 정보의 미국 이전에 동의합니다.<small>공유를 새로 허용할 때만 필요해요.</small></span></label>
      </div>
      <p class="cc-error" role="alert" hidden></p>
      <div class="cc-actions">
        <div class="cc-pair">${button('decline', skip)}${button('accept', '선택 항목 동의')}</div>
        <p>${guest ? '이 브라우저에서 ' + expiry + ' · ' : ''}설정에서 철회 가능</p>
      </div>
    </div>`
    const get = id => el.querySelector('[data-consent="' + id + '"]')
    const tick = key => el.querySelector('[data-choice="' + key + '"]')
    const accept = get('accept')
    const confirmed = () => get('age').checked && get('overseas').checked
    let saving = false

    function paint() {
      if (!canLink()) draft.link = false
      if (paired) {
        tick('link').checked = draft.link
        tick('link').disabled = !canLink()
        el.querySelector('[data-hint]').textContent = canLink() ? linkTip : '두 앱을 모두 선택한 뒤 따로 허용할 수 있어요.'
      }
      for (const a of apps) {
        if (!shortcuts) tick(a + ':stats').checked = !!draft[a]
        for (const [code, flag] of options) {
          const box = tick(a + ':' + code)
          box.checked = !!(draft[a] & flag)
          box.disabled = !draft[a]
        }
      }
      const reduction = changed() && !extendsScope()
      el.querySelector('.cc-confirm').hidden = reduction
      accept.disabled = saving || !changed() || (!reduction && !confirmed())
      accept.textContent = saving ? '설정 확인 중…' : reduction ? '변경 저장' : fresh ? '동의하고 시작' : '선택 항목 동의'
    }

    function submit(value, confirmed) {
      if (view.save(value, confirmed)) return el.close()
      const warning = el.querySelector('.cc-error')
      warning.hidden = false
      warning.textContent = '계정이나 설정이 바뀌었거나 저장할 수 없어요. 닫은 뒤 다시 확인해 주세요.'
      warning.scrollIntoView({block:'center'})
    }

    el.onchange = event => {
      const { choice } = event.target.dataset
      if (choice === 'link') draft.link = canLink() && event.target.checked
      else if (choice && shortcuts && event.target.type === 'radio') {
        draft[here] |= 1
        draft[peer] = choice === 'both' ? 1 : 0
      } else if (choice) {
        const [app, code] = choice.split(':')
        const flag = options.find(([key]) => code === key)?.[1] || 1
        if (event.target.checked) draft[app] |= flag
        else if (flag === 1) draft[app] = 0
        else draft[app] &= ~flag
      }
      paint()
    }
    accept.onclick = async () => {
      if (saving || !changed()) return
      if (!extendsScope()) return submit({ ...draft }, false)
      if (!confirmed()) return
      const decision = { ...draft }
      saving = true
      paint()
      await ready
      if (!el.open) return
      saving = false
      paint()
      if (confirmed() && JSON.stringify(decision) === JSON.stringify(draft)) submit(decision, true)
    }
    get('decline').onclick = () => submit(currentOff(view), false)
    get('close').onclick = () => el.close()
    el.addEventListener('close', () => {
      el.remove()
      if (modal === el) modal = null
      usage.activate()
    }, {once:true})
    paint()
    document.body.append(el)
    el.showModal()
  }
  return { open, pending, decline, links }
})()
