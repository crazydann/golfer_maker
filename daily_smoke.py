"""Exercise a mobile week with Playwright and Chromium. Override the server with GOLFER_URL."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright


def check_daily_week(browser):
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    popup = page.locator("dialog#popup")
    prediction = page.locator(".day-prediction:visible").first

    def game():
        return page.evaluate("state")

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

    click("begin")
    starting = game()
    before = prediction.inner_text()
    click("lifeSlot", day=0, n=1)
    click("pickLife", n=1, field="video")
    assert not popup.is_visible()
    assert prediction.inner_text() != before
    assert game()["money"] == starting["money"]
    click("step")
    assert "영상 복습" in popup.inner_text()
    click("close")
    monday, = game()["life"]["log"]
    assert monday["slots"][1] == "video"
    assert monday["gains"][0] == 4 and game()["money"] == starting["money"] - 60

    page.reload()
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

    click("weekTab")
    click("train")
    assert game()["phase"] == "summary"
    days = game()["weeks"][0]["days"]
    assert len(days) == 7 and days[0] == monday
    assert days[5]["slots"][2] == "dinner" and days[6]["sleep"] == 6
    click("proceed")
    page.reload()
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
    for day in range(7):
        click("step")
        if day < 6:
            click("close")
    days = game()["weeks"][1]["days"]
    assert days[0]["sleep"] == 9 and days[0]["slots"][0] == s["plan"][0]
    assert days[1]["sleep"] == 6 and days[6]["slots"][2] == "reserved"
    assert game()["phase"] == "summary"
    click("proceed")
    assert game()["phase"] == "choice"
    assert not errors, errors
    page.close()
    print("PASS 390×844 — daily video, reload, locked history, office preset and next week")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        try:
            check_daily_week(chromium)
        finally:
            chromium.close()
