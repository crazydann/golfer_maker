"""Check the Korean calendar on a mobile browser in a different time zone."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright


def check(browser):
    page = browser.new_page(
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
    page.reload()
    label(home, "1월11일", "월요일")
    assert page.locator(home + " time").get_attribute("datetime") == "2027-01-11"
    page.tap("[data-do=schedule]")
    label(daily, "1월11일", "월요일")
    assert saved() == pending
    assert not errors, errors
    page.close()
    print("PASS 320×620 · Korean midnight, year change, future selection and pending schedule after reload")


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
