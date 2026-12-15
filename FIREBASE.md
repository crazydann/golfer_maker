# 멤버십과 친구 대결 운영

[운영자 설정 안내](https://crazydann.github.io/golfer_maker/setup.html)에서 콘솔을 열고 현재 배포본과 같은 보안 규칙을 복사할 수 있습니다. 계정 설정은 운영자가 한 번 진행합니다. 플레이어가 키를 입력하는 화면은 없습니다. 버전 23에서 기기에 넣어 둔 시험용 웹 키는 버전 24에서 제거됩니다.

게임 웹 앱의 공개 설정을 등록했습니다. [운영자 설정 안내](https://crazydann.github.io/golfer_maker/setup.html)에서 **로그인 도메인 확인**을 누르면 공개된 승인 도메인 목록에 게임 주소가 있는지 확인합니다. 이 검사는 로그인 계정을 만들거나 게임 데이터를 쓰지 않습니다. 로그인 방법과 Firestore 규칙은 따로 확인하세요.

[Amplitude 포트폴리오 연동 안내](PORTFOLIO.md)에서 두 서비스의 공통 회원 식별 규칙을 확인하세요. 아직 Amplitude 프로젝트를 연결하지 않았으며 이용 통계 전송은 꺼져 있습니다.

## 두 서비스에서 한 계정 사용하기

같은 운영자가 관리하는 두 서비스가 계정을 함께 쓰려면 기존 `golfer-maker-mvp`의 Firebase Authentication을 한 곳에서 사용합니다. 앞으로 추가할 서비스는 별도 웹 앱으로 등록합니다. 현재 다른 서비스는 연결하지 않았습니다. 비어 있는 별도 프로젝트를 삭제하거나 그곳에서 먼저 회원을 발급할 필요는 없습니다.

| 구분 | 운영 방법 |
|---|---|
| 공통 계정 | 같은 프로젝트에서 같은 Google 계정으로 로그인하면 같은 Firebase UID를 사용합니다. 이메일, 닉네임, 골퍼 회원번호, 기기의 익명 ID로 계정을 합치지 않습니다. |
| 서비스 가입 | Google 로그인을 마쳐도 골퍼 메이커 가입은 선택입니다. 닉네임을 등록해야 게임 회원번호를 발급하고 선수 기록을 연결합니다. 각 서비스의 가입 여부와 동의, 공개 정보는 따로 관리합니다. |
| 데이터와 접근 권한 | 골퍼 회원 자료는 `services/golfer-maker/` 아래에 둡니다. 기존 초대 링크를 위해 `golfRooms` 경로는 유지합니다. 두 번째 서비스는 자체 경로와 소유자 규칙을 사용합니다. 현재 게임 규칙은 다른 경로의 접근을 허용하지 않습니다. |
| 로그인 유지 | 웹 앱마다 고유한 SDK 앱 이름과 저장 키를 사용합니다. 게임의 이름은 `golfer-maker`입니다. 다른 주소나 홈 화면에서 다시 로그인할 수 있습니다. 로그인 토큰을 링크에 넣지 않습니다. |
| 운영 범위 | Auth 설정, 할당량, 프로젝트 관리자 권한을 공유합니다. 개별 서비스 탈퇴 시 공통 Auth 계정을 삭제하면 다른 서비스의 로그인도 중단됩니다. 전체 계정 삭제와 서비스 탈퇴를 구분하세요. |

### 두 번째 서비스를 열 때

1. [프로젝트 설정](https://console.firebase.google.com/project/golfer-maker-mvp/settings/general)에서 새 웹 앱을 추가합니다. 같은 프로젝트의 새 앱 설정과 고유한 앱 이름을 사용하고 실제 배포 도메인을 승인합니다. 웹 앱 ID와 API 키는 서비스 간 접근을 막는 수단이 아닙니다. 같은 사용자가 두 서비스에 가입했다면 두 클라이언트에서 모두 본인 권한을 행사할 수 있습니다.
2. 기기 저장소를 격리하려면 서비스마다 서로 다른 호스트 이름을 사용하세요. 같은 도메인의 경로만 다르면 브라우저 저장 공간을 공유합니다. 각 앱의 서비스 워커 범위를 한정하고 전체 저장소를 지우지 않습니다.
3. 두 서비스의 Firestore 규칙을 한 파일에서 관리합니다. 각 서비스의 가입 여부와 문서 소유자를 검사하고 모든 로그인 사용자를 허용하는 포괄 규칙을 두지 않습니다. 규칙은 같은 데이터베이스에 게시할 때 전체가 교체됩니다. 두 웹 앱과 미가입 계정, 상대 회원, 게스트로 에뮬레이터 검사를 마친 뒤 합친 규칙을 게시합니다.
4. 개인용 기기 기록은 사용자가 연결을 선택하면 해당 서비스에만 저장합니다. 연결 직전에 기기 기록과 기존 서버 기록을 비교합니다. 별도 프로젝트에서 이미 발급한 UID가 있다면 본인 확인과 이전 계획이 필요합니다.

서비스 운영 주체, 민감정보 접근 인력, 결제 또는 장애 범위를 분리해야 한다면 별도 프로젝트를 검토합니다. 이때 각 프로젝트의 Firebase Auth에서 Google 로그인을 켜도 공통 UID는 보장되지 않습니다. 별도 인증 연동이나 신뢰할 수 있는 서버가 필요할 수 있습니다.

**이전 배포본을 시험한 경우** 버전 24는 공통 웹 키가 비어 있는 상태로 배포됐습니다. 직접 키를 입력해 루트 `members`에 회원을 만든 경우 규칙 교체 전에 기존 문서를 백업하세요. 회원, 검색 색인, 저장본, 친구 관계와 대결 초대의 문서 ID를 보존해 게임 경로로 옮기고, 각 이름과 번호에 맞는 사용 여부 문서를 생성한 다음 건수와 복원을 확인해야 합니다. 기기의 게스트 저장본과 `golfRooms`는 이동할 필요가 없습니다.

## 프로젝트 연결

1. [요금제](https://console.firebase.google.com/project/golfer-maker-mvp/usage)를 확인합니다. 이 프로젝트는 GitHub Pages, Firebase Authentication, Firestore Standard 기본 데이터베이스만 사용합니다. Firebase Spark 무료 할당량 내에서 시험할 수 있도록 구성했습니다. 결제 전환, 전화번호 인증, 별도 서버 배포가 필요하지 않습니다. 사용량이 무료 한도를 넘으면 온라인 기능이 일시 중단될 수 있습니다.
2. [로그인 방법](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/providers)에서 **익명**과 **Google**을 사용 설정하고 지원 이메일을 지정합니다. [Authentication 설정](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/settings)의 승인된 도메인에서 `crazydann.github.io`를 허용합니다. GitHub Pages의 하위 경로는 넣지 않습니다.
3. [Firestore](https://console.firebase.google.com/project/golfer-maker-mvp/firestore)에서 `(default)`가 없는 경우에만 Standard · 프로덕션 모드로 생성합니다. 한국 사용자 중심이면 서울(`asia-northeast3`)을 권장합니다. 설치 후 위치 변경은 어렵습니다.
4. [운영자 설정 안내](https://crazydann.github.io/golfer_maker/setup.html)에서 **보안 규칙 복사**를 누릅니다. 아직 다른 서비스가 연결되지 않았다면 [Firestore 규칙](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/rules)에서 [firestore.rules](firestore.rules) 전체를 게시합니다. 기존 다른 서비스의 규칙을 덮어쓰지 마세요. 전체 허용 규칙이 남아 있으면 보호가 적용되지 않습니다. GitHub Pages의 자동 배포는 Firebase 규칙에 적용되지 않습니다.
5. [공통 웹 설정](assets/firebase-config.js)은 등록했습니다. 키를 교체하는 경우에만 [프로젝트 설정 → 내 앱](https://console.firebase.google.com/project/golfer-maker-mvp/settings/general)에서 발급한 웹 앱 설정을 반영해 `main`에 저장합니다. 웹 키는 저장소와 브라우저에서 볼 수 있습니다. [공식 안내](https://firebase.google.com/docs/projects/api-keys)에 따라 웹 앱용 키의 API 및 웹사이트 제한을 검토합니다. 게임 주소는 `https://crazydann.github.io/*`입니다. 비밀번호나 서비스 계정 개인 키를 입력하면 안 됩니다.
6. 배포 후 일반 브라우저 두 곳에서 서로 다른 계정으로 가입하고, 친구 신청과 수락, 대결 초대, 나중에 수락과 결과 집계를 확인합니다. 한 회원은 다른 브라우저에서 같은 Google 계정으로 다시 로그인해 선수와 경기를 확인하세요. Google 로그인은 Safari 또는 Chrome 등 외부 브라우저에서 진행합니다.

## 플레이어 경로

- 첫 화면에서 바로 골퍼를 만들면 게스트로 시작합니다. **첫 주 코칭**은 선택 사항입니다. 초대를 받아 열면 빠른 생성 버튼이 기본 정보 아래에 표시됩니다.
- **로그인 · 기존 골퍼 불러오기** 또는 **설정 → 회원 가입 · 내 골퍼 불러오기**에서 Google 로그인 후 닉네임을 정합니다. 한글·영문·숫자 2~8자를 사용하며 영문 대소문자는 구분하지 않습니다. 중복된 경우 다른 이름을 제안합니다. 한 번 변경할 수 있습니다. 회원번호는 8자리입니다.
- 새 기기에서 같은 계정으로 로그인하면 클라우드의 골퍼를 복원합니다. 기기와 계정에 서로 다른 기록이 있으면 둘 다 비교한 뒤 선택합니다. 다른 기기의 최신 기록을 자동으로 덮어쓰지 않습니다. **내 멤버십 → 지금 저장하기**에서 동기화 상태를 확인하세요. 기록을 교체할 때 직전 사본을 이 브라우저에 남깁니다.
- **친구 대결 → 내 친구**에서 닉네임 또는 회원번호로 검색하거나 초대 링크를 공유합니다. 상대가 수락하면 친구가 됩니다. 친구 신청, 대결 수락은 별개입니다. 원치 않는 요청은 거절하거나 해당 계정을 차단할 수 있습니다. 프로필의 **친구 신청과 대결 초대**를 꺼서 새 요청을 막을 수 있습니다.
- **친구 대결 → 온라인 대결**에서는 최대 4명이 각자 편할 때 3홀을 칩니다. 같은 경기 화면을 열면 점수가 실시간으로 바뀝니다. 링크를 아는 사람은 로그인 후 경기의 카드를 보고 남은 자리에 참가할 수 있습니다. 참가 시점의 실력을 그대로 사용하고, 인터넷이 끊기면 기기에 먼저 기록하고 다음 연결 때 전송합니다.
- 초대 종류는 `#club=` 친구 신청, `#match=` 온라인 대결, `#friends=` 일반 링크 대결입니다. 설치한 앱에 선수가 있는 경우 **친구 대결 → 초대·결과 링크 입력**에 주소를 그대로 붙여 넣습니다. 홈 화면 추가는 선택 사항입니다. 설치를 미루면 7일간 다시 안내하지 않습니다.

## 데이터와 범위

아래 Firestore 경로는 `golfRooms`를 제외하고 모두 `services/golfer-maker/` 아래에 있습니다.

| 저장 위치 | 보관 내용 및 권한 |
|---|---|
| `takenNames`, `takenNumbers` | 이름과 번호의 중복 확인용입니다. Google 계정으로 정확한 값의 사용 여부만 확인합니다. 문서에는 `taken: true`만 기록합니다. |
| `members`, `nicknames`, `numbers` | 닉네임, 검색용 소문자, 회원번호, 변경 횟수, 초대 허용 여부, 계정 식별자. 자기 가입 여부를 제외한 검색은 게임 회원만 가능합니다. 프로필과 두 검색용 문서, 두 중복 확인 문서를 함께 등록합니다. |
| `saves` | 계정 본인만 읽고 쓸 수 있는 선수, 시즌 기록, 훈련, 졸업 선수, 회원 본인의 온라인 경기 보관함입니다. 기기에서 변경을 모아 저장하며 서버 버전 번호로 동시 덮어쓰기를 막습니다. |
| `relations`, `challenges` | 두 회원의 신청·수락·차단 상태, 대결 초대와 응답입니다. 당사자만 접근합니다. |
| `golfRooms` | 방장과 참가자 ID, 선수 번호·이름·외모·성별·체형·레벨, 코스, 공략과 점수입니다. 참가자 본인만 한 홀씩 추가할 수 있습니다. |
| 기기 | 게스트 시즌, 일반 링크 대결 기록, 소리와 글자 크기, 설치 알림 설정입니다. |

Google 로그인 정보는 Firebase Authentication에서 처리합니다. 친구 프로필에는 이메일을 넣지 않습니다. 회원 기록은 관리자가 별도로 삭제하기 전까지 서버에 남습니다. 기기에서 온라인 경기를 정리해도 다른 참가자의 경기 문서는 유지됩니다. 사이트 데이터 삭제 시 게스트 선수와 익명 계정은 복구할 수 없을 수 있습니다. 계정에 연결해 저장이 끝난 것을 확인하세요. 오프라인에서는 최신 서버 기록을 가져올 수 없습니다.

친선 경기는 기기에서 점수를 계산합니다. 공식 순위에 필요한 서버 샷 판정, 게임 외부 푸시 알림, 유료 메시지 발송은 사용하지 않습니다.

## 개발과 검증

게임 설치에 npm이 필요하지 않습니다. [Firebase JS SDK](tools/firebase-sdk/package.json)는 필요한 모듈만 묶어 프로젝트에 포함했습니다. [Apache 2.0 라이선스](tools/firebase-sdk/LICENSE)를 따릅니다.

```sh
(cd tools/firebase-sdk && npm ci --ignore-scripts && npm run build)
node --test
python3 -m http.server 8029 --bind 127.0.0.1
```

다른 터미널에서 다음을 실행합니다. Node.js 22, Java 21, Python Playwright, Chromium이 필요합니다.

```sh
export GOLFER_URL=http://127.0.0.1:8029/
python3 member_smoke.py
python3 operator_smoke.py
python3 online_smoke.py
python3 install_smoke.py
python3 induction_smoke.py
GOLFER_EMULATOR=1 npx --yes firebase-tools@15.40.0 emulators:exec \
  --project demo-golfer-maker --only auth,firestore \
  'node tools/firestore-rules.mjs && python3 online_smoke.py && python3 member_smoke.py'
```

Pages QA에서 Firestore 규칙과 Firebase JS SDK는 데모 프로젝트에서 실행합니다. 회원 테스트는 에뮬레이터에만 전달하는 테스트 계정으로 로그인합니다. 공개 주소에서는 운영 데이터를 쓰지 않고 Chromium과 WebKit으로 게스트 동선과 모의 경기, 설치 안내를 확인합니다. 운영자 화면 검사는 Pages QA에서만 Firebase Auth의 공개 설정을 읽어 승인된 도메인 상태를 표시합니다. 실제 로그인 제공자, 팝업, 운영 규칙과 할당량은 프로젝트 소유자의 별도 확인이 필요합니다.
