// rrweb masks text, but URL changes, attributes, inline styles and other plugins
// can also contain private data. Only allow the layout and pointer streams.
export const privacyConfig = {
  defaultMaskLevel: 'conservative',
  maskSelector: ['*'],
  maskAttributes: ['title', 'value', 'alt', 'aria-label', 'placeholder', 'name', 'data-field', 'data-match'],
  blockSelector: [
    '.amp-private', '[data-private]', '[contenteditable]', 'input', 'textarea', 'select', 'form', 'iframe',
    'canvas', 'video', 'audio', 'svg', 'object', 'embed', 'script', 'style', '[role=status]',
    '#online-live', '.friend-room', '.friend-player', '.friend-table', '.friend-details', '.friend-team',
    '#membership', '#member-intro', '#social', '#friendly:not([data-replay-game])', '#creator', '#toast',
    '#accountPanel', '#settingsPanel', '#sheet', '#play', '#live', '#warn',
    '#view[data-r=stats]', '#view > .growth-title ~ *', '.home-records', '.workout-prefs',
    '.strip', '.cam', '.rec > .rh', '.caddie-note', '.cgrow', '.bm', '.check-growth',
    '.lvrow', '[data-interrupted]', '.xtra',
  ],
}

// Collect only the public same-origin CSS loaded by each app. Keep selectors
// useful in the replay without sending arbitrary class names or DOM IDs.
export function layouts() {
  const css = new Map(), selectors = new Set()
  const root = new URL('./', location.href).href
  for (const sheet of document.styleSheets) {
    if (!sheet.href?.startsWith(root) ||
        !/^(?:style|golf|vendor\/account\/account|assets\/[a-z-]+)\.css$/.test(sheet.href.slice(root.length))) continue
    try {
      const rules = [...sheet.cssRules].map(r => r.cssText).join('\n')
        .replace(/url\([^)]*\)/gi, 'none')
      for (const match of rules.matchAll(/[.#][a-zA-Z_][\w-]*/g)) selectors.add(match[0])
      css.set(sheet.href, rules)
    } catch { /* Inaccessible stylesheets are omitted. */ }
  }
  return { css, selectors }
}

function attributes(attrs, layout, tag) {
  const safe = {}
  if (tag === 'link' && layout.css.has(attrs.href)) return { _cssText: layout.css.get(attrs.href) }
  if (typeof attrs.class === 'string') {
    safe.class = attrs.class.split(/\s+/).filter(c => layout.selectors.has('.' + c)).join(' ')
  } else if (attrs.class === null) safe.class = null
  if (layout.selectors.has('#' + attrs.id)) safe.id = attrs.id
  for (const key of ['hidden', 'open', 'disabled', 'inert']) {
    if (Object.hasOwn(attrs, key)) safe[key] = attrs[key] === null ? null : ''
  }
  // Restrict visual control state to literal CSS values. Never forward labels,
  // numeric inputs, data-do, choice parameters or arbitrary ARIA attributes.
  for (const key of ['aria-pressed', 'aria-busy', 'aria-expanded']) {
    if (['true', 'false', null].includes(attrs[key])) safe[key] = attrs[key]
  }
  if (['date', 'step', 'page', null].includes(attrs['aria-current'])) safe['aria-current'] = attrs['aria-current']
  // rrweb needs the mode as well as [open] to restore the top layer.
  if (['modal', 'non-modal'].includes(attrs.rr_open_mode)) safe.rr_open_mode = attrs.rr_open_mode
  for (const key of ['rr_width', 'rr_height']) {
    if (/^\d+(?:\.\d+)?px$/.test(attrs[key])) safe[key] = attrs[key]
  }
  return safe
}

// Reconstruct generic action captions from public control IDs, never from the
// user's screen copy. A renamed button, score or nickname cannot change them.
const strategy = ['안전', '과감']
const captions = new Map(Object.entries({
  home: '홈', todayTasks: '오늘 할 일', records: '기록실', menuBack: '뒤로', close: '닫기',
  schedule: '일정', training: '개인 훈련', growth: '특기와 성장', toSlot: '일정 확인', step: '확인',
  putt: '퍼팅', practice: '연습', near: '니어핀', lesson: '원포인트 레슨', coach: '코칭',
  shotBook: '샷 기록', signature: '주특기', shop: '상점', markers: '볼 마커', invite: '하루 한 홀',
  friends: '친구 대결', friendSetup: '작전 대결', friendStart: '3홀 시작', friendShare: '공유',
  friendPaste: '링크 입력', memberBenefits: '회원 혜택', online: '온라인 대결', onlineShare: '초대',
  social: '내 친구', clubhouse: '클럽하우스', fieldNotes: '클럽 노트', fieldSnapshot: '기준 저장',
  fieldCopy: '초대 문구 복사', relayCopy: '링크 복사', relayShare: '릴레이 공유',
  friendDuel: ['내 골퍼', '같은 골퍼', '핸디캡'], friendCourse: ['바닷길', '솔바람', '달빛 언덕'],
  friendFocus: '집중', onlineFocus: '집중', friendPlanFocus: '집중', friendSubmit: '작전 제출',
  friendPlay: strategy, onlinePlay: strategy, friendPlan: strategy, relayPlay: strategy,
  relay: '릴레이 골프', relayNew: '릴레이 시작', relayNext: '다음 샷', relayResume: '이어 치기',
  fieldDaily: '오늘의 나라면?', fieldDuel: '공략 연습', fieldClub: '클럽',
  fieldShape: ['드로', '페이드', '스팅어'], fieldStrike: '샷 치기', fieldConfirm: '결과 확정',
  fieldCourse: '코스 변경', fieldRetry: '다시 치기', fieldReturn: '공략실로', fieldExit: '대결 목록',
  clubMission: '협동 미션', clubGroup: '모임 기록', clubRound: '라운드 복기',
  tourHub: '정규 18홀', tourSetup: '라운드 준비', tourStyle: '주특기', tourStart: '라운드 시작',
  tourResume: '이어 치기', tourBoard: '투어 결과', tourReview: '투어 복기', tourDNA: '골프 DNA',
  tourShare: '투어 공유', tourSend: '투어 카드 보내기', tourCopy: '투어 카드 복사', tourAccept: '수락', tourDecline: '거절',
  tourDetails: '보관 방법과 다음 시즌', tourScorecard: '스코어카드',
  tourRoute: '공략 경로', tourClub: '클럽', tourShape: '구질', tourAim: '조준', tourStrike: '샷 치기', tourRead: '라인 읽기',
  tourLine: '퍼트 방향', tourPace: '퍼트 세기', tourPutt: '퍼트', tourNext: '다음으로',
  tourReviewHole: '홀 선택', tourReviewStage: '단계 선택', tourReviewMotion: '궤적 재생',
  tourReviewTrain: '추천 훈련',
}))
function caption(attrs) {
  if (attrs['data-do'] === 'fieldAim') return attrs['data-n'] === '-2' ? '←' : attrs['data-n'] === '2' ? '→' : undefined
  const text = captions.get(attrs['data-do'])
  if (!Array.isArray(text)) return text
  return ['0', '1', '2'].includes(attrs['data-n']) ? text[attrs['data-n']] : undefined
}

const masked = text => typeof text === 'string' ? text.replace(/[^\s]/g, '*') : ''
function node(n, layout, labels, parentId) {
  // rrweb sends an initial tree and later flattens newly inserted subtrees.
  // Share one caption across a button and its first text span in this event
  // only. No references to earlier nodes, users or sessions are retained.
  let label = labels.get(parentId)
  if ((n.tagName === 'button' || n.tagName === 'summary') && n.attributes) {
    const text = caption(n.attributes)
    label = text ? { text } : undefined
  }
  if (label && ['button', 'summary', 'span', 'b', 'strong'].includes(n.tagName)) labels.set(n.id, label)
  if (n.attributes) n.attributes = attributes(n.attributes, layout, n.tagName)
  if ('textContent' in n) n.textContent = masked(n.textContent)
  if (label?.text && n.type === 3 && n.textContent?.includes('*')) {
    n.textContent = label.text
    label.text = ''
  }
  for (const child of n.childNodes || []) node(child, layout, labels, n.id)
}

// Format pinned to the rrweb event types in the lockfile. Unrecognised streams,
// including URL tracking, console/network plugins and input events, never leave.
export function cleanPacket(body, layout) {
  const { version, events } = JSON.parse(body)
  if (![1, 2].includes(version)) throw Error('replay protocol')
  const cleaned = []
  for (const raw of events) {
    const { type, timestamp, data } = JSON.parse(raw)
    if (type === 4) {
      data.href = 'about:blank'
    } else if (type === 2) {
      node(data.node, layout, new Map())
    } else if (type === 3 && data.source === 0) {
      const labels = new Map()
      for (const add of data.adds) node(add.node, layout, labels, add.parentId)
      for (const attr of data.attributes) attr.attributes = attributes(attr.attributes, layout)
      for (const text of data.texts) text.value = masked(text.value)
    } else if (type !== 0 && type !== 1 &&
               !(type === 3 && [1, 2, 3, 4, 6, 12].includes(data.source))) continue
    cleaned.push(JSON.stringify({ type, timestamp, data }))
  }
  return cleaned.length ? JSON.stringify({ version, events: cleaned }) : null
}

// Respect remote sampling, minimum duration, targeting and stricter blocks.
// Remote logging, unmasking, network bodies and separate heatmaps have no grant.
export function configResponse(response) {
  const config = response?.configs?.sessionReplay
  if (!config || typeof config !== 'object') return null
  const { sr_sampling_config, sr_targeting_config, sr_privacy_config } = config
  const blockSelector = sr_privacy_config?.blockSelector
  return { configs: { sessionReplay: {
    sr_sampling_config, sr_targeting_config,
    sr_privacy_config: { defaultMaskLevel: 'conservative', blockSelector: blockSelector || [] },
  } } }
}
