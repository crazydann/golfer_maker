# 골퍼 메이커 분석 계약

## 운영 설정

- Korea-demo 조직(373414)의 `mk-demo-golfer-maker`(934186, 미국)에만 보낸다. `mk-demo-portfolio(GM&BA)`는 두 프로젝트를 조회한다. [운영 점검과 삭제 절차](analytics-operations.md)에서 실제 수신과 보유기간을 확인한다.

### 시범 서비스 참여 안내

- 현재 앱에 유효한 동의가 없으면 [이용약관과 테스트 항목](../vendor/amplitude/privacy.html)을 안내한다. 회원은 이메일 사용에 관한 새 안내에 다시 동의해야 한다. 비회원의 유효한 v5 동의는 유지한다.
- 쿼리나 해시(`#home` 포함)가 있어도 앱 안에서 안내한다. 안내를 위해 SDK, 리플레이, 실험·가이드를 시작하지 않는다. v65부터 처음 방문한 비회원의 결정 전 안내 단계만 [익명으로 집계](#v65-참여-전-익명-안내)한다. 비회원의 선택은 로그인한 회원에게 넘기지 않는다. 회원은 해당 계정을 확인한 뒤 참여가 유효하지 않으면 안내를 본다.
- **시범 서비스 테스트 참여**에서 현재 앱의 이용약관, 행동 분석, 세션 리플레이, 화면 실험·가이드·설문, 앱 내 가상 광고·팝업 반응 테스트, 서비스 간 행동 분석에 모두 동의해야 참여할 수 있다. 다른 서비스에서의 참여 여부는 바꾸지 않는다.
- 처음에 모든 항목을 비워 둔다. 전체 동의는 이 앱의 약관과 테스트 항목을 함께 선택한다. 실제 이용자가 **만 14세 이상**임을 확인하고 **미국 이전**에도 별도로 동의한 뒤 **동의하고 참여하기**를 누른다. 참여가 유효한 동안에는 다시 묻지 않는다.
- **참여하지 않기**를 누르거나 **설정 → 시범 서비스 참여 설정 → 참여 철회**를 선택하면 해당 앱의 테스트를 이용할 수 없다. 새 분석 전송과 가상 광고·팝업 테스트가 중단된다. 기존 자료는 자동으로 삭제되지 않는다. 다른 앱에서의 참여, 계정과 기존 기록은 유지된다.
- **참여 안내 다시 보기**와 다음 방문 때 다시 참여할 수 있다. 미참여 상태에서도 [안내문과 권리 행사 방법](../vendor/amplitude/privacy.html#rights)을 열 수 있다. 이미 전송한 자료와 다른 기기에서의 철회는 [운영 절차](analytics-operations.md)에 따라 확인한다.

### 분석 ID와 동의 버전

일반 행동은 HTTP V2로 보낸다. `identity_scope`는 행동 시점에 확인한 참여 범위다. 이 값이 달라도 같은 이메일이 기록될 수 있다. 시범 서비스 참여 설정 창의 노출·조작·동의·거절·닫기 이벤트는 처음 방문한 비회원의 [익명 안내 집계](#v65-참여-전-익명-안내) 외에는 수집하지 않는다. 이전 기록에 범위를 추정해 채우지 않는다.

|행동 당시 범위|분석에 쓰는 ID|
|---|---|
|`guest_app`|비회원이 현재 앱에 참여했다. 이 앱에서만 임시 기기 ID를 쓴다.|
|`guest_linked`|같은 브라우저 저장 공간에서 서비스별 비회원 참여가 모두 확인됐다. 참여 기간이 겹치는 동안에만 무작위 공통 `device_id`를 쓴다.|
|`member_app`|현재 앱에서만 참여가 확인됐다. 인증한 로그인 이메일을 `user_id`로 쓴다.|
|`member_linked`|같은 계정으로 두 앱에서 각각 참여한 기간이 겹친다. 동일한 로그인 이메일을 `user_id`로 쓴다.|
|`anonymous`|v65부터 처음 방문한 비회원이 참여를 결정하기 전의 안내 단계다. 페이지마다 새로 만든 임시 기기·세션 ID를 쓰고 `user_id`는 없다. 참여 후 ID와 연결하지 않는다.|

**비회원**의 안내 버전은 `guest-20261216-v5`다. 같은 출처의 같은 브라우저 저장 공간(`localStorage`)에서 참여한 앱마다 최대 24시간 적용한다. 탭을 닫아도 허용은 남을 수 있다. 비회원에게 `user_id`를 부여하지 않는다. 한 앱의 참여 철회·만료 시 공통 기기 ID 사용을 끝내고 계속 참여하는 앱에는 새 ID를 쓴다. 로그인하면 비회원 허용을 종료한다. 저장 공간이 다른 브라우저나 홈 화면 앱과 연결하기 위해 주소에 ID나 토큰을 붙이지 않는다.

**회원** 안내 버전은 `20261217-pilot-v2`다. Firestore의 `20261216`과 `20261216-pilot-v1` 문서는 변경 순번만 이어받는다. 각 앱에서 다시 동의한 회원에게만 적용한다. Firebase UID는 계정과 저장 기록의 기준으로 유지한다.

- Google이나 이메일 로그인으로 회원의 인증 이메일이 확인되면 앱 이벤트와 실험·가이드·설문 신호의 HTTP V2 최상위 `user_id`에 그 이메일을 보낸다. 로그인 입력란의 값은 사용하지 않는다. 이메일이 확인되지 않으면 회원 이벤트를 보내지 않는다.
- 사용자 프로필에서 이메일로 활동과 연결된 리플레이를 찾을 수 있다. 이메일을 이벤트 속성, 리플레이 본문, 히트맵, URL, 동의 문서나 분석용 로컬 저장소에 복사하지 않는다.
- 동일 이메일이면 참여 기간이 달라도 양쪽 프로젝트의 기록이 연결될 수 있다. Portfolio 비교 시 각 이벤트에 `identity_scope=member_linked`를 적용한다. 이메일 변경이나 가명 ID에서의 전환으로 한 사람의 활동이 여러 프로필로 나뉠 수도 있다. 전환 전후 통계는 기간과 앱 버전을 구분한다.

회원은 서버에서 참여를 확인한 뒤에만 분석을 시작한다. 활성 상태에서 50초 후 재확인하고 확인 요청을 시작한 때부터 최대 60초까지만 이전 결과를 사용한다. 재확인 실패, 계정 전환, 오프라인 전환, 유효기간 종료 시 일반 이벤트와 Replay·실험·가이드를 함께 멈춘다. 이 제한은 기록 보관이나 오프라인 플레이에 적용되지 않는다.

서비스별 동의 시각은 `since.golf`와 `since.baro`에 각각 보관한다. 서버가 기록한 시각은 동의 시각을 연장하지 않는다. 두 시각과 양쪽 동의가 확인된 기간에만 `member_linked`를 사용한다. 한쪽 시각이 없거나 만료되면 유효한 쪽은 `member_app`으로 수집한다.

동의 전 활동이나 오프라인·전송 실패로 누락된 행동을 소급 전송하지 않는다. 연결 이전의 ID를 병합하거나 비회원 활동을 회원 활동과 연결하지 않는다. 원본 UID, 그 밖의 계정 정보, 화면 텍스트, 입력값, 운동 수치, 링크와 자유 형식 속성은 제외한다. 조작·화면 ID는 허용 목록으로 제한한다.

같은 목적·항목 안의 새 버튼, 화면, 결과 이벤트는 기존 결정을 유지하고 허용 목록과 QA를 갱신한다. 목적·항목, 서비스 간 연결, 수령처·이전국, 보유기간 등 고지 범위가 바뀌면 적용 전에 해당 이용자의 안내·버전, 저장 및 서버 규칙을 검토하고 새 범위에 다시 동의받는다. 가상 광고 테스트에서는 앱 안의 팝업 노출과 버튼 선택, 닫기 등 실제 이용 반응만 확인한다. 마케팅 수신 등록, 문자·이메일·푸시 광고 발송, 구매처 연결, 상품 판매와 구매 전환 집계는 제외한다.

## 가입 전 방문과 문자용 링크

해당 앱의 모든 참여 항목에 동의한 뒤 현재 화면에서 측정을 시작한다.

- 일반 주소와 [문자용 공통 주소](https://crazydann.github.io/golfer_maker/?via=sms) 모두 로그인 없이 열린다. 문자용 주소는 모든 수신자에게 동일하다. 개인별 값이나 추가 매개변수를 붙이지 않는다.
- 앱 실행 방식의 구분으로, 처음 허용된 온라인 세션에서 쿼리가 정확히 `?via=sms` 하나이고 해시가 없을 때 주소를 정리하고 `entry_type=sms_link`로 분류한다. 나머지는 `unmarked`다. 다른 쿼리나 초대 주소는 수정하지 않는다. 정리할 수 없으면 일반 이벤트만 보내고 해당 쿼리 주소에서 리플레이와 실험은 제한한다.
- 기존 회원 ID 유무를 `visitor_type=guest` 또는 `member`로 구분한다. 비회원에게 회원 ID를 만들지 않는다. 두 속성은 현재 분석 세션의 이벤트에 붙고 타기팅을 위해 전달하지 않는다. 일반 주소로 새로고침하거나 사용자·세션을 바꾸면 문자 표식을 이어 붙이지 않는다.
- Amplitude에서 `service_opened`의 Event Totals를 `entry_type`과 `visitor_type`으로 나눈다. 실제 문자 클릭 수나 고유 수신자 수로 해석하지 않는다. 전달된 문자용 링크도 같은 값이다. 과거 버전의 이벤트에는 속성이 없다. 기존 일반 링크에는 유입원을 추정해 넣지 않는다.
- 첫 행동은 같은 세션에서 `service_opened` → `screen_viewed` → `control_activated` → `golfer_created` 순으로 확인한다. 동의 화면은 익명 안내 집계로만 보고 이 세션과 잇지 않는다. 가입이나 로그인으로 ID가 바뀐 전후를 임의로 연결하지 않는다.

### 참여 안내 직후의 서비스 시작

- `app_version=62.0`부터 현재 페이지에서 새로 참여 절차를 마치고 서비스가 활성화된 경우에만 해당 `service_opened`에 `entry_context=pilot_start`를 한 번 붙인다. 비회원은 유효한 기기 저장, 회원은 해당 계정의 서버 확인을 거친다. 유효한 설정을 다시 저장하거나 재접속해 복원한 경우에는 이 값을 붙이지 않는다.
- v64까지는 참여 화면을 기록하지 않았다. v65부터 처음 방문한 비회원의 결정 전 단계만 [익명 이벤트](#v65-참여-전-익명-안내)로 그때그때 보낸다. 회원과 거절·철회한 브라우저는 빠지므로 전체 방문자의 동의율이나 거절률은 계산할 수 없다. 철회와 삭제 문의는 분석에 남기지 않는다. 안내 중 행동을 모아 나중에 보내지 않는다. 같은 사람도 참여 기간이 지나 다시 시작할 수 있다. 속성이 없는 실행에는 이전 버전도 포함된다.
- Wave에서는 최근 7일간 첫 단계인 `service_opened`에만 `entry_context=pilot_start` 필터를 건다. 이 조건의 세션 중 첫 화면(`screen_viewed`)과 첫 조작(`control_activated`)에 도달한 비율을 `visitor_type`별로 본다. 같은 세션에서 시각이 같으면 `event_id`로 순서를 확인한다.
- 선수 생성 흐름은 이 세션 중 `creator_viewed`가 있는 세션을 분모로 삼고 이후 `golfer_created`가 있는 비율을 구한다. 기존 선수를 교체한 경우도 포함된다.

### 비회원 행동 분석용 Wave 요청문

> 최근 7일간 이 프로젝트의 `visitor_type=guest`인 모든 `service_opened`를 기준으로, 가입이나 로그인 없이 첫 화면과 첫 조작까지 간 세션을 집계해 줘. `entry_context`가 없는 실행도 포함해. 전체와 안내 직후 시작한 실행(`entry_context=pilot_start`)을 구분하고, 각 그룹에서 문자용 링크 실행(`entry_type=sms_link`)과 출처 미표시 실행을 나눠 줘. 실행 속성은 첫 단계에만 적용해.
>
> 같은 세션에서 `screen_viewed` → `control_viewed` → 같은 화면·같은 버튼의 `control_activated` 순으로 진행한 수와 비율을 보여 줘. 조작 없이 `page_exited`만 확인된 경우와 종료 신호가 없는 경우를 나눠 줘. 첫 조작 후 `golfer_created`가 확인된 세션 수를 알려 줘. 녹화 시작(`replay_started`)과 첫 전체 화면 전송(`replay_snapshot_sent`)이 확인된 세션 수도 각각 집계해 줘. 노출이 많은데 조작률이 낮은 화면 세 곳은 재생 가능한 리플레이로 원인을 검토해 줘.
>
> 포트폴리오에서는 `identity_scope=guest_linked`인 이벤트만 따로 보고, 같은 임시 기기 ID로 두 서비스에서 모두 활동한 경우를 양방향으로 집계해 줘. 각 앱에서 처음 확인된 행동과 두 번째 앱에서 이어진 행동을 요약해 줘. 첫 앱에서 연결 전에 발생한 `guest_app` 활동을 사후 결합하지 마. 두 앱의 분석 세션은 서로 다를 수 있어.
>
> 실제 사람 수나 링크 클릭 수로 환산하지 말고, 회원 세션과 연결하지 마. 표본 수와 확인할 수 없는 구간을 밝혀 줘. 리플레이 시작 신호만으로 실제 재생 성공을 단정하지 마.

## 이벤트 관리

`analytics/events.json`의 `defined`에는 실제 호출과 허용 목록이 모두 있는 243개 이름이 있다. v65의 공식 SDK 표준 이벤트 11종, 참여 전 익명 안내 6종, 기능 플래그는 같은 파일의 `automatic`에 따로 정의하며 243개에 포함하지 않는다. 배포와 실제 수신은 따로 확인한다. `planned` 32개는 검토 중인 앱 이벤트 후보로 이 테스트의 수집 범위에서 제외한다. 실험과 가이드·설문은 SDK 기본 이름을 사용하고 설문 응답의 HTTP 결과만 별도로 측정한다. 화면에 없던 광고의 노출이나 권한 없는 계정 동작을 집계하지 않는다. `proposedProperties`는 후보이고 허용 속성은 `analytics/properties.json`에 정의한다.

- `service_opened`는 페이지에서 처음으로 전송에 동의한 상태가 확인된 시점이다. `session_started`는 새 페이지와 30분 이상 활동이 없던 뒤 첫 활동에 기록한다. 연결한 비회원의 공통 기기 ID는 여러 세션에 나타날 수 있다. 회원 유지율, 비회원 세션 수, 연결된 임시 기기 수를 분리한다.
- `screen_viewed`와 `screen_exited`는 화면이 실제 전환될 때 기록한다. 같은 화면의 재렌더링을 반복 집계하지 않는다. `control_activated`는 사용자가 조작한 사실만 기록한다. 시간이 지났어도 받지 않은 훈련과 실제 수령을 구분한다.
- `replay_started`는 캡처 시작과 SDK 연결 ID를 확인한 시점이다. 참여 후 측정 대상 세션의 100%가 목표다. 원격 중지·표본 비율·최소 길이·타기팅과 실제 재생은 따로 확인한다. [가림 범위와 SDK 빌드](../tools/replay-sdk/README.md)를 참고한다. 쿼리나 초대 코드가 있는 주소, 인증 폼과 개인 기록은 리플레이에서 제외한다. SDK와 원격 가림 단계 누락 시 `light`를 사용해 일반 안내 문구와 공개 조작 상태를 표시한다. 이메일·전화번호 가림 해제 예외는 없다.
- 가상 광고 팝업이나 새 실험이 추가될 때 요청·실제 노출·반응을 구분한다. 가이드·설문 SDK가 직접 보내는 이벤트가 있는지 먼저 대조한다.

### v65 공식 SDK 자동 수집

`app_version=65.0`부터 참여가 유효한 세션에서 공식 Browser SDK(lite 2.55.1)와 자동 수집·마찰·웹 성능·네트워크·메인 스레드 플러그인을 메모리에서만 실행한다. SDK는 이벤트를 만들기만 하고 자체 목적지 플러그인으로 넘긴다. 실제 전송은 기존 HTTP V2 전송부가 동의·계정·세션·화면을 다시 확인한 뒤 맡는다. SDK의 쿠키·로컬 저장·미전송 이벤트 보관·원격 설정을 끄고 기기 정보·언어·플랫폼·IP를 보내지 않는다. 기존 앱 이벤트의 이름·속성·시점은 바꾸지 않는다.

|이벤트|발생 시점|읽는 법|
|---|---|---|
|`[Amplitude] Page Viewed`|서비스 시작과 화면 전환|`Page URL`은 `screen_id`에 대응하는 가상 주소다. 실제 주소의 쿼리와 해시는 보내지 않는다. `screen_viewed`와 같은 전환이므로 합산하지 않는다.|
|`[Amplitude] Element Clicked`·`Element Changed`|공개 조작 요소의 클릭과 선택 변경|`control_activated`와 같은 탭이 함께 기록될 수 있다. 등록된 조작이 없는 클릭을 찾는 데 쓴다. SDK는 누른 뒤 잠시 후 이벤트를 만들지만 전송부가 누른 시각과 그때의 화면으로 되돌려 `screen_id`·`Page URL`이 같은 탭의 `control_activated`와 맞는다. 요소 문구, 링크, 입력값은 없다.|
|`[Amplitude] Viewport Content Updated`|첫 노출을 모았을 때, 모은 경로가 18,000자에 이를 때, 페이지를 떠날 때, 실제 주소가 바뀔 때 묶어서|`Element Exposed`는 허용한 ID·클래스로만 만든 경로이며 가린 영역과 그 안의 요소는 넣지 않는다. 이 앱은 화면을 바꿔도 주소가 그대로라 첫 묶음 뒤 여러 화면에서 새로 보인 요소가 한 이벤트에 쌓이고 보내는 순간의 화면으로 기록된다. 그 묶음은 대개 페이지를 떠날 때 보내므로 2 KiB를 넘으면 페이지와 함께 취소될 수 있고, 모바일 브라우저는 떠나는 시점을 알리지 않는 경우가 많다. `Max Page X/Y`는 창 스크롤이라 앱 안쪽 스크롤을 반영하지 않는다. 화면별 노출은 절반 노출 기준인 `control_viewed`·`content_viewed`, 깊이는 `scroll_depth_reached`로 본다.|
|`[Amplitude] Rage Click`·`Dead Click`·`Error Click`·`Thrashed Cursor`|반복 클릭, 반응 없는 클릭, 클릭 직후 오류, 커서 반복 이동|마찰 위치 후보다. 같은 화면의 리플레이와 완료 이벤트로 원인을 확인한다.|
|`[Amplitude] Web Vitals`|탭이 처음 숨겨질 때 확정된 LCP·FCP·INP·CLS·TTFB|페이지를 닫는 순간에는 전송되지 않을 수 있고 브라우저가 측정하지 못하는 지표는 빠진다. `performance_measured`와 따로 본다.|
|`[Amplitude] Network Request`|상태 0 또는 400~599로 끝난 요청|앱 주소는 경로까지, 외부 주소는 출처만 남긴다. 헤더와 본문은 보내지 않는다. Amplitude 수집 요청은 제외한다.|
|`[Amplitude] Main Thread Block`|화면을 멈춘 긴 작업|`Main Thread Block` 접두사의 시간 속성으로 지연 구간을 본다. 스크립트 주소와 함수 이름은 보내지 않는다. Chromium 계열 브라우저에서만 생기고 Safari에서는 없으므로 브라우저 비중이 다른 기간을 비교할 때 주의한다.|

- 숨긴 탭(Web Vitals 제외), 참여 확인 전후, 보호 영역에서는 보내지 않는다. 30분 이상 활동이 없던 뒤의 첫 클릭은 새 세션만 시작하고 버린다. `Rage Click`은 첫 클릭 때의 화면, `Dead Click`·`Error Click`은 직전 입력 때의 화면으로 기록한다. 마찰 위치는 같은 화면의 리플레이로 확인한다. 비밀번호·숨김 입력, 편집 영역, 폼, 계정·참여 설정 등 가린 영역은 클릭과 노출 모두 요소 단위로 제외한다.
- 탭이 숨겨진 동안이나 페이지를 떠나는 중에 만든 자동 이벤트는 페이지가 닫혀도 이어지는 요청(keepalive)으로 보낸다. 최초 진입·조작 신호와 같은 2 KiB 공용 여유 안에서만 쓰고 넘치면 일반 요청으로 시도한다.
- 운영자가 기능 플래그 `pilot-autocapture-stop`을 `on`으로 배정하면 해당 세션의 자동 수집이 멈춘다. 기존 앱 이벤트와 리플레이는 유지한다.
- 이벤트 이름과 허용 필드는 `analytics/events.json`의 `automatic.standard`에 있다. 등록하지 않은 필드는 전송 전에 버린다. 번들은 `tools/analytics-sdk`에서 만든 `vendor/amplitude/analytics.js`와 `flags.js`다.

### v65 참여 전 익명 안내

처음 방문한 비회원에게 참여 안내가 열리면 결정하기 전 단계만 익명으로 집계한다. 페이지마다 새로 만든 임시 기기·세션 ID를 메모리에만 두고 `user_id`, 기기 정보, IP는 보내지 않는다. `visitor_type`과 `identity_scope`는 `anonymous`, `screen_id`는 `pilot_notice`다. 동의하면 새 기기·세션 ID로 서비스를 시작하므로 참여 후 기록과 연결되지 않는다.

|이벤트|발생 시점|속성|
|---|---|---|
|`pilot_notice_viewed`와 `[Amplitude] Page Viewed`|안내 창이 열려 보일 때마다 한 번|Page View는 `pilot_notice` 가상 주소|
|`pilot_notice_choice_changed`|항목을 선택하거나 해제함|`choice_id`(`all`·`terms`·`stats`·`replay`·`engage`·`marketing`·`link`·`age`·`overseas`), `checked`|
|`pilot_notice_blocked_tap`|필수 항목이 빠진 채 참여 버튼을 누름|`missing_count` 1~8|
|`pilot_notice_decided`|참여하기 또는 참여하지 않기를 누름|`decision`=`accepted`·`declined`|
|`pilot_notice_exited`|결정 전에 탭을 숨기거나 페이지를 떠남|`page_state`=`hidden`·`cached`·`unloaded`|

- 회원, 이 브라우저에 거절·철회 기록이 있거나 확인할 수 없는 경우, 오프라인, 유효한 참여가 남은 경우에는 측정하지 않는다. 같은 사람의 재방문을 구분할 수 없으므로 측정된 안내 열림 중 결정 비율로만 해석한다.
- `accepted`는 참여 버튼을 누른 사실이다. 실제 참여 시작은 같은 페이지의 `service_opened`(`entry_context=pilot_start`)로 따로 확인하며 두 기록을 ID로 잇지 않는다.
- 안내 창과 결정 전 앱 화면은 리플레이로 기록하지 않는다. 안내 중 행동을 모아 두었다가 참여 후 보내지 않는다.

### v65 기능 플래그

실험·가이드·설문을 포함한 참여가 확인된 세션에서만 Experiment 클라이언트를 메모리 저장소로 시작한다. 평가 요청(`api.lab.amplitude.com`)에는 추적 제외를 붙이고 쿠키를 보내지 않는다. 배정에는 가명 ID를 쓴다. 기본값이 아닌 배정을 처음 쓸 때 세션당 한 번 `$exposure`(`flag_key`, `variant`, 있으면 `experiment_key`)를 보낸다. 현재 플래그는 자동 수집 중지용 `pilot-autocapture-stop` 하나다. 평가 요청에는 주소가 들어가지 않으므로 리플레이와 웹 실험을 제한하는 쿼리 주소에서도 이 중지 스위치를 확인한다. 플래그가 없거나 평가에 실패하면 기본 동작을 유지한다.

### v64 수집 품질과 분모

- 화면 노출은 일반 HTTP 요청으로 보낸다. 최초 진입과 조작 신호에 쓰는 `keepalive`는 처리 중인 본문의 합계 2 KiB 이내로 제한하고 나머지는 일반 요청으로 보낸다. 탭이 숨겨질 때와 페이지를 떠날 때 보내는 두 종료 신호의 전송 여유를 남긴다. 실제 종료 시 브라우저가 요청을 취소할 수 있다. 강제 종료를 모두 집계한다고 가정하지 않는다.
- 회원은 참여 상태를 재확인하는 도중 기존 확인이 만료되거나 통신 오류가 생기면 전송을 중단한다. 일시 오류에는 화면이 보이고 계정이 유효할 때 2초·8초·30초 간격으로 최대 3회 다시 확인한다. 동일 회원의 참여 범위가 유지되고 마지막 활동에서 30분 미만이면 한 세션으로 복귀한다. 재확인 전 활동은 다시 보내지 않는다.
- 비회원의 임시 기기 연계는 앱별 참여와 실제 화면 이용을 모두 확인한다. 숨긴 탭이 다른 앱의 변경을 받았다는 사실만으로 실행·녹화를 시작하지 않는다. 기기와 회원을 이어 붙이지 않는다.
- 실험과 가이드 SDK 신호에는 허용된 공개 화면의 `screen_id`만 붙인다. `$impression`은 변경 적용 신호다. 해당 요소의 노출은 같은 화면에서 `control_viewed` 또는 `content_viewed`와 대조한다. 대응하는 요소가 없으면 가시 여부는 미확인이다. `[Guides-Surveys] Survey Submitted`는 제출 행동이다. 별도의 `survey_response_delivery`는 검증된 요청에서 확인한 HTTP 2xx를 `succeeded`, 통신 오류와 그 밖의 응답을 `failed`로 기록한다. 최종 저장과 집계는 운영 프로젝트에서 별도 확인한다.
- 훈련 종목, 온라인 홀, 니어핀 시도, 미니게임 단계와 프로숍 분류가 바뀌면 새로 보이는 부분을 다시 센다. 화면에 남은 고정 메뉴는 한 번만 센다. 같은 훈련의 수령 가능 상태는 다시 그려도 한 번만 기록한다. 개인 훈련이 여러 개 진행될 수 있어 시작과 수령을 일대일로 연결하지 않는다. 공개 퀴즈 문항은 `lesson`, 여행 니어핀은 `trip_near`로 나눈다. 복습 화면과 비공개 순위표 내용은 히트맵에서 제외한다.

### v64 첫 화면과 리플레이 전송 확인

Wave에서 `app_version=64.0`의 최근 7일을 선택한다. 프로젝트 안에서 `device_id`와 `session_id`가 같은 이벤트를 한 세션으로 묶고 `visitor_type`별로 나눈다. `session_started`가 있는 세션을 분모로 삼아 아래 각 신호가 확인된 세션 수와 비율을 구한다. 긴 비활동 후 다시 시작한 세션까지 보려면 `service_opened`가 없는 경우도 포함한다.

| 확인할 항목 | 판정 기준 |
|---|---|
| 첫 화면 | `performance_measured`의 `metric_id=first_screen`은 참여가 확인된 세션 시작부터 첫 `screen_viewed`를 감지하기까지의 시간이다. 페이지 로딩 전체나 참여 안내에 걸린 시간은 알 수 없다. |
| 녹화 시작 | `replay_started`는 SDK가 현재 세션의 연결 ID를 반환한 경우다. 로딩 중에 보낸 첫 이벤트에는 ID가 없을 수 있다. `replay_unavailable` 이후 시작에 성공한 세션은 복구로 구별한다. |
| 첫 전체 화면 전송 | `replay_snapshot_sent`는 같은 녹화에서 연결 ID와 전체 화면 요청의 첫 HTTP 2xx 응답을 모두 확인하면 세션당 한 번 센다. 시작만 확인된 세션, 전송까지 확인된 세션, 실제로 재생해 본 표본을 분리한다. 신호 누락만으로 전송 실패를 단정할 수 없다. |

`performance_measured`와 `replay_snapshot_sent`의 `duration_band`는 세션 시작 기준 1초 미만(`under_1s`), 1초 이상 3초 미만(`1_to_3s`), 3초 이상 10초 미만(`3_to_10s`), 10초 이상(`10s_plus`)이다. 첫 화면 표시가 늦은 세션과 전체 화면 전송만 늦은 세션을 나눠 본다.

**노출과 스크롤**

- `content_viewed`는 [등록한 구역](../analytics/properties.json)의 `section_id` 90종으로 나눈다. 같은 동작이 여러 줄에 반복되면 `control_viewed`도 실제로 보인 자리마다 센다. 자리 번호와 문구는 보내지 않는다. 이전 버전과 비교할 때는 노출 건수와 노출이 한 번 이상 있었던 세션 수를 나눠 본다.
- `scroll_depth_reached`의 `depth_pct`는 전면 화면의 스크롤 가능 거리에서 도달한 25·50·75·100% 구간이다. 한 번에 이동해도 통과한 구간마다 한 번 기록하고 화면 전환 시 초기화한다. 스크롤할 필요가 없는 화면과 깊이 신호가 없는 세션을 이탈로 분류하지 않는다. 히트맵 좌표와 별개로 집계한다.
- 훈련 단계(`training_progress`), 친구 목록(`friends_list`), 전체 골퍼 카드(`golfer_card`), 경기 상태(`online_status`)를 따로 본다. 미니게임과 프로숍은 `club_job_control_viewed`에서 `club_job_action`까지 같은 `job_control`로 비교한다. 비활성 노출도 포함하므로 이를 모두 실행 기회로 보지 않는다.
- 18홀 참가비 부족 안내가 절반 이상 보이면 `interaction_blocked`다. 멤버십 초기화나 계정 조회 실패가 열린 창에 표시되면 `operation_failed`다. 두 신호 모두 인증 실패와 구별한다.

**계정 흐름**

- `auth_screen_viewed`는 로그인 안내 표시, `auth_started`는 인증 시도다. `intent`로 Google(`google`), 이메일 로그인(`email_login`), 이메일 가입(`email_signup`)을 구분한다. `auth_finished`의 `outcome=failed`와 `cancelled`는 게스트 상태에서 확인된 실패와 취소다.
- `outcome=succeeded`는 직접 로그인한 기존 참여 회원의 접근을 서버에서 확인한 뒤 회원 세션에서만 기록한다. 자동 복원과 신규 참여는 제외한다. 인증 전후의 ID를 연결하거나 시도 수에서 실패를 빼 가입자 수를 추정하지 않는다. 참여 확인 전 행동은 소급하지 않는다.
- `password_reset_requested`의 `outcome`은 재설정 요청의 처리 결과(`succeeded`·`failed`)다. 계정 존재나 메일 수신 여부는 알 수 없다. `logout_requested`는 로그아웃 요청만 센다. 계정 전환 뒤에는 완료 여부를 전송하지 않는다.
- `nickname_checked`는 참여 회원이 닉네임을 바꾸는 화면에서 현재 입력에 대한 검사 결과가 나왔을 때만 센다. 중복과 조회 실패는 모두 `failed`다. 저장 결과는 `nickname_changed`와 `nickname_change_failed`, 초대 수신 설정 저장 결과는 `invitation_preference_saved`와 `invitation_preference_failed`로 확인한다. 닉네임과 설정값은 보내지 않는다.

### 히트맵 확인

히트맵은 `app_version=49.0`부터 지원한다. 배포 확인 작업 또는 저장소 루트에서 `node product-standards/live-config.mjs`를 실행해 `enabled=true`와 `heatmaps=true`를 확인한다. `settings unavailable`은 조회 실패를 뜻한다. `heatmaps=false`이면 프로젝트의 Heatmaps 수집 설정과 사용 권한을 확인한다. 이 검사는 설정만 읽고 데이터를 전송하지 않는다.

1. Amplitude에서 **mk-demo-golfer-maker** 프로젝트를 선택한다. Session Replay 녹화가 켜져 있고 원격 설정이 `sr_interaction_config.enabled === true`인지 확인한다.
2. 배포 후 온라인에서 시범 참여에 동의한 계정이나 비회원으로 새 세션을 시작한다. **하루 일정**에서 **주간 훈련**을 누르고 화면을 스크롤한 뒤 하루 일정으로 돌아온다.
3. 같은 프로젝트의 **Heatmaps**에서 새 세션이 포함된 기간을 지정하고 **URL → 정확히 일치**로 [화면별 보고서 주소](../tools/replay-sdk/README.md#히트맵)를 선택한다. 클릭맵에서 누른 위치, 선택자에서 공개 요소, 스크롤맵에서 화면별 도달 깊이를 확인한다.

v64에서 공개 퀴즈와 여행 니어핀을 구분해 25개 화면의 히트맵을 지원한다. 보호 영역은 계속 제외한다. 이전 세션은 소급 집계하지 않는다. 실제 수신 여부는 새 리플레이와 히트맵에서 각각 확인한다. `replay_started`는 녹화 시작을 뜻한다.

### v60 Wave 판독 기준

`mk-demo-golfer-maker`에서 `app_version=65.0`을 선택하고 같은 기간에 관측한 세션을 `visitor_type=guest`와 `member`로 나눠 본다. 각 단계의 세션 수와 분모를 함께 적는다. 회원가입 전후를 연결하거나 게스트 기기 수로 사람 수를 추정하지 않는다.

|질문|판독 기준|
|---|---|
|무엇이 보였나|앱 이벤트의 `screen_id`는 확인된 화면이다. `screen_viewed`만으로 홈 대표 버튼 노출을 추정하지 않는다. `content_viewed`는 `section_id`로 정한 구역이나 목록 항목, `control_viewed`는 조작 요소의 노출이다. 요소 면적의 절반 이상이 화면에 들어왔을 때 기록한다. 버튼은 노출 검사 전에 실제 조작으로 확인된 경우에도 센다. 같은 화면이 전면에 있는 동안 같은 위치와 상태의 같은 동작은 한 번만 센다. 다른 화면에서 돌아오거나 백그라운드에서 복귀하면 다시 측정한다.|
|어디를 눌렀나|`control_activated`는 실제 조작이다. `control_viewed`와 `screen_id`, `action_id`, `surface`를 맞춘다. 위치는 홈 대표 버튼(`home_primary`), 홈 카드의 다른 버튼(`home_other`), 내비게이션(`navigation`), 창(`dialog`), 일반 화면(`screen`)으로 구분한다. `control_state=disabled`는 비활성 노출이다.|
|빨간 점을 눌렀나|`has_dot`은 빨간 점 표시 여부다. `opportunity_selected`는 빨간 점이 있는 메뉴를 열어도 발생한다. `control_activated`와 더하지 않는다. 빨간 점 없는 여행 추천(`do:storyPlay`)의 실행은 조작과 후속 화면으로 확인한다. v59까지 비어 있던 속성은 추정하지 않는다.|
|무엇을 완료했나|일정 확인(`do:step`) 직후 `schedule_slot_completed`가 있으면 홈에 그대로 있어도 일정 한 칸을 완료했다. 성공 기록이 없으면 저장 실패와 Replay를 확인하고 원인이 불명확하면 미확인으로 남긴다.|
|언제 나갔나|`session_backgrounded`는 화면이 숨겨진 시점, `session_resumed`는 같은 세션 복귀, `page_exited`는 브라우저가 페이지를 떠나는 신호를 보낸 시점이다. `page_state=cached`는 복귀할 수 있다. `unloaded`에도 새로고침이 포함될 수 있다. 두 이탈 신호를 더하지 않는다. 강제 종료나 통신 중단으로 마지막 신호가 없을 수 있다.|

홈에서 구역별로 `section_id`를 나눈다. 오늘의 활동(`today`), 골퍼(`golfer`), 활동 목록(`activities`), 함께하기(`play_together`), 클럽 활동·연습(`practice`), 더보기(`more`)다. 구역 노출을 그 안에 있는 모든 버튼의 노출이나 내용을 읽었다는 뜻으로 해석하지 않는다.

v60에서 조작 ID 19개를 추가했다. 스윙 스튜디오(`screen_id=swing_studio`)의 재생·배속·구간 이동, 다시 치기(`screen_id=retake`)의 조절·샷, 외모 조절, 샷 분석, 다시 보기(`do:storyReplay`), 취소(`do:cancel`) 등이 포함된다. 조절한 값이나 화면 문구는 보내지 않는다. 이전 버전에서 일반 창(`dialog`)으로 묶였던 화면을 비교할 때는 이 분류 변경을 고려한다.

보호된 가입·로그인 양식은 입력을 읽지 않고 열린 화면만 구별한다. `email_signup`, `email_login`, `email_recovery`, `external_browser_help`는 각 화면의 진입을 뜻한다. 인증 요청과 성공은 별도 단계다.

HTTP V2 최상위 `event_id`는 현재 세션 안에서 1부터 증가한다. 같은 밀리초에 발생한 조작과 결과는 네트워크 수신 순서보다 이 번호를 우선한다. 재전송에도 `insert_id`와 `event_id`를 그대로 쓴다. 다른 세션과 연결할 식별자로 쓰지 않는다.

**홈 첫 행동을 진단하는 순서**

1. `screen_id=home`, `surface=home_primary`, `control_state=enabled`인 첫 `control_viewed`가 있는 세션을 분모로 둔다. `season_origin=restored`는 페이지를 열 때 저장된 시즌을 불러온 경우다. 새로 골퍼를 만든 세션(`new`)과 따로 집계한다. 이 값으로 개인의 방문 이력을 추정하지 않는다.
2. 같은 세션에서 같은 버튼을 누른 비율과 그중 실제 행동을 마친 비율을 나눠 본다. 대표 버튼이 바뀌기 전의 첫 노출과 조작을 짝짓고, 이후 동작별 완료 이벤트를 대조한다. 노출은 묶어서 전송하므로 수신 순서 대신 이벤트 시각을 쓴다. 조작으로 노출을 확인한 경우에는 두 시각이 같을 수 있다. 다른 메뉴로 같은 행동을 한 세션도 별도로 확인한다.
3. 입문 미션은 첫 노출에서 `intro_state=incomplete`인 세션만 대상으로 한다. `intro_mission_completed`는 과제 하나의 첫 달성이고 `intro_reward_claimed`는 세 과제 완주 보상이 반영된 시점이다. 비교 집단과 관측 기간이 다른 비율을 직접 비교하지 않는다.

**Replay와 전송 상태**는 [운영 점검](analytics-operations.md#v60-누락과-중복-점검)에서 대조한다. `replay_unavailable`은 주소 등 실행 제한(`restricted`)과 시작 확인 불가(`unavailable`)를 구분한다. 백그라운드와 페이지 이탈 시점의 `replay_state`에는 연결 확인(`ready`), 시작 중(`starting`), 비활성(`off`)도 포함한다.

**일반 앱 이벤트 전송**에서는 같은 시점의 노출을 최대 16건씩 묶는다. 화면이 보이는 동안 일시적인 통신 실패, HTTP 429, 5xx가 발생하면 같은 권한과 세션을 확인한 뒤 동일한 `insert_id`로 한 번 더 시도할 수 있다. 실험·가이드 SDK 신호와 설문 응답의 처리 결과는 같은 허용 화면과 SDK가 유효할 때만 한 번 재시도한다. 가상 광고 실행 조건은 재전송하지 않는다. 실패한 내역을 기기에 쌓아 다음 방문으로 넘기지 않는다.

### v59 게스트 가입 절차 안내

참여가 유효한 게스트에게 브라우저 저장 공간별로 한 번 가입 방법을 안내한다. 기존 대결 화면의 `membership_offer_viewed`와 `membership_offer_opened`는 별도 집계한다. 동의 창에서 누르는 버튼과 인증 양식의 입력은 수집하지 않는다.

|관심 행동|판단 기준|
|---|---|
|가입 안내를 봤나|안내가 실제로 보이면 `signup_guide_viewed`다. 화면 분류는 `screen_viewed`의 `screen_id`로 본다. 일반 안내는 `signup_guide`, 외부 브라우저가 필요한 경우는 `signup_guide_external`이다. 특정 메신저나 외부 이동 완료를 뜻하지 않는다.|
|어떤 경로를 선택했나|안내에서 멤버십으로 이동하면 `signup_guide_started`, 게스트로 계속하거나 안내를 직접 닫으면 `signup_guide_dismissed`다. 버튼 조작은 `control_activated`의 `action_id` 값 `do:memberGuideStart`, `do:memberGuideLater`로 확인한다. 조작 건수와 결과 건수를 더하지 않는다.|
|인증을 시도했나|`auth_screen_viewed`에는 외부 브라우저 사용 안내도 포함된다. 실제 로그인·가입 요청은 `auth_started`다. 게스트의 `auth_finished`에는 취소와 실패만 포함한다. v63부터 기존 참여 회원의 직접 로그인 성공은 회원 세션에서 따로 센다.|

7일 동안 `visitor_type=guest`를 적용하고 가입 안내가 노출된 세션 중 같은 세션에서 멤버십으로 이동한 비율을 본다. `entry_type`과 안내 화면별 차이를 비교한다. 안내를 닫은 뒤 선수 생성이나 샷 결과에 도달한 세션도 확인한다. 세션이 바뀌면 이후 행동을 이전 세션으로 소급하지 않는다. 회원이 별도로 참여한 뒤의 `membership_activated`는 따로 집계하며 게스트와 연결해 개인별 가입 전환율을 계산하지 않는다.

### v55 개인 기기에서 이메일로 가입하기

- 게스트가 연결을 선택하고 이메일 가입을 요청하면 `guest_season_link_requested`를 기록한다. 인증 메일 재발송, 인증 상태 새로 확인, 닉네임 입력으로 같은 요청을 다시 세지 않는다. 등록 직전에도 선택을 바꿀 수 있으므로 이 값을 이전 성공 건수로 쓰지 않는다. 기존 v54에서 이메일 가입 양식으로 넘어가며 연결 선택이 풀렸던 구간과 구분한다.

### v54 행동 수집 검증

동의가 유효한 게스트와 회원을 각각 확인한다. 등록된 이름 전체에 대해 HTTP V2의 허용 속성, 참여 전 차단, 철회 후 차단, 비회원의 사용자 ID 생략을 자동 검사한다. 보호 화면의 입력이나 초대 원문은 읽지 않는다. 아래는 앱이 신호를 보내는 조건이다. 전송 검사는 운영 프로젝트의 실제 수신을 보장하지 않는다.

|행동|측정 기준|
|---|---|
|홈 화면에 추가|앱 안의 설치 도움말이 실제 보이면 `install_prompt_viewed`를 보낸다. 브라우저 설치 요청에 대한 수락·닫기·실패는 `install_prompt_resolved`와 `decision`으로 확인한다. 실제 홈 화면 재실행은 `standalone_opened`로 본다.|
|환경 설정|큰 글씨와 스윙 자동 재생은 저장 후 `setting_changed`에 `setting_id`와 `option_id`를 보내고, 저장 실패 시 `setting_save_failed`를 보낸다. 운영체제의 접근성 설정은 수집하지 않는다.|
|앱 재개|30분 뒤 첫 동작이 미니게임이나 캔버스여도 새 `session_started` 뒤에 집계한다. 같은 페이지에서 `service_opened`는 반복하지 않는다.|
|선수 생성|허용된 상태로 생성 화면이 실제 보이면 `creator_viewed` 한 번, 최초 생성·교체를 기기에 저장하면 `golfer_created`를 보낸다. 실패한 저장은 `season_save_failed`로 센다.|
|로그인|골퍼 연결을 선택하고 로그인 요청을 보내면 `guest_season_link_requested`를 보낸다. 계정에 복사됐다는 의미는 없다. 인증 시도는 `auth_started`, 같은 게스트 상태에서 취소나 인증 실패가 확인된 경우에만 `auth_finished`에 `outcome=cancelled` 또는 `failed`를 넣는다. 게스트 경기 안내와 인증 후 백업 오류는 제외한다.|
|회원 전환|회원 참여 확인 시에도 같은 카드가 보이면 `member_card_viewed`를 한 번 센다. 신규 환영 카드만 `membership_activated`를 함께 센다. 인증 시도에서 실패를 빼서 가입 성공을 추정하거나 이전 게스트와 회원을 연결하지 않는다.|
|대결|유효한 릴레이 초대도 `invite_opened`에 포함한다. 3홀의 `match_created`·`match_joined`는 서버 확인, 그 뒤 기기 확정 실패는 `match_save_failed`로 구분한다. 이 경우 `match_entry_failed`는 보내지 않는다. 18홀 주최자 취소는 서버 응답 후 `arena_cancelled`로 집계한다. 참가비 환불·상대 거절과 구분한다.|

### v53 전송 검증

- v53 이전에는 완주 후 목록 이동만으로도 점수를 보낼 수 있었다. v53에서는 보내기 버튼을 누르고 서버 응답을 확인할 때만 `arena_score_sent`가 발생한다. 이전 버전과 제출률을 비교할 때 이 차이를 표시한다. `tour_round_completed`는 기기에서의 완주다.
- 기기 저장에 실패한 구매·훈련·주특기 등록은 `season_save_failed`만 기록하고 다시 시도해 저장하면 성공을 기록한다. 명시적으로 기기 기록을 택한 충돌 해결도 실제 계정 저장 요청마다 `cloud_save_started`와 응답 결과를 기록한다. 동기화 중 추가 저장은 후속 요청이 될 수 있다.
- 전체 골퍼는 최근 갱신순으로 시작한다. 추가 페이지 읽기에 실패한 경우에도 `golfer_directory_failed`를 기록한다. 더 보기 조작은 `do:golfMore`로 구분한다. 동의 확인 중 표시된 공개 안내는 확인 후에도 현재 보이는 경우에만 노출로 기록한다.

홈 화면 앱과 브라우저의 재접속은 동의 후 `service_opened`의 `app_version`과 `display_mode`로 구분해 본다. 자동 갱신으로 새 페이지가 열리면 실행이 한 번 더 집계될 수 있다. 같은 페이지에 복귀한 `session_resumed`와 합산해 고유 방문 수로 해석하지 않는다. 설치 확인과 다운로드 완료는 브라우저 QA에서 검증한다.

앱 이벤트와 Web Experiment, Guides & Surveys 신호, SDK 표준 이벤트, 익명 안내와 `$exposure`의 HTTP V2 이벤트 최상위에 `app_version=65.0`을 넣는다. 기존 분석 참여 조건을 유지한다. 공개 골퍼 등록은 회원이 직접 결정하며 분석 참여와 분리한다. 릴리스 값은 가이드 대상 조건으로 보내지 않으며 과거 누락값을 추정하지 않는다.

전송 직전에 동의와 계정, 세션, 온라인 상태를 다시 확인하고 신호별로 허용한 필드명과 형식, 값만 통과시킨다. 리플레이 연결에는 현재 세션에서 확인된 SDK 값만 허용한다. 합성 시험 요청은 `insert_id`로 대조한다. 영구 일련번호를 저장하지 않으며 전송하지 못한 이벤트를 다른 계정에 넘기지 않는다.

### 선수 상태와 일정

홈이나 성장 화면에서 `do:playerStats`를 누르면 `player_stats_viewed`와 `screen_id=player_stats` 진입을 확인한다. 전자는 메뉴를 실제로 연 횟수이고 후자는 화면 전환 횟수다. 합산하지 않는다. `do:statsPreview` 탭 중 다른 훈련·휴식으로 미리보기가 바뀌었을 때만 `activity_previewed`를 보낸다. 선택한 활동과 예상 수치는 보내지 않는다.

같은 화면의 `do:set` 뒤 `schedule_changed`까지 도달하면 일정 저장 성공이다. 실패는 `season_save_failed`로 본다. 예정된 일정으로 돌아간 조작은 `do:toSlot`으로 구분한다. v49부터 홈 등에서 같은 ID를 사용하는 기존 조작도 잡히므로 `screen_id`를 함께 본다. 일정 저장과 이후 `schedule_slot_completed`는 서로 다른 행동이다. 화면 닫기와 다른 메뉴 이동을 미리보기 취소로 추정하지 않는다.

### 친구 관리와 18홀 승부

친구 명단과 비교는 `social`, 대결은 `arena_hub` 목록·`arena_setup` 참가 조건·`arena_detail` 경기 상세로 구분한다. 화면 전환과 `control_activated` 조작을 서버 응답과 구분한다. 목록 진입에는 불러오는 화면과 비회원 안내도 포함한다. 대결 목록의 가입 버튼은 `do:member`로 기록하고 로그인 폼 내부는 제외한다.

|관심 행동|판단 기준|
|---|---|
|친구 관리|고정만 보기와 전체 보기 전환은 `friend_filter_selected`다. 고정·해제의 기기 저장 성공은 `friend_pin_changed`, 실패는 `friend_pin_save_failed`다. 최근 만난 골퍼와 전체 순위 펼치기·접기는 각각 `do:socialRecent`, `do:arenaRanks`다.|
|실력 비교|공유 또는 해제 요청이 저장되면 `arena_stats_shared` 또는 `arena_stats_hidden`이다. 비교표가 절반 이상 보이면 `friend_comparison_viewed`를 화면당 한 번 기록한다. 친구 카드 진입과 구분한다.|
|참가비와 개설·참가|참가비 차감 뒤 개설·참가 응답까지 확인되면 `arena_reserved`다. 그중 친구 또는 공개 골퍼를 지정한 초대 등록은 `arena_invited`, 일대일 모집에 합류한 참가자는 `arena_matched`도 기록한다. 세 건수를 더하지 않는다.|
|정규 라운드|대결 준비·시작·기기 완주는 기존 `tour_setup_viewed` → `tour_round_started` → `tour_round_completed`에서 `tour_type=duel` 일대일과 `weekly` 주간 대회로 구분한다. 홀·샷·퍼팅·재개·복기는 기존 투어와 합산된다.|
|기록 전송과 정산|완주한 점수 전송 성공은 `arena_score_sent`다. 두 사람이 완주한 일대일의 기기 정산은 `arena_settled`의 `result_band=win\|tie\|loss`다. 주간 대회 보상을 기기에 저장하면 `weekly_reward_claimed`다.|
|거절·취소·반환|초대 거절 확정은 `arena_declined`, 취소 요청은 `do:arenaCancel`이다. `arena_refunded`는 미완주·만료나 참가 실패 후에도 발생할 수 있는 기기 반환이다.|
|오류|기기 저장 오류는 `arena_save_failed`, 대결 요청 또는 후속 갱신 처리 실패는 `arena_sync_failed`다. 한 조작의 저장·동기화·시즌 오류가 함께 잡힐 수 있다.|

정산은 다음 접속 때 여러 건이 함께 처리될 수 있다. 두 사람이 각각 확인할 수 있으며 같은 경기의 고유 ID는 보내지 않는다. 정산 결과의 분포는 회원이 실제로 확인한 결과의 표본이다. 이를 고유 경기 수나 모든 회원의 공식 승률로 해석하지 않는다. 이름·상대·능력치·순위·타수·잔액·지급액·인증 정보·주소는 이벤트 속성에 넣지 않는다.

### 전체 골퍼 탐색과 비동기 대결

v51부터 홈에서 친구가 없어도 `do:social`로 친구 명단을 열 수 있다. 대결 메뉴의 기존 `screen_id=friends`는 유지하고 상대별 전적은 `lounge_rivals`, 대결함은 `arena_inbox`로 구분한다. `screen_viewed`와 `screen_exited`는 화면 단위로, `control_activated`는 원래 화면과 고정된 `action_id`로 본다. 닫기와 뒤로 가기는 화면 이탈이며 요청 실패나 서버 취소로 세지 않는다.

|관심 행동|판단 기준|
|---|---|
|목록을 먼저 보고 고르는가|전체 골퍼 탐색은 `do:golfBrowse`, 탐색 화면은 `golf_directory`다. 조회 성공은 `golfer_directory_loaded`이며 빈 목록, 빠른 추천과 공개 설정을 위한 조회도 포함한다. 기본 목록만 보려면 `do:golfBrowse` 직후의 성공으로 한정한다. 실패는 `golfer_directory_failed`, 재시도는 `do:golfRetry`다. 검색 전에 `do:golfPlayer`까지 도달한 세션을 별도로 본다.|
|검색과 정렬이 필요한가|`golfer_search_applied`는 검색을 적용한 횟수다. 검색어와 개별 키 입력은 제외한다. 정렬 변경은 `golfer_sort_changed`, 더 보기는 `do:golfMore`, 검색 지우기는 `do:golfClear`다.|
|추천을 보고 비교하는가|`do:golfQuick` 뒤 추천 카드 화면을 그린 시점은 `golfer_quick_suggested`, 다음 추천 요청은 `do:golfNext`다. `golf_profile` 진입과 비교표가 절반 이상 보이는 시점인 `golfer_comparison_viewed`를 분리한다. 친구 명단의 `friend_comparison_viewed`와 구분한다.|
|내 카드가 게시됐는가|서버 저장 성공은 `golfer_profile_published`, 내리기 성공은 `golfer_profile_hidden`, 실패는 `golfer_publish_failed`다. v52부터 닉네임만 등록해도 저장 성공에 포함한다. `golf_publication`의 상세 기록과 기록 대결 조작은 각각 `id:golf-share-stats`, `id:golf-share-ghost`다. 선택값은 전송하지 않는다. 한 사람이 여러 번 갱신할 수 있어 공개 회원 수를 추정할 수 없다.|
|현재 친구가 아닌 골퍼와 대결하는가|`do:golfInvite`는 요청 화면 진입 조작이다. 초대 등록 성공은 `golfer_invited`로 집계하며 `arena_invited`에도 포함한다. 이전의 친구 전용 초대 건수와 비교할 때에는 공개 골퍼 초대 건수를 뺀다. 수락·거절과 등록은 다른 사람의 행동이므로 개인별 전환으로 연결하지 않는다.|
|상대 기록에 도전하는가|`ghost_hub_viewed`는 기록 대결 메뉴, `do:golfPlayGhost`는 도전 조작이다. 준비·시작·완주는 기존 투어 이벤트에서 `tour_type=ghost`로 구분한다. 재개는 `do:ghostResume`이다. 실제 결과 저장은 `ghost_settled`의 `result_band=win\|tie\|loss`, 보상 저장은 `ghost_reward_claimed`, 저장 실패는 `ghost_save_failed`다. `ghost_result_viewed`는 재열람을 포함한다.|

7일 동안 `do:golfBrowse`로 진입해 목록을 불러온 세션 중 검색 없이 골퍼를 연 비율, 추천 카드를 표시한 세션 중 비교표를 본 비율, 기록 대결을 시작한 사람 중 7일 이내 완주한 비율을 본다. 같은 사람의 여러 경기를 구분하는 식별자를 전송하지 않으므로 마지막 지표는 사람 단위다. 카드·UID·검색어·목록 길이·전적·입력값과 코인 정보는 수집하지 않는다. 공개 여부와 관계없이 다른 골퍼의 이름과 기록은 리플레이에서 보호한다.

#### v58 전체 골퍼 대결명

- 회원의 전체 골퍼 기본 목록에 대결명 상대가 포함되면 `duel_roster_listed`, 대결명 조회에 실패하면 `duel_roster_failed`로 구분한다. 스크롤로 각 행을 본 횟수와 다르다. 일부 목록이 실패하면 `golfer_directory_empty`를 보내지 않는다.
- 기존 `do:golfPlayer` → `do:golfInvite` → `do:arenaConfirm` → `golfer_invited`를 닉네임과 대결명 양쪽에 사용한다. 초대 성공은 서버에 저장된 신청에 한하며 `arena_invited`에도 포함된다. 선수 이름, 대결명, 연결 키, 검색어, 수신 설정을 전송하지 않는다.
- 7일간 기본 명단 진입 대비 빈 목록 비율과 대결 신청 성공률을 v57과 비교한다. 운영자용 과거 명단 이전과 자동 대결명 발급은 관리 작업이므로 게임 행동으로 세지 않는다.

#### v57 게스트 방문

- 회원의 방문 기록 조회가 완료되면 `visitor_page_loaded`, 실패하면 `visitor_page_failed`를 전송한다. `do:golfVisits`와 `do:golfVisitsMore`는 펼치기·접기와 추가 조회 조작이다. 대결 가능한 상대가 없는 경우는 게스트 방문 건수와 별개로 판정한다.
- 게스트의 방문 등록은 시범 참여 직후의 서비스 처리다. 참여 조작과 등록 결과는 분석 이벤트로 보내지 않는다. 방문 날짜, 순번, 문서 키, 이전 집계, 인증 정보는 이벤트에 싣지 않고 목록 전체를 Replay에서 제외한다.

#### v56 친구와 경기 참가자

- 기본 목록에 공개 카드 외에 친구·신청이나 경기 명단에서 더해진 상대가 있으면 `golfer_history_listed`를 조회당 한 번 보낸다. 합쳐진 목록을 기준으로 하므로 스크롤해 실제로 본 행 수를 뜻하지 않는다. 일부 명단 조회 실패는 `golfer_history_failed`, 전체 목록 오류는 `golfer_directory_failed`로 구분한다. 일부 조회 실패나 검색 결과 없음은 `golfer_directory_empty`에서 제외한다.
- `do:golfRefresh`는 다시 조회, `do:golfContact`는 추가된 상대 선택, `do:golfFind`는 정확한 닉네임·회원번호로 친구 찾기 진입이다. 상대 선택과 초대 성공을 구분한다. 명단 출처, 사람별 정보, 인원, 검색어와 운영자 전용 명단 열람은 보내지 않는다.

#### v52 기본 목록과 닉네임 공개

- `golfer_directory_empty`는 전체 골퍼 기본 목록을 불러와 화면에 그렸을 때 나와 차단한 상대를 제외하고 표시할 골퍼가 없으면 한 번 보낸다. 검색 결과 없음, 추천·기록 대결·공개 설정 조회, 재표시, 통신 실패는 제외한다. `golfer_directory_loaded`에도 포함되므로 두 건을 더하지 않는다.
- 7일간 회원이 `do:golfBrowse`를 누르고 목록 조회에 성공한 세션을 분모로 삼는다. 그중 빈 목록을 본 세션 비율과 검색 전에 `do:golfPlayer`를 누른 세션 비율을 함께 본다. 닉네임만 공개한 카드에서도 프로필을 열고 초대할 수 있다. 이때 비교표가 없어 `golfer_comparison_viewed`는 발생하지 않는다.
- `golfer_listing_offered`는 기존 회원이 홈에서 닉네임 공개 안내를 실제로 본 시점이다. `do:golfListMe`는 등록 요청, `do:golfNotNow`는 안내 닫기다. 닫기를 카드 내리기로 세지 않는다. 다른 기기에 이미 등록된 카드를 유지하거나 활동 시각만 갱신해도 게시 성공으로 집계하지 않는다.
- 가입 화면에서 선택하거나 입력한 내용은 수집하지 않는다. 게시 처리 시점에 기존 회원 분석 조건이 충족되어야 결과를 전송한다. 가입 동작이나 공개 범위를 별도 속성으로 보내지 않으며 가입 전후 기록을 소급 연결하지 않는다.

### 클럽 활동과 프로숍

부모 화면의 `control_activated`에서 `do:clubJobs`와 `do:clubStore`를 구분한다. `screen_viewed`의 `club_jobs`는 창이 열린 시점이다. 하위 화면이 준비됐는지는 첫 `club_job_viewed`로 확인한다. iframe 안에서는 SDK를 따로 시작하지 않는다. 부모 앱의 참여 동의와 계정, 세션, 전송 검사를 통과한 고정 범주만 허용한다.

|궁금한 점|확인 방법|
|---|---|
|어느 화면을 열었나|하위 화면 전환 때 `club_job_viewed`의 `job_area`를 본다. `work` 아르바이트, `golf` 오늘의 골프, `fit` 피팅룸, `store` 프로숍, `log` 수첩, `play` 진행, `result` 정산, `up` 피팅 완료, `item` 용품 상세다.|
|어디에서 머뭇거렸나|하위 조작은 `club_job_action`의 `job_control`을 본다. 메뉴와 확인창 버튼, 활동별 조절과 유효한 게임 동작을 구분한다. `club_job_feedback`은 골프 공이 멈춘 시점이다. 한 판에서 여러 번 발생할 수 있다.|
|어떤 활동을 마쳤나|시작 `club_job_started` → 기기 정산 성공 `club_job_completed`를 `job_kind`로 나눈다. `picker` 볼 수거, `wedge` 웨지 청소, `cafe` 그늘집, `drive` 드라이버, `putt` 퍼트, `hole` 마지막 홀이다. 명시적 중단 확정은 `club_job_cancelled`다.|
|보상 한도 뒤에도 다시 했나|정산의 `job_reward`는 코인 지급 `paid`와 자유 플레이 `free`다. 같은 세션에 여러 판이 섞일 수 있어 재도전은 첫 정산 후 새 시작이 있는 세션 비율로 확인한다. 자유 플레이가 한도 도달자 수를 의미하지는 않는다.|
|조언권을 실제 사용했나|조언을 요청한 `caddie_requested` 조작과 저장된 `club_caddie_changed`의 `caddie_change=used`를 비교한다. `earned`는 획득한 정산 건수다. 한 번에 몇 장을 받았는지는 수집하지 않는다.|
|장비를 바꿨나|`club_equipment_changed`의 `equipment_change`로 클럽 강화, 용품 구매·강화·장착·해제, 디자인 구매·적용을 구분한다. 구매에 따라 자동 장착되는 경우는 구매만 잡힌다. 기존 시즌 상점의 `gear_purchased`와 분리한다.|
|오류가 있었나|`club_job_load_failed`와 `club_job_save_failed`를 구분한다. 시즌 기록 쓰기에 실패하면 기존 `season_save_failed`에도 잡히므로 두 실패 건수를 합산하지 않는다. 창을 닫거나 오프라인으로 전환한 경우를 실패나 포기로 추정하지 않는다.|

개인 활동 수첩, 보유량과 기록이 표시되는 iframe은 리플레이에서 가리고 캔버스 동작은 위 이벤트로 확인한다. 점수, 품목·색상, 잔액, 좌표, 입력값과 오류 원문은 보내지 않는다. 실험·설문은 기존 허용 화면에서만 실행한다.

### 조준과 퍼트 거리 조절

v47의 `shot_setup_changed`는 연습장, `tour_setup_changed`는 정규 18홀에서 조절이 완료되고 실제 설정이 바뀐 경우다. 기존 니어핀·공략 대결 등의 `shot_setup_changed`와 과거 자료에는 다음 속성이 없다. 버튼을 누른 사실은 `control_activated`로 확인한다. 연습장 좌우 조준 버튼은 모두 `data:aim`으로 묶는다. 같은 클럽을 다시 누르면 탭만 잡히고, 손을 움직이는 동안에는 변경을 기록하지 않는다. 한 번의 드래그가 원래 값에서 끝나면 변경도 취소도 집계하지 않는다.

|속성|읽는 방법|
|---|---|
|`shot_stage`|`approach`, `putt`는 연습장의 샷과 퍼팅, `tour_approach`, `tour_putt`는 18홀 공략과 직접 퍼팅|
|`control_type`|`aim` 조준, `power` 퍼팅 세기, `club` 클럽, `shape` 구질, `reset` 초기화|
|`gesture_type`|`drag` 코스 위 이동, `slider` 거리·조준 눈금 이동, `button` 버튼, `keyboard` 방향키나 접근성 도구의 값 조절|
|`adjustment_reversed`|앞선 조절과 방향이 반대면 `true`, 같으면 `false`. 같은 조준 화면에서 같은 축의 직전 확정과 비교한다. 첫 조절·초기화 등 비교가 불가능한 건은 비운다.|

드래그 중 입력이 취소돼 시작 상태로 돌아가면 두 모드 모두 `shot_setup_cancelled`로 한 번 집계한다. 이때는 화면·조절 종류·입력 방식만 허용한다. 운영체제의 인터럽트도 포함하므로 사용자 실수로 단정하지 않는다. 경로 선택은 기존 `do:tourRoute` 조작과 실제 저장한 `shot_route`에서 확인한다.

- 연습은 동일 세션의 `screen_viewed`에서 `screen_id=putt` 또는 `shot`인 화면을 연 뒤 해당 화면을 떠나기 전 첫 `shot_played`까지의 도달률과 시간 중앙값을 비교한다. 다시 치기는 `practice_retried`에서 시작하는 별도 경로로 본다.
- 재조정률은 `adjustment_reversed`가 있는 변경 중 `true`의 비율이다. 의도적인 미세 조절도 포함한다. 유효한 드래그 중단 비율은 같은 화면의 `drag`와 `slider`를 각각 나눠 취소 건수를 변경·취소 합계로 나눈다.
- 정규 경기는 `tour_read_opened` 뒤의 직접 퍼트 저장과 소요 시간을 본다. 직접 퍼트 비율은 전체 `tour_putt_played` 중 `putt_mode=direct`의 비율이다. 같은 세션에서 10홀 공략 저장 이후 `tour_round_completed`에 도달한 비율과 나가기·이어 치기를 함께 본다. 경기별 식별자를 보내지 않아 여러 경기와 중도 재개가 섞일 수 있다.

### 소리 설정

- 게임 설정의 `screen_id=settings`에서 `control_activated`를 본다. v45부터 `do:sound`는 전체 소리, `do:musicVolume`은 배경음악, `do:volume`은 효과음을 조절한다. 이전 버전의 `do:sound`는 효과음만 켜고 껐다.
- 바뀐 설정을 기기에 저장하면 `audio_preferences_changed`를 한 번 보낸다. `audio_channel=master`에는 `audio_level=off|on`을 쓴다. `music`과 `effects`에는 `off|low|medium|high`를 쓴다. 저장하지 못하면 `audio_preferences_failed`를 한 번 보내며 설정값과 오류 원문은 제외한다.
- 같은 값 재선택은 조작으로만 센다. 즉시 저장하므로 별도 취소 단계는 없다. 닫기는 기존 동작과 화면 종료로 본다. 자동 재생·장면 전환·탭 간 동기화·재접속은 설정 변경에서 제외한다. 이 이벤트로 재생 성공이나 실제 청취 여부를 추정하지 않는다.
- v46부터 배경음악과 효과음에 ‘버디 클럽’을 적용한다. [버전별 비교 기준](../analytics/reviews/birdie-club.md)에 따라 설정을 연 세션 중 각 소리를 끈 비율을 본다.

### 개인 훈련과 플레이 스타일

v38부터 `practice_day_credited`에는 오늘의 한 수와 하루 한 홀도 포함한다. 이전 버전과의 추세 비교는 배포일을 기준으로 구분한다. `field_practice_credited`는 실전 활동 **종류별** 당일 첫 저장을 센다. 같은 날 니어핀과 퍼팅을 하면 이 이벤트는 2건, 연습일은 1일이다. `play_style_advanced`는 하나 이상의 스타일이 열린 행동 또는 단계가 상승한 행동당 한 건이다. 단계와 활동명은 전송하지 않는다.

스타일 선택 화면은 `screen_id=play_styles`로 구분한다. 안내가 실제로 보인 `play_styles_viewed` → `control_activated`의 `do:trainStylePick` → 저장이 끝난 `play_style_selected`를 비교한다. 시점이나 자격이 맞지 않는 선택은 `play_style_blocked`, 저장 실패는 `season_save_failed`다. 선택하지 않고 돌아가기는 화면 종료와 뒤로 가기·닫기 조작으로 확인한다.

### 친구 대결과 공략

v39부터 `match_hole_played`는 내 홀 결과를 기기에 저장했을 때, `match_result_viewed`는 2명이 모두 완주한 대결에서 순위표의 두 번째 행이 절반 이상 보였을 때 기록한다. 새로 연 화면에서 같은 결과를 다시 볼 수 있다. `analytics/events.json`의 `properties`에 명시한 속성만 아래 값으로 보낸다. 다른 이벤트에 `proposedProperties`로 있어도 보내지 않는다.

|속성|허용값과 기준|적용|
|---|---|---|
|`mode`|`link` 링크 대결, `online` 온라인 대결|저장 홀·결과 조회|
|`match_rules`|`legacy` 기존 규정, `course` 코스별 규정. 저장된 경기의 규정으로 판별한다.|저장 홀·결과 조회|
|`match_format`|`stroke` 일반, `tactical` 내 골퍼 작전 대결, `standard` 같은 골퍼, `handicap` 핸디캡|저장 홀·결과 조회|
|`strategy`|`safe` 안전, `bold` 과감|저장 홀|
|`use_focus`|해당 홀에 집중을 실제로 썼을 때만 `true`|저장 홀|
|`result_band`|핸디캡과 결판을 적용한 뒤 내가 본 결과인 `win`, `tie`, `loss`|결과 조회|

- `match_setup_viewed` → `decisive_shot_played` → `match_plan_submitted`로 작전 대결의 설정, 동점에 대비한 샷, 제출을 구분한다. 한 번에 3홀을 제출하면 저장 성공 때 제출 1건과 홀 3건을 기록한다. 미리보기와 집중 취소는 저장한 공략에 포함하지 않는다. `link_round_completed`와 `online_round_completed`는 내 완주다. 서버 동기화는 `score_sync_finished`와 `score_sync_failed`로 따로 본다.
- 과감한 공략의 비율은 공략 속성이 있는 저장 홀 중 `bold`의 비율로 계산한다. 이전 버전의 속성 없는 기록은 분리한다. 결과별 조회 수에는 같은 경기의 재열람이 포함되므로 이를 고유 경기 수와 실제 승률로 해석하지 않는다. 상대, 방 코드, 타수, 캐릭터의 성장 수치와 계정 간 대응표를 수집하지 않는다.
- `friends`, `online_list`, `online_round`, `relay`, `field_duel`, `clubhouse`, `club_group`, `club_round`, `social`의 `screen_viewed`와 `screen_exited`를 비교한다. `control_activated`의 `screen_id`는 버튼을 누른 화면이다. 새로 열린 화면의 이벤트로 이동 성공을 확인한다.

### 온라인 대결 목록과 상태

v43부터 온라인 대결 목록은 `screen_id=online_list`로 구분한다. 이전에는 친구 대결의 `friends`에 포함됐다. 목록 진입은 `screen_viewed`, 필터를 누른 횟수는 `control_activated`의 `do:onlineFilter`, 실제 필터 변경은 `online_filter_selected`로 확인한다. 기본 표시, 같은 필터를 다시 누르거나 명단이 자동으로 바뀐 경우에는 변경을 기록하지 않는다.

|이벤트|허용 속성|값의 의미|
|---|---|---|
|`online_filter_selected`|`room_filter`|`all` 전체, `playing` 진행, `waiting` 대기, `finished` 완료|
|`online_status_viewed`|`room_status`|`playing` 진행, `waiting` 친구 대기, `finished` 참가자 전원 완주, `syncing` 동기화, `inviting` 친구 초대 단계|

목록은 수락이나 친구 참가·완주를 기다리는 경기를 대기로 분류한다. 수락 대기 중에도 먼저 칠 수 있으면 빨간 점과 다음 홀을 표시한다. 전송 중이거나 내 플레이가 남은 나머지 경기는 진행으로 분류한다.

경기 상세에서 상태 안내의 절반 이상이 보일 때 기록하며 같은 상태의 연속 갱신은 제외한다. 다시 연 화면이나 상태 변경 후에는 한 번 더 셀 수 있다. `finished`는 참가자가 둘 이상이고 모두의 점수 전송을 마쳤으며 기다리는 앱 초대가 없는 상태다. 빈자리에 친구가 합류하면 진행 상태가 달라질 수 있다. 상태 노출로 초대 전달·수락이나 고유 경기 수를 추정하지 않는다. 경기와 상대의 식별자, 응답 내역, 이름, 점수와 순위는 보내지 않는다.

7일간 목록을 본 세션 중 `do:onlineRoom`을 거쳐 `online_status_viewed`까지 도달한 비율과 그 뒤 공략을 저장하거나 순위표를 본 비율을 상태별로 살핀다. 참여 조건, 동기화 오류, 다른 경기를 연 경우가 섞일 수 있으니 `score_sync_failed`와 `match_entry_failed`도 함께 확인한다.

### 두 선수가 마친 경기의 승부 요약

- `match_turn_viewed`는 링크로 결과를 합치거나 온라인 전송을 마친 두 선수의 승부 설명이 절반 이상 보이면 열린 결과 화면당 한 번 기록한다. 미리보기, 상대 대기, 임시 순위와 3명 이상 경기는 제외한다.
- `rivalry_turn_viewed`는 초대할 수 있는 친구의 전적에서 최근 갱신된 완료 경기가 둘만의 경기이고 승부 설명이 절반 이상 보였을 때 기록한다.
- `match_turn_rematch_sent`는 같은 페이지에서 한국 날짜가 바뀌기 전에 그 친구에게 직접 보낸 재대결 초대를 서버가 확인하면 기존 `rematch_started`와 함께 기록한다. 두 이벤트를 합산하지 않는다. 상대 수락과 실제 경기 시작은 별도로 본다.

4주간 전적 요약을 본 회원·일 중 같은 친구에게 초대한 회원·일의 비율을 본다. 하루에 여러 번 봐도 회원당 한 번만 센다. 친구와 날짜 비교는 메모리에서만 수행하며 새로고침, 오프라인 전환, 동의 변경이나 계정 전환 시 초기화한다. 세 이벤트에 전용 속성은 없다. 이름, 상대 ID, 타수, 설명과 그래프는 전송하지 않으며 요약 전체를 리플레이에서 가린다.

### 정규 18홀과 협동 미션

v40부터 정규 18홀은 `tour_` 이벤트로 본다. 기존 3홀 대결, 개인 연습, 정규 대회 차트는 그대로 유지한다. 링크로 들어오거나 회원으로 전환한 경우에도 현재 참여가 유효한 시점부터 측정한다. 서비스 참여 화면의 노출과 선택은 기록하지 않는다.

|확인할 행동|집계 방법|
|---|---|
|시작과 준비|`tour_lobby_viewed` → `tour_setup_viewed` → `tour_round_started`. 주특기를 실제로 바꾼 경우만 `tour_specialty_selected`를 기록한다. 기본값으로 시작해도 정상이다.|
|홀 진행|`tour_shot_played`는 그린 공략을 저장한 홀마다 한 번이다. 파4·파5에서 공략 전까지 선수가 친 각 타를 따로 세지 않는다. `tour_read_opened`는 직접 퍼트 화면 진입이다. `tour_putt_played`는 첫 퍼트의 저장이고, 퍼트가 필요 없는 홀에서도 `tour_hole_completed`는 발생한다.|
|재개와 완주|`tour_round_exited`는 미완주 경기에서 목록으로 돌아가거나 경기 창을 닫은 경우다. 브라우저 종료나 백그라운드 전환을 이탈로 추정하지 않는다. `tour_round_resumed`는 미완주 경기를 다시 열었을 때 기록한다. 18번째 홀 저장 후 `tour_round_completed`가 발생한다. 이전 라운드 열람에서 완주를 반복 집계하지 않는다.|
|카드 전달|`tour_invite_created`는 카드가 만들어진 횟수다. 실제 공유 시도는 `control_activated`의 `screen_id=tour_share`와 `do:tourSend` 또는 `do:tourCopy`, 결과는 `share_finished`, `share_failed`, `share_cancelled`로 구분한다. 복사나 시스템 공유 성공으로 상대방 수신을 추정하지 않는다.|
|받은 카드|`tour_invite_viewed` → `tour_invite_accepted`는 같은 코스의 준비 단계로 이동하거나 기존 경기에 카드를 반영한 경우다. 새 경기 저장은 별도로 확인한다. `tour_invite_declined`는 ‘나중에 하기’, `tour_invite_rejected`는 잘못된 링크다.|
|오류와 제한|참가 조건 미충족은 `tour_entry_blocked`, 기기 기록 불러오기와 저장 실패는 각각 `tour_load_failed`, `tour_save_failed`다. 충돌한 저장을 성공으로 세지 않는다.|
|결과와 복기|`tour_result_viewed`는 스코어카드를 열 때마다, `tour_comparison_viewed`는 두 사람의 완료 기록을 비교할 때만 발생한다. `tour_review_viewed` → `tour_trajectory_replayed`는 복기에서 ‘다시 보기’를 실행한 경우로 동작 줄이기의 정지 화면도 포함한다. SDK 녹화 상태는 `replay_started`로 확인한다.|
|훈련과 성향|`tour_training_opened` → `training_started` → `training_claimed`로 추천 화면에서 훈련까지 이어지는지 확인한다. `tour_dna_viewed`는 성향 화면 진입이다. 칭호, 추천 내용과 개인 기록은 제외한다.|
|모임 협동|`club_group_viewed` → `club_mission_viewed` → `control_activated`의 `do:onlineCreate` → `match_created`로 확인한다. `club_mission_achieved_viewed`는 현재 주의 목표 달성 표시가 절반 이상 보인 횟수다. 진행도는 기기에 남은 온라인 3홀 완주 카드로 다시 계산하고 한국 시간 월요일에 주가 바뀐다.|

다음 속성은 지정한 이벤트에서만 사용한다.

- `tour_type`은 준비·시작·완주 시점의 경기 종류다. `daily`는 오늘의 코스이며 친구 카드로 참여해도 동일하다. 일반 코스는 상대 카드가 연결되면 `friendly`, 없으면 `career`다. 진행 중에 친구 카드를 연결할 수 있어 경기 종류가 달라질 수 있다. 기존 세 유형의 추세 비교에는 v49의 `duel`과 `weekly`, v51의 `ghost`를 제외한다.
- `hole_index`는 공략·퍼트·홀 저장 때 1부터 18까지의 홀 번호다. `half`는 해당 홀의 전반(`front`)과 후반(`back`)을 구분한다. 나가기와 이어 치기에서는 다음에 칠 홀을 기준으로 하므로 9홀을 마치고 쉬면 후반이다. `par`는 공략 시 해당 홀의 기준 타수 3, 4, 5 중 하나다. `shot_route`는 공략 저장 때 선택한 안전 경로 `safe`, 공격 경로 `attack`, 경로 선택이 없는 파3의 `none`이다. 공격 경로 비율의 분모에서는 파3를 뺀다. `putt_mode`는 직접 치면 `direct`, 선수에게 맡기면 `auto`다.
- `result_band`는 비교한 경기의 동점 규정까지 적용한 내 결과 `win`, `tie`, `loss` 중 하나다. 승패별 조회 수에는 재열람이 포함된다. 고유 경기 수나 실제 승률을 뜻하지 않는다. 모임별 달성 횟수나 초대별 참가율도 식별자를 연결해 추정하지 않는다.
- 이탈을 살필 때는 홀 번호별로 공략 저장과 홀 완료, 다음 홀 진입 전 나가기와 이어 치기 건수를 함께 비교한다. 같은 사람이 여러 경기를 열 수 있으므로 건수 차이만으로 포기한 경기 수를 계산하지 않는다.
- 조작은 `tour_hub`, `tour_setup`, `tour_play`, `tour_board`, `tour_share`, `tour_invite`, `tour_review`, `tour_dna`, `club_mission` 화면별로 구분한다. 고정 버튼 ID와 위 조작 범주를 허용하고 구질·조준·세기의 실제 값, 궤적, 공유 주소, 홀별 원점수와 친구 정보는 보내지 않는다.

### 함께 치기와 재방문

|관심 행동|비교할 이벤트|해석|
|---|---|---|
|릴레이 시작과 완료|`relay_lobby_viewed` → `relay_started` 또는 `relay_loan_created` → `relay_shot_saved` → `relay_completed`|직접 마지막 샷을 저장한 경우만 완료로 센다. 기기 저장 오류는 `relay_save_failed`로 본다.|
|카드 전달과 응답|`share_finished`, `share_failed`, `share_cancelled`와 `relay_link_accepted`, `relay_link_declined`, `relay_link_rejected`|저장 수락과 명시적 거절, 유효하지 않은 카드 검사를 구분한다. 상대방의 수신율을 추정하거나 사용자를 연결하지 않는다.|
|오늘의 한 타|`daily_challenge_started` → `daily_challenge_completed`|첫 기록 전 다시 들어올 때도 시작 횟수는 늘어난다. 도전한 이용자의 당일 첫 저장 여부를 본다.|
|공략 연습|`field_session_started` → `shot_setup_changed` → `shot_played` → `shot_result_viewed`|결판과 재시도를 포함한다. 샷 전이나 결판 확정 전에 나간 경우 `field_session_cancelled`로 구분한다.|
|성장 비교|`club_notes_viewed` → `field_snapshot_saved`|비교 기준 저장 성공과 `field_save_failed`를 구분한다. 저장 오류에는 다른 필드 기록도 포함된다.|
|모임 복기|`clubhouse_viewed` → `club_group_viewed` → `club_round_viewed`|각 화면에 들어간 횟수다. 모임 수·고유 경기 수는 집계하지 않는다.|
|라이벌 재대결|`rivalry_viewed` → `rematch_started`|서로 완주한 전적 노출과 친구에게 재대결 초대가 저장된 시점이다. 상대 수락과 실제 완주는 별도다.|
|회원 혜택 안내|`membership_offer_viewed` → `membership_offer_opened`|대결 목록과 결과 화면에서 각각 절반 이상 보인 비회원 안내와 가입 절차 진입을 합산한다. 회원 전환 뒤의 ID와 연결하지 않는다.|
|신규 회원 활동|`membership_created`, `membership_activated`|신규 등록 확정은 그 시점에 회원의 동의가 유효할 때만 기록한다. 가입 흐름에서 동의 후 첫 회원 카드를 실제로 보는 경우 활성화로 센다. 소급하지 않으므로 두 수치의 비율은 전환율로 쓸 수 없다.|
|게스트 경기 안내|`guest_match_warning_viewed` → `guest_match_login_continued` 또는 `guest_match_login_cancelled`|보관한 경기에 대한 안내에서 확인한 선택만 센다. 회원 혜택 화면을 닫거나 떠난 경우 로그인 취소로 추정하지 않는다.|

## 변경과 확인

공통 전송 코드는 `vendor/amplitude/client.js`에 있다. 공식 SDK와 Experiment 번들은 `tools/analytics-sdk`에서 `npm ci --ignore-scripts && npm run build`로 다시 만든다. 제품별 허용 목록과 화면 판정은 `assets/portfolio.js`에 있다. 이 목록과 이름 정의, 실제 발생 지점, 테스트를 같이 갱신한다. [공통 정책](../product-standards/POLICY.md)과 앱별 배포 검증을 함께 적용한다.

```sh
node product-standards/check.mjs --base origin/main
node --test product-standards/*.test.mjs tools/replay-sdk/privacy.test.mjs
python3 product-standards/browser.py
python3 product-standards/capture.py
python3 product-standards/wave.py
python3 tools/replay-sdk/reliability.py
```

`capture.py`는 합성 사용자로 실제 SDK와 HTTP 요청 본문을, `wave.py`는 게스트와 회원의 홈 행동을, `reliability.py`는 Replay 전송 재시도와 철회 시 중단을 검사한다. 운영 프로젝트로 시험 이벤트를 전송하지 않는다. 배포 후 `node product-standards/live-config.mjs`는 사용자를 만들지 않고 공개 리플레이 설정만 조회한다. 실제 수신 건수, 재생 가능 여부, Portfolio의 회원 교집합과 비회원 기기 연결은 관리자 화면에서 각각 확인한다.

## 화면 실험과 가이드·설문

**실험·가이드·설문**을 포함한 테스트 참여를 확인한 뒤에만 SDK를 시작한다. 방문자에게 보여 줄 내용은 Amplitude의 해당 프로젝트에서 별도로 관리한다. 앱을 배포해도 콘솔의 가이드는 자동 게시되지 않는다.

일반 서비스 안내에 사용하는 화면 방문이나 실행 이벤트를 가상 광고 팝업의 표시 조건으로 쓰지 않는다. 해당 앱에서 가상 광고·팝업 반응 테스트에 대한 동의까지 확인한 전용 이벤트만 사용한다. 동의 전이나 과거 버전의 행동을 근거로 팝업을 띄우지 않는다.

- 홈에서 실험과 가이드를 시작한다. 골퍼 메이커는 하루·주간 일정, 바로얼라인은 운동 도감에서도 사용할 수 있다. 가입·설정 창, 초대·쿼리 주소, 운동 진행, 개인 기록에서는 트리거와 표시를 제한한다. 개인정보를 포함할 수 있는 영역은 타깃으로 지정하지 않는다.
- 웹 실험은 현재 화면의 문구와 스타일 변경용이다. 외부 이동과 스크립트 주입은 지원하지 않는다. 새 창과 쿼리가 있는 URL은 실험 SDK를 시작하지 않으므로 별도 편집 창을 통한 시각 편집은 이 범위에 포함되지 않는다. 앱을 다시 열거나 새로고침하면 활성화된 배포 설정을 다시 읽는다.
- 실험 SDK는 같은 페이지에서 이전 계정의 배정을 다른 계정으로 옮기지 않는다. 동의 철회, 로그아웃, 오프라인 전환, 장기 미사용 등으로 세션이 종료된 뒤에는 새로고침해야 새 실험이 적용된다. 이전 세션에 속한 설문 답변이나 이벤트를 대기열에서 재전송하지 않는다.
- 설문은 한 문항씩 진행한다. 허용된 응답은 0~10의 정수 평점과 정해진 단일 선택(예·아니요 또는 yes·no)이다. 질문 원문, 자유 입력, 기타 답변, 파일, 의료·운동 정보, 채팅을 수집하는 콘텐츠는 게시하지 않는다. 설문 전용 전송과 HTTP V2 두 경로 모두 응답 형식을 검사한다.
- Web Experiment와 Guides & Surveys의 시작과 대상 배정에는 기존 세션·기기 ID와 UID 기반 가명 ID를 사용한다. HTTP V2 수신 이벤트의 회원 ID와 다르므로 이메일로 SDK 대상을 지정하지 않는다. SDK가 관리하는 배정과 노출 빈도 상태는 프로젝트마다 구분한다. 설문·안내 영역은 리플레이에서 가린다. CDN이나 SDK가 동작하지 않으면 기존 앱 화면을 유지한다.

### 훈련 수령 뒤의 가상 안내

`training_ready_seen`은 수령 버튼 노출, `training_claimed`는 결과 저장 성공이다. 참여 중인 온라인 회원이 홈에서 개인 훈련을 열고 수령한 뒤 같은 세션에서 바로 홈으로 돌아와 Guides & Surveys 준비가 확인되면 `pilot_training_home_viewed`를 한 번 보낸다. 비회원, 쿼리나 해시가 붙은 주소, 저장 실패, 다른 메뉴나 백그라운드로 이동한 경우는 제외한다.

운영자가 골퍼 메이커 전용 캠페인에서 이 이벤트와 `service=golfer-maker`를 함께 지정하고 노출을 캠페인당 1회로 제한한다. 조건 충족과 실제 노출을 구분한다. 7일간 해당 캠페인의 `[Guides-Surveys] Guide Viewed`가 확인된 회원 가운데 같은 세션에 완료한 회원을 세고 닫기와 이후 훈련 시작도 확인한다.

### 대시보드에서 볼 기본 이벤트

|구분|이벤트|집계 방법|
|---|---|---|
|웹 실험| `$impression`, `$exposure` |SDK가 보낸 이벤트 이름과 `flag_key`, `experiment_key`, `variant`를 사용한다. 같은 실험의 연속된 동일 버전은 한 번만 센다. 배정만으로 노출을 만들지 않는다.|
|가이드| `[Guides-Surveys] Guide Viewed`, `Guide Completed`, `Guide Dismissed` 등|키와 단계 번호로 노출과 완료·이탈을 구분한다.|
|설문| `[Guides-Surveys] Survey Viewed`, `Survey Submitted`, `Survey Completed` 등|제출과 완료를 구분한다. 허용하지 않은 응답은 원문과 값을 제거한다.|
|시작| `[Guides-Surveys] Engagement Booted` |SDK가 보낸 경우에만 기록한다. 개별 캠페인의 노출로 집계하지 않는다.|

가이드와 설문 이벤트에는 모두 `[Guides-Surveys] ` 접두사가 붙는다. 허용 목록은 [web.mjs](../tools/engagement-sdk/web.mjs)와 [guides.mjs](../tools/engagement-sdk/guides.mjs)에 있다. 이 이벤트들은 앱 이벤트 목록의 숫자에 포함하지 않는다. `experiment_exposed`, `guide_viewed`, `survey_answered` 같은 자체 이름은 별도 발송하지 않는다. 포트폴리오에서 두 앱의 노출·전환을 비교할 때는 `member_linked` 회원과 `guest_linked` 임시 기기를 분리한다. 비회원 연결은 같은 브라우저의 이용 흐름만 보여 준다. 고유 인원이나 회원 전환율을 추정하지 않는다. `identity_scope` 도입 이전 이벤트에는 이 속성이 없으므로 전환 전후 표본 변화를 표시한다.

### 설치와 검증

공개 프로젝트용 웹 스크립트와 [Guides & Surveys SDK](https://amplitude.com/docs/sdks/guides-and-surveys/sdk)의 독립 실행 방식을 쓴다. 기존 HTTP V2 전송을 유지하고 브라우저 분석을 다시 초기화하지 않는다. Amplitude 내부에서 분석하는 AI Assistant는 조직 설정과 권한을 별도로 확인한다. 인앱 채팅과 Wave 연동은 이 배포에 포함하지 않는다.

```sh
(cd tools/engagement-sdk && npm ci --ignore-scripts && npm run build)
node --test tools/engagement-sdk/*.test.mjs
python3 product-standards/engagement.py
export AMPLITUDE_SDK_DIR="$(mktemp -d)"
node product-standards/live-engagement.mjs
python3 product-standards/engagement.py
```

첫 검사는 브라우저에서 동의·철회·중복·가림을 재현한다. 마지막 검사는 CDN의 실제 스크립트를 같은 브라우저에 제공한다. 두 검사 모두 브라우저의 외부 통신을 가로채며 실제 실험이나 설문을 공개하지 않는다. 운영 수신과 실제 사용자에게 표시된 결과는 프로젝트에서 따로 확인한다.

**골퍼 메이커의 첫 실험 후보**

주소 범위를 `https://crazydann.github.io/golfer_maker/`로 한정한다. `[data-do="training"]`가 실제로 보일 때 안내 문구를 비교하고 `training_started`와 `training_claimed`를 각각 시작과 완료 지표로 사용한다. 앱 경로 전체가 같은 호스트를 쓰므로 호스트만으로 타기팅하지 않는다.
