# 두 서비스의 비회원 행동과 노출을 Wave에서 확인하기

골퍼 메이커와 바로얼라인의 비회원 통계는 첫 실행부터 공개 화면에서 발생한 횟수를 보여 준다. 비회원 기본 집계에는 개인별 분석 SDK를 사용하지 않는다. **골퍼 메이커 v71.4와 바로얼라인 v8.38의 재방문 집계를 위해 [두 앱 공통 Firestore 규칙](https://crazydann.github.io/golfer_maker/setup.html#rules)을 새로 게시한다.** 이미 전송을 연결했다면 Cloud Shell이나 시크릿 설정을 반복하지 않는다. 두 앱 모두 골퍼 메이커 저장소의 작업으로 전송한다.

|보고 싶은 기간|Amplitude 이벤트와 집계 방법|GitHub Actions|
|---|---|---|
|오늘 한국 시간 자정부터 최근 집계 시점까지|`guest_live_metric`의 `MAX(metric_count)`와 최근 `as_of_kst`|[당일 누계](https://github.com/crazydann/golfer_maker/actions/workflows/guest-live.yml)에서 약 5분마다 확인한다. 직접 갱신할 때만 Run workflow → main을 실행한다.|
|마감한 한국 날짜|`guest_daily_metric`의 `SUM(metric_count)`|[일별 전송](https://github.com/crazydann/golfer_maker/actions/workflows/guest-wave.yml)은 매일 한국 시간 01시 23분에 전날 자료를 처리하도록 예약한다.|

두 경우 모두 `traffic_class=production`만 남기고 `service`, `day_kst`, `metric_key`별로 계산한다. 오늘의 누계가 4회, 7회로 들어오면 오늘은 7회이고 두 시점 사이 증가량은 3회다. 같은 날 시점별 누계를 합산하거나 마감치에 더하지 않는다. 전체 사용자 통계와 상세 분석에 참여한 비회원의 이벤트도 일부 겹친다. 골퍼 메이커 v71.2와 바로얼라인 v8.36에서 분리하기 전 회원과 섞인 수치는 비회원 수치로 복원할 수 없다.

## v71.4 비회원 재방문율

1. 두 앱 공통 규칙을 백업하고 최신 통합본과 비교한 뒤 게시한다. 기존 규칙에서도 행동과 노출 전송은 유지된다. 새 재방문 항목은 별도 요청으로 `guestCounters`에만 저장한다. 게시 전 거부된 항목은 복구할 수 없으므로 앱 배포와 규칙 게시가 모두 끝난 다음 온전한 한국 날짜부터 비교한다.
2. 앱마다 마감된 `guest_daily_metric`의 운영 자료를 사용한다. D일의 `guest_new_browser`는 비회원으로 처음 방문한 브라우저 수다. `guest_returning_browser`는 앞선 한국 날짜에도 비회원으로 관찰된 브라우저 수다. 같은 날 여러 번 열어도 각 항목은 한 번만 센다. 이전 버전에서 첫 방문일을 알 수 없는 브라우저는 처음 관찰한 날을 기준으로 삼고 이후 다른 날에 다시 방문한 경우에만 일반 재방문으로 센다. 신규나 특정 일차에는 넣지 않는다.
3. `guest_retained_d1`, `guest_retained_d7`, `guest_retained_d28`은 첫 방문 후 정확히 1일, 7일, 28일이 지난 한국 날짜에 재방문한 횟수다. 예를 들어 1일에 신규 20건, 8일에 `guest_retained_d7` 4건이면 1일 신규 브라우저의 7일 후 재방문율은 20%다. 8일의 모든 재방문 건수를 분자로 쓰지 않는다. 일차별 횟수는 당일 재방문에 포함된다.
4. 첫 방문일과 관찰일 중 하루라도 전송 미확인, 미마감 또는 분모 0이면 비율을 보류한다. 오늘의 `guest_live_metric`은 경향만 확인한다. 저장 공간을 지우면 같은 사람이 새 브라우저로 보일 수 있고, 로그인한 상태로 돌아오면 비회원 재방문에 포함되지 않는다. 기본 집계로는 개인별 여정이나 두 앱 사이 이동을 알 수 없다.

상세 분석에 직접 참여한 비회원은 별도 표본이다. `visitor_type=guest`에서 `session_started`를 서로 다른 한국 날짜에 남긴 동일한 임시 `device_id`를 같은 앱과 참여 범위에서 비교한다. `service_opened`는 페이지가 열린 시점을 확인할 때 쓴다. 이 임시 ID는 참여 기간에만 최대 30일간 사용하며 기본 통계의 집계용 기기와 연결하지 않는다.

## 갱신 주기와 비용 확인

- `guest-live.yml`은 각 앱의 공개 안내문을 확인한 뒤 한국 시간 5분 단위로 끊은 시점의 비회원 지표 수와 합계를 먼저 읽는다. 변경이 없으면 전체 읽기를 줄이고 지표 종류가 많아지면 앱별로 갱신 간격을 늘린다. 직전 성공 작업의 앱별 확인 시점은 GitHub의 공개 실행 기록에서 읽는다. 직전 확인 시점과 비교하고 45분 넘게 지연됐거나 날짜가 바뀌면 다음 허용 시점에 당일 전체 누계를 대조한다. 확인 시점에는 한국 날짜의 5분 단위 경계만 남긴다. 전송이 한 번 늦어져도 다음 누계에는 이미 저장된 증가분이 포함된다. 자정 직전까지의 최종 수치는 일별 자료를 사용한다.
- `as_of_kst`는 집계 기준 시각(`YYYY-MM-DDTHH:MM+09:00`)이다. 이용자가 행동한 시각이나 수신 시각을 뜻하지 않는다. 같은 횟수를 다시 전송해도 같은 `insert_id`를 쓰므로 변동이 없는 지표에는 이전 시각이 남을 수 있다. GitHub 예약 실행 지연과 누락, 공개 저장소 장기 미사용에 따른 중지, 인증 만료, Firestore 할당량과 Amplitude 수신 지연도 확인한다. 공백을 0으로 채우지 않는다.
- 당일 작업은 공개 원본 저장소의 main에서만 [GitHub 표준 Ubuntu 24.04 실행기](https://docs.github.com/en/billing/concepts/product-billing/github-actions)를 사용한다. 공개 저장소의 표준 실행 시간은 무료다. 별도 유료 실행기나 결과 파일 저장을 사용하지 않는다. [Firestore 무료 할당량](https://firebase.google.com/docs/firestore/quotas)은 두 앱과 온라인 기능이 함께 쓴다. Spark 요금제와 실제 사용량을 확인하고, 한도에 근접하면 당일 작업부터 중지한다. 수동 갱신도 읽기 횟수에 포함된다.

### 일정 지연과 복구

GitHub에 요청한 5분 간격은 보장되지 않는다. 당일 전송의 `compare`는 예약 실행과 같은 조건을 적용한다. `refresh`는 두 앱을 즉시 확인한다. 같은 날 QA를 마친 뒤 `verify`는 첫 방문 지표가 포함된 운영 누계의 승인을 검사한다. 세 작업 모두 최신 5분 경계의 자료를 읽는다. 앱의 마지막 검증 이후 데이터가 늘었다면 중간에 예약 실행을 놓쳐도 누계에 포함된다. 그 사이에 개별 행동이 발생한 시각은 복원되지 않는다.

일별 예약 작업은 매번 직전 두 한국 날짜를 전송해 예약 한 번이 빠져도 복구한다. 운영 데이터는 날짜·앱·항목별로 기존 중복 방지 키를 재사용한다. 더 긴 공백은 수동 `export`의 `days`로 직전 최대 5일을 확인한다. 시험 방문은 GitHub 실행 번호를 QA 중복 방지 키에만 추가해 같은 작업을 재시도할 때 중복을 막고 별도 검사를 구분한다.

## 운영자가 한 번 연결할 때

1. [설정 안내](https://crazydann.github.io/golfer_maker/setup.html#wave)에서 최신 규칙을 복사한다. [공통 Firestore](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/rules)의 현재 내용을 백업하고 다른 규칙을 확인한 후 게시한다. 웹 앱의 권한으로는 저장된 합계를 읽지 못한다. 인증 없이 증가를 허용하므로 허위 증가가 가능하고 Firestore 증가 응답에서 숫자 합계가 보일 수 있다.
2. 기존 프로젝트의 익명 인증이 켜져 있는지 확인한다. [Cloud Shell](https://shell.cloud.google.com/cloudshell/editor?project=golfer-maker-mvp&cloudshell_git_repo=https://github.com/crazydann/golfer_maker.git&cloudshell_git_branch=main&cloudshell_open_in_editor=tools/activate_wave.py)에서 최신 저장소를 열고 프로젝트가 다르면 `gcloud config set project golfer-maker-mvp`를 실행한다.
3. GitHub CLI가 저장소에 로그인된 상태라면 `python3 tools/activate_wave.py --activate`를 쓴다. GitHub CLI가 없다면 개인용 터미널에서 `python3 tools/activate_wave.py --activate --manual`을 실행한다. 이 명령은 조회 전용 익명 기술 계정 한 개와 운영자 전용 연결 문서 한 개를 만든다. 새 계정으로 비회원 합계 목록만 허용되고 일반 합계는 거부되는지 확인한다.
4. 수동 방식에서는 터미널에 `SHOW`를 입력한다. 표시되는 전용 자격 한 줄을 [저장소의 Actions 시크릿](https://github.com/crazydann/golfer_maker/settings/secrets/actions/new)에 `WAVE_READER_TOKEN`으로 저장한 뒤 터미널에 `SAVED`를 입력한다. 채팅, 로그, 저장소, 화면 공유에 노출하지 않는다. 운영자 Google 토큰이나 서비스 계정 키는 GitHub에 올리지 않는다.
5. [일별 전송](https://github.com/crazydann/golfer_maker/actions/workflows/guest-wave.yml)의 Run workflow에서 main과 check를 선택해 전송 없이 읽기 권한을 확인한다. 수동 export에서 마감일 수를 1~5로 지정할 수 있다. 규칙만 게시하고 전송을 연결하지 않은 동안에는 Firebase에만 비회원 합계가 쌓인다.

`python3 tools/activate_wave.py --status`는 연결 문서만 확인한다. 자동 익명 계정 정리가 켜져 있거나 자격이 노출되면 `--activate --rotate`로 연결을 교체한다. 수동 방식은 `--manual`을 추가한다. 해제할 때는 당일과 일별 예약을 모두 중단하고 `--revoke`를 실행한 뒤 전용 GitHub 시크릿도 지운다. 해제한 기술 계정은 합계를 열람할 수 없다. 기술 계정은 이용자 행동 기록에 쓰지 않는다.

## 데이터와 복구

- 앱 → Firestore에 앱, 한국 날짜, 등록된 키와 숫자 증가량만 기록한다. 골퍼 메이커 v71.5와 바로얼라인 v8.39부터 `guestCounters`는 비회원 전용이고 `counters`는 회원 전용이다. 한국 시간 2026년 12월 25일까지는 기존 전체 합계를 사용한다. 26일은 두 방식이 섞여 운영자 전체 합계에서 제외한다. 비회원 통계는 전환일에도 유효하다. 27일부터는 같은 기준 시각의 두 경로를 더하되 비회원 재방문 전용 항목은 제외한다. 업데이트되지 않은 기기에서 보낸 이중 기록은 구분할 수 없다. 화면·버튼·영역이 보이거나 실제 조작으로 확인된 경우에 노출로 센다. 민감한 입력, 로그인 정보, 스크롤 좌표와 동영상은 제외한다. 첫 실행은 브라우저 저장 공간별 표식이다. 설정에서 중지했거나 거절한 경우, GPC, 브라우저 강제 종료, 할당량과 통신 차단에 따른 누락이 가능하다. 재방문 전용 항목은 같은 브라우저의 하루 사용에 최대 두 항목이 추가된다.
- 전용 읽기 권한은 두 서비스의 당일과 직전 5일 비회원 합계 목록만 대상으로 한다. 당일은 앱과 지표별 누계를 보낸다. 일별 작업은 마감일과 지표별 1행으로 묶고 시각은 한국 정오로 고정한다. Amplitude HTTP V2에 필요한 기술용 device_id는 앱별 하나로 고정한다. session_id는 -1이다. 운영자 계정이나 이용자 식별자, 이용자 IP, 이메일, 방문 주소, 사용자 에이전트, 인증값은 포함하지 않는다. 수집 서버에는 전송 서버의 연결 정보가 보일 수 있다.
- 한 묶음마다 HTTP 200, code 200, events_ingested와 행 수가 일치해야 통과한다. 일별 전송은 앱·날짜·지표·검증 구분으로 insert_id를 고정하고, 7일 중복 제거 기간 내 직전 5일만 재시도한다. 당일 전송은 누적 횟수까지 구분한다. 마감 후 수동으로 수치를 변경한 경우에는 재전송으로 덮어쓰지 못한다. 공개 작업 로그에는 운영 원자료를 출력하지 않는다.
- 일별 전송의 Run workflow → qa는 두 공개 앱에 시험 방문을 한 번씩 만든다. 실제 Firestore 승인 증가량만 두 이벤트로 구분해 `traffic_class=qa`로 전송한다. 두 프로젝트에서 두 이벤트의 수신을 각각 확인한다. 시험 방문 자체도 공개 앱 집계에 포함된다. 일반 행동 쓰기가 거부되거나 회원 경로에 중복되면 QA를 중단한다. 신규 브라우저 전용 요청이 거부되면 검사에 실패한다. 같은 날 두 앱의 시험 방문이 모두 통과한 뒤 당일 작업의 `verify`로 운영 누계에 신규 방문·노출·클릭·기능 결과·이탈이 모두 포함됐는지 확인한다. 다른 사람의 합계를 읽거나 과거 합계를 추정하지 않는다.
- 전체 권한이 필요한 운영자용 `tools/pilot_totals.py`와 자동 작업의 메트릭 허용 목록이 일치한다. 앱에 항목을 추가하면 두 저장소를 나란히 두고 `node tools/pilot-metrics.mjs --write`를 실행하고 규칙을 먼저 게시한다. 집계 자동화에는 앱 사용자의 회원권이나 서버 관리 권한이 필요 없다.

## 전송과 조회를 구분해서 확인하기

1. 당일 작업 로그에서 `HTTP 200`과 `events_ingested matched all batches`가 함께 표시되면 Amplitude가 전송 수와 같은 건수를 승인했다. `unchanged`는 마지막 확인 이후 변화 없음, `empty`는 당일 항목 없음, `deferred`는 무료 읽기 한도를 보호하기 위한 보류다. 보류한 경우 앱별 확인 시점은 유지된다. 실패한 작업은 다음 비교 기준에서 제외한다. GitHub 실행 기록을 읽을 수 없으면 경고하고 허용된 주기에 맞춰 누계를 확인한다.
2. 골퍼 메이커 프로젝트 934186과 바로얼라인 프로젝트 934187에서 이벤트 이름, 앱 이름, 한국 날짜, 검증 구분과 지표를 대조한다. `traffic_class=qa`와 실제 누계 `production`을 분리한다. 시험 방문 자체는 공개 집계에도 포함된다.
3. Wave에서 같은 필터와 집계식으로 찾는다. HTTP 수신 성공만으로 Wave의 접근 권한이나 조회 결과를 확정하지 않는다.

## Wave에 요청할 내용

> 두 프로젝트를 분리해 guest_daily_metric의 traffic_class=production만 골라 주세요. service, day_kst, metric_key별 SUM(metric_count)를 구하고 D일 guest_new_browser 대비 D+1일 guest_retained_d1, D+7일 guest_retained_d7, D+28일 guest_retained_d28의 비율을 각각 계산해 주세요. 분자와 분모를 표시하고 관찰 기간이 끝나지 않았거나 수신이 불명확한 날은 제외해 주세요. guest_returning_browser는 별도 일별 추이로 보여 주세요.

> 프로젝트 934186(golfer-maker), 934187(baro-align)에서 한국 시간 오늘의 guest_live_metric 중 traffic_class=production만 선택해 주세요. service, day_kst, metric_key별로 MAX(metric_count)와 최근 as_of_kst를 보여 주세요. 첫 실행, 화면 진입, 버튼·콘텐츠 노출, 조작과 기능별 결과를 나눠 주세요. 두 기준 시점 사이의 증가는 각 시점까지의 누계 최댓값 차이로 구하고, 한쪽이라도 확인할 수 없으면 미확인으로 표시해 주세요. 마감치와 상세 이벤트는 제외해 주세요.

> 프로젝트 934186, 934187 각각에서 guest_daily_metric을 선택하고 traffic_class=production인 행만 사용해 주세요. service, day_kst, metric_key로 묶어 SUM(metric_count)를 구하세요. 처음 열기, 화면 진입, 버튼·콘텐츠 노출, 조작, 결과 및 오류를 구분해 최근 마감한 7일과 그 전 7일을 비교하세요. 골퍼 메이커는 reach_first_shot_after_practice / reach_practice_started, 바로얼라인은 reach_trial_to_workout / reach_trial_completed를 각 키의 합계 비율로 구하고 표본·빈 날짜를 표시하세요. 한 사람의 행동 순서, 고유 인원, 재방문율은 추정하지 마세요. 개인별 리플레이와 결합하지 마세요.

운영 차트에서는 `traffic_class=qa`를 제외한다. 시험 수신은 이 조건을 반대로 적용한다. 사용자 수와 세션을 보는 기존 차트에서는 `guest_live_metric`, `guest_daily_metric`과 `reporting-only-golfer-maker`, `reporting-only-baro-align` 기술용 기기를 제외한다. Amplitude Data에서 집계 이벤트를 비활성 행동으로 지정하고 기술 기기가 신규 이용자 지표에 포함되는지도 확인한다. 이벤트 행 수로 횟수를 계산하지 않는다. 프로젝트의 이벤트 차단, 수신 지연, Wave의 권한 때문에 수집 API 응답과 화면 조회는 별도 검사한다. Portfolio에 별도로 쓰지 않는다.
