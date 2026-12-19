"""Play club jobs through the season UI. Set GOLFER_URL to test Pages."""

from os import getenv
from shutil import which
from traceback import extract_tb
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from tools.guest_fixture import isolate_analytics


SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/")
HOME = ".club-list [data-do=clubJobs]"
# For the CI annotation only: page error names and the game's own files that
# failed to load. One missing script stops the app before it opens the creator.
seen = {"errors": [], "missing": []}


def note_missing(request, status=0):
    if request.method == "GET" and request.url.startswith(SITE):
        path = urlsplit(request.url).path.removeprefix(urlsplit(SITE).path) or "/"
        seen["missing"].append(f"{path} {status}" if status else path)


def check(browser):
    local = urlsplit(SITE).hostname in ("localhost", "127.0.0.1", "::1")
    offline = local and browser.browser_type.name == "chromium"
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", timezone_id="Asia/Seoul",
        service_workers="allow" if offline else "block",
    )
    isolate_analytics(page)
    # Use the production participation flow on Pages. Keep this synthetic user
    # and every outgoing signal in the disposable test browser.
    page.context.route("**/*", lambda route: (
        route.continue_() if route.request.method == "GET" and route.request.url.startswith(SITE)
        else route.abort()
    ))
    errors = seen["errors"]
    page.on("pageerror", lambda error: errors.append(error.name))
    page.on("requestfailed", note_missing)
    page.on("response", lambda response: response.status >= 400 and note_missing(response.request, response.status))
    page.set_default_timeout(30000)
    page.set_default_navigation_timeout(30000)
    # Keep both loads on the same Korean day, even during a midnight QA run.
    page.add_init_script("Date.now = () => Date.parse('2026-12-17T12:00:00+09:00')")
    response = page.goto(SITE)
    assert response and response.ok, "Cannot load the published game"
    if urlsplit(SITE).hostname == "crazydann.github.io":
        dialog = page.locator("#consent-center[open]")
        dialog.locator('[data-choice="all"]').tap()
        dialog.locator('[data-consent="age"]').tap()
        dialog.locator('[data-consent="overseas"]').tap()
        dialog.locator('[data-consent="accept"]').tap()
        dialog.wait_for(state="hidden")
        assert page.evaluate("usage.consent()")
        page.tap("#popup[open] #signup-guide [data-do=memberGuideLater]")
        page.locator("#popup[open]").wait_for(state="hidden")
    page.evaluate("document.fonts.ready")
    page.locator('#creator [data-do="begin"]').scroll_into_view_if_needed()
    page.tap("#creator [data-do=begin]")
    assert page.evaluate("state.phase === 'plan' && state.money === 1200")
    expect(page.locator(HOME)).to_contain_text("오늘 60 G 더 벌기")
    # Observe the app's calls at the adapter boundary without live delivery.
    page.evaluate("""() => {
        window.signals = []
        usage.record = (name, props) => {
            if (name?.startsWith('club_')) signals.push([name, props])
        }
    }""")
    game = page.frame_locator("#popup #club-jobs")

    def tap(action, index=None):
        selector = f'[data-do="{action}"]'
        if index is not None:
            selector += f'[data-i="{index}"]'
        game.locator(selector + ":visible").first.tap()

    def open_jobs():
        # The career screen scrolls inside #game-scroll, unlike the creator.
        # Settle the new layout before tapping once, then check the host and
        # the embedded game separately so a missed tap is distinguishable.
        page.locator("#career").wait_for()
        page.evaluate("document.fonts.ready")
        button = page.locator(HOME)
        button.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
        button.tap()
        page.locator("#popup[open] #club-jobs").wait_for(state="attached")
        game.locator("#nav [data-do=work]").wait_for()
        game.locator("body").evaluate("() => document.fonts.ready.then(() => true)")

    def fits():
        assert page.locator("#popup").evaluate("el => el.scrollWidth <= el.clientWidth")
        assert game.locator("body").evaluate("() => document.documentElement.scrollWidth <= innerWidth")

    def saved(balance):
        snapshot = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert snapshot["money"] == page.evaluate("state.money") == balance
        jobs = snapshot["clubJobs"]
        assert "g" not in jobs and jobs == page.evaluate("state.clubJobs")
        return jobs

    def receipt(balance):
        game.locator(".receipt").wait_for()
        fits()
        assert game.locator("#balance").inner_text().strip() == f"{balance:,} G"
        return saved(balance)

    def cart():
        tap("start", 0)
        for spot in range(3):
            game.locator(".pk-stop").nth(spot).tap()
        game.locator(".pk-go").tap()

    open_jobs()
    cart()
    assert receipt(1210)["day"]["earned"] == 10
    tap("work")
    tap("start", 1)
    for _ in range(15):
        if game.locator(".wg-polish").is_visible():
            break
        game.locator(".wg-assist").tap()
    game.locator(".wg-polish").tap()
    assert receipt(1220)["day"]["earned"] == 20
    tap("work")
    tap("start", 2)
    for order in range(1, 4):
        game.locator(".cf-meta small").filter(has_text=f"{order} / 3").wait_for()
        # The first tray is partially filled. Later ones may need duplicate items.
        missing = game.locator("[data-cf-want]:not(.cf-ok)").evaluate_all(
            "items => items.map(item => item.dataset.cfWant)")
        for item in missing:
            game.locator(f'[data-cf-add="{item}"]').tap()
        game.locator("[data-cf-submit]").tap()
    assert receipt(1230)["day"]["earned"] == 30
    tap("work")
    cart()
    assert receipt(1230)["counts"][:3] == [2, 1, 1]
    game.locator(".free-note").wait_for()

    tap("work")
    tap("store")
    assert game.locator(".goods").count() == 25
    tap("item", 1)
    tap("purchase")
    game.locator("#cancel").tap()
    assert saved(1230)["gear"][1]["lv"] == 0
    for level in (1, 2):
        tap("purchase")
        game.locator("#accept").tap()
        glove = saved(1230 - 10 * level)["gear"][1]
        assert glove["lv"] == level and glove["active"]
    tap("back")
    tap("golf")
    tap("start", 4)
    game.locator(".advisor button").tap()
    game.locator("#cancel").tap()
    assert saved(1210)["tickets"] == 1
    game.locator(".advisor button").tap()
    game.locator("#accept").tap()
    assert saved(1210)["tickets"] == 0
    game.locator(".pj-hit").tap()
    assert receipt(1220)["day"]["spent"] == 1
    tap("golf")
    tap("start", 3)
    # The tee view must have a centered ball and no shaft or club beside it.
    assert game.locator(".dj-flight").evaluate("""canvas => {
        const { width: w, height: h } = canvas
        const ctx = canvas.getContext("2d")
        const [r, g, b, a] = ctx.getImageData(w / 2, h * 0.75, 1, 1).data
        if (Math.min(r, g, b, a) < 180) return false
        const strip = ctx.getImageData(0, h * 0.65, w, h * 0.17).data
        for (let i = 3; i < strip.length; i += 4)
            if (strip[i] > 200 && Math.abs((i >> 2) % w - w / 2) > w * 0.08) return false
        return true
    }""")
    for _ in range(4):
        game.locator(".dj-go").tap()
    jobs = receipt(1230)
    assert jobs["tickets"] == 1 and jobs["day"]["done"] == [True, True, False]
    tap("work")
    tap("exit")
    page.locator("#popup").wait_for(state="hidden")
    assert saved(1230)["day"]["earned"] == 30
    # The native close event that removes the frame and redraws the balance
    # follows the change in the dialog's visibility on some browsers.
    page.locator("#club-jobs").wait_for(state="detached")
    expect(page.locator(".balance[data-do=shop]")).to_have_text("1,230 G")
    expect(page.locator(HOME)).to_contain_text("오늘 10 G 더 벌기")
    events = page.evaluate("signals")
    assert [props for name, props in events if name == "club_job_completed"] == [
        {"job_kind": kind, "job_reward": reward} for kind, reward in (
            ("picker", "paid"), ("wedge", "paid"), ("cafe", "paid"),
            ("picker", "free"), ("putt", "paid"), ("drive", "paid"))]
    assert [props for name, props in events if name == "club_equipment_changed"] == [
        {"equipment_change": "gear_bought"}, {"equipment_change": "gear_upgraded"}]
    assert [props for name, props in events if name == "club_caddie_changed"] == [
        {"caddie_change": "used"}, {"caddie_change": "earned"}]

    page.set_viewport_size({"width": 320, "height": 620})
    page.evaluate("localStorage.setItem('golfer-maker-large-text', 'on')")
    if offline:
        page.wait_for_function("""() => navigator.serviceWorker.controller &&
            offlineStatus.includes('준비 완료')""", timeout=45000)
        page.context.set_offline(True)
    assert page.reload().ok
    assert page.evaluate("document.documentElement.classList.contains('large')")
    if offline:
        assert page.evaluate("!navigator.onLine")
    open_jobs()
    game.locator("[data-do=start]").first.wait_for()
    assert game.locator("html.large").count() == 1
    fits()
    cart()
    restored = receipt(1230)
    assert restored["counts"][:3] == [3, 1, 1] and restored["day"]["earned"] == 30
    assert restored["gear"][1] == glove and restored["tickets"] == 1
    # The first tap after a date change should navigate, even before the
    # one-second timer notices midnight. A clock rollback must not clear claims.
    tap("work")
    tap("log")
    clock = game.locator("body")
    clock.evaluate("() => { Date.now = () => Date.parse('2026-12-18T00:00:00+09:00') }")
    tap("work")
    cart()
    fresh = receipt(1240)
    assert fresh["day"] == {
        "date": "2026-12-18", "earned": 10, "done": [False, False, False], "spent": 0,
    }
    assert fresh["tickets"] == 1 and fresh["gear"][1] == glove
    clock.evaluate("() => { Date.now = () => Date.parse('2026-12-17T23:59:59+09:00') }")
    tap("work")
    cart()
    assert receipt(1250)["day"] == {**fresh["day"], "earned": 20}
    assert not errors, errors
    page.close()
    print("PASS club activities, shared balance, cap, gear, caddie, signals, large text",
          "and offline replay" if offline else "and reload")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        except Exception as error:
            if getenv("GITHUB_ACTIONS"):
                # GitHub retains annotations even when runner logs are unavailable.
                # Only emit static test line numbers, error names and the published
                # game's own file paths, never game or browser data.
                steps = [f for f in extract_tb(error.__traceback__) if f.filename == __file__]
                line = steps[-1].lineno if steps else 1
                trace = " → ".join(f"{f.name} {f.lineno}" for f in steps)
                if browser.contexts and browser.contexts[0].pages:
                    live = browser.contexts[0].pages[0]
                    try:
                        trace += live.evaluate("""() => [
                            ' creator ', !!document.querySelector('#creator:not([hidden])'),
                            ' dialogs ', document.querySelectorAll('dialog[open]').length,
                            ' frame ', !!document.querySelector('#club-jobs'),
                            ' club ', !!document.querySelector('#club-jobs:not([hidden])')
                        ].join('')""")
                    except Exception:
                        pass
                trace += " · errors " + (",".join(dict.fromkeys(seen["errors"])) or "none")
                trace += " · missing " + (" ".join(list(dict.fromkeys(seen["missing"]))[:3]) or "none")
                print(f"::error file=jobs_smoke.py,line={line}::Club QA {type(error).__name__} · {trace}")
            raise
        finally:
            browser.close()
