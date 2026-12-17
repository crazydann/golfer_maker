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
<article>
<h3>자료 검증 · 전체 입력</h3>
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
