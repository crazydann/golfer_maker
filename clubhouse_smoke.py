"""Build a four-player cup from confirmed rounds on the isolated online transport."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from online_smoke import EMULATOR, HOME, HOST, SITE, phone, progress, season, shot, tap


def check(browser):
    if EMULATOR:
        raise ValueError("Club fixtures require the isolated online transport")
    errors, rooms = [], {}
    page = phone(browser, SITE, HOST, rooms, errors)
    # On this Monday mixing both approaches in a single round guarantees a
    # team point per player, independent of each device's birdie draw.
    clock = "Date.now = () => Date.parse('2026-12-21T12:30:00+09:00')"
    page.evaluate(clock)
    before = season(page)
    page.wait_for_function("() => OnlineSync.configured()")
    page.tap(HOME)
    tap(page, "clubhouse")
    assert "첫 모임" in page.inner_text("#clubhouse")
    assert "공략 바꾸기" in page.inner_text("#clubhouse") and "친구 초대하기" in page.inner_text("#clubhouse")
    assert not page.locator("[data-do=clubGroup]").count()
    tap(page, "onlineCreate")
    progress(page, 1, 0)
    for hole in range(1, 4):
        shot(page, hole, hole % 2)
    page.wait_for_function("() => OnlineSync.rooms()[0].players.host.scores.length === 3")
    tap(page, "close")
    page.tap(HOME)
    tap(page, "clubhouse")
    assert "첫 모임 진행 중" in page.inner_text("#clubhouse")
    assert not page.locator("[data-do=clubGroup]").count()
    tap(page, "online")
    tap(page, "onlineRoom")
    progress(page, 1, 3)

    # Synthetic companions exercise duplicate names and odd/even team assignment.
    token, = rooms.keys()
    players = rooms[token]["players"]
    for seat, scores in enumerate(([-1, 0, 1], [1, -1, 0], [1, 0, -1]), start=2):
        players[f"player{seat}"] = dict(players["host"], id=seat, name=HOST, scores=scores)
    progress(page, 4, 3)
    tap(page, "close")
    for large in (False, True):
        if large:
            page.set_viewport_size({"width": 320, "height": 620})
            page.evaluate("localStorage.setItem('golfer-maker-large-text', 'on')")
            page.reload()
            assert page.evaluate("document.documentElement.classList.contains('large')")
        page.evaluate(clock)
        page.evaluate("""() => {
            window.signals = []
            usage.record = (...args) => signals.push(args)
        }""")
        page.tap(HOME)
        tap(page, "clubhouse")
        assert "4인 · 1경기" in page.inner_text("#clubhouse")
        tap(page, "clubGroup")
        panel = page.locator("#club-group")
        assert panel.locator(".cup-board li").count() == 12
        assert "명예의 전당" in panel.inner_text() and "분기 시즌 컵" in panel.inner_text()
        assert "협동" in panel.inner_text()
        for root in ("#club-group", "#club-mission", "#club-round"):
            if root == "#club-mission":
                tap(page, "clubMission")
                assert page.locator(".cup-points li").count() == 4
                assert "팀 4 / 4점" in page.inner_text(root)
                assert "첫 호흡" in page.inner_text(root)
                assert page.locator(".cup-badges .earned").count() == 1
                page.locator(".cup-verdict").scroll_into_view_if_needed()
                page.wait_for_function("() => signals.some(([key]) => key === 'club_mission_achieved_viewed')")
                page.locator("#club-mission [data-do=clubGroup]").scroll_into_view_if_needed()
                page.locator(".cup-verdict").scroll_into_view_if_needed()
                assert page.evaluate("signals.filter(([key]) => key.startsWith('club_mission'))") == [
                    ["club_mission_viewed"], ["club_mission_achieved_viewed"]]
            if root == "#club-round":
                tap(page, "clubGroup")
                tap(page, "clubRound")
                assert page.locator("#club-round .cup-board li").count() == 3
                assert "1 대 3 캡틴전" in page.inner_text(root)
                assert "짝수 팀" in page.inner_text(root) and "홀수 팀" in page.inner_text(root)
            assert token not in page.inner_html(root)
            assert page.locator(root).evaluate("""root => {
                const publicCopy = root.cloneNode(true)
                publicCopy.querySelectorAll('.amp-private').forEach(e => e.remove())
                return !publicCopy.textContent.includes('바닷길') && root.scrollWidth <= root.clientWidth
            }""")
        tap(page, "clubGroup")
        tap(page, "clubhouse")
        tap(page, "close")
        assert season(page) == before and len(rooms) == 1
    # Fresh week. The title persists, the points restart and a guest can
    # open a fresh game and invite by link without sending anything.
    page.evaluate("Date.now = () => Date.parse('2026-12-28T00:00:00+09:00')")
    page.evaluate("signals.length = 0")
    page.tap(HOME)
    for action in ("clubhouse", "clubGroup", "clubMission"):
        tap(page, action)
    assert "동반 세이브" in page.inner_text("#club-mission")
    assert "팀 0 / 12점" in page.inner_text("#club-mission")
    assert "첫 호흡" in page.inner_text("#club-mission")
    tap(page, "onlineCreate")
    progress(page, 1, 0)
    tap(page, "onlineShare")
    assert "#match=" in page.input_value("#friend-url") and len(rooms) == 2
    assert page.evaluate("signals.filter(([key]) => key.startsWith('club_mission'))") == [
        ["club_mission_viewed"]]
    assert not errors, errors
    print("Clubhouse: four-player cup, co-op goals, medal, KST reset, invite, reload and large text passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        finally:
            browser.close()
