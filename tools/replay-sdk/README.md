# 가림 처리한 Amplitude Session Replay

앱별 보호 선택자와 공통 전송 필터로 각 저장소의 `vendor/amplitude/replay.js`와 `LICENSES.txt`를 만든다. CDN에서 실행 파일을 받지 않는다. 일반 이벤트용 HTTP 클라이언트는 별도 파일이다.

```sh
cd tools/replay-sdk
npm ci --ignore-scripts
npm run build
node --test privacy.test.mjs
cd ../..
python3 product-standards/capture.py
python3 tools/replay-sdk/shot-controls.py
python3 tools/replay-sdk/reliability.py
```

- 참여가 확인된 세션에서 모듈을 불러온다. 예외로 처음 방문한 비회원에게 참여 안내가 열리면 v66부터 모듈을 불러와 안내 화면을 메모리에서만 녹화한다. 이때는 원격 설정을 조회하지 않고 `heldPolicy()`의 로컬 정책(표본 100%, 최소 길이 0, 대상 지정 없음, 히트맵 켬, 가림 `light`, 추가 가림 없음)으로 녹화하며 아무것도 보내지 않는다. 참여가 같은 세션을 이어 가고 받은 원격 설정이 `sameAsHeld()`를 통과하면 모아 둔 내용을 올린다. 설정이 다르면 버리고 받은 설정으로 새로 녹화한다. 거절하거나 같은 세션으로 이어지지 않으면 버리고, 페이지를 떠나면 메모리와 함께 사라진다. 세션마다 독립된 SDK 인스턴스를 만들고 중지하면 전송을 취소한다. 직접 열린 앱에서만 실행해 다른 창에서의 캡처 설정을 막는다.
- 미국 리전과 표본 비율 1을 사용한다. 프로젝트의 녹화 중지, 표본 비율, 타기팅, 최소 길이와 추가 차단은 원격 설정을 따른다. 동의, 원격 설정 응답과 실제 캡처 시작이 확인되어야 연결 ID를 반환한다. `replay_started`는 SDK 연결을 확인한 시점이다.
- 같은 녹화에서 연결 ID와 전체 화면 요청의 첫 HTTP 2xx 응답이 모두 확인되면 `replay_snapshot_sent`를 세션당 한 번 기록한다. `duration_band`는 참여가 확인된 세션 시작부터 두 조건을 충족하기까지의 시간 구간이다. 전송 실패 후 재시도에 성공한 경우도 한 번만 센다. 실제 리플레이의 보관과 재생 여부는 프로젝트에서 따로 확인한다.
- 첫 전체 화면의 수신이 확인될 때까지 정제한 후속 화면 변경분을 녹화별로 메모리에 최대 64묶음, 문자열 길이 합계 4 × 1024 × 1024 이내로 보류한다. 상한을 초과하거나 최초 화면 전송이 끝내 실패하면 보류분을 버리고 해당 녹화를 중단한다. 재시도에 성공하면 보류분을 전송한다. 화면별 히트맵 전송은 독립적이다.
- HTTP 200이어도 `X-Session-Replay-Event-Skipped`가 있으면 전체 화면 수신 성공으로 세지 않는다. 중지 코드 4004·4005는 해당 세션의 재시작을 차단한다. 주소가 제한된 경우, SDK를 시작할 수 없는 경우와 최초 화면 전송 실패는 `replay_unavailable`에 포함된다. 에러 원문은 보내지 않는다.
- 골퍼 메이커는 시작 시 원격 설정 조회와 공개 스타일시트 준비를 겹쳐 처리한다. 전체 화면은 준비되는 즉시 전송하고 연속 동작 중의 묶음 전송 간격은 SDK 기준 1~4초로 설정한다. 숨김과 페이지 종료 때 SDK의 전송 처리를 그대로 쓴다. 운영체제가 브라우저를 즉시 종료하면 마지막 내용은 누락될 수 있다.
- 일시적인 전송 실패는 같은 녹화 세션에서 한 번 재시도한다. 전송 중인 내용은 메모리에만 두며 참여 철회, 로그인 전환이나 세션 종료 후에 재전송하지 않는다. `reliability.py`는 격리한 브라우저에서 첫 전체 화면 전송이 503으로 실패한 뒤의 재시도, 탭 숨김과 게스트 권한 종료를 검사한다.
- 두 앱 모두 로컬 `privacyConfig.defaultMaskLevel`과 원격 가림 단계 누락 시 기본값은 `light`다. 명시적인 원격 `medium`, `conservative`와 추가 가림·차단은 유지한다. 원격 가림 해제와 네트워크 본문 수집은 허용하지 않는다. 원격 정책 조회가 실패해도 녹화 중지 규칙을 우회하지 않는다.
- SDK가 만든 최초 화면과 이후 변경에서 공개 안내·실제 버튼 문구를 유지한다. 민감하지 않은 숫자 슬라이더와 선택 상태, 포인터·스크롤 흐름을 재현한다. 일반 화면과 친구 대결 메뉴를 통째로 가리지 않는다.
- v66부터 샷 조준·세기 눈금, 클럽·구질 선택 상태와 연습 결과는 내 게임 기록으로 보인다. 가릴 부분이 생기면 고정 조작 ID를 계속 집계하는 버튼 영역에는 `data-amp-block`을, 탭 이벤트도 제외할 출력에는 `data-private`을 쓴다. `shot-controls.py`는 Light 설정에서 실제 SDK의 리플레이에 이 조작과 결과가 보이고 가린 부분은 빠지는지, 허용된 버튼·조절 이벤트가 함께 기록되는지 확인한다.
- 비밀번호, 카드, 인증 코드·토큰, 이메일과 전화번호를 보호한다. 선수명·샷 이름과 닉네임은 입력란과 다시 표시되는 곳 모두에서 가린다. 나이와 체형 선택, 회원·친구 정보, 다른 이용자의 이름과 기록, 초대 주소, 설문, 카메라·캔버스 등은 별도로 보호한다. v66부터 내 선수 능력치·시즌·경기 결과, 샷 결과와 보유 금액 같은 내 게임 기록과 참여 안내 창의 고정 문구·선택 항목은 보인다. 새 개인 정보를 표시할 때는 텍스트를 그리기 전에 해당 영역에 `data-amp-block`을 지정한다.
- 전송 전 URL, 임의 속성, 인라인 스타일, 원본 미디어, 자유 입력과 미확인 이벤트를 제외한다. 공개 스타일시트와 안전한 조작 상태만 남기므로 이미지와 일부 레이아웃이 실제 화면과 다를 수 있다.
- `capture.py`는 실제 브라우저와 SDK를 사용하되 외부 요청은 로컬에서 가로챈다. 일반 접속 비회원, 문자 링크 비회원과 회원의 녹화 시작 및 세션 연결, 원격 중지와 민감 화면 차단을 검사한다. 실제 프로젝트의 수신과 재생은 별도 확인이 필요하다.
- SDK 버전과 묶음 도구를 고정한다. 업데이트 시 인스턴스의 녹화 시작 신호, 원격 설정과 종료 동작, rrweb 프레임 종류, 저장 키, 요청 주소·헤더·본문을 재검토하고 두 앱에서 가짜 수신기로 검사한다.

## 히트맵

프로젝트에서 Session Replay 녹화를 켜고 원격 설정의 `sr_interaction_config.enabled`가 불리언 `true`인지 확인한다. 값이 없거나 문자열이면 히트맵을 보내지 않는다. 동의와 표본·타기팅·최소 길이 조건을 충족한 리플레이만 대상이다.

- [heatmaps.js](heatmaps.js)는 아래 고정 주소로 화면을 구분한다. 보고서에서만 쓰는 값으로, 접속 주소·쿼리·해시·문서 제목을 읽어 만들지 않는다. 다른 화면은 `about:blank`로 처리하고 히트맵에서 제외한다.
- [recorder.js](recorder.js)는 입력란과 보호 영역 밖에서 발생한 클릭 위치를 기록하고 화면을 가장 깊게 스크롤한 위치를 화면마다 따로 계산한다. 클릭한 요소의 선택자는 허용된 태그·공개 스타일시트의 ID와 클래스·자식 순서만 남긴다. 안전한 선택자가 없으면 좌표만 사용한다. 창이 열리면 `#popup`, 일반 모바일 본문은 `#game-scroll`을 기준으로 삼는다. 하단 메뉴와 고정 창 제목은 화면 좌표를 유지한다.

| 화면 | 히트맵에서 선택할 URL |
|---|---|
| 홈 (`home`) | `https://crazydann.github.io/golfer_maker/` |
| 하루 일정 (`daily`) | `https://crazydann.github.io/golfer_maker/daily` |
| 주간 훈련 (`weekly`) | `https://crazydann.github.io/golfer_maker/weekly` |
| 오늘 할 일 (`tasks`) | `https://crazydann.github.io/golfer_maker/tasks` |
| 개인 훈련 (`training`) | `https://crazydann.github.io/golfer_maker/training` |
| 투어 (`tour_hub`) | `https://crazydann.github.io/golfer_maker/tour_hub` |
| 투어 준비 (`tour_setup`) | `https://crazydann.github.io/golfer_maker/tour_setup` |
| 투어 경기 (`tour_play`) | `https://crazydann.github.io/golfer_maker/tour_play` |
| 온라인 대결 목록 (`online_list`) | `https://crazydann.github.io/golfer_maker/online_list` |
| 온라인 18홀 (`arena_hub`) | `https://crazydann.github.io/golfer_maker/arena_hub` |
| 18홀 준비 (`arena_setup`) | `https://crazydann.github.io/golfer_maker/arena_setup` |
| 전체 골퍼 (`golf_directory`) | `https://crazydann.github.io/golfer_maker/golf_directory` |
| 친구 (`friends`) | `https://crazydann.github.io/golfer_maker/friends` |
| 골프 모임 (`clubhouse`) | `https://crazydann.github.io/golfer_maker/clubhouse` |
| 샷 연습 (`shot`) | `https://crazydann.github.io/golfer_maker/shot` |
| 퍼팅 연습 (`putt`) | `https://crazydann.github.io/golfer_maker/putt` |
| 니어핀 (`near`) | `https://crazydann.github.io/golfer_maker/near` |
| 여행 니어핀 (`trip_near`) | `https://crazydann.github.io/golfer_maker/trip_near` |
| 오늘의 한 수 문항 (`lesson`) | `https://crazydann.github.io/golfer_maker/lesson` |
| 플레이 스타일 (`play_styles`) | `https://crazydann.github.io/golfer_maker/play_styles` |
| 스윙 스튜디오 (`swing_studio`) | `https://crazydann.github.io/golfer_maker/swing_studio` |
| 상점 (`shop`) | `https://crazydann.github.io/golfer_maker/shop` |
| 게임 안내 (`guide`) | `https://crazydann.github.io/golfer_maker/guide` |
| 활동 (`activity`) | `https://crazydann.github.io/golfer_maker/activity` |
| 이야기 (`story`) | `https://crazydann.github.io/golfer_maker/story` |

[Amplitude에서 새 세션 확인하기](../../docs/tracking-plan.md#히트맵-확인)

SDK 1.55.6에서 화면 전환을 처리하려고 내부 메서드 `buildRRWebRecordOptions`와 `getSendDecision`을 사용한다. SDK를 갱신할 때는 클릭과 스크롤 전송 형식, 종료 시 전송, 원격 차단과 최소 길이 검사를 다시 확인한다. 시간 단위로 클릭을 합치면 같은 좌표의 서로 다른 화면이 섞이므로 개별 클릭의 시각을 유지한다.

### 초기 전송과 짧은 방문

녹화 자격이 있는 실행에서 현재 원격 정책을 먼저 조회한다. 조회별로 최대 6초 기다리며 일시적 통신 오류와 서버 5xx에 한 번 재시도한다. SDK의 첫 조회에는 이 실행에서 받은 최신 설정만 사용한다. 설정 누락이나 거부 시 녹화를 시작하지 않는다. 실제 녹화와 전송은 계속 SDK의 표본·최소 시간·대상·가림 설정을 따른다.

SDK의 종료 전송에는 기본적으로 클릭 묶음이 빠진다. 전송할 수 있는 클릭은 해당 화면을 떠나거나 750ms가 지나거나 10건이 모일 때 SDK의 상호작용 전송 경로로 한 번 보낸다. 최소 녹화 시간이 남은 클릭은 SDK 대기열을 사용한다. 전체 화면 수락은 [Wave 검증](../../docs/wave.md)의 `replay_snapshot_sent`로 구분한다.

처음 방문한 비회원이 참여 안내에서 본 화면으로 넘어갈 때 적용하는 기준은 다음과 같다.

- 원격 설정이 확인되기 전에는 리플레이 ID를 일반 이벤트에 붙이지 않는다. 참여가 확인된 뒤 공개 화면에서 발생한 클릭·스크롤은 원래 화면의 주소와 함께 검증한 후 최대 64묶음까지 메모리에 둔다. 녹화 당시와 동일한 설정, 같은 참여 세션과 녹화 시작이 확인되면 한 번씩 내보낸다. 정책 불일치나 중단 시 버린다. 안내 자체는 히트맵에 포함하지 않는다.
- 메모리에 보류한 첫 전체 화면 요청이 통신 오류, HTTP 429 또는 5xx로 실패하면 같은 녹화에서 350ms 뒤 한 번 재시도한다. 최종 실패 시 뒤의 변경 프레임을 버리고 해당 녹화를 중단한다. 계속 참여 중이라면 앱이 `replay_unavailable`을 기록한다. `reliability.py`에서 일시 오류, 연속 실패와 원격 중지를 구분해 검사한다.
