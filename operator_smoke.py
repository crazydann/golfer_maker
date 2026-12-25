"""Check operator guidance without signing in, writing data or logging the web key."""

from os import getenv
from pathlib import Path
from shutil import which
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright


PUBLIC = "https://crazydann.github.io/golfer_maker/"
SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/").rstrip("/") + "/"
LIVE = getenv("GITHUB_ACTIONS") == "true" and getenv("GOLFER_URL") == PUBLIC
HOST = "identitytoolkit.googleapis.com"
DOMAIN = "crazydann.github.io"
TEST_KEY = "operator + fixture & only"
CODES = {"ready", "domain", "mismatch", "config", "blocked", "invalid", "network"}


def check(browser, *, live=False, missing=False, stale=None):
    page = browser.new_page(
        viewport={"width": 320, "height": 620}, has_touch=True, is_mobile=True,
        service_workers="block", permissions=["clipboard-read", "clipboard-write"],
    )
    page.set_default_timeout(15000)
    errors = []
    requests = 0
    expected_requests = 0
    response = None

    def guard(route):
        nonlocal requests
        req = route.request
        dest = urlsplit(req.url)
        if req.method == "GET" and dest[:2] == urlsplit(SITE)[:2]:
            if stale and dest.path.endswith("/firestore.rules"):
                rules = Path(__file__).with_name("firestore.rules").read_text()
                assert stale in rules
                return route.fulfill(content_type="text/plain", body=rules.replace(stale, "match /old/"))
            if not live and dest.path.endswith("/assets/firebase-config.js"):
                key = "" if missing else TEST_KEY
                return route.fulfill(content_type="text/javascript", body=(
                    "export const firebaseConfig = { projectId:'demo-golf', messagingSenderId:'12345',"
                    f"apiKey: '{key}' }}; export const emulator = false;"
                ))
            return route.continue_()
        if (req.method == "GET" and dest[:3] == ("https", HOST, "/v1/projects")
                and requests < expected_requests and "cookie" not in req.headers
                and "authorization" not in req.headers and list(parse_qs(dest.query)) == ["key"]):
            requests += 1
            if live and LIVE:
                return route.continue_()
            if parse_qs(dest.query) != {"key": [TEST_KEY]}:
                errors.append("Unexpected query encoding")
            if response is None:
                return route.abort()
            status, body = response
            return route.fulfill(status=status, json=body, headers={"Access-Control-Allow-Origin": "*"})
        errors.append("Unexpected request")
        return route.abort()

    page.context.route("**/*", guard)
    page.on("pageerror", lambda _: errors.append("Operator page script error"))
    page.goto(SITE + "setup.html")
    if stale:
        page.locator("#status").filter(has_text="게시를 보류").wait_for()
        assert page.locator("#copy").is_disabled() and not errors and not requests
        page.close()
        return
    page.locator("#copy:enabled").wait_for()
    page.locator("#rules").filter(has_text="바로얼라인").wait_for()
    guidance = page.locator("#rules").inner_text()
    assert "pilotTotals" in guidance and "python3 tools/pilot_totals.py" in guidance
    assert "골퍼 메이커 v66" in guidance and "v58" in guidance and "v51" in guidance
    assert "20261219-pilot-v3" in guidance and "20261217-pilot-v2" in guidance
    wave = page.locator("#wave").inner_text()
    for clue in ("guestCounters", "WAVE_READER_TOKEN", "python3 tools/activate_wave.py --activate --manual", "SAVED"):
        assert clue in wave
    duels = page.locator("#duels")
    for step in ("v58 통합 규칙", "친구 추가가 필요 없습니다", "고정 대결명", "재접속하지 않은 회원",
                 "서버에 저장본이나 경기 참가 기록", "대결함", "게스트 방문 기록"):
        assert step in duels.inner_text()
    assert duels.locator("code.command").text_content() == "python3 tools/seed_duel_handles.py --apply"
    assert page.locator('#rules a[href="#duels"]').is_visible()
    shell = urlsplit(duels.locator('a[rel="noreferrer"][href^="https://shell.cloud.google.com/"]').get_attribute("href"))
    assert shell.path == "/cloudshell/editor" and parse_qs(shell.query) == {
        "project": ["golfer-maker-mvp"], "cloudshell_git_branch": ["main"],
        "cloudshell_git_repo": ["https://github.com/crazydann/golfer_maker.git"],
        "cloudshell_open_in_editor": ["tools/seed_duel_handles.py"],
    }
    visits = page.locator("#visits").inner_text()
    for step in ("v58 통합 보안 규칙", "익명", "최대 30일", "전체 골퍼", "자동으로 추가되지 않습니다",
                 "visitSummary", "before57", "guestCount", "memberCount", "unknownCount", "number",
                 "0 이상의 정수", "모든 게임 회원", "세 숫자만"):
        assert step in visits
    history = "https://github.com/crazydann/golfer_maker/blob/main/docs/visitor-history.md"
    assert page.locator(f'#visits a[href="{history}"][rel="noreferrer"]').is_visible()
    roster = page.locator("#roster").inner_text()
    for step in ("v56", "v58", "사용자 UID", "services/golfer-maker/rosterReaders/{UID}",
                 "enabled", "boolean", "true", "false", "운영자 전용 · 전체 회원"):
        assert step in roster
    for target in ("authentication/users", "firestore/data"):
        href = "https://console.firebase.google.com/project/golfer-maker-mvp/" + target
        assert page.locator(f'#roster a[href="{href}"][rel="noreferrer"]').is_visible()
    page.locator("#email").filter(has_text="이메일/비밀번호").wait_for()
    button = page.get_by_role("button", name="로그인 도메인 확인")
    result = page.locator("#auth-result")
    assert result.get_attribute("data-status") == "idle" and not errors and not requests
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if missing or (live and page.locator("#edit-config").is_visible()):
        assert page.locator("#edit-config").is_visible() and button.is_disabled()
        page.close()
        return "config"
    assert not page.locator("#edit-config").is_visible() and button.is_enabled()

    def run():
        nonlocal expected_requests
        expected_requests += 1
        button.tap()
        page.locator("#check-auth:enabled").wait_for()
        code = result.get_attribute("data-status")
        assert code in CODES and result.inner_text().strip(), "No diagnostic result"
        assert not errors and requests == expected_requests, "Unexpected diagnostic request"
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        return code

    if live:
        code = run()
        page.close()
        return code

    rules = Path(__file__).with_name("firestore.rules").read_text()
    page.tap("#copy")
    page.locator("#status").filter(has_text="복사했습니다").wait_for()
    assert page.evaluate("navigator.clipboard.readText()") == rules
    page.evaluate("Object.defineProperty(navigator, 'clipboard', {value:null})")
    page.tap("#copy")
    page.locator("textarea:visible").wait_for()
    assert page.input_value("textarea") == rules
    assert not requests, "Clipboard use should not run the diagnostic"
    page.evaluate("document.documentElement.style.fontSize = '22px'")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    for expected, response in [
        ("ready", (200, {"projectId": "demo-golf", "authorizedDomains": [DOMAIN]})),
        ("ready", (200, {"projectId": 12345, "authorizedDomains": [DOMAIN]})),
        ("ready", (200, {"authorizedDomains": [DOMAIN]})),
        ("domain", (200, {"authorizedDomains": ["fake-" + DOMAIN]})),
        ("mismatch", (200, {"projectId": "other", "authorizedDomains": [DOMAIN]})),
        ("config", (400, {"error": {"message": "CONFIGURATION_NOT_FOUND"}})),
        ("invalid", (400, {"error": {"message": "API key not valid", "detail": "PRIVATE_TEST"}})),
        ("blocked", (403, {"error": {"status": "PERMISSION_DENIED"}})),
        ("blocked", (400, {"error": {"details": [{"reason": "API_KEY_HTTP_REFERRER_BLOCKED"}]}})),
        ("network", (503, {"error": {"message": "PRIVATE_TEST"}})),
        ("network", None),
    ]:
        assert run() == expected, f"Expected diagnostic {expected}"
        assert TEST_KEY not in page.inner_text("body") and "PRIVATE_TEST" not in page.inner_text("body")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("chromium"))
        try:
            for marker in ("match /pilotTotals/{app}/days/{day}/{bucket}/{metric}",
                           "function golfMetric()", "function baroMetric()", "retained_d28",
                           "bucket in ['counters', 'guestCounters']", "pilotOperators/wave).data.uid == request.auth.uid",
                           "allow update: if dailyIncrement(resource.data.count);",
                           "match /services/baro-align/workouts/", "match /services/golfer-maker/arena/",
                           "match /services/golfer-maker/arenaStats/", "match /services/golfer-maker/arenaClock/",
                           "match /services/golfer-maker/golfers/", "match /services/golfer-maker/arenaInvites/",
                           "match /services/golfer-maker/duelKeys/{uid}",
                           "match /services/golfer-maker/duelOwners/{handle}",
                           "match /services/golfer-maker/duelHandles/{handle}",
                           "match /services/golfer-maker/duelEligibility/{handle}", "function inviteAlias(",
                           "match /services/golfer-maker/guestReceipts/{uid}",
                           "match /services/golfer-maker/guestEntries/{key}",
                           "allow get, list: if registered() && recent();",
                           "match /services/golfer-maker/visitSummary/before57 {",
                           "data.keys().hasOnly(['guestCount', 'memberCount', 'unknownCount'])",
                           "allow get: if registered() && (resource == null || totalsOnly(resource.data));",
                           "match /services/golfer-maker/rosterReaders/{uid}",
                           "grant.data.enabled is bool && grant.data.enabled == true",
                           "allow list: if registered() && rosterEnabled();",
                           "function mirrorsMember(",
                           "match /services/golfer-maker/roomInvites/", "match /receipts/",
                           "function validDates(", "20261217-pilot-v2", "match /analyticsConsents/",
                           "20261219-pilot-v3", "function currentNotice("):
                check(browser, stale=marker)
            check(browser, missing=True)
            check(browser)
            print("PASS v58 duel handoff, rules clipboard and mobile login domain diagnostics")
            if LIVE:
                status = check(browser, live=True)
                level = "notice" if status == "ready" else "warning"
                print(f"::{level}::Firebase public Auth configuration status = {status}")
        except Exception:
            # Avoid including browser request URLs in CI logs.
            print("::error::Operator page or read-only diagnostic test failed")
            raise SystemExit(1) from None
        finally:
            browser.close()
