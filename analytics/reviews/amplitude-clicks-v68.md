# 골퍼 메이커 v68 클릭 집계

- 목표 회원과 비회원이 SDK 준비 전이나 등록되지 않은 영역에서 누른 동작도 센다. 로컬 시험에서 허용된 클릭마다 정확히 한 건을 기대한다. 배포 후 7일간 이용자 유형별로 화면 방문 중 한 번 이상 클릭한 비율을 본다. 중복, 전송 지연, 화면 오류와 완료율 하락을 함께 점검한다.
- 계측 참여 후 클릭은 `ui_clicked`, 참여 결정 전 안내 클릭은 `pilot_notice_clicked`로 나눈다. `control_activated`와 `[Amplitude] Element Clicked`는 합산하지 않는다. 공개 멤버십 진입 버튼의 `do:member`는 `control_viewed`와 `control_activated`로 확인한다. 인증 시도와 취소·실패는 `auth_started`와 `auth_finished`로 분리한다. 클럽 활동 iframe의 클릭에는 `action_id`를 넣지 않고 실제 조작은 `club_job_action`으로 확인한다.
- 보호 3차 안내와 계정별 참여 확인, 리플레이 가림을 유지한다. 인증·비공개 영역은 제외한다. 클릭 속성에는 입력값, 문구, 좌표, URL, 다른 이용자의 이름·기록과 초대 정보를 넣지 않는다. 안내 클릭은 기존 익명·보류 조건에서 `notice_target`만 기록한다. 오프라인 행동은 제외하고 일시 오류는 같은 참여에서만 재전송한다.
- 실험 Web Experiment와 G&S의 선택자·노출 조건을 유지한다. 기존 조작 차트와 별도로 `app_version=68.0`의 화면별 클릭을 대상·입력 방식·SDK 상태로 나눈다. Wave에서 비활성 버튼을 반복해 누른 뒤 조작 없이 이탈하는 화면을 찾고, 재현되면 안내 문구 개선을 검토한다.
- 검증 `node product-standards/check.mjs --base origin/main`과 Wave 자료 생성, `node --test product-standards/*.test.mjs` 150건을 통과했다. Chromium에서 `product-standards/browser.py`의 `exercise_clicks`를 실행해 HTTP V2 모의 수신 결과가 예상한 비회원 17건, 회원 16건과 일치했다. 배경, 비활성 버튼, 라벨, 키보드와 보조 버튼을 포함하고 보호 영역과 스크립트 클릭은 제외했다. 공개 배포와 운영 수신, 리플레이 재생은 별도 확인 대상이다. 24시간 뒤 중복·누락, 7일 뒤 지연 수신과 완료율, 28일 뒤 재방문을 확인한다.
