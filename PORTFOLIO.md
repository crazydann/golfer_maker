# 서비스별 Amplitude 분석과 포트폴리오

## 연결 상태

[게임 분석 모듈](assets/portfolio.js)은 미국 리전의 `mk-demo-golfer-maker` 프로젝트에 연결합니다. **설정 → 이용 통계 공유** 또는 **내 멤버십 → 이용 통계 공유**에서 켠 뒤부터 동작합니다. 바로얼라인은 `mk-demo-baro-align`에 따로 보냅니다. Portfolio에 별도 전송하지 않습니다. 자세한 운영 범위와 QA는 [분석 계약](docs/tracking-plan.md)에 정리했습니다.

## 두 서비스가 맞춰야 할 값

| 항목 | 규칙 |
|---|---|
| 계정 | 골퍼 메이커와 바로얼라인을 같은 Firebase 프로젝트 `golfer-maker-mvp`의 별도 웹 앱으로 등록합니다. 각 앱에서 동일한 Google 계정이나 인증을 마친 이메일 계정으로 로그인하면 같은 Firebase UID를 사용합니다. 로그인 상태, 서비스별 가입과 분석 동의는 따로 관리합니다. |
| `user_id` | UTF-8로 인코딩한 문자열 `portfolio:v1:golfer-maker-mvp:` 뒤에 원본 Firebase UID를 이어 붙인 전체 바이트를 SHA-256으로 해시하고 소문자 16진수 64자리로 표현합니다. 공백과 줄바꿈을 추가하지 않습니다. |
| `event_type` | 두 앱에서 공통으로 쓰는 `service_opened`는 동의한 회원 또는 비회원의 앱 시작을 뜻합니다. 골퍼 메이커에서는 페이지 로드 후 동의와 이용 자격을 확인한 시점에 한 번 기록합니다. 한 화면을 다시 그리거나 재접속 확인을 반복해도 중복 기록하지 않습니다. |
| `event_properties.service` | 골퍼 메이커는 `golfer-maker`를 사용합니다. 다른 앱도 자체 서비스 이름을 소문자 영문과 하이픈으로 고정합니다. |
| `event_properties.schema_version` | 숫자 `1`입니다. |
| `event_properties.display_mode` | 홈 화면 실행은 `standalone`, 일반 브라우저는 `browser`입니다. |
| `insert_id` | 이벤트마다 새 UUID를 부여합니다. |
| `time` | 이벤트 시각을 Unix 밀리초 정수로 기록합니다. |

### 공통 ID 확인 예시

개발용 UID `demoSharedMember01`을 넣으면 두 앱에서 다음 값이 나와야 합니다.

```text
8b23d8c5374605f8229100d40884c5d040b3440fba42b298965cee27af847fa1
```

```js
async function portfolioId(uid) {
  const bytes = new TextEncoder().encode('portfolio:v1:golfer-maker-mvp:' + uid)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}
```

UID의 대소문자를 유지합니다. 앱 이름, 로그인 방법, 회원번호, 이메일, 닉네임, 브라우저 기기 ID는 계산에 넣지 않습니다. 이메일 주소가 같아도 Firebase UID가 다르면 두 계정의 이벤트를 합치지 않습니다. 이 값은 가명 정보이므로 개인 정보와 동일한 주의가 필요합니다. 로그인이나 접근 권한 판정에는 쓸 수 없습니다.

### 골퍼 메이커 주요 이벤트

| 이벤트 | 발생 시점 |
|---|---|
| `golfer_created` | 새 선수를 확정했을 때 |
| `training_claimed` | 개인 훈련 완료를 확인해 성장 결과를 받았을 때 |
| `friend_accepted` | 받은 친구 신청의 수락이 서버에 저장됐을 때 |
| `match_invitation_sent` | 특정 친구에게 대결 초대를 등록했을 때 |
| `link_round_completed` | 결과 공유 방식의 3홀을 내가 끝냈을 때 |
| `online_round_completed` | 온라인 대결의 마지막 샷을 내 기기에 기록했을 때 |

포트폴리오에서는 같은 기간에 각 서비스에서 `service_opened`를 남긴 회원의 교집합이나 한쪽 서비스 이용 후 다른 서비스도 시작한 회원 비율을 확인할 수 있습니다. 양쪽의 고유 사용자 수를 단순 합산하면 중복 회원이 생깁니다. 양쪽 앱에서 동의하고 가입한 회원의 사용 흐름만 연결됩니다. 이 표본으로 게스트를 포함한 전체 이용자 전환율을 계산할 수 없습니다.

## 운영 확인

두 앱의 `service_opened` 중 회원 가명 ID가 있는 표본으로 교집합을 계산합니다. 비회원에게는 `user_id`가 없습니다. 계정 변경이나 통계 철회 뒤에는 앞선 세션의 식별자를 재사용하지 않습니다. 운영자는 개인정보 안내와 보관·삭제 절차를 확인하고 실제로 동의한 표본의 수신 여부, 리플레이 재생과 가림을 각 프로젝트에서 확인합니다.
