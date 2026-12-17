"""Follow the daily invitation through nine Korean dates on a phone."""

from datetime import date, timedelta
from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check(browser, reduced):
    width, height = (320, 620) if reduced else (390, 844)
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, has_touch=True, is_mobile=True,
        timezone_id="America/Los_Angeles", reduced_motion="reduce" if reduced else "no-preference",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.set_default_timeout(15000)
    if reduced:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    page.add_init_script("""
        Date.now = () => Number(sessionStorage.now) || Date.parse('2026-12-30T23:59:30+09:00')
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')") == reduced

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def resume(day):
        page.evaluate("""day => {
            sessionStorage.now = Date.parse(day + "T00:00:00+09:00")
            document.dispatchEvent(new Event('visibilitychange'))
        }""", day.isoformat())

    def tap(selector):
        page.locator(selector).tap()
        assert page.evaluate("""() => {
            const dialog = document.querySelector('dialog[open]')
            return document.documentElement.scrollWidth <= innerWidth &&
                (!dialog || dialog.scrollWidth <= dialog.clientWidth)
        }"""), ("horizontal overflow", selector)

    def marked(selector, active=True):
        button = page.locator(selector)
        button.wait_for()
        assert button.locator("i.bang").count() == int(active), (selector, active)

    def expect(**counts):
        found = event_counts(page)
        for event, count in counts.items():
            assert found[event] == count, (event, count, found)

    home = "#schedule [data-do=invite]"
    tasks = "#today-tasks [data-do=invite]"
    records = "dialog [data-do=invite]"
    close = "dialog .dialog-head [data-do=close]"
    choose = "#invite [data-do=invitePlay]"
    result = "#invite #invite-result"
    marker = 'dialog [data-do=equip][data-n="6"]'
    first = date(2026, 12, 30)

    def play(day, pick):
        before = saved()
        previous = before.get("journey", {}).get("invite", {}).get("holes", [])
        for i in range(2):
            marked(f'{choose}[data-n="{i}"]')
        tap(f'{choose}[data-n="{pick}"]')
        if not reduced:
            page.locator("#swing").wait_for()
            committed = saved()
            tap("dialog [data-do=skip]")
            assert saved() == committed
        page.locator(result).wait_for()
        assert not page.locator(choose + ":visible").count()
        after = saved()
        card = after["journey"]["invite"]
        # The completed hole earns one practice date without spending energy,
        # advancing the schedule or granting a training level.
        training = after["journey"]["training"]
        journey = before.get("journey", {})
        assert after == {**before, "journey": {**journey, "invite": card, "training": training}}
        assert card["holes"][:-1] == ([] if len(previous) == 9 else previous)
        hole = card["holes"][-1]
        assert hole["day"] == (day - date(1970, 1, 1)).days and hole["pick"] == pick, hole
        count = journey.get("training", {}).get("total", 0) + 1
        assert training["total"] == count and not training["skills"]
        assert training["field"] == {
            "count": count, "last": hole["day"], "tracks": {"hole": {"count": count, "last": hole["day"]}},
        }
        assert hole["score"] in (-1, 0, 1) and hole["rival"] in (-1, 0, 1)
        marked(home, False)
        return after

    tap("[data-do=begin]")
    initial = saved()
    marked(home)
    tap(home)
    tap(close)
    assert saved() == initial
    tap("[data-do=todayTasks]")
    marked(tasks)
    tap(tasks)
    first_save = play(first, 1)
    tap(close)
    tap("[data-do=todayTasks]")
    assert not page.locator(tasks).count()
    tap(close)
    page.reload()
    capture_events(page)
    marked(home, False)
    tap("#nav [data-do=records]")
    marked(records, False)
    tap(records)
    page.locator(result).wait_for()
    assert not page.locator(choose + ":visible").count() and saved() == first_save

    if reduced:
        # Midnight arrives while the result is open. The device is still on the 30th.
        tomorrow = first + timedelta(days=1)
        resume(tomorrow)
        assert page.evaluate("new Date(Date.now()).getDate()") == 30
        assert saved() == first_save
        second_save = play(tomorrow, 0)
        tap(close)
        # Skip several days without losing the card or auto-playing any missed holes.
        day = date(2027, 1, 5)
        resume(day)
        assert saved() == second_save
        tap("#schedule [data-do=markers]")
        assert page.locator(marker).is_disabled()
        tap(close)
        tap("#nav [data-do=records]")
        marked(records)
        tap(records)
        for number in range(3, 10):
            if number > 3:
                day += timedelta(days=1)
                resume(day)
            game = play(day, number % 2)
            assert len(game["journey"]["invite"]["holes"]) == number
        assert game["journey"]["invite"]["completed"] == 1
        # Earning the Golden Nine marker does not equip it.
        expect(marker_equipped=0)
        page.reload()
        capture_events(page)
        marked(home, False)
        assert saved() == game
        tap(home)
        page.locator(result).wait_for()
        assert not page.locator(choose + ":visible").count()
        tap(close)
        tap("#schedule [data-do=markers]")
        assert "골든 나인" in page.locator(marker).inner_text()
        tap(marker)
        assert saved()["marker"] == 6
        expect(marker_equipped=1)
        # Selecting the saved marker again changes nothing and is not counted.
        tap("#schedule [data-do=markers]")
        tap(marker)
        assert saved()["marker"] == 6
        expect(marker_equipped=1)
        day += timedelta(days=1)
        resume(day)
        marked(home)
        tap(home)
        next_card = play(day, 0)["journey"]["invite"]
        assert len(next_card["holes"]) == 1 and next_card["completed"] == 1

    assert not errors, errors
    page.close()
    summary = "nine holes, gaps, midnight, marker and next card" if reduced else "swing, skip and reload"
    print(f"PASS {width}×{height} · daily invitation, {summary}")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser, reduced=True)
            check(browser, reduced=False)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
