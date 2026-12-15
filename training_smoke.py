"""Exercise timed skill training, claiming and recovery on a small phone."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright


def check(browser):
    page = browser.new_page(
        viewport={"width": 320, "height": 620}, is_mobile=True, has_touch=True,
        timezone_id="America/Los_Angeles", reduced_motion="reduce",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.set_default_timeout(15000)
    page.add_init_script("""
        localStorage.setItem('golfer-maker-large-text', 'on')
        Date.now = () => Number(sessionStorage.now) || Date.parse('2026-12-30T23:40:00+09:00')
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')")

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def training():
        return page.evaluate("Training.read(state, Date.now())")

    def resume(time):
        page.evaluate("""time => {
            sessionStorage.now = Date.parse(time + '+09:00')
            document.dispatchEvent(new Event('visibilitychange'))
        }""", time)

    def fits():
        return page.evaluate("""() => {
            const d = document.querySelector('dialog[open]')
            return document.documentElement.scrollWidth <= innerWidth &&
                (!d || d.scrollWidth <= d.clientWidth)
        }""")

    def tap(selector):
        page.locator(selector).tap()
        assert fits(), ("horizontal overflow", selector)

    def marked(selector, active=True):
        button = page.locator(selector)
        button.wait_for()
        assert button.locator("i.bang").count() == int(active), (selector, active)
        assert (button.get_attribute("aria-describedby") == "task-hint") == active, selector
        if active:
            assert button.is_enabled() and button.locator("i.bang").is_visible(), selector

    home = "#schedule [data-do=training]"
    growth = ".ratings[data-do=growth]"
    detail = "dialog [data-do=training]"
    tasks = "#today-tasks [data-do=training]"
    close = "dialog .dialog-head [data-do=close]"
    pick = "#training [data-do=skillPick]"
    start = "#training [data-do=trainStart]"
    claim = "#training [data-do=trainClaim]"
    back = "dialog .dialog-head [data-do=menuBack]"
    lead = "#schedule .club-main"
    first = "#today-tasks .task-first button"

    def recommendation(action):
        marked(lead)
        assert page.locator(lead).get_attribute("data-do") == action
        marked(first)
        assert page.locator(first).get_attribute("data-do") == action

    # Select a non-default skill so that reverting to the first row would fail.
    index = 2
    select = f'{pick}[data-n="{index}"]'

    def begin(minutes, restore=False):
        marked(start)
        tap(start)
        job = training()["job"]
        assert job["index"] == index and job["restore"] == restore, job
        assert job["end"] - job["start"] == minutes * 60000 and not job["ready"], job
        assert not page.locator(start + ":enabled").count()
        marked(claim, False)
        assert page.locator(claim).is_disabled()
        marked(home, False)
        marked(growth, False)
        return saved()

    def collect(level):
        marked(claim)
        assert not page.locator(start + ":enabled").count()
        tap(claim)
        assert not page.locator(claim + ":enabled").count()
        status = training()
        assert status["job"] is None
        assert [r["active"] for r in status["rows"]] == [0, 0, level, 0, 0], status
        assert status["rows"][index]["level"] == level
        marked(start)
        return saved()

    def rhythm(days):
        text = page.locator("#training .training-rhythm").inner_text()
        assert "최근 7일" in text and f"{days}일" in text, text

    tap("[data-do=begin]")
    initial = saved()
    tap("[data-do=todayTasks]")
    recommendation("near")
    tap(close)
    # Backtracking through two menus restores focus and does not alter the save.
    tap("#nav [data-do=records]")
    assert not page.locator(back).count()
    tap(".record-menu [data-do=growth]")
    tap(detail)
    tap(back)
    assert page.locator(detail).evaluate("b => document.activeElement === b")
    tap(back)
    assert page.locator(".record-menu [data-do=growth]").evaluate("b => document.activeElement === b")
    assert not page.locator(back).count()
    tap(close)
    assert saved() == initial
    marked(home)
    marked(growth)
    tap(growth)
    marked(detail)
    tap(detail)
    assert page.locator(pick).count() == 5
    tap(select)
    assert saved() == initial
    waiting = begin(1)
    due = page.locator("#training .training-time").inner_text()
    assert "오늘 23:41" in due and "한국 시간" in due, due
    tap(back)
    marked(detail, False)
    assert saved() == waiting
    tap(close)
    tap("[data-do=todayTasks]")
    assert not page.locator(tasks).count()
    page.reload()
    marked(home, False)
    tap(home)
    resume("2026-12-30T23:40:59")
    assert page.locator(claim).is_disabled()
    assert saved() == waiting

    # The visible timer must update the open dialog without reopening the app.
    tap("#training summary")
    page.evaluate("sessionStorage.now = Date.now() + 1000")
    page.locator(claim + ":enabled").wait_for()
    assert page.locator("#training details[open]").count() == 1
    tap("#training summary")
    marked(home)
    marked(growth)
    assert saved() == waiting and training()["rows"][index]["level"] == 0
    collect(1)
    earned = page.locator("#training .training-earned").inner_text()
    assert "자세 Lv.1 달성" in earned and "+1%p" in earned, earned
    rhythm(1)
    waiting = begin(15)
    tap(close)
    tap("[data-do=todayTasks]")
    assert not page.locator(tasks).count()
    resume("2026-12-30T23:56:00")
    marked(tasks)
    recommendation("training")
    tap(tasks)
    assert saved() == waiting and training()["rows"][index]["level"] == 1
    learned = collect(2)
    rhythm(1)
    tap(back)
    recommendation("near")
    assert saved() == learned and training()["job"] is None
    tap(close)

    # Seven Korean date changes but less than seven full days have passed.
    resume("2027-01-05T23:59:59")
    assert training()["rows"][index]["active"] == 2
    resume("2027-01-06T00:00:00")
    assert page.evaluate("new Date(Date.now()).getDate()") == 5
    assert saved() == learned
    skill = training()["rows"][index]
    assert (skill["level"], skill["active"], skill["lost"]) == (2, 1, 1), skill
    tap("[data-do=todayTasks]")
    recommendation("training")
    tap(close)
    tap(lead)
    faded = page.locator("#training .training-focus").inner_text()
    assert "실전 Lv.1" in faded and "배운 Lv.2" in faded, faded
    waiting = begin(1, restore=True)
    resume("2027-01-06T00:01:00")
    assert saved() == waiting and training()["rows"][index]["active"] == 1
    restored = collect(2)
    assert "자세 Lv.2 회복" in page.locator("#training .training-earned").inner_text()
    page.reload()
    marked(home)
    assert saved() == restored and training()["rows"][index]["duration"] == 3600000

    # Three different practice dates in the last seven days unlock a faster
    # upgrade. A pending result still needs a tap after being left overnight.
    tap(home)
    tap(select)
    rhythm(1)
    waiting = begin(60)
    resume("2027-01-07T08:00:00")
    assert saved() == waiting
    collect(3)
    rhythm(2)
    begin(240)
    resume("2027-01-08T08:00:00")
    collect(4)
    rhythm(3)
    begin(432)  # 8 hours less 10%
    tap(close)
    resume("2027-01-09T08:00:00")
    tap("#schedule [data-do=near]")
    tap("#near-hit")
    page.locator(".near-result").wait_for()
    tap(close)
    tap(home)
    rhythm(4)
    tap(close)
    resume("2027-01-10T08:00:00")
    tap("#nav [data-do=putt]")
    tap("#putt-hit")
    page.locator("#putt-result:not([hidden])").wait_for()
    tap(close)
    tap(home)
    rhythm(5)
    assert "20%" in page.locator(".training-rhythm").inner_text()
    assert training()["job"]["ready"] and training()["rows"][index]["level"] == 4
    tap(claim)
    assert training()["rows"][index]["level"] == 5
    assert not page.locator(start).count()
    another = "#training [data-do=trainNext][data-task=trainStart]"
    marked(another)
    tap(another)
    marked(start)
    assert page.locator(start).get_attribute("data-n") != str(index)
    assert training()["job"] is None
    tap(close)
    tap("#schedule [data-do=invite]")
    assert "버디 +7%p" in page.locator("#invite .odds-effect summary").inner_text()
    tap("#invite .odds-effect summary")
    benefit = page.locator("#invite .odds-effect").inner_text()
    assert "자세 Lv.5" in benefit and "+2%p" in benefit, benefit
    assert not errors, errors
    page.close()
    print("PASS 320×620 · skill timers, red dots, manual claims, reload and recovery")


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
