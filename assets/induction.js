'use strict'

// The interview stays in the creator until the player accepts a plan.
// Experience and handicap are never bonus points or public player data.
const Induction = (() => {
  const questions = [
    ['평소 스코어는 어느 정도인가요?', ['이제 막 시작', '100타 이상', '90타대', '80타대', '싱글', '잘 모르겠어요']],
    ['가장 자신 있는 건 무엇인가요?', ['드라이버', '아이언', '어프로치', '퍼팅', '평정심', '찾아가는 중']],
    ['한 타를 잃기 쉬운 순간은요?', ['슬라이스', '짧은 비거리', '뒤땅과 탑볼', '결정적 실수', '3퍼트', '특별히 없어요']],
    ['이번에 이루고 싶은 목표는요?', ['100타 깨기', '90타 깨기', '싱글 달성', '장타왕', '프로 투어', '친구에게 승리']],
  ]
  const goals = questions[3][1]
  const tips = [
    '첫 홀 슬라이스에선 조준점을 왼쪽으로 옮겨 보세요.',
    '첫날보다 백스윙이 커졌는지 비교해 보세요.',
    '140 m 세컨드 샷에서 거리를 일정하게 맞춰 보세요.',
    '체력을 길러 후반에도 피니시를 유지해 보세요.',
    '막홀 파 퍼트에서 내리막에 맞는 세기를 익혀 보세요.',
  ]
  const fallback = [
    '첫날의 백스윙과 나란히 비교해 보세요.',
    '오늘의 니어핀에서 핀 3 m 안쪽을 노려 보세요.',
    '홀을 지나친 거리를 보고 다음 퍼트의 세기를 조절하세요.',
    '체력 훈련과 휴식을 번갈아 하면서 피로를 풀어 보세요.',
  ]
  const focusLabels = ['파워', '정확도', '퍼팅', '지구력']
  let confirmed, answers, step

  function result([level, strength, concern, goal]) {
    // A specific miss takes priority. Otherwise use the goal, then the
    // player's preferred club, then a starting exercise for their experience.
    const focus = [1, 0, 1, 3, 2][concern] ??
      [1, 1, 2, 0, 3][goal] ?? [0, 1, 1, 2, 3][strength] ?? [1, 1, 2, 2, 3, 1][level]
    const path = ['return', 'swing', 'return', 'swing', 'return'][concern] ??
      ['record', 'record', 'record', 'swing', 'trip', 'team'][goal]
    return { focus, path, goal, concern }
  }

  function reset() { confirmed = answers = null }
  function prefill(nickname) {
    if (creating !== 'new' || customName || !nickname || !$('golfer-name')) return
    draft.name = g.normalizePlayer({ name: nickname }).name
    $('golfer-name').value = draft.name
    customName = true
    drawPlayer()
  }
  function buttons() {
    return `<div class="first-week">
      <button data-do="dreams"><span id="dream-label">나의 골프</span>${icon('chevron', 15)}</button>
      <button data-do="induction"><span id="first-week-label">첫 주 코칭</span>${icon('chevron', 15)}</button>
    </div>`
  }
  function assign(value) {
    confirmed = value
    usage.record('coaching_plan_chosen')
    const choice = value && result(value)
    $('first-week-label').textContent = choice ? focusLabels[choice.focus] + ' 집중' : '첫 주 코칭'
    if (!draftGoal) $('dream-label').textContent = Journey.path(choice?.path)?.short || '나의 골프'
    popup.close()
  }
  function apply(s) {
    if (!confirmed) return
    const choice = result(confirmed)
    s.plan = g.recommend(s, choice.focus)
    if (!draftGoal) Journey.choose(s, choice.path)
    // Keep only the coaching recommendation. No need to store the user's score.
    s.journey.induction = choice
    reset()
  }
  function report(s) {
    const rec = s.journey?.induction
    if (!rec || ![rec.goal, rec.concern, rec.focus].every(Number.isInteger) ||
        !goals[rec.goal] || !fallback[rec.focus] || !questions[2][1][rec.concern]) return ''
    return `<details class="first-week-note">
      <summary>${icon('book', 20)} 첫 주 코칭 · ${goals[rec.goal]} ${icon('down', 16)}</summary>
      <p>${focusLabels[rec.focus]} 집중 · ${tips[rec.concern] || fallback[rec.focus]}</p>
    </details>`
  }
  function open() {
    if (!creating) return
    answers = confirmed ? confirmed.slice() : []
    page(0)
  }
  function page(index) {
    step = index
    if (index === questions.length) return plan()
    const [title, labels] = questions[index]
    show('첫 주 코칭', `<section class="induction">
      <div class="induction-image">
        <small>질문 ${index + 1} / ${questions.length}</small>
        <h3 id="induction-heading" tabindex="-1">${title}</h3>
      </div>
      <div class="induction-options" role="group" aria-labelledby="induction-heading">
        ${labels.map((label, i) => `<button data-do="inductionPick" data-n="${i}" aria-pressed="${answers[index] === i}">${label}</button>`).join('')}
      </div>
      <small>답에 맞춰 첫 주 일정을 추천해요. 모든 선수의 시작 능력치 합은 175로 같아요.</small>
      <div class="induction-tools">
        ${index ? '<button data-do="inductionBack">' + icon('left', 17) + ' 이전 질문</button>' : ''}
        ${confirmed ? '<button data-do="inductionClear">기본 일정으로</button>' : '<button data-do="close">건너뛰기</button>'}
      </div>
    </section>`)
    $('induction-heading').focus({ preventScroll: true })
  }
  function plan() {
    const [level, strength] = answers
    const { focus, path, concern, goal } = result(answers)
    const schedule = g.recommend(g.create(draft), focus)
    const asset = ['티샷', '아이언', '어프로치', '퍼팅', '평정심'][strength]
    const advice = level < 2 ? '첫 목표는 공을 살려 두는 거예요.' :
      level < 4 ? '한 홀에 두 번 실수하는 일부터 줄여 봐요.' :
      level === 4 ? '버디를 노릴 홀을 미리 정해 두세요.' : ''
    const direction = Journey.path(draftGoal || path)?.short || '맞춤 추천'
    show('첫 주 추천', `<section class="induction">
      <div class="induction-image">
        <small>${asset ? '강점 · ' + asset + '　' : ''}목표 · ${goals[goal]}</small>
        <h3 id="induction-heading" tabindex="-1">${focusLabels[focus]} 집중 훈련</h3>
      </div>
      <p>${advice} ${tips[concern] || fallback[focus]}</p>
      <div class="induction-week">${schedule.map((id, i) => `<div class="${id === focus ? 'lead' : ''}">
        <small>${i + 1}일</small>${icon(g.activities[id].icon || 'moon', 22)}
        <b>${focusLabels[id] || '휴식'}</b></div>`).join('')}</div>
      <small>홈에서 먼저 볼 관심사 · ${direction}</small>
      <button class="primary" data-do="inductionConfirm">이 일정으로 준비</button>
      <div class="induction-tools">
        <button data-do="inductionBack">${icon('left', 17)} 이전 질문</button>
        <button data-do="close">취소</button>
      </div>
    </section>`)
    $('induction-heading').focus({ preventScroll: true })
  }
  return {
    reset, prefill, buttons, apply, report,
    actions: {
      induction: open,
      inductionPick: (i) => {
        answers[step] = i
        usage.record('coaching_step_completed')
        page(step + 1)
      },
      inductionBack: () => page(step - 1),
      inductionClear: () => assign(null),
      inductionConfirm: () => assign(answers.slice()),
    },
  }
})()
