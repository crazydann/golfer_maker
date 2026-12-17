"""Check the Korean calendar on a mobile browser in a different time zone."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check(browser):
    page = guest_page(
        browser,
        viewport={"width": 320, "height": 620}, is_mobile=True, has_touch=True,
        timezone_id="America/Los_Angeles", reduced_motion="reduce",
    )
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("""
        localStorage.setItem('golfer-maker-large-text', 'on')
        Date.now = () => Number(sessionStorage.now) || Date.parse('2026-12-30T23:59:00+09:00')
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')")
    capture_events(page)

    def resume(kst):
        page.evaluate("""time => {
            sessionStorage.now = Date.parse(time + ':00+09:00')
            document.dispatchEvent(new Event('visibilitychange'))
        }""", kst)

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def label(selector, date, weekday=""):
        text = page.locator(selector + ":visible").inner_text()
        compact = "".join(text.split())
        assert date in compact and weekday in compact, (selector, text, date, weekday)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), selector

    home = "#profile .identity > span"
    daily = "#schedule > .routine-scene h2"
    today = ".day-strip [aria-current=date]"
    weekly = "#schedule .date"

    page.tap("[data-do=begin]")
    initial = saved()
    label(home, "12월30일", "수요일")
    resume("2026-12-31T00:00")
    assert page.evaluate("new Date(Date.now()).getDate()") == 30
    label(home, "12월31일", "목요일")

    # A change in Seoul's course light must preserve the selected action and save.
    lead = page.locator(".club-main").element_handle()
    for time, light in (("04:59", "dusk"), ("05:00", "dawn"), ("10:00", "day"), ("16:00", "dusk")):
        resume("2026-12-31T" + time)
        assert page.locator(".club-home").get_attribute("data-light") == light
        assert lead.evaluate("button => button.isConnected") and saved() == initial

    resume("2026-12-31T23:59")
    page.tap("[data-do=schedule]")
    label(daily, "12월31일", "목요일")
    label(today, "목31")
    page.tap('.day-strip [data-do=selectDay][data-n="1"]')
    label(daily, "1월1일", "금요일")
    label(today, "목31")
    page.tap(today)
    # Resume while each tab remains open. The date outside the check-in
    # panel must update too, even when the next action was already available.
    resume("2027-01-01T00:00")
    label(daily, "1월1일", "금요일")
    label(today, "금1")
    page.tap("[data-do=weekTab]")
    label(weekly, "1월1일")
    label(".cards .day:first-child b", "금1")
    resume("2027-01-02T09:00")
    label(weekly, "1월2일")
    label(".cards .day:first-child b", "토2")
    assert saved() == initial

    page.tap("[data-do=step]")
    pending = saved()
    assert pending["checkin"] and page.locator("[data-do=step]").is_disabled()
    resume("2027-01-11T09:00")
    label(weekly, "1월11일")
    assert page.locator("[data-do=step]").is_enabled() and saved() == pending
    # The check-in completes a slot. New dates and tabs only redraw the plan, never edit it.
    counts = event_counts(page)
    assert (counts["schedule_slot_completed"], counts["schedule_changed"]) == (1, 0), counts
    page.reload()
    label(home, "1월11일", "월요일")
    assert page.locator(home + " time").get_attribute("datetime") == "2027-01-11"
    page.tap("[data-do=schedule]")
    label(daily, "1월11일", "월요일")
    assert saved() == pending

    # Confirm a delayed evening at 1 AM. Both the record and the next
    # editable morning belong to the 12th, even after closing the app.
    page.tap("[data-do=step]")
    resume("2027-01-12T01:00")
    page.tap("[data-do=step]")
    assert page.locator("[data-do=step]").is_disabled()
    page.reload()
    page.tap("[data-do=schedule]")
    first = '.day-strip [data-n="0"]'
    second = '.day-strip [data-n="1"]'

    def visit_both(editable):
        assert page.locator(today).count() == 1
        assert page.locator(today).get_attribute("data-n") == "1"
        assert page.locator(second).get_attribute("aria-pressed") == "true"
        before = saved()
        for n, item in enumerate([first, second]):
            name = page.locator(item).get_attribute("aria-label")
            assert "1월 12일" in name and f"{n + 1}일차" in name, name
            page.tap(item)
            assert page.locator(item).get_attribute("aria-pressed") == "true"
            label(daily, "1월12일", "화요일")
            label("#schedule > .routine-scene > div > span", f"{n + 1}일차")
            assert bool(page.locator(".timeline [data-do=lifeSlot]").count()) == (n == 1 and editable)
        assert saved() == before

    visit_both(True)
    for hour in ("06", "12", "18"):
        resume(f"2027-01-12T{hour}:00")
        page.tap("[data-do=step]")
    visit_both(False)
    page.tap("#nav [data-do=records]")
    page.tap("dialog .days-log summary")
    entries = page.locator("dialog .days-log > div > b").all_inner_texts()
    assert len(entries) == 2
    for n, entry in enumerate(entries):
        assert "1월 12일" in entry and f"{n + 1}일차" in entry, entry
    page.reload()
    page.tap("[data-do=schedule]")
    visit_both(False)
    resume("2027-01-13T00:00")
    assert page.locator(today).get_attribute("data-n") == "2"
    label(daily, "1월13일", "수요일")
    assert not errors, errors
    page.close()
    print("PASS 320×620 · Korean midnight, year change, catch-up dates, records and reload")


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
