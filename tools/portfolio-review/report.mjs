import { diagnostics, integrityAlerts, waveTasks } from './wave.mjs'
import { apps } from './aggregate.mjs'
import { brief, cells } from './brief.mjs'

const modes = [['core','핵심 행동'], ['open','앱 실행']]
const groups = [['testers','초대 테스터'], ['rehearsals','리허설']]
const dates = w => w.monday.slice(5).replace('-', '/') + ' – ' + w.sunday.slice(5).replace('-', '/')
const total = values => values.reduce((sum, n) => sum + n, 0)

function soloTable(rows, mode) {
  const both = rows.filter(w => w[mode].soloDays.every(Boolean)).length
  return `<details><summary>1인 관찰 · 선택한 ${rows.length}주 중 ${both}주에 두 앱 모두 관측</summary>
    <p>한 명에게서 관측된 날 수입니다. ‘–’는 해당 행동을 확인하지 못한 경우입니다. 분석 대상이 된 첫 주는 별도로 확인하세요.</p>
    <table><thead><tr><th>기간</th><th>바로얼라인</th><th>골퍼 메이커</th></tr></thead>
    <tbody>${rows.map(w => `<tr><th scope="row">${dates(w)}</th>${w[mode].soloDays.map(n => `<td>${n ? n+'일' : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table>
  </details>`
}

function notes(rows, mode, group, demo) {
  const { include, ai, wave } = brief(rows, mode, group, demo)
  return `<article>
    <h3>주간 회고 문안</h3>
    <p>${include ? '선택한 기준의 최근 두 주를 인원 구간으로만 표시합니다.' : '집계값을 제외한 검토용 문안입니다.'}
    승인된 도구에서 사용할 문안만 직접 선택해 복사하세요. 보고서 전체와 개인 관찰 표는 공유하지 마세요. 자동 전송이나 과제 등록은 없습니다.</p>
    <details><summary>AI 분석 질문과 배경</summary><textarea readonly spellcheck="false" aria-label="AI 분석 질문과 배경" rows="10">${ai}</textarea></details>
    <details><summary>Wave 개선 과제 초안</summary><textarea readonly spellcheck="false" aria-label="Wave 개선 과제 초안" rows="14">${wave}</textarea></details>
  </article>`
}

function dashboard(rows, mode, group, solo, demo) {
  const [latest, previous] = rows, current = latest[mode]
  const diff = previous ? current.both - previous[mode].both : 0
  const comparison = !previous ? '' : !current.union || !previous[mode].union
    ? '전주 비교 보류' : !diff ? '전주와 같음' : '전주보다 ' + Math.abs(diff) + '명 ' + (diff > 0 ? '증가' : '감소')
  const counts = cells(current)
  const errors = total(latest.failures)
  return `<section class="${mode} ${group}">
    <article>
      <b class="kicker">${dates(latest)} · 두 앱 모두 관측</b>
      <h2>${current.union ? `<small>${current.union}명 중</small> ${current.both}명` : '관측 자료 없음'} <small>${comparison}</small></h2>
      <p>${mode === 'open' ? '두 앱에서 각각 실행 신호가 도착한 회원' : '바로얼라인에서 전체 운동 기록을 저장하고 골퍼 메이커에서 당일 첫 연습을 인정받은 회원'}</p>
      <div class="bar" aria-hidden="true">${counts.map((v,i) => `<i class="v${i}" style="flex:${v}"></i>`).join('')}</div>
      <div class="key">${['바로얼라인만','두 앱 모두','골퍼 메이커만'].map((label,i) => `<span><i class="v${i}"></i>${label} <b>${counts[i]}명</b></span>`).join('')}</div>
    </article>
    <article>
      <h3>주별 관측 회원 수</h3>
      <p>각 앱 열에는 두 앱을 모두 쓴 회원이 포함됩니다. 전체는 중복을 한 번만 셉니다.</p>
      <table><thead><tr><th>기간</th><th>바로</th><th>골퍼</th><th>둘 다</th><th>전체</th></tr></thead>
      <tbody>${rows.map(w => {
        const m = w[mode]
        return `<tr><th scope="row">${dates(w)}</th><td>${m.members[0]}</td><td>${m.members[1]}</td><td><b>${m.both}</b></td><td>${m.union}</td></tr>`
      }).join('')}</tbody></table>
      ${solo ? soloTable(rows, mode) : ''}
    </article>
    <article>
      <h3>관측된 날과 실패 신호</h3>
      <p>날짜는 해당 행동이 한 번이라도 보인 날입니다. 실패 신호는 행동 기준에 관계없이 앱별로 수신된 실패 이벤트 건수입니다.</p>
      <table><thead><tr><th>기간</th><th>바로</th><th>골퍼</th><th>바로 실패</th><th>골퍼 실패</th></tr></thead>
      <tbody>${rows.map(w => `<tr><th scope="row">${dates(w)}</th><td>${w[mode].days[0]}일</td><td>${w[mode].days[1]}일</td><td>${w.failures[0]}건</td><td>${w.failures[1]}건</td></tr>`).join('')}</tbody></table>
      <div class="next"><b>이번 회고에서 확인할 일</b>
      <p>${errors ? `마지막 주에 실패 신호가 ${errors}건 있습니다. 프로젝트별 실패 종류를 확인한 뒤 합성 계정으로 재현하세요.`
        : current.members.includes(0) ? '한쪽 이상에서 관측 신호가 없습니다. 내보낸 기간과 프로젝트, 회원 참여 범위, 수신 상태를 먼저 확인하세요.'
        : '마지막 주에 수신된 실패 신호가 없습니다. 릴리스 시점과 두 프로젝트의 수신 범위가 같은지 확인하세요.'}</p></div>
    </article>
    ${notes(rows, mode, group, demo)}
  </section>`
}

function signalTables({testers,linkedGuests,replay}) {
  const rows = replay.flatMap((app,i) => [
    [apps[i].name+' · 비회원',app.guest], [apps[i].name+' · 회원',app.member]
  ])
  function rate(c) {
    if (!c.sessions) return '–'
    const rounded = (100*c.started/c.sessions).toFixed(1)
    return c.started < c.sessions && rounded === '100.0' ? '&gt;99.9%' : rounded+'%'
  }
  return `<article>
    <h3>리플레이 시작과 행동 연결</h3>
    <p>전체 기간의 회원과 비회원을 앱별로 나눴습니다. 리허설도 포함합니다. 분모는 session_started가 있는 세션입니다. 시작은 현재 세션의 ID와 일치한 replay_started입니다. 행동 연결은 녹화 시작 후 화면 노출이나 조작에서 같은 리플레이 ID를 확인한 세션입니다.</p>
    <table><thead><tr><th>앱 · 유형</th><th>분모</th><th>시작</th><th>시작률</th><th>전송 확인</th><th>행동 연결</th></tr></thead><tbody>
    ${rows.map(([label,c]) => `<tr><th scope="row">${label}</th><td>${c.sessions}</td><td>${c.started}</td><td>${rate(c)}</td><td>${c.snapshots}</td><td>${c.linked}</td></tr>`).join('')}
    </tbody></table>
    <p>분모에는 주소 제한도 포함됩니다. 전송 확인은 전체 화면 전송의 성공 응답을 같은 세션에서 확인한 경우입니다. 녹화 시작 신호가 빠진 전송도 따로 세므로 시작 건수를 넘을 수 있습니다. 구버전과 확인 신호 누락은 실패로 단정할 수 없습니다. 실제 재생은 Amplitude에서 따로 확인하세요.</p>
    <details><summary>초기 이탈과 실행 제한 확인</summary>
    <table><thead><tr><th>앱 · 유형</th><th>3초 내 이탈</th><th>시작 중 이탈</th><th>제한</th><th>시작 불가</th><th>회복</th></tr></thead><tbody>
    ${rows.map(([label,c]) => `<tr><th scope="row">${label}</th><td>${c.earlyExit}</td><td>${c.exitStarting}</td><td>${c.restricted}</td><td>${c.failed}</td><td>${c.recovered}</td></tr>`).join('')}
    </tbody></table>
    <p>3초 내 이탈은 시작 신호 없이 세션 시작 후 3초 안에 페이지를 종료한 경우입니다. 시작 중 이탈은 시간과 무관하게 종료 당시 녹화 준비 중이었던 경우입니다. 시작 불가 후 시작 신호가 오면 회복에도 셉니다. 열끼리 중복될 수 있습니다.</p>
    ${replay.map((app,i) => `<p>${apps[i].name}에서 session_started 없이 관측된 세션 ${app.guest.missingStart+app.member.missingStart}건, 세션 키나 유형을 확인할 수 없는 시작 행 ${app.invalid}건은 분모에서 제외했습니다.</p>`).join('')}
    </details>
    <p>연결 ID가 다르거나 녹화 신호에 ID가 없는 경우, 순서가 확인되지 않은 경우, 주간 비교에 필요한 30분이 부족한 경우를 구분합니다. 아래 수치는 세션 수이며 항목 간 중복이 있습니다.</p>
    <table><thead><tr><th>앱 · 유형</th><th>연결 오류</th><th>순서 미확인</th><th>주 경계</th></tr></thead><tbody>
    ${rows.map(([label,c]) => `<tr><th scope="row">${label}</th><td>${c.invalidReplay}</td><td>${c.uncertainOrder}</td><td>${c.censored}</td></tr>`).join('')}
    </tbody></table>
  </article>
  <article>
    <h3>비회원 · 두 앱에 참여한 임시 기기</h3>
    <p>각 앱에서 guest_linked로 세션을 시작한 뒤 화면 노출이나 조작이 확인된 임시 기기만 행동이 발생한 주에 한 번씩 셉니다. 시작 신호만 있는 기기는 제외합니다. 같은 브라우저에서도 만료 후 ID가 바뀔 수 있습니다. 인원이나 회원 전환율을 추정하지 않습니다.</p>
    <table><thead><tr><th>기간</th><th>바로</th><th>골퍼</th><th>둘 다</th><th>전체</th></tr></thead><tbody>
    ${linkedGuests.map((c,i) => `<tr><th scope="row">${dates(testers[i])}</th><td>${c.devices[0]}</td><td>${c.devices[1]}</td><td><b>${c.both}</b></td><td>${c.union}</td></tr>`).join('')}
    </tbody></table>
    <details><summary>양쪽에서 관측된 경우의 첫 전면 활동 순서</summary>
    <p>해당 주에 연결된 상태로 먼저 관측된 앱입니다. 실제 첫 방문이나 앱 간 이동을 뜻하지 않습니다.</p>
    <table><thead><tr><th>기간</th><th>바로 먼저</th><th>골퍼 먼저</th><th>동시</th></tr></thead><tbody>
    ${linkedGuests.map((c,i) => `<tr><th scope="row">${dates(testers[i])}</th><td>${c.first[0]}</td><td>${c.first[1]}</td><td>${c.tied}</td></tr>`).join('')}
    </tbody></table></details>
  </article>`
}

function feedback(report, demo) {
  const tasks = waveTasks(report,demo)
  const rows = diagnostics(report.checks)
  const warnings = rows.flatMap(r => r.metrics.filter(m => m.severe).map(m =>
    `<li>${r.label} · ${dates(report.testers[r.week])} · ${m.title} ${m.gap}/${m.total}</li>`))
  for (const w of integrityAlerts(report.replay)) warnings.push(
    `<li>${apps[w.index].name} ${w.role==='guest' ? '비회원' : '회원'} · 전체 기간 · ${w.title} ${w.gap}/${w.total}</li>`)
  const summary = ([[a,b],[c,d]]) => `마지막 주 ${a}/${b} · 전주 ${c}/${d}`
  return `<article>
    <h3>주별 수집 상태 · 로컬 전용</h3>
    ${warnings.length ? `<strong>즉시 점검이 필요합니다</strong>
    <p>분모가 50세션 이상이고 주별 신호 공백 또는 전체 기간의 자료 오류 비율이 80% 이상입니다. 내보내기 범위, 수신 지연과 설정을 확인하세요. 복사할 문안이 없어도 확인이 필요합니다.</p>
    <ul>${warnings.join('')}</ul>` : ''}
    <p>각 칸은 공백 세션 수와 해당 분모입니다. 빠른 종료와 시작 공백은 점검 대상 전체, 전송 공백은 녹화가 시작된 세션, 행동 연결 공백은 녹화 후 노출·조작이 관측된 세션을 기준으로 합니다. 분모가 없는 경우 – 로 표시합니다.</p>
    <table><thead><tr><th>앱 · 유형</th><th>빠른 종료</th><th>시작</th><th>전송</th><th>행동 연결</th></tr></thead><tbody>
    ${rows.map(r => `<tr><th scope="row">${r.label}<br>${dates(report.testers[r.week])}</th>${r.metrics.map(m =>
      `<td>${m.total ? m.gap+'/'+m.total : '–'}</td>`).join('')}</tr>`).join('')}
    </tbody></table>
    <p>세션 시작 후 첫 30분을 비교합니다. 매주 마지막 30분 안에 시작한 세션은 제외합니다. 지원 버전에서 주소 제한, 알려진 회원 리허설, 연결 ID 오류와 순서 미확인도 제외합니다. 비회원의 앱별 임시 키는 세션마다 바뀌므로 키 수로 표본 인원을 추정할 수 없습니다.</p>
    <h3>Wave 검토 후보</h3>
    <p>최근 두 주의 분석 품질을 점검합니다. 위 회원 선택과 독립적으로 집계하며, 아래 문안만 승인된 도구에서 검토하세요. 외부로 자동 전송하지 않습니다.</p>
    ${tasks.length ? tasks.map(t => `<details><summary>${t.title}</summary>
    <p>${t.measure}입니다. ${summary(t.values)}</p>
    <textarea readonly spellcheck="false" aria-label="${t.title} 검토 문안" rows="12">${t.prompt}</textarea></details>`).join('') :
    '<p>검토 후보를 만들지 않았습니다. 시연 자료, 적은 표본, 버전 미확인 또는 점검 기준 미충족일 수 있습니다. 위 집계표에서 관측 범위를 먼저 확인하세요.</p>'}
    <details><summary>검토 기준</summary>
    <p>골퍼 메이커 63.0과 바로얼라인 8.25부터 주소 제한과 알려진 회원 리허설을 뺀 세션을 사용합니다. 두 주 모두 주별 분모가 50세션 이상이고 공백이 있는 쪽과 없는 쪽에서 각 10개 이상의 집계 키가 확인될 때 공백률 10% 이상인 항목을 앱과 유형별로 하나씩 제시합니다.</p>
    <p>비회원 교차 집계는 매주 임시 기기 50개 이상, 한쪽씩과 양쪽 모두 각 10개 이상이고 양쪽 비율이 10%p 이상 감소했을 때 확인합니다. 운영 점검용 기준이며, 통계적 유의성을 뜻하지 않습니다.</p>
    </details></article>`
}

export function render(report, demo) {
  const rows = report.testers
  const buttons = (name, choices) => choices.map(([id,label], i) =>
    `<input type="radio" id="${id}" name="${name}" ${i ? '' : 'checked'}><label for="${id}">${label}</label>`).join('')
  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Portfolio · 주간 회고</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f1f4fa;color:#132341;font:16px/1.55 system-ui,'Apple SD Gothic Neo',sans-serif;word-break:keep-all;overflow-wrap:anywhere;letter-spacing:-.025em;font-variant-numeric:tabular-nums}
main{max-width:710px;margin:auto;padding:clamp(12px,4vw,32px)}header,.key{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
header{font-size:14px;color:#254699;font-weight:bold;border-top:4px solid;padding-top:10px}h1{margin:24px 0 0;letter-spacing:-.05em;font-size:clamp(25px,5vw,36px)}
h2{margin:4px 0 0;font-size:37px;line-height:1.3}small{font-size:15px;color:#54627c;font-weight:600}h3{font-size:20px;margin:0}
p,footer{font-size:14px;line-height:1.6;color:#53617a;margin:7px 0}footer{padding:12px 2px}
input{position:absolute;width:1px;height:1px;clip-path:inset(50%)}label{display:inline-block;text-align:center;min-height:44px;width:49%;margin-top:7px;padding:11px 3px;background:white;border-radius:12px;font-size:14px;color:#4b5c76;font-weight:700;cursor:pointer}
input:checked+label{color:white;background:#22428c}input:focus-visible+label{outline:3px solid #4b75e7;outline-offset:2px}input[name=cohort]:checked+label{background:#146659}
#testers:checked~.rehearsals,#rehearsals:checked~.testers,#core:checked~.open,#open:checked~.core{display:none}
article{background:#fff;border:1px solid #dbe3f4;border-radius:20px;padding:clamp(12px,4vw,24px);margin-top:15px;break-inside:avoid}
.kicker{color:#224db2;font-size:14px}.bar{display:flex;overflow:hidden;background:#edf2f8;border-radius:12px;height:14px;margin:20px 0 14px}
.key{font-size:13px}.key i{display:inline-block;width:10px;height:10px;margin-right:5px;border-radius:3px}.v0{background:#8a9cbf}.v1{background:#2945ba}.v2{background:#22a08d}
table{border-collapse:collapse;width:100%;font-size:14px;margin:10px 0 0;text-align:right}td,th{padding:10px 2px;border-bottom:1px solid #ecf0f8}th:first-child{text-align:left}th{color:#465977;font-weight:600}td b{color:#193fa0}
.next{background:#eff4ff;padding:16px;border-radius:16px;margin-top:17px}.next p{margin-bottom:0}
textarea{display:block;resize:vertical;width:100%;border:1px solid #c5d3ee;background:#f4f7fd;color:#193363;border-radius:12px;font:inherit;font-size:16px;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere}
textarea:focus{outline:3px solid #4467b1;outline-offset:2px}
summary{cursor:pointer;font-size:14px;font-weight:700;padding:14px 0 7px;color:#2449aa;min-height:44px}
@media(max-width:395px){table{font-size:12px}th,td{padding:8px 1px}h2 small{display:block}.key{flex-direction:column;align-items:start}}
@media print{body{background:white}input:not(:checked)+label{display:none}input:checked+label{background:white!important;color:#132341}}
</style></head><body><main>
<header><span>PORTFOLIO　 /　 주간 회고</span><span>${demo ? '가상 자료 · 시연용' : '운영자 전용 · 외부 공유 금지'}</span></header>
<h1>같은 주에 두 앱에서 활동한 회원</h1>
<p>${rows.at(-1).monday} ~ ${rows[0].sunday} · 한국 시간 · 월요일 시작</p>
${buttons('cohort', groups)}
${buttons('mode', modes)}
${groups.flatMap(([group]) => modes.map(([mode]) => dashboard(report[group], mode, group, report.soloGroup === group, demo))).join('')}

${signalTables(report)}
${feedback(report,demo)}
<article>
<h3>회원 자료 검증 · 전체 입력</h3>
<p>두 집단을 합친 대상 이벤트 수입니다. 실행, 핵심 행동, 지정된 실패 신호만 검사합니다.</p>
<table><thead><tr><th>구분</th><th>바로얼라인</th><th>골퍼 메이커</th></tr></thead><tbody>
${Object.entries({included:'집계',duplicate:'중복 제외',unlinked:'공통 회원 범위 밖',invalid:'형식·출처 오류',outside:'기간 밖'}).map(([key,label]) =>
    `<tr><th scope="row">${label}</th>${report.quality.map(q => `<td>${q[key]}</td>`).join('')}</tr>`).join('')}
</tbody></table>
<p>두 앱 모두 참여한 시점의 회원 행동만 셉니다. 이전 가명 ID와 새 이메일 ID는 서로 다른 회원으로 집계될 수 있습니다. 리허설 목록에 두 ID의 집계 키를 모두 포함하세요.</p>
<p>주별 분모는 해당 행동이 한 앱 이상에서 관측된 회원입니다. 집계값이 0이어도 오프라인, 철회, 수신 지연 또는 자료 범위 차이가 원인일 수 있습니다. 앱 간 이동이나 실험 효과를 추정하지 않습니다.</p>
<details><summary>공통 회원 범위 밖의 앱별 핵심 행동</summary>
<p>전체 기간에 앱별 회원 ID로 관측된 날과 비회원으로 관측된 날만 따로 셉니다. 이 표에는 리허설이 섞일 수 있어 집단 선택을 적용하지 않습니다. 같은 날도 여러 열에 나올 수 있습니다.</p>
<table><thead><tr><th>앱</th><th>앱별 회원</th><th>비회원</th></tr></thead><tbody>
${report.local.map((a,i) => `<tr><th scope="row">${apps[i].name}</th><td>${a.member}일</td><td>${a.guest}일</td></tr>`).join('')}
</tbody></table></details>
<details><summary>집계 신호와 범위</summary><p>앱 실행은 service_opened입니다. 전체 운동 저장은 개인 운동일 인정과 다르며, 연습일은 버전에 따라 대상이 달라질 수 있습니다.</p>
${apps.map(app => `<p>${app.name} 핵심 행동은 ${app.core}입니다. 실패 신호는 ${app.failures.join(', ')}입니다.</p>`).join('')}
</details>
</article>
<footer>소규모 집단은 집계표로도 개인을 추정할 수 있습니다. 승인된 운영 환경 안에서만 열어 주세요.</footer>
</main></body></html>`
}
