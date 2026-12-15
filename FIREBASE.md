# 온라인 3홀 대결 연결하기

기본 게임은 설정 없이 열립니다. 온라인 대결을 켜면 초대받은 친구가 먼저 참가를 수락하고 자기 시간에 3홀을 칠 수 있습니다. 같은 경기 화면을 열어 두면 점수가 자동으로 바뀝니다. 일반 대결의 결과 링크와 육성 기록은 계속 사용할 수 있습니다.

## 운영자가 한 번 할 일

[게임에서 연결 설정 열기](https://crazydann.github.io/golfer_maker/#firebase) → **처음 한 번만 하는 Firebase 설정**을 펼치세요. 콘솔로 이동하는 링크와 **경기 보안 규칙 복사** 버튼이 있습니다. 이 과정에는 프로젝트를 관리할 수 있는 Google 계정이 필요합니다.

1. [Authentication → 로그인 방법](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/providers)에서 **익명**을 켜고 저장합니다.
2. [Firestore Database](https://console.firebase.google.com/project/golfer-maker-mvp/firestore)에 `(default)` 데이터베이스가 있는지 확인합니다. 없다면 **데이터베이스 만들기 → Standard → (default) → 프로덕션 모드**로 만듭니다. 한국 사용자가 대부분이면 서울(`asia-northeast3`)을 권장합니다. 위치는 생성 뒤 바꾸기 어려우니 먼저 확인하세요.
3. 게임에서 **경기 보안 규칙 복사**를 누릅니다. [Firestore 규칙](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/rules)에서 새 전용 프로젝트의 기본 규칙을 [firestore.rules](firestore.rules) 전체 내용으로 바꾸고 게시합니다. 다른 서비스의 규칙이 이미 있다면 덮어쓰지 마세요. 전체 읽기·쓰기 허용 규칙이 함께 있으면 보호가 적용되지 않습니다.
4. [프로젝트 설정 → 내 앱](https://console.firebase.google.com/project/golfer-maker-mvp/settings/general)에서 웹 앱 설정의 `apiKey` 값만 따옴표 없이 복사합니다. [게임의 연결 설정](https://crazydann.github.io/golfer_maker/#firebase)에 직접 입력하고 **이 기기에 저장**을 누릅니다. 채팅이나 초대 링크에 키를 보내지 마세요. 서비스 계정 파일, 비밀번호, 개인 키는 사용하지 않습니다.
5. 홈의 **친구 대결 → 온라인 대결 → 새 경기 만들기**로 확인합니다. 첫 경기 생성이나 초대 확인 때 익명 로그인을 시도합니다. 기기에 저장하는 단계에서는 로그인하지 않습니다.

## 두 선수로 시험하기

- 동일한 관리자가 별도의 브라우저 프로필 두 곳에서 4단계를 완료한 뒤 각자 선수를 만듭니다. 1~3단계는 한 번만 하면 됩니다. 같은 브라우저의 탭은 익명 계정을 공유합니다. 홈 화면 앱과 브라우저는 저장소가 나뉠 수 있습니다.
- 첫 선수가 **친구 초대하기**에서 링크를 복사합니다. 두 번째 브라우저의 **친구 대결 → 초대·결과 링크 입력**에서 열고 **이 선수로 수락하기**를 누릅니다. 이제 앱을 닫아도 됩니다. 다시 열면 **친구 대결**의 빨간 점을 따라 이어갑니다.
- 경기 중에는 기기에 먼저 저장하고, 인터넷에 다시 연결해 게임을 열면 남은 홀을 순서대로 보냅니다. 두 선수가 완주하면 순위와 홀별 스코어카드, 상대 전적을 확인합니다. 진행 중인 선수는 순위에서 제외됩니다.
- 연결 설정에서 **이 기기의 설정 지우기**를 누르면 이 브라우저에 입력한 웹 키만 지웁니다. 육성 기록과 경기 보관함, 기존 익명 계정, 서버 기록은 유지됩니다. 사이트 데이터를 삭제하면 참가 당시의 익명 계정과 선수 기록을 잃을 수 있습니다.

## 운영 범위

- 현재 [공통 웹 설정](assets/firebase-config.js)의 `apiKey`는 비어 있습니다. 브라우저별 설정은 같은 출처의 `localStorage`에 저장됩니다. 테스트 설정은 다른 사람에게 배포되지 않습니다. 친구에게는 설정 없이 플레이할 수 있는 기존 링크 대결을 공유할 수 있습니다.
- 모두에게 열 때는 Firebase 웹 앱 전용 키에 [API 및 웹사이트 제한](https://firebase.google.com/docs/projects/api-keys)을 검토하고 익명 로그인과 Firestore를 실제 사이트에서 확인한 뒤 공통 웹 설정에 반영합니다. 공통 웹 키는 배포된 JavaScript와 브라우저에서 보입니다. 데이터 접근은 로그인과 Firestore 규칙으로 제어합니다. 운영 전 사용량과 결제 연결 여부를 확인하세요.
- 무작위 초대 주소를 아는 사용자는 로그인 후 경기 기록을 읽고 최대 4명까지 참가할 수 있습니다. 친구에게만 공유하세요. 중앙에는 경기 생성 시각, 코스, 방장과 참가자의 익명 ID, 선수 번호·이름·성별·외형·체형·레벨, 홀별 공략·집중·점수만 저장합니다. 상세 능력치, 나이, 자금, 시즌 일정은 기기에 둡니다.
- 앱은 기기별로 최대 12경기를 보관합니다. **기록 정리**는 이 기기의 전적과 전송 대기 중인 샷을 지웁니다. Firestore 경기 문서는 자동 만료되지 않습니다. 프로젝트 관리자가 보관 기간을 정해 콘솔에서 정리하세요.
- 참가자 본인만 한 홀씩 결과를 추가할 수 있습니다. 이미 낸 결과나 다른 사람의 카드를 바꿀 수 없습니다. 샷 결과는 기기에서 계산하므로 친선 경기로 운영합니다. 서버에서 샷을 판정하는 공식 랭킹, 자동 대리 플레이, 외부 푸시 알림은 제공하지 않습니다.

## 개발과 검증

일반 플레이에는 npm 설치가 필요 없습니다. Firebase JS SDK는 [빌드 설정](tools/firebase-sdk/package.json)으로 필요한 모듈만 묶었습니다. [Apache 2.0 라이선스](tools/firebase-sdk/LICENSE)를 따르며 다시 빌드하려면 다음을 실행합니다.

```sh
(cd tools/firebase-sdk && npm ci --ignore-scripts && npm run build)
```

`node --test`로 경기 규칙을 검사합니다. 기본 `python3 online_smoke.py`는 외부 요청을 차단하고 두 브라우저가 공유하는 테스트 데이터로 확인합니다. 실제 Firebase SDK와 규칙을 함께 검사할 때는 Java 21, Node.js 22, Python Playwright 및 Chromium이 설치된 환경에서 아래 명령을 실행합니다. 한 터미널에서 `python3 -m http.server 8029 --bind 127.0.0.1`을 실행한 뒤 다른 터미널을 사용하세요.

```sh
export GOLFER_URL=http://127.0.0.1:8029/
GOLFER_EMULATOR=1 npx --yes firebase-tools@15.40.0 emulators:exec \
  --project demo-golfer-maker --only auth,firestore \
  'node tools/firestore-rules.mjs && python3 online_smoke.py'
```

Pages QA는 위 검사를 데모 프로젝트에서 실행합니다. 공개 사이트에서는 Chromium과 WebKit으로 설정 저장·해제, 초대, 점수 동기화 화면과 재접속을 테스트 데이터로 검사합니다. 이 절차로 개인 Firebase 프로젝트의 설정이나 할당량은 확인할 수 없습니다.
