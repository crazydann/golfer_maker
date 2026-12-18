"""Run with Playwright and Chromium. Set GOLFER_URL to override the local server URL."""

from os import getenv
from pathlib import Path
from urllib.parse import urlsplit
from shutil import which
from traceback import extract_tb

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, fail_next_season_write, guest_page


def open_game(page):
    # A cold Pages load and later navigations can include a service worker update.
    # Keep interaction checks at five seconds after the document has loaded.
    page.set_default_timeout(5000)
    page.set_default_navigation_timeout(30000)
    response = page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    assert response and response.ok, "Game document failed to load"
    # A fresh installation downloads the entire offline shell. Complete that
    # first load before the season test starts to navigate and reload.
    if page.evaluate("'serviceWorker' in navigator && window.isSecureContext"):
        page.wait_for_function("""() => !!navigator.serviceWorker.controller &&
            offlineStatus.includes('준비 완료')""", timeout=45000)


def confirm_week(page):
    """Exercise every slot at its scheduled time. daily_smoke.py covers the timed UI."""
    assert page.locator('button[data-do="step"]:visible').count() == 1
    page.evaluate("""() => {
        const week = state.week
        for (let slot = 1; slot <= 21; slot++) {
            const now = state.checkin?.readyAt ?? Date.now()
            if (state.phase !== 'plan') throw Error(`Unexpected phase before week ${week}, slot ${slot}`)
            g.life.confirm(state, now)
            const final = slot === 21
            if (state.week !== week || state.phase !== (final ? 'summary' : 'plan') ||
                state.weeks.length !== (final ? week : week - 1)) {
                throw Error(`Unexpected progress after week ${week}, slot ${slot}`)
            }
            if (!final && !(state.checkin?.readyAt > now)) {
                throw Error(`Missing next check-in after week ${week}, slot ${slot}`)
            }
        }
        refresh()
    }""")
    assert page.locator('dialog [data-do="proceed"]').is_visible()
    saved = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert saved == page.evaluate("state")
    assert len(saved["weeks"][-1]["days"]) == 7


def check_season(browser, width, height):
    reduced = width == 320
    page = guest_page(
        browser,
        viewport={"width": width, "height": height},
        reduced_motion="reduce" if reduced else "no-preference",
    )
    errors = []
    def report(category, url=None):
        # The synthetic browser has no member data. Only print file names that
        # exist in this checkout, without query strings, hashes or raw messages.
        name = ""
        if url:
            file = Path(urlsplit(url).path.removeprefix("/golfer_maker/").lstrip("/"))
            if ".." not in file.parts and file.is_file():
                name = " " + file.name
        if getenv("GITHUB_ACTIONS"):
            print(f"::error file=smoke.py::Season {width} {category}{name}", flush=True)

    def failed(request):
        report("request " + request.resource_type + " " + str(request.failure), request.url)
        errors.append(request.url)

    def response_received(response):
        if response.status >= 400:
            report(f"HTTP {response.status}", response.url)
            errors.append((response.status, response.url))

    def script_error(error):
        report("page error " + str(error.name))
        errors.append(str(error))

    page.on("pageerror", script_error)
    page.on("requestfailed", failed)
    page.on("response", response_received)
    open_game(page)
    page.evaluate("document.fonts.ready")
    assert page.title() == "골퍼 메이커"

    def click(action, n=None, field=None):
        selector = f'button[data-do="{action}"]'
        if n is not None:
            selector += f'[data-n="{n}"]'
        if field:
            selector += f'[data-field="{field}"]'
        scope = dialog if dialog.is_visible() else page
        scope.locator(selector + ":visible").first.click()
        assert page.evaluate("""() => {
          const dlg = document.querySelector('dialog')
          return document.body.scrollWidth <= innerWidth && dlg.scrollWidth <= dlg.clientWidth
        }"""), (width, action, "horizontal overflow")

    def game():
        return page.evaluate("state")

    def portrait():
        # Both previews are replaced when changing the body, cancelling, or
        # choosing a different look. Validate the actual images before moving on.
        return page.locator("#athlete").evaluate("""async img => {
            const small = document.querySelector('#draft-portrait')
            await Promise.all([img.decode(), small.decode()])
            if (img.src !== small.src || !img.naturalWidth || !small.naturalWidth)
                throw Error('Inconsistent player portraits')
            return img.src
        }""")

    def preview(replay=False, compare=False):
        before = game()
        saved = page.evaluate("localStorage.getItem(saveKey)")
        capture_events(page)
        click("preview")
        swing.wait_for()
        page.wait_for_selector('#swing-play:enabled')
        assert dialog.locator('#swing-compare').is_visible() == compare
        if compare:
            values = dialog.locator('#swing-stats b')
            current = [str(before['stats'][i]) for i in [0, 1, 3]]
            assert values.all_text_contents() == current
            dialog.locator('.moments button').nth(1).click()
            top = swing.evaluate('c => c.toDataURL()')
            page.click('#swing-compare')
            assert values.all_text_contents() != current
            assert page.input_value('#swing-time') == '1.36'
            assert swing.evaluate('c => c.toDataURL()') != top
            page.click('#swing-compare')
            assert values.all_text_contents() == current
            assert swing.evaluate('c => c.toDataURL()') == top
        # Manual playback still works under reduced motion. Sample small frames to check movement.
        if replay:
            frame = """source => {
              const sample = document.createElement('canvas')
              sample.width = 96
              sample.height = 54
              sample.getContext('2d').drawImage(source, 0, 0, 96, 54)
              return sample.toDataURL()
            }"""
            page.wait_for_function(
                f"first => first !== ({frame})(document.querySelector('#swing'))",
                arg=swing.evaluate(frame),
            )
            stops = dialog.locator(".moments button")
            samples = set()
            for i, t in enumerate(page.evaluate("[0, Swing.top, Swing.impact, Swing.finish]")):
                stops.nth(i).click()
                assert float(page.locator("#swing-time").input_value()) == t
                assert page.locator("#swing-play").get_attribute("aria-label") == "재생"
                samples.add(swing.evaluate(frame))
            assert len(samples) == 4
            # Sample the white ball in the actual portrait crop, including pan
            # and zoom. Seeking backwards must reconstruct the same frame.
            path = swing.evaluate("""canvas => {
                const seek = document.getElementById('swing-time')
                const ctx = canvas.getContext('2d')
                const ellipse = ctx.ellipse
                let ball
                ctx.ellipse = function(x, y, ...rest) {
                    const p = this.getTransform().transformPoint({ x, y })
                    if (rest[0] === rest[1]) ball = [p.x / canvas.width, p.y / canvas.height]
                    ellipse.call(this, x, y, ...rest)
                }
                try {
                    return [0, 0.48, 0.97, 1.4, 1.68, 0.97].map(t => {
                        seek.value = Swing.impact + t
                        seek.dispatchEvent(new Event('input'))
                        return ball
                    })
                } finally {
                    delete ctx.ellipse
                }
            }""")
            assert path.pop() == path[2]
            assert 0.05 < path[2][1] < 0.26, path
            assert path[1][1] > path[2][1] < path[3][1], path
            assert all(0 < a[0] < b[0] < 1 for a, b in zip(path, path[1:])), path
            page.click("#swing-slow")
        # Loading the swing is one view. Each pose, speed or comparison tap is one change.
        played = event_counts(page)
        assert played["swing_viewed"] == 1, played
        assert played["swing_playback_changed"] == 3 * compare + 5 * replay, played
        if replay:
            click("replay")
            assert page.locator("#swing-slow").get_attribute("aria-pressed") == "true"
            assert float(page.locator("#swing-time").input_value()) < 1
        click("skip")
        assert not dialog.is_visible()
        assert game() == before and page.evaluate("localStorage.getItem(saveKey)") == saved

    def shoot(strategy):
        click("shot", strategy)
        after_shot = game()
        assert page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game") == after_shot
        if reduced:
            assert not swing.is_visible()
        else:
            swing.wait_for()
        return after_shot

    dialog = page.locator("dialog")
    swing = page.locator("dialog#popup.cinematic canvas#swing")
    creator = page.locator("#creator")
    assert creator.is_visible() and not page.locator("#career").is_visible()
    click("guide")
    click("close")
    name = page.locator("#golfer-name")
    # Start with the approved default, then check both genders and all four independent looks.
    assert name.input_value() == "강하준"
    click("select", 0, "gender")
    assert name.input_value() == "한여름"
    name.fill("<bad>")
    click("begin")
    assert creator.is_visible() and name.evaluate("input => !input.validity.valid")

    player = {"name": "유하늘", "age": 35, "look": 3, "gender": "male", "body": 2, "personality": 2}
    name.fill(player["name"])
    assert page.input_value("#golfer-age") == "45"
    portraits = [portrait()]
    page.select_option("#golfer-age", "80")
    assert portrait() == portraits[-1]
    page.fill("#golfer-look", "3")
    portraits.append(portrait())
    assert page.locator('[data-do="older"]').is_disabled()
    page.select_option("#golfer-age", "24")
    assert portrait() == portraits[-1]
    page.fill("#golfer-look", "0")
    portraits.append(portrait())
    click("select", 1, "gender")
    portraits.append(portrait())
    page.select_option("#golfer-age", "34")
    assert portrait() == portraits[-1]
    page.fill("#golfer-look", "1")
    portraits.append(portrait())
    click("older")
    assert portrait() == portraits[-1]
    page.fill("#golfer-look", "3")
    portraits.append(portrait())
    creator.locator("details.customize > summary").click()
    click("select", 2, "body")
    portraits.append(portrait())
    assert len(set(portraits)) == len(portraits)
    click("select", 2, "personality")
    assert page.locator("#preview-name").inner_text() == player["name"]
    assert page.locator("#ratings b").all_text_contents() == ["50", "41", "46", "38"]
    assert page.locator("#ratings").evaluate("el => el.scrollWidth <= el.clientWidth"), (
        width, "clipped player ratings",
    )
    preview(replay=reduced)
    click("begin")
    page.reload()
    assert not creator.is_visible() and game()["player"] == player
    assert game()["stats"] == [50, 41, 46, 38]
    assert page.locator(".player").evaluate("img => img.src") == portraits[-1]
    preview()
    click("settings")
    assert "20 회복" in dialog.inner_text()
    click("player")
    for label in [player["name"], "남성", "35세", "근력형", "긍정형", "+20"]:
        assert label in dialog.inner_text(), label
    click("close")

    for menu in ["tour", "shop", "records"]:
        click(menu)
        click("close")
    click("settings")
    click("sound")
    click("close")
    capture_events(page)
    click("schedule")
    click("weekTab")
    click("clear")
    assert page.locator('[data-do=repairSlot]:visible').count() >= 1
    assert page.locator('button[data-do="step"]:visible').is_enabled()  # Missing evening training cannot block breakfast.
    click("edit", 1)
    click("set", 3)
    assert event_counts(page)["schedule_changed"] == 2
    page.reload()
    assert game()["plan"][1] == 3 and not page.evaluate("sound")
    click("schedule")
    click("weekTab")
    click("auto")
    click("shop")
    click("buy", 0)
    before_purchase = game()
    fail_next_season_write(page)
    click("confirm")
    assert game() == before_purchase == page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert "다시 시도" in dialog.locator("[data-do=confirm]").inner_text()
    click("confirm")
    click("close")
    assert game()["money"] == 300

    for week in range(1, 13):
        assert game()["week"] == week
        if week == 5:
            legacy = game()
            del legacy["player"]
            del legacy["life"]
            legacy.pop("checkin", None)
            for history in legacy["weeks"]:
                del history["days"]
        click("home")
        if week == 2:
            preview(compare=True)
        for _ in range(4):
            previous = page.locator("#speech").inner_text()
            click("talk")
            assert page.locator("#speech").inner_text() != previous
            assert page.evaluate("""() =>
                document.querySelector('#profile').getBoundingClientRect().bottom <
                document.querySelector('#speech').getBoundingClientRect().top
            """), (width, week, page.locator("#speech").inner_text())
        confirm_week(page)
        if week == 1:
            page.keyboard.press("Escape")
            assert page.locator("dialog").is_visible()
            page.reload()
            assert game()["phase"] == "summary" and game()["player"] == player
            post_training = game()["energy"]
        click("proceed")
        if week == 1:
            assert game()["energy"] == min(100, post_training + 20)
            click("schedule")
            click("weekTab")  # Reloading the training summary reset the schedule to Today.
        if week in (2, 5, 7, 10):
            click("choice", 1)
        if week % 4 == 0:
            first = shoot(1)
            page.reload()
            assert game() == first and not swing.is_visible()
            assert len(game()["round"]) == 1 and game()["player"] == player
            second = shoot(0)
            if not reduced and not (week == 4 and width == 1366):
                click("skip")
            # Let one swing finish naturally, then verify the next hole opens only once.
            dialog.locator('[data-do="shot"]').first.wait_for(timeout=8000)
            assert game() == second and len(second["round"]) == 2
            third = shoot(0)
            if not reduced:
                click("skip")
            assert game() == third and third["phase"] == "podium"
            assert page.locator(".standings li").count() == 8
            assert player["name"] in page.locator(".standings .mine").inner_text()
            click("proceed")
            if week < 12:
                click("schedule")
                click("weekTab")  # The round also reloaded after the first shot.
        if week == 11:
            click("records")
            assert page.locator(".record").count() == week
            click("close")

    assert game()["phase"] == "end" and len(game()["results"]) == 3
    finished = game()
    click("restart")
    assert creator.is_visible()
    assert portrait().endswith("/players/2-4.webp")
    click("begin")
    click("cancel")
    click("abandon")
    page.reload()
    assert game() == finished and dialog.is_visible()
    click("restart")
    assert portrait().endswith("/players/2-4.webp")
    click("begin")
    click("reset")
    assert game()["week"] == 1 and game()["money"] == 1200
    assert game()["player"]["name"] == "강하준"

    page.reload()
    click("records")
    click("album")
    assert player["name"] in dialog.inner_text()
    assert page.evaluate("graduates.length") == 1
    assert page.evaluate("graduates[0].stats") == finished["stats"]
    assert page.evaluate("graduates[0].results") == finished["results"]
    click("close")
    assert game()["week"] == 1

    # Simulate a pre-creator save with real training, gear, and a completed tournament.
    page.evaluate("game => localStorage.setItem(saveKey, JSON.stringify({game, sound: false}))", legacy)
    page.reload()
    assert game() == legacy and not creator.is_visible()
    click("player")
    assert portrait().endswith("/players/2-1.webp")
    page.fill("#golfer-name", "새이름")
    click("abandon")
    page.reload()
    assert game() == legacy
    click("settings")
    click("player")
    assert portrait().endswith("/players/2-1.webp")
    page.fill("#golfer-name", "최지우")
    page.fill("#golfer-look", "0")
    assert portrait().endswith("/players/0-1.webp")
    creator.locator("details.customize > summary").click()
    click("select", 0, "body")
    preview(compare=True)
    click("begin")
    page.reload()
    registered = game()
    profile = registered.pop("player")
    assert profile["name"] == "최지우" and profile["look"] == 0
    registration = registered.pop("journey")
    assert registration["first"]["stats"] == [45, 50, 42, 38]
    assert registration["first"]["player"] == profile
    # Earlier activity can leave practice dates on the unregistered golfer.
    assert {k: v for k, v in registration.items() if k != "first"} == legacy.pop("journey", {})
    assert registered == legacy and not page.evaluate("sound")
    assert not errors, errors
    page.close()
    print(f"PASS {width}x{height} — creation, swings, season, reload, reset and legacy registration", flush=True)


def check_practice(browser):
    page = guest_page(browser, viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    open_game(page)
    page.click('[data-do="begin"]')
    result = page.locator("#putt-result")

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert page.evaluate("state") == game
        return game

    first = saved()
    assert first["money"] == 1200
    page.click('[data-do="putt"]')
    page.keyboard.press("Escape")
    assert not page.locator("dialog").is_visible() and saved() == first

    # Compensate for the right break and uphill on the first green.
    page.click('[data-do="putt"]')
    page.locator("#putt-hit:enabled").wait_for()
    page.click('[data-aim="-1"]')  # Half a cup per tap.
    page.click('[data-aim="-1"]')
    for _ in range(5):
        page.click('[data-step="0.1"]')
    assert float(page.locator("#putt-power").input_value()) == 4
    page.click("#putt-hit")
    won = saved()
    assert won["money"] == 1400 and won["practice"] == {"1": {"holed": True, "prize": 200}}
    result.wait_for()
    assert "+200 G" in result.inner_text()

    page.emulate_media(reduced_motion="reduce")
    for retry in ("#putt-retry", '[data-do="putt"]'):
        page.click(retry)
        page.locator("#putt-hit:enabled").wait_for()
        # Only a retry of this putt should keep the last read. Opening a new
        # practice after a reload should start at the hole again.
        retained = retry == "#putt-retry"
        assert float(page.locator("#putt-power").input_value()) == (4 if retained else 3.5)
        line = page.locator(".putt-line output").first
        assert ("왼쪽" if retained else "홀 중앙") in line.inner_text()
        if retained:
            page.click("#putt-reset")
            assert float(page.locator("#putt-power").input_value()) == 3.5
            assert "홀 중앙" in line.inner_text()
        page.click('[data-aim="1"]')  # Half a cup per tap.
        page.click('[data-aim="1"]')
        page.locator("#putt-power").press("ArrowRight")
        assert float(page.locator("#putt-power").input_value()) == 3.6
        for _ in range(4):
            page.click('[data-step="0.1"]')
        page.click("#putt-hit")
        assert result.is_visible()  # Reduced motion resolves without waiting for a roll.
        assert "오른쪽" in result.inner_text() and " G" not in result.inner_text()
        page.keyboard.press("Escape")
        page.reload()
        assert saved() == won

    capture_events(page)
    page.click('[data-do="schedule"]')
    page.click('[data-do="weekTab"]')
    for n in range(4):
        focus = page.locator(f'[data-do="auto"][data-n="{n}"]')
        focus.click()
        assert focus.get_attribute("aria-pressed") == "true"
        assert saved()["plan"].count(n) == 2
    # Tapping the selected focus again saves nothing new.
    focus.click()
    assert event_counts(page)["schedule_changed"] == 4
    confirm_week(page)
    page.click('[data-do="proceed"]')
    trained = saved()
    assert trained["week"] == 2
    days = trained["weeks"][0]["days"]
    net = sum(day["net"] for day in days)
    assert len(days) == 7 and net == 150
    assert trained["money"] == won["money"] + net
    page.click('[data-do="growth"]')
    assert page.locator(".skill-row").count() == 4
    assert f'+{sum(trained["weeks"][0]["gains"])}점' in page.locator(".growth-heading").inner_text()
    assert event_counts(page)["growth_reviewed"] == 1
    page.keyboard.press("Escape")

    # Week two has a fresh reward. A straight putt misses the left break.
    page.click('[data-do="putt"]')
    page.click("#putt-hit")
    assert "+100 G" in result.inner_text()
    page.reload()
    second = saved()
    assert second["money"] == trained["money"] + 100
    assert second["practice"] == {**won["practice"], "2": {"holed": False, "prize": 100}}
    assert not errors, errors
    page.close()
    print("PASS weekly putting, one-time rewards, focus plans and growth", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        stage = "weekly practice"
        try:
            check_practice(chromium)
            for size in [(1366, 768), (390, 844), (320, 620)]:
                stage = f"season {size[0]}x{size[1]}"
                check_season(chromium, *size)
        except Exception as error:
            if getenv("GITHUB_ACTIONS"):
                # CI annotations remain accessible even when log downloads are restricted.
                frames = [f for f in extract_tb(error.__traceback__) if f.filename == __file__]
                line = frames[-1].lineno if frames else 1
                print(f"::error file=smoke.py,line={line}::{stage} failed with {type(error).__name__} at line {line}")
            raise
        finally:
            chromium.close()
