# Amplitude에서 개선 과제를 검증하는 방법

## v71.6 훈련 회차별 수령과 스윙 복귀

> 골퍼 메이커 934186에서 v71.6 이후의 상세 참여 세션과 일반 비회원 기본 집계를 분리해 줘. 상세 참여 표본의 training_started, training_ready_seen, training_claimed를 training_id별로 연결한다. 서로 다른 기술을 같은 순간 시작해도 별개로 센다. 준비 버튼을 실제로 본 경우만 ready가 생기므로 시작 대비 수령, 준비 확인 대비 수령을 나눠 본다. swing과 swing_studio의 screen_exited는 기존 화면 관찰기가 닫기와 화면 변경 때 직전 화면명으로 한 번 보낸다. 같은 세션의 다음 연습 진입과 샷을 대조한다. 회차값이 없는 행은 따로 집계하고 개인별 값은 출력하지 마. 24시간, 7일, 28일별로 표본과 누락을 명시해 줘.
>
> 비회원은 traffic_class=production으로 제한하고 service, day_kst, metric_key별로 오늘은 guest_live_metric에서 MAX(metric_count), 마감일은 guest_daily_metric에서 SUM(metric_count)를 계산해 줘. 두 수치를 더하거나 행 수를 방문자 수로 쓰지 마. event_page_open 대비 event_client_error_observed와 event_shot_played 변화를 보여 줘. 리플레이와 사용자 수 차트에서는 두 집계 이벤트 및 자동 점검을 제외해 줘.

## v71.5 비회원 첫 화면에서 첫 샷까지

> 두 프로젝트에서 비회원의 오늘 행동은 `guest_live_metric`의 `traffic_class=production`만 선택해 서비스·한국 날짜·metric_key별 MAX(metric_count)로 봐 줘. 마감일에는 `guest_daily_metric`의 SUM(metric_count)를 써 줘. 첫 실행, 화면·버튼·콘텐츠 노출, 클릭, 골퍼 메이커 첫 샷과 바로얼라인 체험 완료를 구분해 줘. 총량을 인원이나 개인별 경로로 바꾸지 말고, 화면별 노출 대비 조작이 적은 곳을 찾아 줘. 상세 참여 표본에서는 visitor_type별 경로와 Replay로 원인을 검토하고 표본의 한계를 표시해 줘. 상세 이벤트에는 비회원 합계에 포함된 행동이 있어 둘을 더하지 마.

## v71.4 비회원이 첫 방문 후 다시 이용한 비율

> 프로젝트 934186에서 `guest_daily_metric` 중 `service=golfer-maker`, `traffic_class=production`만 선택해 줘. `day_kst`와 `metric_key`별 `SUM(metric_count)`를 계산해 줘. 첫 방문일 D의 `guest_new_browser`를 분모로 하고 D+1일의 `guest_retained_d1`, D+7일의 `guest_retained_d7`, D+28일의 `guest_retained_d28`을 각각 분자로 삼아 줘. 첫 방문일별로 분자·분모와 재방문율을 보여 줘. 각 기간이 마감된 날짜만 비교하고 분모가 없거나 수신을 확인할 수 없는 경우 미확인으로 남겨 줘. `guest_returning_browser`는 당일 재방문 추이로만 보여 줘.

- 첫 방문일과 재방문일은 한국 날짜다. 첫 방문 뒤 7일 **안에** 한 번이라도 온 비율과 정확히 7일 **뒤에** 온 비율은 다르다. 이 집계는 후자를 측정한다. 여러 첫 방문일을 묶을 때는 같은 기간을 관찰한 날짜의 분자 합계를 해당 분모 합계로 나눈다.
- 집계 단위는 앱별 브라우저 저장 공간이다. 같은 날 재실행은 한 번만 센다. 기존 버전에서 첫 방문일을 확인할 수 없는 경우에는 신규와 일차별 재방문율에서 제외한다. 가입하고 회원으로 돌아온 경우나 기기를 바꾼 경우를 이탈로 단정하지 않는다.
- 상세 분석 참여 표본에서는 `visitor_type=guest`, `identity_scope=guest_app` 또는 `guest_linked`를 구분한다. 같은 앱과 같은 범위에서 무작위 `device_id`별로 서로 다른 한국 날짜에 `session_started`가 있는지 본다. `service_opened`로 페이지 열기를 따로 확인하고 `screen_viewed`, `control_activated`, `shot_played`로 후속 행동을 비교한다. 유효한 참여 기간은 최대 30일이며 상세 참여 시작일은 실제 첫 방문일과 다를 수 있다. 이 표본의 비율을 전체 비회원에 대입하지 않는다.

## v71.3 오늘의 비회원 행동과 노출

> 골퍼 메이커 프로젝트 934186에서 `guest_live_metric` 중 `traffic_class=production`, `service=golfer-maker`이고 `day_kst`가 한국 시간 오늘인 행을 분석해 줘. 서비스·날짜·`metric_key`별로 `MAX(metric_count)`와 최근 집계 기준 시각 `as_of_kst`를 표시해 줘. 첫 실행 `event_first_open`, 페이지 열기 `event_page_open`, 첫 샷 버튼 노출 `view_do_trialShot`과 조작 `action_do_trialShot`, 연습 후 샷 실행 `reach_first_shot_after_practice`을 나란히 보여 줘. 수신이 없는 항목은 미확인으로 표시하고 서로 다른 시점의 누계를 더하지 마.

같은 날 두 시점까지 누계가 3회에서 5회로 늘었다면 오늘은 5회, 증가분은 2회다. 갱신은 약 5분 간격으로 시도하나 지연될 수 있다. [당일 작업과 조회 확인](guest-wave.md) 후 마감일은 아래 기준을 사용한다.

## v71.2 비회원 행동과 노출을 비교하는 방법

`mk-demo-golfer-maker`에서 `guest_daily_metric`의 `traffic_class=production`, `service=golfer-maker`만 남긴다. `day_kst`와 `metric_key`로 나눠 `SUM(metric_count)`를 계산한다. 처리 중인 당일은 제외한다. 전송 검증은 `traffic_class=qa`로 분리하고, 운영 규칙과 내보내기를 켜기 전의 빈 날짜를 0으로 채우지 않는다.

|질문|확인할 키 또는 계산|
|---|---|
|첫 실행과 전체 페이지 열기 횟수는 얼마인가?|각각 `event_first_open`, `event_page_open`이다. 저장 공간 삭제와 재설치가 새 첫 실행으로 잡힐 수 있다.|
|첫 샷 버튼은 얼마나 보이고 눌렸는가?|`view_do_trialShot`과 `action_do_trialShot`의 합계를 나란히 본다. 반복 탭은 포함되며 같은 화면의 반복 렌더는 제외된다.|
|연습에 들어가서 샷까지 실행했는가?|`reach_first_shot_after_practice` 합계를 `reach_practice_started` 합계로 나눈다.|
|선수 생성과 나이 선택 과정은 어떤가?|`reach_started_after_creator`, `reach_age_over_three`를 각각 `visit_creator`로 나눈다.|
|모든 공개 화면에서 노출과 조작이 들어오는가?|`metric_group`별로 `screen`, `content`, `view`, `action`을 확인한다.|
|미니게임에서 어떤 버튼을 보고 눌렀는가?|`jobarea_play`로 플레이 영역의 노출을 보고 `jobview_tap_start`와 `jobtap_tap_start`로 시작 버튼의 노출과 조작을 비교한다. `jobtap`은 `event_club_job_action`의 세부 항목이다. `action`이나 이벤트 횟수에 더하지 않는다.|

### Wave 요청 예시

> 최근 마감된 한국 날짜 7일과 직전 7일의 골퍼 메이커 비회원 지표를 비교해 줘. 프로젝트 934186에서 guest_daily_metric 중 traffic_class=production, service=golfer-maker만 선택하고 day_kst와 metric_key별로 metric_count의 합계를 구해 줘. 첫 샷 버튼 노출·클릭과 연습 후 샷 실행 비율을 위 기준으로 계산해 줘. 분자·분모와 수신된 날짜 수를 함께 표시해 줘. 수신 공백과 분모 0은 계산에서 제외하고, 근거가 충분한 화면에만 개선안과 부작용 지표를 제안해 줘.

두 집계 이벤트의 공통 기술 ID를 한 사람으로 세거나 개인별 퍼널과 리텐션, 리플레이에 연결하지 않는다. 이벤트 행 수는 전송된 지표 행 수다. 여러 집계값을 더해 사람 수나 클릭 수로 해석하지 않는다. 상세 분석과 전체 집계도 일부 겹친다. 아래 상세 분석 항목은 해당 시기의 참여 조건과 버전을 확인한 뒤 비교한다.

## 골퍼 메이커 71.0과 바로얼라인 8.35부터 적용하는 기준

- 기본 화면은 바로 열린다. 새 게스트에게 임시 계정이나 분석 ID를 부여하지 않는다. 아래 이전 버전의 첫 방문 안내, 참여 전 전송 및 안내 녹화 규칙은 종료했다. 개인별 이벤트와 리플레이는 상세 분석을 따로 선택한 사람에게만 적용한다. 참여 안내 이탈률은 이 자료로 추정할 수 없다.
- 두 앱의 일별 합계는 골퍼 메이커 저장소에서 Cloud Shell로 `python3 tools/pilot_totals.py YYYY-MM-DD`를 실행해 CSV로 읽는다. 회원을 포함하므로 Amplitude 건수와 합산하지 않는다. 한국 날짜와 앱별로 집계하며 첫 실행은 이 버전부터 브라우저 저장 공간마다 한 번이다. 탭이 바뀌거나 30분간 활동이 없거나 날짜가 바뀌면 새 관찰 구간이다. 전체 횟수로는 재접속자·고유 인원·기기 간 여정을 알 수 없다. 비회원 브라우저 재방문은 v71.4부터 별도 집계한다.
- `event_`는 행동 횟수, `screen_`은 화면 진입, `view_`와 `content_`는 실제 보인 조작과 영역, `action_`은 클릭 횟수다. 반복 렌더는 다시 세지 않는다. `reach_`와 `visit_`는 구간 안에서 해당 행동·화면을 한 번이라도 만난 횟수다. 기본 정보에는 시간, 입력값, 운동 내용, 클릭 좌표, 임의 텍스트를 넣지 않는다.
- 바로얼라인 홈 이후 정규 운동 시작과 완료는 reach_started_after_home 및 reach_completed_after_home을 visit_home으로 나눈다. 한 동작 체험은 정규 기록에서 제외한다. reach_trial_to_workout은 체험 완료 후 운동을 시작한 구간이다. 골퍼 메이커는 reach_shot_played / reach_screen_viewed, reach_first_shot_after_practice / reach_practice_started, reach_started_after_creator / visit_creator 및 reach_age_over_three를 비교한다. 선수 생성은 저장 성공이 기준이다.
- 네트워크 차단, 할당량, 종료, 집계 중지와 거절로 누락될 수 있다. 인증 없는 누적 쓰기는 위조할 수 있으므로 보상이나 개인별 평가에 쓰지 않는다. 앱 사용 차단 없이 실패한 요청은 폐기하며 서버가 429를 명시한 경우만 같은 날 열린 탭에서 다시 시도한다.


두 앱의 개발 우선순위는 참여한 회원과 비회원이 무엇을 보았고 어디서 시도·완료·중단했는지 신뢰할 수 있게 측정하는 것이다. 서비스 개선은 배포 뒤 같은 기준으로 결과까지 검증한다.

## 판단에 앞서 확인할 항목

- 골퍼 메이커 70.0과 바로얼라인 8.32부터 조작 노출은 같은 세션의 화면·동작당 최초 한 번이다. `control_viewed` 뒤 같은 세션·화면·동작에서 한 번 이상 `control_activated`가 발생한 비율을 본다. 두 시점의 위치·상태는 달라질 수 있다.
- 가입은 `signup_completed`로 확인하고 `membership_activated`와 합산하지 않는다. 골퍼 메이커 70.0과 바로얼라인 8.33부터 `page_exited`는 숨김도 포함한다. 같은 화면의 숨김 직후 발생한 pagehide는 다시 세지 않는다. 복귀를 별도로 봐야 하며 버전을 섞어 이탈률을 비교하지 않는다.

- 골퍼 메이커 68.0과 바로얼라인 8.30부터 참여 후 전체 클릭 수는 `ui_clicked` 한 종류로 센다. `screen_id`, `click_target`, `click_method`별로 나누고 `action_id`가 없는 클릭도 포함한다. `disabled`는 비활성 상태의 시도다. 버튼을 누를 때 노출이 확인되면 `ui_clicked` 뒤에 `control_viewed`가 올 수 있다. 배경 클릭이나 조작 ID 누락만으로 오작동을 단정하지 않는다.
- 골퍼 메이커 67.0과 바로얼라인 8.29부터 조작 당시의 SDK 상태가 기록된다. 앱별로 `autocapture_state=ready`인 조작, 로딩 중 조작과 중지 구간을 나눈다. 플래그의 실제 평가와 첫 화면 노출 전에 실험 노출을 추정하지 않는다. SDK 자동 클릭은 준비가 끝난 구간에서만 대조한다.
- 안내 직후 거절에는 선택 변경이 없을 수 있다. 같은 안내의 마지막 결정과 실제 참여 진입을 나눈다. 저장 실패 후 재선택을 중복 인원으로 세지 않는다. 첫 화면과 첫 전체 화면 전송의 시간 구간에는 참여 안내를 읽은 시간이 빠진다. 시작 세션별 첫 30분의 전체 화면 전송과 실제 재생을 따로 확인한다.
- 골퍼 메이커 64.0과 바로얼라인 8.26부터 전경 전송 방식과 노출 단위가 달라졌다. 두 버전을 전후로 섞지 않는다. 전체 건수와 한 번이라도 본 세션 수를 함께 제시한다. 노출 없이 클릭만 있는 화면부터 점검한다.
- 골퍼 메이커 65.0과 바로얼라인 8.27부터 공식 SDK의 `[Amplitude]` 표준 이벤트가 함께 들어온다. 같은 탭이 `[Amplitude] Element Clicked`와 `control_activated`에 동시에 기록될 수 있으므로 합산하지 않는다. 등록된 조작이 없는 클릭, 반복·무반응·오류 클릭, 실패한 요청과 화면 지연을 찾는 데 쓰고 결과는 기존 완료 이벤트로 확인한다.
- 골퍼 메이커 66.0과 바로얼라인 8.28부터 게스트의 임시 기기 ID가 앱별로 최대 30일 유지된다. 참여 후 이벤트에 기기·브라우저·언어가, `[Amplitude] Element Clicked`에 공개 버튼 문구가 붙는다. 골퍼 메이커 71.3과 바로얼라인 8.37부터 IP 기반 위치 추정을 요청하지 않는다. 일시 오류로 보내지 못한 이벤트는 다음 세션에 원래 시각으로 늦게 도착할 수 있다. 기기 수와 재방문율은 이전 버전과 직접 비교하지 않는다.
- 골퍼 메이커 71.0과 바로얼라인 8.35 이후 참여 안내는 상세 분석에 참여한 경우에만 `screen_id=pilot_notice`의 `pilot_notice_*`로 확인한다. 과거 안내 시점의 `visitor_type=anonymous`와 합산하지 않는다. 첫 화면과 첫 조작을 셀 때 `pilot_notice`는 뺀다. 현재 자료로 전체 비회원의 동의율을 추정할 수 없다.
- 분석용 JSON의 `events[].options`로 이벤트별 허용 값을 확인한다. 계정 안내에서 인증 시도까지는 게스트 세션으로 본다. 실패·취소와 기존 참여 회원의 직접 로그인 성공, 신규 참여 활성화를 각각 분리한다. 서로 다른 신원을 잇거나 시도에서 실패를 빼서 가입 수를 추정하지 않는다.
- 두 앱에서 임시 기기가 공통으로 보이는지 판단할 때에는 연계 범위 안의 세션 시작과 실제 노출 또는 조작이 모두 필요하다. 회원은 두 앱 모두에서 `member_linked`인 자료로 따로 분석한다.
- 로컬 주간 집계는 세션 시작 후 30분을 동일하게 관찰하기 위해 한국 시간 일요일의 마지막 30분에 시작한 세션을 해당 주의 비교에서 제외한다. 제한 세션, 리플레이 연결 불일치, 순서가 불명확한 자료를 별도 점검한다. 한 주의 분모가 50세션 이상이고 공백이 80% 이상이면 복사용 과제 유무와 관계없이 로컬 경고를 확인한다. 자동으로 운영 캠페인이나 소스를 바꾸지 않는다.
- 실험 조건 적용과 실제 화면 노출, 설문 제출과 응답 요청 결과를 구별한다. 확인할 수 없는 자료는 수치로 보완하지 않는다. 운영 프로젝트의 실제 리플레이 재생과 설문 집계까지 확인한 뒤 개선 효과를 판정한다.

## Wave에 제공할 자료

Korea-demo 조직 373414의 두 프로젝트는 각자 데이터를 수집한다. 포트폴리오는 두 원본을 연결해 해석하는 용도다.

|프로젝트|연결할 저장소|반복 이용의 기준|
|---|---|---|
|mk-demo-golfer-maker · 934186|crazydann/golfer_maker|다른 날에도 practice_day_credited가 발생|
|mk-demo-baro-align · 934187|crazydann/baro-align|다른 날에도 workout_completed가 발생|

1. 각 앱의 배포 커밋과 대응하는 [계측 정의](../analytics/events.json), [속성](../analytics/properties.json), [조작 위치](../analytics/components.json), [화면 판독 기준](tracking-plan.md)과 [변경 검토 기록](../analytics/reviews/)을 참조한다. 저장소 연결이 지원되는 계정에서는 해당 저장소만 연결한다. 조직이 허용한 소스와 프로젝트 접근 범위부터 확인한다.
2. 프로젝트별로 `node product-standards/wave-source.mjs`를 실행하면 그 버전의 실제 어댑터에서 분석용 JSON을 만든다. 정의된 이벤트와 별도 속성, 화면·조작 목록, 히트맵 주소, 가이드 트리거, 추천 분석 흐름을 포함한다. 배포 검사는 사용하지 않는 이벤트나 허용하지 않은 화면이 분석 경로에 들어가면 실패한다. 이 파일은 제품의 의미를 설명하며 이용자 자료를 담지 않는다. 자료 첨부가 지원되면 해당 프로젝트의 참고 자료로 사용한다.
3. 실제 이벤트와 세션 리플레이, 실험 결과, 가이드·설문 결과, 릴리스 이력은 Amplitude 안에서 같은 프로젝트와 기간으로 확인한다. 지원되는 AI 기능·소스·예약 주기는 조직별로 확인한다. 계정 설정, 파일 접근과 수신을 개별 확인한다. 보고서에 원문 기록·식별자·인증 정보를 복사하지 않는다.

## 측정 상태와 실제 사용 확인

|항목|확인할 자료|잘못된 해석을 피하는 기준|
|---|---|---|
|참여 결정 전|pilot_notice_viewed → pilot_notice_clicked·pilot_notice_choice_changed·pilot_notice_blocked_tap → pilot_notice_decided, pilot_notice_exited|측정된 안내 열림 중 결정·이탈 비율로만 본다. 같은 사람의 재방문을 구분할 수 없다. 66.0·8.28부터 처음 방문한 게스트는 참여하면 같은 세션의 `service_opened`(`entry_context=pilot_start`)로 이어진다. 회원과 거절·철회한 브라우저의 안내는 참여한 경우에만 남으므로 결정 비율에서 뺀다.|
|첫 실행|service_opened, session_started, performance_measured|entry_context가 pilot_start인 진입과 재실행을 나눈다. 참여 전 방문이나 문자 발송 건수를 추산하지 않는다.|
|가시 노출|screen_viewed, content_viewed, control_viewed, scroll_depth_reached|section_id, screen_id, action_id, surface, control_state를 구분한다. 비활성 버튼은 별도로 센다.|
|참여 후 클릭|screen_viewed → ui_clicked|화면 방문 중 한 번 이상 클릭한 비율과 전체 클릭 수를 나눈다. SDK 준비 중과 중지 상태도 포함한다. 같은 클릭에 대한 `control_activated`, `[Amplitude] Element Clicked`는 더하지 않는다. 참여 안내의 `pilot_notice_clicked`는 `notice_target`별로 따로 센다.|
|조작과 결과|control_activated와 기능별 성공·취소·실패|같은 세션·화면·위치에서 노출 뒤 조작이 있었는지 본다. 누른 횟수를 완료 수로 쓰지 않는다.|
|자동 수집|[Amplitude] Page Viewed, Element Clicked, Element Changed, Viewport Content Updated, Rage Click, Dead Click, Error Click, Thrashed Cursor, Web Vitals, Network Request, Main Thread Block|`control_activated`·`screen_viewed`와 합산하지 않는다. Page URL은 화면별 가상 주소다. 마찰 신호는 리플레이와 완료 이벤트로 원인을 확인한다. 기능 플래그 `pilot-autocapture-stop`이 켜진 세션에는 없다.|
|리플레이|session_started → replay_started → replay_snapshot_sent|같은 프로젝트의 같은 세션에서 한 번씩 센다. 마지막 신호는 전체 화면이 포함된 전송이 2xx 응답을 받은 경우다. 실제 재생을 표본으로 확인한다. 66.0·8.28부터 처음 방문한 게스트 세션의 리플레이 앞부분에 참여 안내 화면이 있을 수 있다.|
|녹화 공백|replay_unavailable, session_backgrounded, session_resumed, page_exited|제한 상태, 지연 뒤 복구, 시작 중 이탈, 캐시 복귀, 오프라인을 구분한다. 강제 종료에는 이탈 이벤트가 없을 수 있다.|
|히트맵|[화면별 URL](../tools/replay-sdk/README.md)과 클릭·스크롤|실제 화면에 대응하는 URL을 정확히 선택하고 기기 크기를 나눈다. 분포를 탭 이벤트·가시 노출·리플레이와 대조한다.|
|웹 실험·플래그|$impression, $exposure, 실험·플래그 키와 배정 버전|배정과 노출, 기능 완료를 구분한다. 같은 사용자가 같은 조건에서 노출됐는지 확인한다.|
|가이드·설문|[Guides-Surveys] Guide Viewed, Survey Viewed, Survey Submitted, Survey Completed|앱의 pilot 이벤트는 가이드 표시 기회에 해당한다. 실제 표시와 완료는 SDK 이벤트로 확인한다.|
|포트폴리오|mk-demo-portfolio(GM&BA)에서 두 원본의 기간과 필터 대조|양쪽에서 member_linked인 회원과 guest_linked인 임시 기기를 각각 분석한다. 임시 기기 수를 사람 수로 환산하지 않는다.|

`replay_started` 전에 전송되는 초기 이벤트는 리플레이 연결 속성이 없을 수 있다. 세션 단위 비교에는 같은 프로젝트·기기·세션 조합을 사용한다. 분석 순서는 발생 시간과 event_id로 확인한다. 페이지를 닫을 때 발생한 마지막 화면 전송은 응답 확인 전에 앱이 종료될 수 있다.

## Wave에 전달할 검토 문안

> 한국 시간 기준으로 배포 직후 24시간과 최근 완료된 7일을 직전 동기간과 비교해 주세요. 실제로 조회 가능한 소스와 누락된 소스를 먼저 밝히고 프로젝트, 앱 버전, 회원 여부, 브라우저와 홈 화면 실행을 분리해 주세요. 이벤트 수신과 리플레이 시작·첫 전체 화면 전송·실제 재생을 각각 확인해 주세요. 측정이 끊긴 구간은 측정 복구 과제로 분리해 주세요.
>
> 전체 클릭은 `ui_clicked`만 세고, `click_target=disabled` 또는 `background`를 반복해서 누른 세션에서 이후 조작과 완료가 있었는지 보여 주세요. 안내 클릭은 따로 보고, 선택 변경·차단·결정과 더하지 마세요.
>
> 노출 대비 조작과 조작 대비 실제 성공을 나눠 가장 큰 이탈 한 곳을 찾으세요. 골퍼 메이커는 첫 미션, 훈련 시작과 수령, 연습일 인정, 바로얼라인은 루틴 미리 보기, 운동 시작, 전체 완료와 부분 저장을 구분합니다. 노출이 적은 문제와 사용자가 보고도 진행하지 못한 문제를 나누세요. 관측한 분모와 변화량, 같은 화면의 히트맵, 재생 가능한 세션의 행동 패턴, 설문·실험 결과를 대조하세요. 관측할 수 없는 값은 미확인으로 표시하세요.
>
> 서로 다른 원인 가설 두 개를 제시하고 반례를 찾으세요. 근거가 가장 강한 개선 한 건에 대해 관련 코드 위치, 바꿀 화면, 대상, 성공 지표, 부작용 지표와 중단 기준을 제안하세요. 근거가 약하면 다음에 검증할 질문을 적어 주세요. 변경 전후 동일 지표를 7일과 28일 뒤 다시 비교하고 유지·수정·원복 중 하나를 근거와 함께 제안해 주세요. 응답에는 개인정보, 세션 원문과 개인별 링크를 포함하지 마세요.

## 변경 후 다시 확인할 것

- 배포 직후에는 같은 커밋의 공개 주소와 분석 QA, 원격 설정 및 실제 수신을 확인한다. 표시 기회와 캠페인 게시, 자료 생성과 Wave 연결을 분리해 기록한다.
- 24시간 뒤에는 이벤트·리플레이의 누락과 중복을 먼저 확인한다. 다음 세션에 다시 보낸 이벤트가 7일 안에 늦게 도착할 수 있으므로 24시간 수치는 7일 뒤 다시 대조한다. 7일 뒤에는 실제 성공률과 오류·취소를 함께 비교한다. 28일 뒤에는 다른 날의 재사용까지 검토한다. 전체 관측 일수와 분모가 부족하면 결과를 확정하지 않는다.
- 실제 제안이 들어오면 근거를 코드 변경 검토서와 연결하고 릴리스와 후속 지표를 같은 과제로 관리한다. 제품 내부의 임의 코드 실행이나 사용자 자료를 다른 AI로 복사하는 작업은 필요하지 않다.
