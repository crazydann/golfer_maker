"""Save and replay a personal pick on a small phone. Set GOLFER_URL for Pages."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check_favorites(browser):
    page = guest_page(
        browser,
        viewport={"width": 320, "height": 620}, has_touch=True, reduced_motion="reduce"
    )
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("""
        localStorage.setItem('golfer-maker-large-text', 'on')
        Date.now = () => Date.UTC(2026, 11, 14, 0)
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    capture_events(page)
    popup = page.locator("dialog#popup")

    def expect(**counts):
        seen = event_counts(page)
        for name, count in counts.items():
            assert seen[name] == count, (name, count, seen)

    def tap(selector):
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").tap()
        assert page.evaluate("""document.documentElement.scrollWidth <= innerWidth &&
            (!popup.open || popup.scrollWidth <= popup.clientWidth)"""), selector

    def action(name):
        tap(f'[data-do="{name}"]')

    def picks():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game["journey"].get("favorites", [])

    def aim(position):
        popup.locator("#near-aim").fill(str(position))
        tap("#near-hit")
        assert popup.locator(".shot-keep").is_visible()

    def keep():
        action("toggleFavorite")
        assert popup.locator(".shot-keep").get_attribute("aria-pressed") == "true"

    # An ordinary miss can be kept, undone and recognized on a second attempt.
    action("begin")
    action("near")
    aim(0)
    keep()
    expect(favorite_changed=1)
    first = picks()[0]
    assert first["near"]["error"] < -3
    action("toggleFavorite")
    assert not picks()
    keep()
    action("near")
    aim(0)
    assert popup.locator(".shot-keep").get_attribute("aria-pressed") == "true"
    expect(favorite_changed=3)
    tap('.near-end [data-do="close"]')

    # Team shots share the same album. A full album leaves the shot in view.
    tap(".story-pin")
    tap('[data-do="pickDream"][data-field="team"]')
    action("storyPlay")
    for position in (1000, 770, 280, 70):
        action("tripShot")
        aim(position)
        keep()
    full = picks()
    assert len(full) == 5 and full[0]["near"]["partner"] == 5
    expect(favorite_changed=7, focus_selected=1, journey_completed=4)
    action("tripShot")
    aim(10)
    action("toggleFavorite")
    assert picks() == full
    tap('[data-do="editFavorite"][data-n="0"]')
    tap('.shot-confirm [data-field="cancel"]')
    assert picks() == full
    expect(favorite_changed=7, journey_completed=5)
    tap('[data-do="editFavorite"][data-n="0"]')
    tap('.shot-confirm [data-field="remove"]')
    assert picks() == full[1:]
    keep()
    saved = picks()
    assert saved[1:] == full[1:] and saved[-1] == first
    expect(favorite_changed=9)

    # Replaying from the record room restores the expanded album without a write.
    page.reload()
    capture_events(page)
    assert picks() == saved
    action("records")
    tap(".shot-album summary")
    before = page.evaluate("localStorage.getItem(saveKey)")
    tap('[data-do="replayFavorite"][data-n="4"]')
    popup.locator("#swing-play:enabled").wait_for()
    assert "간직한 샷" in popup.locator("h2").inner_text()
    popup.locator("#swing-time").fill("1.36")
    action("skip")
    assert popup.locator(".shot-album").evaluate("el => el.open")
    assert page.evaluate("localStorage.getItem(saveKey)") == before
    expect(favorite_changed=0)
    assert not errors, errors
    page.close()
    print("PASS personal picks, capacity, undo, reload and replay at 320×620 with large text")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        check_favorites(chromium)
        chromium.close()
