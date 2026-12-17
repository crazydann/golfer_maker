"""Exercise a mobile week with Playwright and Chromium. Override the server with GOLFER_URL."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check_daily_week(browser):
    page = guest_page(browser, viewport={"width": 390, "height": 844}, has_touch=True)
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    # Control only the browser clock. App reloads have to re-evaluate the saved deadline.
    page.add_init_script("""Date.now = () => Number(sessionStorage.getItem('now')) || Date.UTC(2026,11,14,0,30)""")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    capture_events(page)
    popup = page.locator("dialog#popup")
    prediction = page.locator(".day-prediction:visible").first

    def game():
        return page.evaluate("state")

    def expect(**counts):
        captured = event_counts(page)
        for event, count in counts.items():
            assert captured[event] == count, (event, count, captured)

    def click(action, **fields):
        selector = f'button[data-do="{action}"]'
        selector += "".join(f'[data-{key}="{value}"]' for key, value in fields.items())
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").first.click()
        assert page.evaluate("""() => {
          const dialog = document.querySelector('dialog[open]')
          return document.documentElement.scrollWidth <= innerWidth &&
            (!dialog || dialog.scrollWidth <= dialog.clientWidth)
        }"""), (action, "horizontal overflow")

    step = page.locator('[data-do=step]')

    def set_clock(timestamp):
        page.evaluate("""time => {
          sessionStorage.setItem('now', time)
          document.dispatchEvent(new Event('visibilitychange'))
        }""", timestamp)

    def confirm_next():
        assert step.is_disabled()
        before = game()
        due = before["checkin"]["readyAt"]
        set_clock(due - 1)
        assert step.is_disabled()
        set_clock(due)
        assert step.is_enabled() and before == game()
        click("step")

    click("begin")
    starting = game()
    assert step.is_visible()
    click("schedule")
    before = prediction.inner_text()
    click("lifeSlot", day=0, n=1)
    click("pickLife", n=1, field="video")
    assert not popup.is_visible()
    assert prediction.inner_text() != before
    assert game()["money"] == starting["money"]
    expect(schedule_changed=1)
    click("step")
    breakfast = game()
    assert breakfast["life"]["partial"]["slots"] == ["meal"]
    assert step.is_disabled() and breakfast["money"] == starting["money"]
    assert not page.locator('[data-do="lifeSlot"][data-n="0"]').count()
    page.reload()
    assert step.is_disabled() and game() == breakfast
    click("schedule")
    click("weekTab")
    assert not page.locator('[data-do="train"]').count()
    confirm_next()
    assert game()["life"]["partial"]["slots"] == ["meal", "video"]
    assert game()["money"] == starting["money"] - 60
    page.reload()
    confirm_next()
    click("checkInfo")
    assert "영상 복습" in popup.inner_text()
    click("close")
    monday, = game()["life"]["log"]
    assert monday["slots"][1] == "video"
    assert monday["gains"][0] == 4 and game()["money"] == starting["money"] - 60

    page.reload()
    capture_events(page)
    click("schedule")
    prediction.wait_for()
    assert game()["life"]["log"] == [monday]
    click("growth")
    assert "+4점" in popup.locator(".growth-heading").inner_text()
    click("records")
    popup.locator(".days-log summary").click()
    assert "영상 복습" in popup.locator(".days-log").inner_text()
    click("close")
    click("selectDay", n=0)
    assert not page.locator('[data-do="lifeSlot"][data-day="0"]:visible:enabled').count()
    click("selectDay", n=1)
    click("manageLife")
    click("choosePreset", field="office")
    click("applyPreset", field="office")
    prediction.wait_for()
    assert not popup.is_visible()
    routine = game()["life"]
    assert routine["log"] == [monday]
    assert routine["calendar"][0]["slots"][1] == "video"
    assert all(day["slots"][1] == "work" for day in routine["calendar"][1:5])
    # One growth report and one saved preset, however many days the preset changes.
    expect(growth_reviewed=1, schedule_changed=1)

    click("weekTab")
    # No automatic progress during a long absence and no backlog of free advances.
    pending = game()
    set_clock(pending["checkin"]["readyAt"] + 4 * 86400000)
    page.reload()
    assert game() == pending and step.is_enabled()
    click("step")
    assert step.is_disabled() and len(game()["life"]["log"]) == 1
    click("lesson")
    click("answer", n=0)
    paid = game()
    assert paid["money"] == pending["money"] + paid["lesson"]["prize"]
    assert paid["lesson"]["visits"] == 1 and paid["lesson"]["prize"] in (30, 60)
    page.reload()
    click("lesson")
    assert popup.locator('[data-do=answer]:enabled').count() == 0 and game() == paid
    click("close")
    for _ in range(17):
        confirm_next()
    assert game()["phase"] == "summary"
    days = game()["weeks"][0]["days"]
    assert len(days) == 7 and days[0] == monday
    assert days[5]["slots"][2] == "dinner" and days[6]["sleep"] == 6
    click("proceed")
    page.reload()
    capture_events(page)
    click("schedule")
    prediction.wait_for()
    s = game()
    assert s["week"] == 2 and s["phase"] == "plan"
    assert s["life"]["log"] == [] and s["weeks"][0]["days"] == days
    click("lifeSlot", day=0, n=-1)
    click("sleepHours", n=9)
    click("lifeSlot", day=0, n=2)
    click("moveWorkout", n=0)
    click("lifeSlot", day=0, n=2)
    click("pickLife", n=2, field="dinner")
    click("selectDay", n=1)
    assert "전날 모임" in page.locator(".timeline").inner_text()
    click("selectDay", n=0)
    confirm_next()
    click("weekTab")
    assert page.locator('[data-do=edit][data-n="0"]').is_disabled()
    click("auto", n=1)
    assert game()["plan"][0] == s["plan"][0]
    # Sleep, workout time, dinner and focus are four edits. Confirming a slot is not one.
    expect(schedule_changed=4)
    for _ in range(20):
        confirm_next()
    days = game()["weeks"][1]["days"]
    assert days[0]["sleep"] == 9 and days[0]["slots"][0] == s["plan"][0]
    assert days[1]["sleep"] == 6 and days[6]["slots"][2] == "reserved"
    assert game()["phase"] == "summary"
    click("proceed")
    assert game()["phase"] == "choice"
    assert not errors, errors
    page.close()
    print("PASS 390×844 — 42 confirmations, clock, offline gap, daily challenge, locked history, office preset and event")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        try:
            check_daily_week(chromium)
        except Exception:
            trace = traceback.format_exc().strip().replace("%", "%25").replace("\n", " ").replace("\r", " ")
            print(f"::error file=daily_smoke.py::{trace[-1100:]}", flush=True)
            raise
        finally:
            chromium.close()
