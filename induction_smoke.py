"""Check the optional first-week plan, character defaults and saved coaching note."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check(browser, width, height, large=False):
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, has_touch=True, is_mobile=True,
        reduced_motion="reduce", timezone_id="Asia/Seoul",
    )
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    if large:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    # Closing coaching must not act like a new delivery grant for the creator.
    capture_events(page, consent=False)

    def expect(**counts):
        seen = event_counts(page)
        assert all(seen[name] == n for name, n in counts.items()), (counts, seen)

    def tap(action, choice=None):
        name = f'[data-do="{action}"]' + ('' if choice is None else f'[data-n="{choice}"]')
        page.locator(name + ":visible").tap()
        assert page.evaluate("""() => {
            const d = document.querySelector('dialog[open]')
            return document.documentElement.scrollWidth <= innerWidth && (!d || d.scrollWidth <= d.clientWidth)
        }"""), ("horizontal overflow", width, action)

    page.fill("#golfer-name", "필드초대")
    # A late sign-in must never replace a name already typed in the creator.
    page.evaluate("Induction.prefill('한강주말골퍼')")
    assert page.input_value("#golfer-name") == "필드초대"
    start = page.evaluate("g.create(draft)")
    tap("induction")
    tap("inductionPick", 1)
    tap("inductionBack")
    assert page.locator(".induction-options [aria-pressed=true]").count() == 1
    page.tap(".induction-tools [data-do=close]")
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    # Back and skip add no answer or decision, and the dialog is not another creator view.
    expect(coaching_step_completed=1, coaching_plan_chosen=0, creator_viewed=0)

    if large:
        tap("dreams")
        page.tap('dialog [data-do="pickDream"][data-field="trip"]')
    tap("induction")
    for choice in (3, 1, 4, 2):
        tap("inductionPick", choice)
    assert page.locator(".induction-week > div").count() == 5
    assert page.locator(".induction-week .lead b").all_text_contents() == ["퍼팅", "퍼팅"]
    # The recommendation is only a preview until the player accepts it.
    expect(coaching_step_completed=5, coaching_plan_chosen=0)
    tap("inductionConfirm")
    expect(coaching_step_completed=5, coaching_plan_chosen=1)
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    assert page.evaluate("g.create(draft)") == start
    tap("begin")
    page.reload()
    restored = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert restored == page.evaluate("state")
    assert restored["stats"] == start["stats"] and sum(restored["stats"]) == 175
    assert restored["plan"][:2] == [2, 2]
    assert restored["journey"]["focus"] == ("trip" if large else "return")
    assert restored["journey"]["induction"] == {"goal": 2, "focus": 2, "path": "return", "concern": 4}
    page.tap("#profile [data-do=player]")
    page.tap(".first-week-note summary")
    assert "막홀 파 퍼트" in page.locator(".first-week-note p").inner_text()
    assert not errors, errors
    page.close()
    print(f"PASS {width}×{height} · optional coaching, equal ratings, goal and first-week plan after reload")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser, 390, 844)
            check(browser, 320, 620, True)
        finally:
            browser.close()
