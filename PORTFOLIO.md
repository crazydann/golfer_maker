# 서비스별 Amplitude 분석과 포트폴리오

## 연결 상태

골퍼 메이커의 분석 전송은 꺼져 있습니다. [게임 분석 모듈](assets/portfolio.js)의 Amplitude 프로젝트 키와 리전이 비어 있어 동의 메뉴가 표시되지 않고, 분석 요청과 대기열도 만들지 않습니다. Firebase 웹 키는 회원 로그인과 게임 저장에만 사용합니다.

[공통 계정](FIREBASE.md)을 쓰는 다른 서비스는 각자의 Amplitude 프로젝트에만 이벤트를 보냅니다. 두 프로젝트를 같은 Amplitude 조직과 데이터 리전에 두고 포트폴리오에서 함께 조회합니다. 포트폴리오용 이벤트를 추가 전송하지 않습니다. 연결 전에는 실제 조직의 Portfolio 사용 권한, 요금제와 사용량 한도를 확인합니다.

## 두 서비스가 맞춰야 할 값

| 항목 | 규칙 |
|---|---|
| 계정 | 두 웹 앱을 같은 Firebase 프로젝트 `golfer-maker-mvp`에 등록합니다. 동일한 Google 계정의 Firebase UID를 사용합니다. 서비스별 가입은 따로 처리합니다. |
| `user_id` | UTF-8로 인코딩한 문자열 `portfolio:v1:golfer-maker-mvp:` 뒤에 원본 Firebase UID를 이어 붙인 전체 바이트를 SHA-256으로 해시하고 소문자 16진수 64자리로 표현합니다. 공백과 줄바꿈을 추가하지 않습니다. |
| `event_type` | 두 앱에서 공통으로 쓰는 `service_opened`는 동의한 회원의 앱 시작을 뜻합니다. 골퍼 메이커에서는 페이지 로드 후 멤버십을 확인한 시점에 한 번 기록합니다. 한 화면을 다시 그리거나 재접속 확인을 반복해도 중복 기록하지 않습니다. |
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

UID의 대소문자를 유지합니다. 앱 이름, 회원번호, 이메일, 닉네임, 브라우저 기기 ID는 계산에 넣지 않습니다. 이 값은 가명 정보이므로 개인 정보와 동일한 주의가 필요합니다. 로그인이나 접근 권한 판정에는 쓸 수 없습니다.

### 골퍼 메이커 이벤트

| 이벤트 | 발생 시점 |
|---|---|
| `golfer_created` | 새 선수를 확정했을 때 |
| `training_claimed` | 개인 훈련 완료를 확인해 성장 결과를 받았을 때 |
| `friend_accepted` | 받은 친구 신청의 수락이 서버에 저장됐을 때 |
| `match_invitation_sent` | 특정 친구에게 대결 초대를 등록했을 때 |
| `link_round_completed` | 결과 공유 방식의 3홀을 내가 끝냈을 때 |
| `online_round_completed` | 온라인 대결의 마지막 샷을 내 기기에 기록했을 때 |

포트폴리오에서는 같은 기간에 각 서비스에서 `service_opened`를 남긴 회원의 교집합이나 한쪽 서비스 이용 후 다른 서비스도 시작한 회원 비율을 확인할 수 있습니다. 양쪽의 고유 사용자 수를 단순 합산하면 중복 회원이 생깁니다. 양쪽 앱에서 동의하고 가입한 회원의 사용 흐름만 연결됩니다. 이 표본으로 게스트를 포함한 전체 이용자 전환율을 계산할 수 없습니다.

## 수집을 시작하기 전에

1. 각 서비스의 개인정보 안내와 분석 목적, 공유 범위, 보관 기간, 거부 및 삭제 절차를 검토합니다. 골퍼 메이커는 회원별·기기별로 동의를 받으며 기본값은 꺼짐입니다. 다른 서비스의 동의는 상속하지 않습니다.
2. 각 앱에는 해당 Amplitude 프로젝트의 공개 수집 키만 설정합니다. 골퍼 메이커의 `config.projectKey`에는 게임 프로젝트 키를, `config.region`에는 실제 프로젝트의 `US` 또는 `EU`를 지정합니다. 비밀 키는 웹 앱에 넣지 않습니다. 다른 앱에서는 별도 프로젝트 키를 사용합니다.
3. 골퍼 메이커는 실제 배포 경로에서 로그인과 골퍼 가입이 확인되고, **내 멤버십 → 이용 통계 공유**에서 동의한 회원의 이후 활동만 수집합니다. 동의 이전의 활동을 소급 전송하지 않습니다. 기기 변경, 로그인 전, 게스트, 미가입, 테스트 환경에서는 통계를 보내지 않습니다. 계정이 바뀌면 해당 계정의 동의를 새로 확인합니다.
4. [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2)를 통해 명시한 이벤트만 전송합니다. 이름, 이메일, 원본 UID, 회원번호, 선수 정보, 초대 링크, 경기방 토큰, 전체 URL은 이벤트에 넣지 않습니다. 자동 화면 수집과 세션 리플레이는 사용하지 않습니다. 오프라인이거나 요청이 실패하면 재전송하지 않습니다.
5. `node --test portfolio.test.js`로 공통 ID, 단일 목적지, 거절과 철회, 사용자 전환, 전송 실패를 검사합니다. 실제 연결 시 동의한 테스트 회원으로 양쪽 앱에서 각각 한 번 실행합니다. 각 프로젝트에는 자체 이벤트만, 포트폴리오에는 같은 `user_id` 한 명과 두 서비스의 이벤트가 보여야 합니다. 별도 계정으로 전환해서 ID가 달라지는지도 확인합니다.
