# 멤버십과 친구 대결 운영

[운영자 설정 안내](https://crazydann.github.io/golfer_maker/setup.html)에서 콘솔을 열고 현재 배포본과 같은 보안 규칙을 복사할 수 있습니다. 계정 설정은 운영자가 한 번 진행합니다. 플레이어가 키를 입력하는 화면은 없습니다. 버전 23에서 기기에 넣어 둔 시험용 웹 키는 버전 24에서 제거됩니다.

## 프로젝트 연결

1. [요금제](https://console.firebase.google.com/project/golfer-maker-mvp/usage)를 확인합니다. 이 프로젝트는 GitHub Pages, Firebase Authentication, Firestore Standard 기본 데이터베이스만 사용합니다. Firebase Spark 무료 할당량 내에서 시험할 수 있도록 구성했습니다. 결제 전환, 전화번호 인증, 별도 서버 배포가 필요하지 않습니다. 사용량이 무료 한도를 넘으면 온라인 기능이 일시 중단될 수 있습니다.
2. [로그인 방법](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/providers)에서 **익명**과 **Google**을 사용 설정하고 지원 이메일을 지정합니다. [Authentication 설정](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/settings)의 승인된 도메인에서 `crazydann.github.io`를 허용합니다. GitHub Pages의 하위 경로는 넣지 않습니다.
3. [Firestore](https://console.firebase.google.com/project/golfer-maker-mvp/firestore)에서 `(default)`가 없는 경우에만 Standard · 프로덕션 모드로 생성합니다. 한국 사용자 중심이면 서울(`asia-northeast3`)을 권장합니다. 설치 후 위치 변경은 어렵습니다.
4. [운영자 설정 안내](https://crazydann.github.io/golfer_maker/setup.html)에서 **보안 규칙 복사**를 누릅니다. [Firestore 규칙](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/rules)에서 게임 전용 프로젝트의 규칙을 [firestore.rules](firestore.rules) 전체로 바꾸고 게시합니다. 기존 다른 서비스의 규칙을 덮어쓰지 마세요. 전체 허용 규칙이 남아 있으면 보호가 적용되지 않습니다. GitHub Pages의 자동 배포는 Firebase 규칙에 적용되지 않습니다.
5. [프로젝트 설정 → 내 앱](https://console.firebase.google.com/project/golfer-maker-mvp/settings/general)에서 웹 앱의 `apiKey`를 확인하고 [공통 웹 설정](assets/firebase-config.js)에 반영해 `main`에 저장합니다. 웹 키는 저장소와 브라우저에서 볼 수 있습니다. [공식 안내](https://firebase.google.com/docs/projects/api-keys)에 따라 웹 앱용 키의 API 및 웹사이트 제한을 검토합니다. 게임 주소는 `https://crazydann.github.io/*`입니다. 비밀번호나 서비스 계정 개인 키를 입력하면 안 됩니다.
6. 배포 후 일반 브라우저 두 곳에서 서로 다른 계정으로 가입하고, 친구 신청과 수락, 대결 초대, 나중에 수락과 결과 집계를 확인합니다. 한 회원은 다른 브라우저에서 같은 Google 계정으로 다시 로그인해 선수와 경기를 확인하세요. Google 로그인은 Safari 또는 Chrome 등 외부 브라우저에서 진행합니다.

## 플레이어 경로

- 첫 화면에서 바로 골퍼를 만들면 게스트로 시작합니다. **첫 주 코칭**은 선택 사항입니다. 초대를 받아 열면 빠른 생성 버튼이 기본 정보 아래에 표시됩니다.
- **로그인 · 기존 골퍼 불러오기** 또는 **설정 → 회원 가입 · 내 골퍼 불러오기**에서 Google 로그인 후 닉네임을 정합니다. 한글·영문·숫자 2~8자를 사용하며 영문 대소문자는 구분하지 않습니다. 중복된 경우 다른 이름을 제안합니다. 한 번 변경할 수 있습니다. 회원번호는 8자리입니다.
- 새 기기에서 같은 계정으로 로그인하면 클라우드의 골퍼를 복원합니다. 기기와 계정에 서로 다른 기록이 있으면 둘 다 비교한 뒤 선택합니다. 다른 기기의 최신 기록을 자동으로 덮어쓰지 않습니다. **내 멤버십 → 지금 저장하기**에서 동기화 상태를 확인하세요. 기록을 교체할 때 직전 사본을 이 브라우저에 남깁니다.
- **친구 대결 → 내 친구**에서 닉네임 또는 회원번호로 검색하거나 초대 링크를 공유합니다. 상대가 수락하면 친구가 됩니다. 친구 신청, 대결 수락은 별개입니다. 원치 않는 요청은 거절하거나 해당 계정을 차단할 수 있습니다. 프로필의 **친구 신청과 대결 초대**를 꺼서 새 요청을 막을 수 있습니다.
- **친구 대결 → 온라인 대결**에서는 최대 4명이 각자 편할 때 3홀을 칩니다. 같은 경기 화면을 열면 점수가 실시간으로 바뀝니다. 링크를 아는 사람은 로그인 후 경기의 카드를 보고 남은 자리에 참가할 수 있습니다. 참가 시점의 실력을 그대로 사용하고, 인터넷이 끊기면 기기에 먼저 기록하고 다음 연결 때 전송합니다.
- 초대 종류는 `#club=` 친구 신청, `#match=` 온라인 대결, `#friends=` 일반 링크 대결입니다. 설치한 앱에 선수가 있는 경우 **친구 대결 → 초대·결과 링크 입력**에 주소를 그대로 붙여 넣습니다. 홈 화면 추가는 선택 사항입니다. 설치를 미루면 7일간 다시 안내하지 않습니다.

## 데이터와 범위

| 저장 위치 | 보관 내용 및 권한 |
|---|---|
| `members`, `nicknames`, `numbers` | 닉네임, 검색용 소문자, 회원번호, 변경 횟수, 초대 허용 여부, 계정 식별자. 로그인한 회원의 정확한 값 검색만 허용합니다. 프로필과 검색용 문서는 함께 등록합니다. |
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
python3 online_smoke.py
python3 install_smoke.py
python3 induction_smoke.py
GOLFER_EMULATOR=1 npx --yes firebase-tools@15.40.0 emulators:exec \
  --project demo-golfer-maker --only auth,firestore \
  'node tools/firestore-rules.mjs && python3 online_smoke.py && python3 member_smoke.py'
```

Pages QA에서 Firestore 규칙과 Firebase JS SDK는 데모 프로젝트에서 실행합니다. 회원 테스트는 에뮬레이터에만 전달하는 테스트 계정으로 로그인합니다. 공개 주소에서는 운영 데이터를 쓰지 않고 Chromium과 WebKit으로 게스트 동선과 모의 경기, 설치 안내를 확인합니다. 실제 프로젝트의 승인된 도메인, 로그인 팝업, 운영 규칙, 할당량은 프로젝트 소유자의 별도 확인이 필요합니다.
