# 운영자 전용 전체 회원 확인

**대결 라운지 → 전체 골퍼**에서 회원끼리 대결할 때는 아래 운영자 권한이 필요 없습니다. 예전 비공개 회원을 재접속 전에 대결 상대 목록에 추가하려면 [이전 골퍼의 대결명 등록](duel-handles.md)을 확인하세요.

## 휴대폰에서 전체 회원 닉네임 확인

이전 가입자도 다시 접속할 필요 없이 표시됩니다. 본인과 닉네임 비공개 회원을 포함한 **가입자 명단**입니다. 가입만 한 사람도 포함하며 게스트는 제외합니다. 영문은 소문자로 통일됩니다. 게임에서 이 목록은 닉네임만 보여 주며, 다른 회원에게 비공개 닉네임을 공개하거나 초대를 보내지 않습니다.

Firebase 프로젝트 소유자가 다음 설정을 한 번 진행합니다. 두 서비스에서 같은 계정을 써도 골퍼 메이커에 가입한 운영자 계정에만 권한을 부여하세요.

1. [게임 설정 안내](https://crazydann.github.io/golfer_maker/setup.html#rules)에서 통합 규칙을 복사합니다. [Firestore 규칙](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/rules)의 기존 규칙을 백업하고, 복사한 규칙에 `rosterReaders`가 있는지 확인한 뒤 게시합니다. 별도로 추가한 규칙이 있으면 먼저 변경점을 대조하세요.
2. [Firebase Authentication 사용자](https://console.firebase.google.com/project/golfer-maker-mvp/authentication/users)에서 본인이 골퍼 메이커에 로그인할 때 사용하는 이메일을 찾아 **사용자 UID**를 복사합니다. 다른 사람의 UID를 넣으면 그 사람이 명단을 볼 수 있습니다.
3. [Firestore 데이터](https://console.firebase.google.com/project/golfer-maker-mvp/firestore/data)에서 `(default)` → `services` → `golfer-maker` 문서를 선택합니다. **컬렉션 시작**을 누르고 컬렉션 ID에 `rosterReaders`를 입력합니다. 이미 해당 컬렉션이 있으면 그 안에서 **문서 추가**를 누릅니다.
4. **문서 ID**에 복사한 사용자 UID를 붙여 넣습니다. 필드 이름은 `enabled`, 유형은 **boolean**, 값은 **true**로 선택하고 저장합니다. 문자열로 입력하면 권한이 생기지 않습니다.
5. 같은 계정으로 [골퍼 메이커](https://crazydann.github.io/golfer_maker/)를 다시 열고 **전체 골퍼 → 운영자 전용 · 전체 회원**에서 확인합니다. 열리지 않으면 규칙 게시 상태, 로그인 계정, 문서 경로와 필드 유형을 확인하세요.

권한을 회수할 때는 해당 문서의 `enabled`를 **false**로 바꾸거나 문서를 삭제합니다. 이후 서버 조회부터 차단되며 이전에 화면에 표시된 정보와 캡처는 소급 삭제되지 않습니다. 명단은 비공개로 취급하고 공유하지 마세요.

## Cloud Shell에서 저장·참가 기록 구분

Firebase 프로젝트 `golfer-maker-mvp`의 Firestore 읽기 권한이 있는 운영자가 기존 회원의 재접속을 기다리지 않고 확인할 수 있습니다. 명단은 본인을 포함합니다. 게임 화면의 공개 범위나 보안 규칙은 변경하지 않습니다.

1. [Cloud Shell에서 저장소 열기](https://shell.cloud.google.com/cloudshell/editor?project=golfer-maker-mvp&cloudshell_git_repo=https%3A%2F%2Fgithub.com%2Fcrazydann%2Fgolfer_maker.git&cloudshell_open_in_editor=tools%2Froster_report.py)를 눌러 운영자 계정으로 로그인합니다.
2. [조회 코드](../tools/roster_report.py)를 확인한 뒤 저장소 폴더의 터미널에서 아래 한 줄을 실행합니다. Google에서 권한 승인을 요청하면 계정을 확인합니다. 비밀번호, 인증 토큰, 서비스 계정 파일을 입력하거나 전달할 필요가 없습니다.

```sh
python3 tools/roster_report.py
```

명단에는 공개 및 비공개 회원 닉네임을 모두 표시합니다. 게임 저장본이나 3홀·18홀 참가 기록이 남은 회원과 해당 기록이 없는 회원을 나눕니다. 친구가 초대만 받고 참가하지 않았다면 그 경기로 집계되지 않습니다. 경기 개설이나 참가는 실제 샷이나 완주를 뜻하지 않습니다.

현재 회원과 연결되지 않는 계정은 개수만 표시합니다. 같은 Firebase 계정은 한 번만 집계하지만 기기를 바꾼 게스트 등은 여러 계정으로 잡힐 수 있습니다. 기기에만 남은 게스트 플레이와 삭제된 자료는 확인할 수 없습니다.

도구는 실행 직전 한 시점을 기준으로 Firestore의 회원 닉네임, 저장본과 공개 카드의 문서 키, 경기 참가자 필드를 읽습니다. 3홀 참가자는 맵의 키만 따로 요청할 수 없어 참가자 필드를 받아 키만 사용합니다. 전체 조회에는 Firestore 문서 읽기 사용량이 발생합니다.

결과는 운영자의 터미널에만 표시합니다. 조회가 끝나면 터미널을 닫고, 출력이나 화면 캡처를 게임·저장소·Amplitude에 공유하지 마세요. 오류가 발생하면 일부 명단을 출력하지 않고 중단합니다.
