"""Verify manual portrait choice across age changes, saves and seasons."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check(browser):
    page = guest_page(
        browser,
        viewport={"width": 320, "height": 620}, is_mobile=True, has_touch=True,
        reduced_motion="reduce",
    )
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')")

    def portrait(selector, look, variant):
        url = page.locator(selector).evaluate("async img => {await img.decode(); return img.src}")
        assert url.endswith(f"/players/{look}-{variant}.webp"), url
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), selector

    def saved():
        player = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game.player")
        assert player == page.evaluate("state.player")
        portrait(".club-home .player", 1, 2)
        return player

    def expect(**counts):
        seen = event_counts(page)
        assert all(seen[name] == n for name, n in counts.items()), (counts, seen)

    slider = page.locator("#golfer-look")
    age = page.locator("#golfer-age")
    ratings = page.locator("#ratings b")
    assert slider.evaluate("el => [el.type, el.min, el.max]") == ["range", "0", "3"]
    assert slider.input_value() == "2"
    portrait("#athlete", 2, 4)
    buttons = page.locator(".look-scale button")
    if browser.browser_type.name == "chromium":
        # Drag the real thumb from 45 to 65 using a finger, without scrolling away.
        track = slider.bounding_box()
        x = [buttons.nth(i).evaluate("b => b.getBoundingClientRect().x + b.offsetWidth / 2")
             for i in (2, 3)]
        session = page.context.new_cdp_session(page)
        for event, pos in [("touchStart", x[0]), ("touchMove", x[1]), ("touchEnd", None)]:
            session.send("Input.dispatchTouchEvent", {
                "type": event,
                "touchPoints": [] if pos is None else [{"x": pos, "y": track["y"] + track["height"] / 2}],
            })
        session.detach()
        assert slider.input_value() == "3" and page.evaluate("scrollY") == 0
        portrait("#athlete", 3, 4)
    buttons.nth(0).tap()
    portrait("#athlete", 0, 4)
    page.tap("[data-do=roll]")
    assert slider.input_value() == "0"
    portrait("#athlete", 0, page.evaluate("draft.body + (draft.gender === 'male' ? 3 : 0)"))
    page.reload()
    initial = ratings.all_text_contents()
    for look in (1, 0, 1, 2, 3):
        slider.press("ArrowLeft" if look < int(slider.input_value()) else "ArrowRight")
        assert slider.input_value() == str(look) and age.input_value() == "45"
        portrait("#athlete", look, 4)
        assert buttons.nth(look).get_attribute("aria-pressed") == "true"
        assert ratings.all_text_contents() == initial
    buttons.nth(1).tap()
    for years in ("80", "18", "54"):
        age.select_option(years)
        assert slider.input_value() == "1"
        portrait("#athlete", 1, 4)
        if years == "18":
            assert ratings.all_text_contents() != initial

    page.tap('[data-field=gender][data-n="0"]')
    portrait("#athlete", 1, 1)
    page.tap("details.customize > summary")
    page.tap('[data-field=body][data-n="2"]')
    portrait("#athlete", 1, 2)
    portrait("#draft-portrait", 1, 2)
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    card = page.locator(".draft-preview").bounding_box()
    assert card and 0 <= card["y"] < 90, card
    assert slider.input_value() == "1" and age.input_value() == "54"
    page.tap("[data-do=begin]")
    player = saved()
    assert player["look"] == 1 and player["age"] == 54
    page.reload()
    assert saved() == player

    # Skip to the season hand-off and cross the former 55-year portrait boundary.
    page.evaluate("""() => {
        for (let i = 0; state.phase !== 'end'; i++) {
            if (i >= 60) throw Error('Season did not finish')
            if (state.phase === 'plan') g.train(state)
            else if (state.phase === 'choice') g.choose(state, 1)
            else if (state.phase === 'round') g.play(state, false, () => 0.5)
            else g.proceed(state)
        }
        refresh()
    }""")
    end_of_season = page.evaluate("JSON.parse(localStorage.getItem(saveKey))")
    # A new golfer starts from the default look. Cancelling keeps the finished season.
    capture_events(page)
    page.tap("dialog [data-do=restart]")
    portrait("#athlete", 2, 4)
    buttons.nth(0).tap()
    portrait("#athlete", 0, 4)
    expect(creator_viewed=1, golfer_creation_cancelled=0)
    page.tap("[data-do=abandon]")
    expect(creator_viewed=1, golfer_creation_cancelled=1)
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey))") == end_of_season
    page.tap("[data-do=yearOffer]")
    assert page.locator("#year-look").count() == 0
    portrait("dialog .bio img", 1, 2)
    page.tap("[data-do=newYear]")
    page.reload()
    assert saved() == {**player, "age": 55}
    assert page.evaluate("graduates[0].player") == player
    # An older season without a portrait choice can opt in at the hand-off.
    del end_of_season["game"]["player"]["look"]
    page.evaluate("s => localStorage.setItem(saveKey, JSON.stringify(s))", end_of_season)
    page.reload()
    page.tap("[data-do=yearOffer]")
    assert page.input_value("#year-look") == "2"
    portrait("dialog .bio img", 2, 2)
    buttons.nth(0).tap()
    portrait("dialog .bio img", 0, 2)
    page.tap("[data-do=newYear]")
    page.reload()
    portrait(".club-home .player", 0, 2)
    assert page.evaluate("state.player") == {**player, "age": 55, "look": 0}
    assert page.evaluate("graduates[0].player") == end_of_season["game"]["player"]
    assert not errors, errors
    page.close()
    print("PASS 320×620 · four portraits, age independence, traits, reload and next season")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
