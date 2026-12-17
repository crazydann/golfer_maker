"""Play the personal golf journey on a phone. Set GOLFER_URL to override the server."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check_journey(browser, width, height, large=False):
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, has_touch=True, reduced_motion="reduce"
    )
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("Date.now = () => Number(sessionStorage.now) || Date.UTC(2026, 11, 14, 0)")
    if large:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    capture_events(page)
    popup = page.locator("dialog#popup")

    def expect(**counts):
        seen = event_counts(page)
        for name, count in counts.items():
            assert seen[name] == count, (width, name, count, seen)

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def tap(selector):
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").tap()
        assert page.evaluate("""() => {
            const d = document.querySelector('dialog[open]')
            return document.body.scrollWidth <= innerWidth && (!d || d.scrollWidth <= d.clientWidth)
        }"""), (width, selector, "horizontal overflow")

    def action(name, field=None):
        tap(f'button[data-do="{name}"]' + (f'[data-field="{field}"]' if field else ""))

    def studio(forecast, archived=False):
        before = page.evaluate("localStorage.getItem(saveKey)")
        comparison = page.evaluate("Journey.comparison(graduates[0])" if archived else "Journey.comparison(state)")
        assert comparison["after"].get("forecast", False) == forecast
        action("filmYear" if archived else "storyPlay")
        assert popup.locator(".studio-labels span").all_inner_texts() == [
            comparison[side]["label"] for side in ("before", "after")
        ]
        canvas = popup.locator(".studio canvas")
        seek = popup.locator(".studio input")
        frame = canvas.evaluate("c => c.toDataURL()")
        start = seek.input_value()
        tap(".studio-layer")
        assert popup.locator(".studio-overlay").is_visible() and seek.input_value() == start
        overlay = canvas.evaluate("c => c.toDataURL()")
        assert overlay != frame
        seek.fill("0.72")
        assert canvas.evaluate("c => c.toDataURL()") != overlay
        seek.fill(start)
        assert canvas.evaluate("c => c.toDataURL()") == overlay
        tap(".studio-back")
        assert page.evaluate("localStorage.getItem(saveKey)") == before

    def replay(selector):
        before = page.evaluate("localStorage.getItem(saveKey)")
        tap(selector)
        popup.locator("#swing-play:enabled").wait_for()
        popup.locator("#swing-time").fill("1.36")
        frame = popup.locator("#swing").evaluate("c => c.toDataURL()")
        action("skip")
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        return frame

    def trip_shot(i, team):
        before = saved()
        action("tripShot")
        center = page.evaluate("i => Journey.courses[i].center", i)
        popup.locator("#near-aim").fill(str(round(center * 1000)))
        tap("#near-hit")
        assert popup.locator(".near-result").is_visible()
        after = saved()
        assert after["journey"]["cards"][str(i)]["team" if team else "solo"] == 0
        assert {**before, "journey": after["journey"]} == after

    # Leave the goal unset on one phone. The other chooses while still in the editor.
    if not large:
        action("dreams")
        action("pickDream", "swing")
        assert page.evaluate("localStorage.getItem(saveKey)") is None
    action("begin")
    first = saved()
    tap(".story-pin")
    if large:
        assert not first.get("journey", {}).get("focus")
        action("pickDream", "swing")
    assert saved()["journey"]["focus"] == "swing"
    expect(focus_selected=1)  # Starting the season applies an editor pick without counting it again.
    studio(True)
    action("dreams")
    action("pickDream", "trip")
    assert saved()["journey"]["focus"] == "trip"
    # Picking the current interest again is not a new selection.
    action("dreams")
    action("pickDream", "trip")
    expect(focus_selected=2)
    action("storyPlay")
    tap('.trip-tabs [data-n="1"]')
    assert not popup.locator('[data-do="tripShot"]').count()
    tap('.trip-tabs [data-n="0"]')
    trip_shot(0, False)
    tap(".near-end .primary")
    original = replay(".story-souvenir")
    expect(journey_completed=1)
    tap(".trip-other")
    assert popup.locator(".team-card").is_visible()
    trip_shot(0, True)
    action("close")
    expect(journey_completed=2)

    tap(".story-pin")
    assert popup.locator(".dream-task.earned").count() == 1
    action("storyPage", "team")
    assert popup.locator(".dream-task.earned").count() == 1
    action("storyPage", "return")
    action("storyPlay")
    tap('[data-retake="0"]')
    popup.locator("#retake-range").fill("-12")
    tap(".retake-shot")
    assert popup.locator(".retake.is-won").is_visible()
    expect(journey_completed=2)  # The return shot is not a trip round.
    page.reload()
    capture_events(page)
    tap(".story-pin")
    action("storyPage", "return")
    assert popup.locator(".dream-task.earned").count() == 2
    action("close")

    # Three real check-ins unlock the second destination and a trained swing.
    action("step")
    for _ in range(2):
        assert page.locator('button[data-do="step"]:visible').is_disabled()
        page.evaluate("""() => {
            sessionStorage.now = state.checkin.readyAt
            document.dispatchEvent(new Event('visibilitychange'))
        }""")
        action("step")
    assert saved()["stats"][0] > first["stats"][0]
    tap(".story-pin")
    action("storyPlay")
    assert popup.locator('.trip-tabs [data-n="1"][aria-pressed=true]').is_visible()
    trip_shot(1, False)
    action("close")
    expect(journey_completed=1)
    tap(".story-pin")
    action("storyPage", "swing")
    studio(False)
    action("close")

    # Fast-forward the remaining slots through the same time gate as the UI.
    page.evaluate("""() => {
        for (let i=0; i<300 && state.phase!=='end'; i++) {
            if (state.phase==='plan') {
                sessionStorage.now = state.checkin.readyAt
                if (!g.life.confirm(state, Date.now())) throw Error('Check-in failed')
            } else if (state.phase==='choice') g.choose(state, 1)
            else if (state.phase==='round') g.play(state, false, () => 0.5)
            else g.proceed(state)
        }
        refresh()
    }""")
    finished = saved()
    assert finished["phase"] == "end"
    action("yearOffer")
    action("newYear")
    page.reload()
    capture_events(page)
    current = saved()
    assert current["journey"]["season"] == 2 and current["week"] == 1 and not current["results"]
    assert current["player"] == {**first["player"], "age": first["player"]["age"] + 1}
    for key in ("stats", "money", "owned", "checkin", "returnShot"):
        assert current[key] == finished[key]
    assert current["journey"]["cards"] == finished["journey"]["cards"]
    assert page.locator('button[data-do="step"]:visible').is_disabled()
    tap(".story-pin")
    action("dreams")
    action("pickDream", "team")
    action("close")
    action("records")
    action("album")
    archived = page.evaluate("graduates[0]")
    for key in ("player", "stats", "results", "journey", "returnShot"):
        assert archived[key] == finished[key]
    studio(False, archived=True)
    assert popup.locator(".season-card").is_visible()
    tap(".story-year summary")
    assert replay('.story-clips [data-n="0"]') == original
    assert popup.locator(".story-year details").evaluate("el => el.open")
    assert saved()["journey"]["focus"] == "team"
    action("close")
    # Replaying last season's trip is not another round.
    expect(focus_selected=1, journey_completed=0)
    # A cached app can be resumed without a connection, including the new artwork.
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("() => !!navigator.serviceWorker.controller")
    page.context.set_offline(True)
    page.reload()
    capture_events(page)
    tap(".story-pin")
    action("storyPlay")
    tap('.trip-tabs [data-n="2"]')
    assert popup.locator(".postcard img").evaluate("async img => {await img.decode();return img.naturalWidth}") == 960
    trip_shot(2, True)
    expect(journey_completed=1)
    assert not errors, errors
    page.close()
    print(f"PASS {width}×{height} journey, partner, return shot, swing studio and next season", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        check_journey(chromium, 390, 844)
        check_journey(chromium, 320, 620, large=True)
        chromium.close()
