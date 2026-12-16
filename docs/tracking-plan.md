# 골퍼 메이커 분석 계약

## 운영 설정

- `mk-demo-golfer-maker` (934186)의 미국 수집 주소에만 보낸다. Portfolio는 조회용이다. 분석, 리플레이, 화면 실험·가이드·설문은 모두 기본값이 꺼짐이고 과거 활동은 소급 전송하지 않는다.
- **설정 → 이용 통계 공유**에서 본인이 켜면 그 시점부터 수집한다. 세션 리플레이는 별도로 켠다. 두 앱에서 각각 동의한 회원만 같은 가명 ID로 분석한다. 비회원은 해당 탭에서만 선택할 수 있고 로그인 시 초기화한다. 회원은 해당 앱과 기기에서 회원별로 선택한다.
- 앱 동작과 분석 전송은 독립적이다. 오프라인이나 오류로 전달하지 못한 이벤트를 나중에 보내지 않는다. 통계 철회 시 리플레이와 진행 중인 전송도 중단한다.
- 일반 행동은 등록된 이름으로 HTTP V2에 직접 보낸다. 계정과 화면 텍스트, 입력값, 운동 수치, 링크, 자유 형식 속성은 보내지 않는다. 별도 허용한 고정 조작 ID와 화면 ID만 추가한다. 리플레이는 허용 세션의 100%를 대상으로 하며 Amplitude 프로젝트의 원격 중지, 표본 비율, 최소 길이, 타기팅 제한을 따른다. [가림 범위와 SDK 빌드](../tools/replay-sdk/README.md)를 참고한다.

## 이벤트 관리

`analytics/events.json`의 `defined`에는 실제 호출과 허용 목록이 모두 있는 87개 이름이 있다. 배포와 실제 수신은 따로 확인한다. `planned`는 광고나 별도 정의를 검토 중인 앱 이벤트 후보이다. 실험과 가이드·설문은 아래의 SDK 기본 이름을 사용한다. 화면에 없던 광고의 노출이나 권한 없는 계정 동작을 집계하지 않는다. `proposedProperties`는 후보이고 허용 속성은 `analytics/properties.json`에 정의한다.

- `service_opened`는 페이지에서 처음으로 전송에 동의한 상태가 확인된 시점이다. `session_started`는 새 페이지와 30분 이상 활동이 없던 뒤 첫 활동에 기록한다. 비회원에게는 회원 ID가 없다. `device_id`는 매 세션 무작위로 새로 만든다. 회원 유지율과 비회원 세션 수를 분리한다.
- `screen_viewed`와 `screen_exited`는 화면이 실제 전환될 때 기록한다. 같은 화면의 재렌더링을 반복 집계하지 않는다. `control_activated`는 사용자가 조작한 사실만 기록한다. 시간이 지났어도 받지 않은 훈련과 실제 수령을 구분한다.
- `replay_started`는 캡처 시작과 SDK 연결 ID를 확인한 시점이다. 실제 재생은 Amplitude에서 확인한다. 쿼리나 초대 코드가 있는 주소, 인증 폼과 개인 기록은 리플레이에서 제외한다.
- 광고나 새 실험이 추가될 때 요청·실제 노출·반응을 구분한다. 가이드·설문 및 광고 공급자가 직접 보내는 이벤트가 있는지 먼저 대조한다.

## 변경과 확인

공통 전송 코드는 `vendor/amplitude/client.js`에 있다. 제품별 허용 목록과 화면 판정은 `assets/portfolio.js`에 있다. 이 목록과 이름 정의, 실제 발생 지점, 테스트를 같이 갱신한다. [공통 정책](../product-standards/POLICY.md)과 앱별 배포 검증을 함께 적용한다.

```sh
node product-standards/check.mjs --base origin/main
node --test product-standards/*.test.mjs tools/replay-sdk/privacy.test.mjs
python3 product-standards/browser.py
python3 product-standards/capture.py
```

`capture.py`는 합성 사용자로 실제 SDK와 HTTP 요청 본문을 로컬에서 검증한다. 운영 프로젝트로 시험 이벤트를 전송하지 않는다. 배포 후 `node product-standards/live-config.mjs`는 사용자를 만들지 않고 공개 리플레이 설정만 조회한다. 실제 수신 건수, 재생 가능 여부, Portfolio 회원 교집합은 관리자 화면에서 확인한다.

## 화면 실험과 가이드·설문

이용 통계 공유를 켠 뒤 **화면 실험·가이드·설문**을 별도로 선택한다. 기존 동의는 이 선택에 적용하지 않는다. 세션 리플레이 동의와도 독립적이다. 통계를 끄면 두 선택이 모두 초기화된다. 방문자에게 실제로 보여 줄 내용은 Amplitude의 해당 프로젝트에서 별도로 설정하고 검토한 뒤 게시한다.

- 홈에서 참여를 시작한다. 골퍼 메이커는 하루·주간 일정, 바로얼라인은 운동 도감에서도 사용할 수 있다. 가입·설정 창, 초대·쿼리 주소, 운동 진행, 개인 기록에서는 트리거와 표시를 제한한다. 개인정보를 포함할 수 있는 영역은 타깃으로 지정하지 않는다.
- 웹 실험은 현재 화면의 문구와 스타일 변경용이다. 외부 이동과 스크립트 주입은 지원하지 않는다. 새 창과 쿼리가 있는 URL은 실험 SDK를 시작하지 않으므로 별도 편집 창을 통한 시각 편집은 이 범위에 포함되지 않는다. 앱을 다시 열거나 새로고침하면 활성화된 배포 설정을 다시 읽는다.
- 실험 SDK는 같은 페이지에서 이전 계정의 배정을 다른 계정으로 옮기지 않는다. 동의 철회, 로그아웃, 오프라인 전환, 장기 미사용 등으로 세션이 종료된 뒤에는 새로고침해야 새 실험이 적용된다. 이전 세션에 속한 설문 답변이나 이벤트를 대기열에서 재전송하지 않는다.
- 설문은 한 문항씩 진행한다. 허용된 응답은 0~10의 정수 평점과 정해진 단일 선택(예·아니요 또는 yes·no)이다. 질문 원문, 자유 입력, 기타 답변, 파일, 의료·운동 정보, 채팅을 수집하는 콘텐츠는 게시하지 않는다. 설문 전용 전송과 HTTP V2 두 경로 모두 응답 형식을 검사한다.
- 분석 동의 기기에서 사용하는 기존 세션과 기기 ID, 회원의 가명 ID를 그대로 사용한다. SDK가 관리하는 배정과 노출 빈도 상태는 프로젝트마다 구분한다. 설문·안내 영역은 리플레이에서 가린다. CDN이나 SDK가 동작하지 않으면 기존 앱 화면을 유지한다.

### 대시보드에서 볼 기본 이벤트

|구분|이벤트|집계 방법|
|---|---|---|
|웹 실험| `$impression`, `$exposure` |SDK가 보낸 이벤트 이름과 `flag_key`, `experiment_key`, `variant`를 사용한다. 같은 실험의 연속된 동일 버전은 한 번만 센다. 배정만으로 노출을 만들지 않는다.|
|가이드| `[Guides-Surveys] Guide Viewed`, `Guide Completed`, `Guide Dismissed` 등|키와 단계 번호로 노출과 완료·이탈을 구분한다.|
|설문| `[Guides-Surveys] Survey Viewed`, `Survey Submitted`, `Survey Completed` 등|제출과 완료를 구분한다. 허용하지 않은 응답은 원문과 값을 제거한다.|
|시작| `[Guides-Surveys] Engagement Booted` |SDK가 보낸 경우에만 기록한다. 개별 캠페인의 노출로 집계하지 않는다.|

가이드와 설문 이벤트에는 모두 `[Guides-Surveys] ` 접두사가 붙는다. 허용 목록은 [web.mjs](../tools/engagement-sdk/web.mjs)와 [guides.mjs](../tools/engagement-sdk/guides.mjs)에 있다. 이 이벤트들은 앱 이벤트 목록의 숫자에 포함하지 않는다. `experiment_exposed`, `guide_viewed`, `survey_answered` 같은 자체 이름은 별도 발송하지 않는다. 포트폴리오에서는 두 프로젝트의 서비스별 노출과 전환을 같은 가명 ID 기준으로 비교한다.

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
