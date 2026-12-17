"""Check touch controls and play a complete approach and putt on two phones."""

from math import hypot
from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, drag_control, event_counts, guest_page


def check(browser, reduced=False):
    width, height = (320, 620) if reduced else (390, 844)
    # The reduced run fails a course image. A service worker would serve its cached copy.
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, has_touch=True, is_mobile=True,
        reduced_motion="reduce" if reduced else "no-preference",
        service_workers="block" if reduced else "allow",
    )
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("Date.now = () => Date.UTC(2026, 11, 14, 0, 30)")
    if reduced:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    capture_events(page)
    popup = page.locator("dialog#popup")
    chromium = browser.browser_type.name == "chromium"

    def expect(**counts):
        seen = event_counts(page)
        for name, count in counts.items():
            assert seen[name] == count, (name, count, seen)

    def tap(selector):
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").tap()
        assert page.evaluate("""() => {
            const dialog = document.querySelector("dialog[open]")
            return document.documentElement.scrollWidth <= innerWidth &&
              (!dialog || dialog.scrollWidth <= dialog.clientWidth)
        }"""), ("horizontal overflow", selector)

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def check_controls(selector):
        popup.locator("canvas.field-view[data-phase=address]").wait_for()
        # Check the address UI before actionability checks can scroll to a button.
        assert popup.locator(selector).evaluate("""panel => {
            const buttons = [...panel.querySelectorAll('button')].filter(b => b.offsetWidth)
            return buttons.length > 0 && buttons.every(b => {
                const r = b.getBoundingClientRect()
                return r.width >= 44 && r.height >= 44 && r.bottom <= innerHeight &&
                  r.top >= 0 && r.left >= 0 && r.right <= innerWidth &&
                  b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            })
        }"""), ("Inaccessible practice controls", selector, width)

    def stroke(button, *motion):
        # Record transitions inside the browser. Polling from Python may skip
        # the brief landing view on a busy CI host.
        canvas = popup.locator("canvas.field-view")
        popup.locator("canvas.field-view[data-phase=address]").wait_for()
        canvas.evaluate("""canvas => {
            const phases = window.strokePhases = [canvas.dataset.phase]
            const observer = new MutationObserver(() => {
                const next = canvas.dataset.phase
                if (next !== phases.at(-1)) phases.push(next)
                if (next === 'rest') observer.disconnect()
            })
            observer.observe(canvas, {attributeFilter: ['data-phase']})
        }""")
        tap(button)
        popup.locator("canvas.field-view[data-phase=rest]").wait_for()
        phases = page.evaluate("window.strokePhases")
        expected = ["address", "rest"] if reduced else ["address", *motion, "rest"]
        assert phases == expected, phases

    def check_guide():
        step = 0.1
        popup.locator("canvas.field-view[data-phase=address]").wait_for()
        tap(".putt-tip")
        guide = popup.locator("#putt-guide:visible")
        assert f"±{step} m" in guide.inner_text()
        assert guide.evaluate("""guide => {
            const read = document.querySelector('.putting .field-read').getBoundingClientRect()
            const canvas = document.querySelector('.putting canvas').getBoundingClientRect()
            const cup = canvas.top + canvas.height * (canvas.height <= 700 ? 0.412 : 0.44)
            const box = guide.getBoundingClientRect()
            return read.bottom <= box.top && box.bottom + 8 < cup
        }"""), "Caddie must leave the slope and cup visible"
        power = popup.locator("#putt-power")
        # Measure one real address frame. A correct ball diameter in metres
        # alone didn't prevent the foreground projection dwarfing the cup.
        ratio, clearance = power.evaluate("""slider => {
            const {cup, ball} = Green
            let width, lip, result
            try {
                Green.cup = (ctx, x, y, rx, ry) => {
                    width = 2 * rx
                    lip = y + ry
                    cup(ctx, x, y, rx, ry)
                }
                Green.ball = (ctx, x, y, r, ...args) => {
                    result = [2 * r / width, y - r - lip]
                    ball(ctx, x, y, r, ...args)
                }
                slider.dispatchEvent(new Event('input'))
            } finally {
                Object.assign(Green, {cup, ball})
            }
            return result
        }""")
        assert 0.39 <= ratio <= 0.60 and clearance > 0, (ratio, clearance)
        start = float(power.input_value())
        for change, label in ((step, "늘리기"), (-step, "줄이기")):
            selector = f'[data-step="{change}"]'
            assert popup.locator(selector).get_attribute("aria-label") == f"보낼 거리 {step} m {label}"
            tap(selector)
            expected = round(start + step, 2) if change > 0 else start
            assert float(power.input_value()) == expected

    tap("[data-do=begin]")
    before = saved()
    if reduced:
        # Hold the green image until the first putting view is closed, then
        # fail it. Only the reopened view shows the error and reports it.
        course = "**/assets/field/green.webp"
        held = []
        page.route(course, lambda route: held.append(route))
        tap("[data-do=putt]")
        tap(".dialog-head [data-do=close]")
        page.route(course, lambda route: route.abort())
        for route in held:
            route.abort()
        tap("[data-do=putt]")
        popup.locator(".field-error").wait_for()
        expect(practice_load_failed=1)
        # The approach loads two course images. When both fail it shows one
        # error, and that error is reported once.
        tap(".dialog-head [data-do=close]")
        scene = "**/assets/field/lake.webp"
        failed = []
        page.on("requestfailed", lambda request: failed.append(request.url))
        page.route(scene, lambda route: route.abort())
        tap("[data-do=signature]")
        popup.locator(".field-error").wait_for()
        for _ in range(100):
            if {url.rsplit("/", 1)[-1] for url in failed} >= {"lake.webp", "green.webp"}:
                break
            page.wait_for_timeout(20)
        else:
            raise AssertionError(("both course images should fail", failed))
        page.evaluate("new Promise(done => setTimeout(done, 100))")
        expect(practice_load_failed=2)
        # Once the images load again, the practice opens without another report.
        page.unroute(scene)
        page.unroute(course)
        tap(".dialog-head [data-do=close]")
    tap("[data-do=putt]")
    check_controls(".putt-controls")
    power = popup.locator("#putt-power")
    line = popup.locator(".putt-line output").first
    drag_control(page, "canvas.field-view", -width * 0.061)
    assert "왼쪽" in line.inner_text() and "반" in line.inner_text()
    page.touchscreen.tap(width / 2, height / 2)
    assert "왼쪽" in line.inner_text()
    drag_control(page, "#putt-power", 43)
    new_power = float(power.input_value())
    assert new_power > 3.5
    if chromium:
        drag_control(page, "#putt-power", -52, cancel=True)
        assert float(power.input_value()) == new_power
    tap("#putt-reset")
    assert "홀 중앙" in line.inner_text() and float(power.input_value()) == 3.5
    check_guide()
    if reduced:
        page.set_viewport_size({"width": height, "height": width})
        # The expanded caddie panel used to block both arrows in landscape.
        tap('[data-aim="-1"]')
        tap('[data-aim="1"]')
        page.set_viewport_size({"width": width, "height": height})
    tap(".dialog-head [data-do=close]")
    assert saved() == before
    tap("[data-do=signature]")
    check_controls(".approach-controls")
    aim_input = popup.locator("#shot-aim")
    page.touchscreen.tap(width / 2, height / 2)
    assert aim_input.input_value() == "0"
    drag_control(page, "canvas.field-view", 50)
    assert aim_input.input_value() == "5"
    if chromium:
        drag_control(page, "canvas.field-view", -80, cancel=True)
        assert aim_input.input_value() == "5"
    tap('[data-quick-club="0"]')
    assert popup.locator('[data-quick-club="0"]').get_attribute("aria-pressed") == "true"
    assert aim_input.input_value() == "5"
    tap("#shot-reset")
    assert aim_input.input_value() == "0"
    assert popup.locator('[data-quick-club="1"]').get_attribute("aria-pressed") == "true"
    assert popup.locator("canvas.field-view").get_attribute("data-phase") == "address"
    assert saved() == before
    if reduced:
        tap("#shot-bag")
        tap('[data-club="0"]')
        assert popup.locator("#shot-ready .bang").is_visible()
        tap("#shot-ready")

    # Keep the same small lateral miss in both runs. Only the longer club
    # should push the ball outside the three-metre recording radius.
    aim, lateral, depth = page.evaluate("""() => {
        const now = Date.now()
        const {bend, drift, distance} = g.signature.target(state, 'draw', now)
        const aim = Math.round(-bend - drift) + 2
        const {error} = g.signature.attempt(state, 'draw', aim, now)
        return [aim, error, ApproachModel.clubs(state, distance)[0].depth]
    }""")
    popup.locator("#shot-aim").fill(str(aim))
    stroke("#shot-hit", "swing", "landing")
    result = popup.locator("#shot-result[data-miss]")
    result.wait_for()
    miss = float(result.get_attribute("data-miss"))
    assert saved() == before
    tap("#shot-analysis")
    assert popup.locator("#flight-report polyline").count() == 1
    assert "발사각" in popup.locator("#flight-report:visible").inner_text()
    tap("#shot-analysis")
    expect(practice_load_failed=2 if reduced else 0)

    if reduced:
        assert miss == round(hypot(lateral, depth), 1) and miss > 3
        assert not popup.locator("#shot-register").is_visible()
        assert popup.locator("#shot-again .bang").is_visible()
        tap("#shot-again")
        popup.locator("canvas.field-view[data-phase=address]").wait_for()
        assert int(aim_input.input_value()) == aim
        assert popup.locator('[data-quick-club="0"]').get_attribute("aria-pressed") == "true"
        tap("#shot-bag")
        tap('[data-shape="stinger"]')
        assert popup.locator("#shot-ready .bang").is_visible()
        tap("#shot-ready")
        stroke("#shot-hit")
        tap("#shot-analysis")
        assert popup.locator("#flight-report polyline").count() == 2
        assert "직전" in popup.locator("#flight-report").inner_text()
        assert saved() == before
    else:
        assert miss == abs(lateral) and 0 < miss <= 3
        assert popup.locator("#shot-register .bang").is_visible()
        tap("#shot-putt")
        power = popup.locator("#putt-power")
        assert float(power.input_value()) == miss
        tap("#putt-back")
        result.wait_for()
        assert float(result.get_attribute("data-miss")) == miss
        assert popup.locator("#shot-register .bang").is_visible()
        tap("#shot-putt")
        assert float(power.input_value()) == miss
        check_guide()
        green = page.evaluate("d => PuttModel.green(state.week, d)", miss)
        pace = f"{miss + green['grade']:.1f}"
        assert pace + " m" in popup.locator("#putt-guide:visible").inner_text()
        for _ in range(round(abs(green["grade"]) * 10)):
            tap('[data-step="-0.1"]' if green["grade"] < 0 else '[data-step="0.1"]')
        assert float(power.input_value()) == float(pace)
        steps = int(-2 * green["drift"])
        for _ in range(abs(steps)):
            tap('[data-aim="-1"]' if steps < 0 else '[data-aim="1"]')
        assert not popup.locator("#putt-hit .bang").count()  # No weekly reward in a follow-up.
        stroke("#putt-hit", "roll")
        popup.locator("#putt-result").wait_for()
        assert popup.locator("#putt-restart").is_visible()
        assert saved() == before
        assert popup.locator("#putt-record .bang").is_visible()
        tap("#putt-record")
        popup.locator(".shot-book").wait_for()
        after = saved()
        assert after["signature"]["book"]["draw"]["best"] == miss
        # The practice day also records the latest time the training log saw.
        day = after["signature"]["savedOn"]
        seen = after["journey"]["training"]["seen"]
        assert (seen + 9 * 3600000) // 86400000 == day
        # The linked putt doesn't count as standalone putting practice.
        assert after["journey"] == {"training": {
            "skills": {}, "days": [day], "seen": seen, "first": day, "total": 1,
            "field": {"count": 1, "last": day, "tracks": {"shot": {"count": 1, "last": day}}},
        }}
        assert {k: v for k, v in after.items() if k not in ("signature", "journey")} == before
        page.reload()
        assert saved() == after

    assert not errors, errors
    page.close()
    summary = ("large text, club change, reduced motion" if reduced else
               "live approach, putt, return and shot record")
    print(f"PASS {width}×{height} · {summary}")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
            check(browser, reduced=True)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
