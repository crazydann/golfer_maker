"""Run the mobile shot book through graduation. Set GOLFER_URL to change the server."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, fail_next_season_write, guest_page


def check_signature(browser):
    page = guest_page(
        browser,
        viewport={"width": 390, "height": 844}, has_touch=True, reduced_motion="reduce"
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.add_init_script(
        "Date.now = () => Number(sessionStorage.now) || Date.UTC(2026, 11, 14, 14, 59)"
    )
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    capture_events(page)
    popup = page.locator("dialog#popup")
    register = popup.locator("#shot-register")
    badge = page.locator('[data-do="signature"] .bang')

    def expect(**counts):
        seen = event_counts(page)
        for name, count in counts.items():
            assert seen[name] == count, (name, count, seen)

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def action(name):
        page.locator(f'button[data-do="{name}"]:visible').tap()

    def midnight():
        page.evaluate("""() => {
            const day = g.life.koreaDay(Date.now())
            sessionStorage.now = (day + 1) * 86400000 - 9 * 3600000
            document.dispatchEvent(new Event('visibilitychange'))
        }""")

    def hit(shape):
        popup.locator("#shot-hit:enabled").wait_for()
        assert popup.locator(f'[data-shape="{shape}"][aria-pressed=true]').count() == 1
        aim = page.evaluate("""shape => {
            const {bend, drift} = g.signature.target(state, shape, Date.now())
            return Math.round(-bend - drift)
        }""", shape)
        popup.locator("#shot-aim").fill(str(aim))
        popup.locator("#shot-hit").tap()
        assert popup.evaluate("el => el.scrollWidth <= el.clientWidth")
        assert popup.locator("canvas.field-view").get_attribute("data-phase") == "rest"
        assert float(popup.locator("#shot-result").get_attribute("data-miss")) <= 0.5

    action("begin")
    initial = saved()
    assert badge.is_visible()
    action("signature")
    popup.locator("#shot-hit:enabled").wait_for()
    popup.locator("#shot-aim").fill("-22")
    popup.locator("#shot-hit").tap()
    assert not register.is_visible() and saved() == initial
    popup.locator("#shot-again").tap()
    assert popup.locator("#shot-aim").input_value() == "-22"
    hit("draw")
    assert register.is_visible() and saved() == initial
    fail_next_season_write(page)
    register.tap()
    assert "다시 시도" in register.inner_text() and saved() == initial
    expect(signature_saved=0, season_save_failed=1)
    register.tap()
    expect(signature_saved=1)
    name = "바닷길 드로"
    popup.locator(".shot-name input").fill(name)
    popup.locator(".shot-name button").tap()
    first = saved()
    assert first["signature"]["book"]["draw"]["nickname"] == name
    expect(signature_saved=1)  # Naming the shot is not another registration.
    # The practice day also records the latest time the training log saw.
    day = first["signature"]["savedOn"]
    seen = first["journey"]["training"]["seen"]
    assert (seen + 9 * 3600000) // 86400000 == day
    assert first["journey"] == {"training": {
        "skills": {}, "days": [day], "seen": seen, "first": day, "total": 1,
        "field": {"count": 1, "last": day, "tracks": {"shot": {"count": 1, "last": day}}},
    }}
    assert {k: v for k, v in first.items() if k not in ("signature", "journey")} == initial

    page.reload()
    capture_events(page)
    assert not badge.count() and name in page.locator(".shot-link").inner_text()
    action("signature")
    popup.locator("#shot-notes").tap()
    popup.locator("#shot-retry").tap()
    hit("draw")
    assert not register.is_visible() and saved() == first
    action("close")

    midnight()
    assert badge.is_visible()
    action("signature")
    popup.locator("#shot-bag").tap()
    popup.locator("[data-shape=fade]").tap()
    popup.locator("#shot-ready").tap()
    hit("fade")
    midnight()  # Midnight between the swing and the explicit registration.
    register.tap()
    assert not register.is_visible() and saved() == first
    expect(signature_saved=0)
    hit("fade")
    register.tap()
    assert saved()["signature"]["active"] == "fade"
    assert saved()["journey"]["training"]["field"]["tracks"]["shot"] == {"count": 2, "last": day + 2}
    expect(signature_saved=1)
    popup.locator("[data-shape=draw]").tap()
    popup.locator("#shot-equip").tap()
    assert saved()["signature"]["active"] == "draw"
    action("close")

    # Use the game transitions for the intervening weeks. The week-2 event, the
    # first tournament choices and the season hand-off go through the regular controls.
    def advance_to(phase):
        page.evaluate("""phase => {
            for (let i = 0; state.phase !== phase; i++) {
                if (i >= 60) throw Error('Could not reach ' + phase)
                if (state.phase === 'plan') g.train(state)
                else if (state.phase === 'choice') g.choose(state, 1)
                else if (state.phase === 'round') g.play(state, false, () => 0.5)
                else g.proceed(state)
            }
            refresh()
        }""", phase)

    advance_to("choice")
    popup.locator('[data-do="choice"][data-n="1"]').tap()
    expect(story_decision_applied=1)
    advance_to("round")
    popup.locator('[data-do="shot"][data-n="0"]').tap()
    assert not saved()["signature"]["rounds"]
    # Showing the signature odds and playing another strategy is not a use.
    expect(signature_used=0, story_decision_applied=1)
    popup.locator(".signature-option").tap()
    used = saved()
    history = used["signature"]["rounds"]
    assert len(history) == 1 and history[0]["id"] == "draw"
    assert history[0]["index"] == 1 and history[0]["score"] == used["round"][1]
    expect(signature_used=1)
    page.reload()
    capture_events(page)
    assert saved() == used and not popup.locator(".signature-option").count()
    assert name in popup.locator(".shot-result").inner_text()
    popup.locator('[data-do="shot"][data-n="1"]').tap()
    assert saved()["results"][0]["holes"][1] == history[0]["score"]
    expect(signature_used=0)
    def watch_highlight():
        before = page.evaluate("localStorage.getItem(saveKey)")
        action("highlight")
        popup.locator("#swing-play:enabled").wait_for()
        popup.locator(".moments button").nth(1).tap()
        recorded = history[0]
        assert recorded["player"]["name"] in popup.locator("#title").inner_text()
        assert popup.locator("#swing-stats b").all_inner_texts() == [
            str(recorded["stats"][i]) for i in [0, 1, 3]
        ]
        assert not popup.locator("#swing-compare").count()
        assert popup.locator(".highlight-hole").is_visible()
        frame = popup.locator("#swing").evaluate("c => c.toDataURL()")
        action("skip")
        assert popup.locator('[data-do="highlight"]').is_visible()
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        return frame

    advance_to("plan")
    action("records")
    action("shotBook")
    original = watch_highlight()
    action("close")
    advance_to("end")
    assert watch_highlight() == original
    # Replaying the signature highlight neither uses nor saves it again.
    expect(signature_used=0, signature_saved=0)
    action("restart")
    page.fill("#golfer-name", "새선수")
    page.select_option("#golfer-age", "22")
    action("begin")
    action("reset")
    page.reload()
    assert "signature" not in saved()
    action("records")
    action("album")
    assert name in popup.inner_text()
    assert page.evaluate("graduates[0].signature.rounds") == history
    assert watch_highlight() == original
    assert not errors, errors
    page.close()
    print("PASS signature shots, Korean midnight, tournament use, reload and archive", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        check_signature(chromium)
        chromium.close()
