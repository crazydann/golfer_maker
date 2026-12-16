# 배포와 QA

모든 변경에 QA를 포함한다. 사용자가 따로 요청할 필요가 없다.

- 배포 전 `node --test`와 모든 `*smoke.py`를 실행한다. 휴대폰 화면에서 변경한 동선과 큰 글씨, 저장 후 재실행을 확인한다. PWA를 변경하면 이전 릴리스의 저장본으로 업데이트와 오프라인 재실행을 검사한다.
- 공개 후 GitHub Pages 배포가 해당 커밋으로 성공했는지 확인한다. 공개 URL에서 `python3 tools/check_release.py`와 변경한 기능의 브라우저 테스트를 실행한다. 같은 커밋을 검증하는 Pages QA 실행 결과를 사용할 수 있다.
- 실패하면 원인을 고치고 배포와 검증을 반복한다. 공개 주소가 막혀 있으면 배포 상태와 배포본을 별도로 확인하고, 실제 주소에서 검증하지 못한 항목을 명시한다. 빌드 성공만으로 플레이 검증을 완료했다고 보고하지 않는다.

## 기능 변경과 Amplitude

코드나 화면을 변경하기 전에 `product-standards/POLICY.md`와 `docs/tracking-plan.md`를 읽는다. 사용자가 태깅을 다시 요청할 필요가 없다. 버그 수정, 실험, 광고, 디자인 변경에도 적용한다.

- 노출, 조작, 실제 성공, 실패, 취소를 구분한다. 기존 정의를 먼저 재사용하고 신규 기능에 필요한 계측과 테스트를 같은 변경에 포함한다. 계획만 등록하고 실제 수집으로 보고하지 않는다.
- 이벤트와 속성은 `analytics/events.json`과 `analytics/properties.json`, 화면 동작은 `analytics/components.json`에서 관리한다. 변경 영향, 개인정보, Replay, Web Experiment, G&S와 대시보드 호환성을 기록한다.
- 앱 코드가 바뀌면 `analytics/reviews/`에 해당 변경의 검토 기록을 남긴다. `product-standards/review-template.md`를 사용한다. 실험 또는 차트 개선안을 제시하고, 근거가 있으면 Wave 과제로 연결한다.
- PR을 만들기 전에 `node product-standards/check.mjs --base origin/main`과 `node --test product-standards/*.test.mjs`를 실행한다. 기준 브랜치가 다르면 실제 기준 커밋을 사용한다. 차단된 기능, 미연결 도구, 실제로 확인한 배포와 수신 결과를 구분해 보고한다.
