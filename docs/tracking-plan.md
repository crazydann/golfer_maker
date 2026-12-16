# 골퍼 메이커 분석 계약

## 운영 설정

- `mk-demo-golfer-maker` (934186)의 미국 수집 주소에만 보낸다. Portfolio는 조회용이다. 분석과 리플레이는 모두 기본값이 꺼짐이고 과거 활동은 소급 전송하지 않는다.
- **설정 → 이용 통계 공유**에서 본인이 켜면 그 시점부터 수집한다. 세션 리플레이는 별도로 켠다. 두 앱에서 각각 동의한 회원만 같은 가명 ID로 분석한다. 비회원은 해당 탭에서만 선택할 수 있고 로그인 시 초기화한다. 회원은 해당 앱과 기기에서 회원별로 선택한다.
- 앱 동작과 분석 전송은 독립적이다. 오프라인이나 오류로 전달하지 못한 이벤트를 나중에 보내지 않는다. 통계 철회 시 리플레이와 진행 중인 전송도 중단한다.
- 일반 행동은 등록된 이름으로 HTTP V2에 직접 보낸다. 계정과 화면 텍스트, 입력값, 운동 수치, 링크, 자유 형식 속성은 보내지 않는다. 별도 허용한 고정 조작 ID와 화면 ID만 추가한다. 리플레이는 허용 세션의 100%를 대상으로 하며 Amplitude 프로젝트의 원격 중지, 표본 비율, 최소 길이, 타기팅 제한을 따른다. [가림 범위와 SDK 빌드](../tools/replay-sdk/README.md)를 참고한다.

## 이벤트 관리

`analytics/events.json`의 `defined`에는 실제 호출과 허용 목록이 모두 있는 87개 이름이 있다. 배포와 실제 수신은 따로 확인한다. `planned`는 향후 실험, 가이드·설문, 광고 등을 위한 후보이다. 화면에 없던 광고의 노출이나 권한 없는 계정 동작을 집계하지 않는다. `proposedProperties`는 후보이고 허용 속성은 `analytics/properties.json`에 정의한다.

- `service_opened`는 페이지에서 처음으로 전송에 동의한 상태가 확인된 시점이다. `session_started`는 새 페이지와 30분 이상 활동이 없던 뒤 첫 활동에 기록한다. 비회원에게는 회원 ID가 없다. `device_id`는 매 세션 무작위로 새로 만든다. 회원 유지율과 비회원 세션 수를 분리한다.
- `screen_viewed`와 `screen_exited`는 화면이 실제 전환될 때 기록한다. 같은 화면의 재렌더링을 반복 집계하지 않는다. `control_activated`는 사용자가 조작한 사실만 기록한다. 시간이 지났어도 받지 않은 훈련과 실제 수령을 구분한다.
- `replay_started`는 캡처 시작과 SDK 연결 ID를 확인한 시점이다. 실제 재생은 Amplitude에서 확인한다. 쿼리나 초대 코드가 있는 주소, 인증 폼과 개인 기록은 리플레이에서 제외한다.
- 광고나 실험이 추가될 때 요청·실제 노출·반응을 구분한다. 가이드·설문 및 광고 공급자가 직접 보내는 이벤트가 있는지 먼저 대조한다.

## 변경과 확인

공통 전송 코드는 `vendor/amplitude/client.js`에 있다. 제품별 허용 목록과 화면 판정은 `assets/portfolio.js`에 있다. 이 목록과 이름 정의, 실제 발생 지점, 테스트를 같이 갱신한다. [공통 정책](../product-standards/POLICY.md)과 앱별 배포 검증을 함께 적용한다.

```sh
node product-standards/check.mjs --base origin/main
node --test product-standards/*.test.mjs tools/replay-sdk/privacy.test.mjs
python3 product-standards/browser.py
python3 product-standards/capture.py
```

`capture.py`는 합성 사용자로 실제 SDK와 HTTP 요청 본문을 로컬에서 검증한다. 운영 프로젝트로 시험 이벤트를 전송하지 않는다. 배포 후 `node product-standards/live-config.mjs`는 사용자를 만들지 않고 공개 리플레이 설정만 조회한다. 실제 수신 건수, 재생 가능 여부, Portfolio 회원 교집합은 관리자 화면에서 확인한다.
