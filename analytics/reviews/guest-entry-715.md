# v71.5 · 첫 방문부터 비회원 이용 파악

- 목표 첫 7일간 한국 날짜별 비회원 첫 화면 도달 탭 중 체험을 시작하고 샷까지 마친 비율을 이전 7일과 비교한다. 가입 안내로 인한 첫 샷 감소와 Firestore 쓰기 수를 함께 본다. 합계를 실제 인원으로 해석하지 않는다.
- 계측 첫 방문의 event_first_open, event_page_open, event_screen_viewed, event_control_viewed, event_content_viewed, event_ui_clicked, event_practice_started, event_shot_played와 event_page_exited를 기존 키로 검증한다. 참여 여부와 무관하게 집계가 켜진 비회원은 guestCounters에만, 회원은 counters에만 저장한다. 참여 안내 자체는 보호 영역이다. 안내 열기나 취소를 참여로 세지 않는다. 상세 참여 완료 후 기존 service_opened와 실제 공개 조작, 성공·오류·취소를 확인한다.
- 보호 가입을 요구하지 않고 첫 화면과 홈에 선택 버튼을 제공한다. 기존 거절, 집계 중지, GPC, 로그인 상태를 존중한다. 비참여 시 임시 ID와 원문, 입력값, URL, Replay를 보내지 않는다. 상세 참여와 허용 주소가 확인된 뒤에만 Replay 표본율 1을 적용한다.
- 실험 Web Experiment와 G&S의 기존 대상에서 보호 영역을 계속 제외한다. Wave에는 당일 guest_live_metric 최대 누계와 마감 guest_daily_metric을 따로 비교하도록 안내했다. 상세 참여 이벤트를 더하지 않는다. 체험 시작 감소가 있으면 체험 버튼과 안내 사이 간격을 먼저 검토한다.
- 검증 휴대폰 화면에서 즉시 체험, 가입 없는 참여·거절, 재접속, 첫 화면 노출 및 쓰기 경로를 검증한다. 별도 재방문 요청의 403과 집계 중지, 역할 변경, 90개 초과 키를 모의 시험한다. 운영 배포 및 실제 두 프로젝트의 수신 건수는 공개 후 guest-wave QA에서 별도 대조한다.
