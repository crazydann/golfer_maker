// The pilot requires an explicit, complete decision in this service. The
// checkbox for related services never grants permission to another service.
'use strict'
window.ConsentCenter = (() => {
  const names = { golf: '골퍼 메이커', baro: '바로얼라인' }
  const anchor = (part, title) => `<a href="vendor/amplitude/privacy.html#${part}" target="_blank" rel="noopener noreferrer">${title}</a>`
  const links = () => `<span class="cc-links">${anchor('terms','이용약관')} · ${anchor('privacy','개인정보 처리방침')}</span>`
  const pending = usage => !!usage?.choice?.()?.pending
  const button = (id, label) => `<button type="button" data-consent="${id}">${label}</button>`
  const check = (key, label, hint = '', link = '') => `<div class="cc-row">
    <label><input type="checkbox" data-choice="${key}"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>${link}
  </div>`
  let modal, bound
  function bind(usage) { bound = usage }
  function totalsSetting(usage) {
    if (!usage?.available?.()) return ''
    return `<label class="cc-totals amp-private">
      <input type="checkbox" data-product-totals ${usage.counting() ? 'checked' : ''}>
      <span>기능별 이용 횟수 집계<small>화면 노출과 조작 횟수를 합산해요. 비회원은 이 브라우저에 방문 날짜를 저장해 첫 이용과 재방문 횟수도 세요. 비회원의 오늘 누적 횟수와 하루 합계는 미국의 분석 업체에도 보내요. 계정과 입력 내용은 제외해요.</small></span>
    </label>`
  }

  function decline(usage) {
    open(usage)
    const action = modal?.querySelector('[data-consent="decline"]')
    action?.click()
    return !!action
  }

  function open(usage = bound) {
    if (modal?.open) return
    const initial = usage?.choice?.()
    if (!initial) return
    const name = names[initial.here]
    const el = modal = document.createElement('dialog')
    el.id = 'consent-center'
    el.className = 'amp-private cc-' + initial.here
    el.setAttribute('aria-labelledby', 'cc-title')
    el.setAttribute('aria-describedby', 'cc-intro')
    el.oncancel = event => {
      if (el.hasAttribute('data-first-visit') || pending(usage)) event.preventDefault()
    }
    el.onkeydown = event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (el.hasAttribute('data-first-visit') || pending(usage)) event.preventDefault()
    }
    const get = id => el.querySelector('[data-consent="' + id + '"]')
    function focusTitle() {
      if (el.open) el.querySelector('#cc-title').focus()
    }

    // Only the service name goes into the draft. The mail app handles review and sending.
    function deletionRequest() {
      const subject = encodeURIComponent(name + ' 분석 기록 삭제 요청')
      const body = encodeURIComponent(name + '의 기존 이용 통계와 세션 리플레이 삭제를 요청합니다. 본인 확인 방법과 처리 결과를 알려 주세요.')
      return `<section class="cc-transfer">
        <strong>내 정보 관리</strong>
        <p>이미 보낸 기록은 자동으로 삭제되지 않아요.</p>
        <a class="cc-delete" href="mailto:dannyhos@naver.com?subject=${subject}&amp;body=${body}">기존 분석 기록 삭제 요청</a>
        <p>메일 앱에서 내용을 확인하고 직접 보내 주세요. 운영자가 본인과 대상 기록을 확인한 뒤 처리해요.</p>
        <p>메일 앱이 열리지 않으면 dannyhos@naver.com으로 요청해 주세요.</p>
        <p>${anchor('rights','정보 관리와 문의 방법')}</p>
      </section>`
    }

    // Stay inside the same modal throughout refusal and re-entry. A retry
    // reads a fresh snapshot, including any changes made in other tabs.
    function pause(withdrawn, saved) {
      el.dataset.firstVisit = ''
      el.setAttribute('closedby', 'none')
      const title = !saved ? '시범 참여를 중단했어요' : withdrawn ? '시범 참여를 철회했어요' : '시범 서비스에 참여하지 않았어요'
      el.innerHTML = `<div class="cc-wrap">
        <strong class="cc-service">${name}</strong>
        <h2 id="cc-title" tabindex="-1" autofocus>${title}</h2>
        <p id="cc-intro">${initial.guest ? '상세 분석에 참여하지 않아도 계속 이용할 수 있어요.' : '이 앱의 테스트를 시작하려면 참여 안내를 다시 확인하고 모든 항목에 동의해 주세요.'}</p>
        ${withdrawn && saved ? '<p>이 기기에서 이 앱의 새 분석 정보 전송을 중단했어요.</p>' : ''}
        ${saved ? '' : '<p class="cc-error" role="alert">결정을 저장하지 못했어요. 저장 공간과 계정을 확인하고 다시 시도해 주세요.</p>'}
        ${deletionRequest()}
        ${links()}
      </div>
      <div class="cc-actions">${button('back','참여 안내 다시 보기')}${initial.guest ? button('continue','비회원으로 계속하기') : ''}</div>`
      if (initial.guest) get('continue').onclick = () => el.close()
      get('back').onclick = () => {
        const latest = usage.choice()
        if (latest) render(latest)
        if (latest?.pending) usage.notice?.start(el)
      }
      focusTitle()
    }

    function render(view) {
      const { here, guest, pending: fresh } = view
      const peer = here === 'golf' ? 'baro' : 'golf'
      const ready = fresh && Promise.race([view.prepare?.(), new Promise(resolve => setTimeout(resolve, 3500))])
      el.toggleAttribute('data-first-visit', fresh)
      el.setAttribute('closedby', fresh ? 'none' : 'closerequest')
      const expiry = guest && view.expiresAt ? new Date(view.expiresAt).toLocaleString('ko-KR', {
        month:'numeric', day:'numeric', hour:'numeric', minute:'2-digit',
      }) + '까지' : '최대 30일'
      const receipt = !fresh && !guest && view.time ? `<p class="cc-state">${new Date(view.time).toLocaleDateString('ko-KR')} 참여 · ${view.cloud ? '계정 동기화됨' : '이 기기에 적용 · 계정 동기화 대기'}</p>` : ''
      el.innerHTML = `<div class="cc-wrap">
        <div class="cc-top">
          <strong class="cc-service">${name}</strong>
          ${fresh ? '' : '<button type="button" data-consent="close" aria-label="참여 설정 닫기">×</button>'}
        </div>
        <h2 id="cc-title" tabindex="-1" autofocus>${fresh ? '시범 서비스 테스트 참여' : '시범 서비스 참여 설정'}</h2>
        <p id="cc-intro">${fresh ? '사용자 행동을 추적해 서비스를 개선하는 비영리 시범 서비스입니다. 화면 이용과 가상 광고·팝업에 대한 실제 반응을 분석해요. 상세 분석에 참여하려면 아래 항목을 확인해 주세요.' : '아래 항목에 동의해 이 앱의 테스트에 참여 중이에요. 철회하면 새 정보 전송이 중단돼요.'}${guest ? '' : ' <b>인증된 로그인 이메일을 분석용 사용자 ID로 그대로 보내요.</b>'}</p>
        ${!fresh ? ''          : '<p class="cc-state" data-consent="deferred">이 안내에서 누른 곳의 종류와 선택한 항목, 참여 여부는 참여할 때만 함께 보내요. 참여하지 않으면 보내지 않아요.</p>'}
        ${guest && here === 'golf' && fresh ? '<p class="cc-state">참여하면 가입 전에도 전체 골퍼에 익명 방문 1건이 표시돼요. 목록에는 방문일만 보이고 회원은 등록 시각도 조회할 수 있어요. 임시 계정과 방문 기록은 Firebase에 최대 1년 보관해요.</p>' : ''}
        ${receipt}
        ${fresh ? '' : deletionRequest()}
        ${view.legacy || view.stoppedOnSync ? '<p class="cc-state">계속 참여하려면 새 안내를 확인하고 다시 동의해 주세요.</p>' : ''}
        ${view.delivered == null ? '' : `<p class="cc-state" data-consent="delivery">최근 이벤트 전송 · ${view.delivered ? '서버 응답 성공' : '응답 확인 실패'}</p>`}
        ${usage.experimentNeedsReload?.() ? '<p class="cc-state" data-consent="reload">웹 실험을 다시 적용하려면 새로고침해 주세요.</p>' : ''}
        <fieldset>
          <legend>시범 참여 필수</legend>
          ${fresh ? `<label class="cc-all"><input type="checkbox" data-choice="all">
            <span>이 앱의 약관과 분석 항목 전체 동의<small>나이와 미국 이전은 따로 확인해 주세요.</small></span></label>` : ''}
          <div class="cc-row">
            <label><input type="checkbox" data-consent="terms">이용약관 동의</label>
            ${anchor('terms','약관 보기')}
          </div>
          ${check('stats','이용 통계 및 행동 분석','버튼·화면 이동·스크롤, 공개 버튼의 글자, 화면 속도·오류를 분석해요. 기기·브라우저·언어 정보도 보내요. 분석 이벤트에 접속 IP는 넣지 않아요. 직접 입력한 글은 보내지 않아요.', anchor('privacy','처리방침'))}
          ${check('replay','세션 리플레이',(view.notice === 'anonymous' ? '이 안내 화면부터 ' : '참여한 뒤부터 ') + (here === 'golf'
            ? '게임 화면, 내 선수와 기록, 터치 흐름을 재현해요. 직접 입력한 글, 계정 정보와 다른 사람의 이름·기록은 가려요.'
            : '오늘 루틴·운동 일정·바로 투어 화면과 터치 흐름을 재현해요. 직접 입력한 글, 계정 정보, 성별, 체크 결과와 운동 기록, 카메라와 운동 진행 화면은 가려요.'))}
          ${check('engage','실험·가이드·설문','화면 실험, 안내에 대한 반응과 설문 응답을 분석해요.')}
          ${check('marketing','가상 광고·팝업 반응 테스트','열기·닫기와 버튼 선택을 분석해요. 실제 구매나 마케팅 수신 신청은 없어요.', anchor('marketing','상세 보기'))}
          ${check('link','서비스 간 이용 분석', guest
            ? '관련 서비스에 별도로 참여한 경우에만 이 브라우저의 임시 ID로 이용 흐름을 연결해요. 이 동의는 다른 서비스에 적용되지 않아요.'
            : '두 서비스에 각각 동의하면 같은 이메일로 이미 보관 중인 두 앱의 활동 기록까지 연결해 볼 수 있어요.')}
          <section class="cc-transfer">
            <strong>분석 정보의 미국 이전</strong>
            <p>받는 곳　Amplitude, Inc. (미국)<br>문의　privacy@amplitude.com</p>
            <p>${guest ? '동의하면 이 브라우저에 저장한 임시 기기 ID로 이용 기록, 기기·브라우저 정보를 암호화해 보내요.'
              : '동의 후 인증된 로그인 이메일(사용자 ID)과 활동 기록, 기기·브라우저 정보를 암호화해 보내요. 열람 권한이 있는 담당자는 사용자 프로필에서 이메일로 이용 내역과 리플레이를 볼 수 있어요.'}</p>
            ${guest ? '' : '<p>광고 이메일은 보내지 않아요.</p>'}
            ${fresh ? '<p>철회하면 새 전송은 멈춰요. 이미 보낸 기록은 자동으로 삭제되지 않아요.</p>' : ''}
            <p data-duration>이용 통계 최대 1년 · 리플레이 최대 30일</p>
            <details><summary>전송 항목과 철회 방법</summary>
              <p>앱, 회원 여부와 서비스 연결 여부, 실행 방식(문자 링크 구분 포함), 기기·세션 ID, 시각, 이 안내에서 누른 곳의 종류와 선택한 항목, 화면과 버튼(공개 버튼의 글자 포함), 훈련·운동의 진행과 결과를 보내요. 누른 요소의 구조와 위치, 스크롤 범위, 화면 속도와 응답 오류도 자동으로 보내요.</p>
              <p>기기 종류·운영체제·브라우저·언어를 보내요. 통신 과정에서 수신 서버가 접속 IP를 확인할 수 있어요. 보내지 못한 기록은 이 기기에 최대 7일 두었다가 참여가 유효할 때 다시 보내요.</p>
              <p>${guest ? '비회원의 동의는 같은 브라우저에서 최대 30일 적용돼요. 로그인하면 비회원 공유가 끝나요.' : '참여 동의는 현재 계정에 적용돼요.'} 이미 보낸 기록의 보관 기간은 별개예요.</p>
              <p>설정에서 언제든 이 앱의 참여를 철회할 수 있어요.</p>
              ${anchor('transfer','국외 이전 약관과 문의처')}
            </details>
          </section>
          <label><input type="checkbox" data-consent="age">만 14세 이상입니다.</label>
          <label><input type="checkbox" data-consent="overseas">${guest ? '위 정보' : '로그인 이메일을 포함한 위 정보'}의 미국 이전에 동의합니다.</label>
        </fieldset>
        ${links()}
      </div>
      <div class="cc-actions">
        <p class="cc-error" role="alert" hidden></p>
        <div class="cc-pair">${button('decline',fresh ? '참여하지 않기' : '참여 철회')}${fresh ? button('accept','동의하고 참여하기') : ''}</div>
        ${fresh && guest ? button('continue','설정 변경 없이 돌아가기') : ''}
        <p data-note>${guest ? '이 브라우저에서 ' + expiry + ' · ' : ''}설정에서 철회 가능</p>
      </div>`

      if (get('continue')) get('continue').onclick = () => el.close()
      const warning = el.querySelector('.cc-error')
      const error = () => {
        warning.hidden = false
        warning.textContent = '저장하지 못했어요. 계정과 저장 공간을 확인한 뒤 다시 시도해 주세요.'
      }
      get('decline').onclick = () => {
        // Record the decision before storing it. The sender sends it now,
        // keeps it until participation starts or drops it with a refusal.
        if (fresh) usage.notice?.decide('declined')
        const saved = view.save({ golf:view.golf, baro:view.baro, [here]:0, link:false }, false)
        if (!saved && !pending(usage)) return error()
        pause(!fresh, saved)
      }
      if (!fresh) {
        for (const box of el.querySelectorAll('input')) box.checked = box.disabled = true
        get('close').onclick = () => el.close()
        focusTitle()
        return
      }

      const all = el.querySelector('[data-choice=all]')
      const purposes = [get('terms'), ...el.querySelectorAll('[data-choice]:not([data-choice=all])')]
      const accept = get('accept')
      const complete = () => purposes.every(box => box.checked) && get('age').checked && get('overseas').checked
      let saving = false
      function paint() {
        all.checked = purposes.every(box => box.checked)
        accept.disabled = saving || !complete()
        accept.textContent = saving ? '설정 확인 중…' : '동의하고 참여하기'
      }
      el.onchange = event => {
        if (event.target === all) for (const box of purposes) box.checked = all.checked
        paint()
        const box = event.target
        if (box?.type === 'checkbox') usage.notice?.choice(box.dataset.choice || box.dataset.consent, box.checked)
      }
      // A tap on the inactive accept button shows which step is missing.
      // Only the number of unchecked items is counted, never which ones.
      el.querySelector('.cc-pair').addEventListener('pointerdown', event => {
        const r = accept.getBoundingClientRect()
        if (saving || !accept.disabled || !event.isTrusted || event.clientX < r.left || event.clientX > r.right ||
            event.clientY < r.top || event.clientY > r.bottom) return
        usage.notice?.blocked([...purposes, get('age'), get('overseas')].filter(box => !box.checked).length)
      }, true)
      accept.onclick = async () => {
        if (saving || !complete()) return
        saving = true
        paint()
        await ready
        if (!el.open || !el.contains(accept)) return
        saving = false
        paint()
        if (!complete()) return
        usage.notice?.decide('accepted')
        if (view.save({ golf:view.golf, baro:view.baro, [here]:15, link:!!view[peer] }, true)) {
          el.close()
          if (guest && here === 'golf') usage.startGuestEntry?.()
        } else error()
      }
      paint()
      focusTitle()
    }

    el.addEventListener('close', () => {
      usage.notice?.stop()
      el.remove()
      if (modal === el) modal = null
      usage.activate()
    }, {once:true})
    render(initial)
    document.body.append(el)
    el.showModal()
    // Review steps stay in memory until the user accepts.
    if (initial.pending) usage.notice?.start(el)
  }
  return { open, pending, decline, links, bind, totalsSetting }
})()
