"""Exercise timed skill training, claiming and recovery on a small phone."""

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
    capture_events(page)

    def expect(**counts):
        captured = event_counts(page)
        for event, count in counts.items():
            assert captured[event] == count, (event, count, captured)

    def settle():
        # Give intersection observers two frames to report what is in view.
        page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")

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
        job = training()["rows"][index]["job"]
        assert job["index"] == index and job["restore"] == restore, job
        assert job["end"] - job["start"] == minutes * 60000 and not job["ready"], job
        assert not page.locator(start + ":enabled").count()
        marked(claim, False)
        assert page.locator(claim).is_disabled()
        marked(home)
        marked(growth)
        marked(select, False)
        assert page.locator(pick + " i.bang").count() == 4
        return saved()

    def collect(level):
        marked(claim)
        assert not page.locator(start + ":enabled").count()
        tap(claim)
        assert not page.locator(claim + ":enabled").count()
        status = training()
        assert not status["jobs"]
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
    # Going back shows the growth report again, which is another review.
    expect(growth_reviewed=2)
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
    marked(detail)
    assert saved() == waiting
    tap(close)
    tap("[data-do=todayTasks]")
    marked(tasks)
    assert "시작 가능 4" in page.locator(tasks).inner_text()
    page.reload()
    capture_events(page)
    marked(home)
    tap(home)
    marked(start)
    assert page.locator(start).get_attribute("data-n") != str(index)
    tap(select)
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
    marked(tasks)
    resume("2026-12-30T23:56:00")
    marked(tasks)
    recommendation("training")
    tap(tasks)
    assert saved() == waiting and training()["rows"][index]["level"] == 1
    learned = collect(2)
    rhythm(1)
    tap(back)
    recommendation("near")
    assert saved() == learned and not training()["jobs"]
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
    # The review offer counts once it is half visible, not again after reopening.
    page.locator(start).scroll_into_view_if_needed()
    page.wait_for_function("signals.some(([name]) => name === 'form_recovery_offered')")
    tap(close)
    tap(lead)
    page.locator(start).scroll_into_view_if_needed()
    settle()
    expect(form_recovery_offered=1)
    waiting = begin(1, restore=True)
    resume("2027-01-06T00:01:00")
    assert saved() == waiting and training()["rows"][index]["active"] == 1
    restored = collect(2)
    assert "자세 Lv.2 회복" in page.locator("#training .training-earned").inner_text()
    # Restored form is not another permanent level. Only the two earlier claims were.
    expect(form_restored=1, skill_level_changed=2)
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
    assert training()["rows"][index]["job"]["ready"] and training()["rows"][index]["level"] == 4
    tap(claim)
    assert training()["rows"][index]["level"] == 5
    assert not page.locator(start).count()
    marked(select, False)
    another = "#training [data-do=trainNext][data-task=skillPick]"
    marked(another)
    tap(another)
    marked(start)
    assert page.locator(start).get_attribute("data-n") != str(index)
    assert not training()["jobs"]
    tap(close)
    tap("#schedule [data-do=invite]")
    assert "버디 +7%p" in page.locator("#invite .odds-effect summary").inner_text()
    tap("#invite .odds-effect summary")
    benefit = page.locator("#invite .odds-effect").inner_text()
    assert "자세 Lv.5" in benefit and "+2%p" in benefit, benefit
    tap(close)

    # All remaining skills can run side by side. A fifth skill at its
    # maximum should not keep the training dot on by itself.
    def skill(n):
        return f'{pick}[data-n="{n}"]'

    tap(home)
    for offset, n in enumerate([0, 1, 3, 4]):
        resume(f"2027-01-10T08:00:0{offset}")
        marked(skill(n))
        tap(skill(n))
        marked(start)
        assert page.locator(start).get_attribute("data-n") == str(n)
        tap(start)
        marked(skill(n), False)
        marked(claim, False)
        assert page.locator(claim).get_attribute("data-n") == str(n)
        assert page.locator(pick + " i.bang").count() == 3 - offset
        marked(home, offset < 3)
        marked(growth, offset < 3)
    timers = saved()
    tap(close)
    tap("[data-do=todayTasks]")
    assert not page.locator(tasks).count()
    marked("#today-tasks [data-do=lesson]")
    page.reload()
    assert saved() == timers
    marked(home, False)
    tap(home)
    tap(skill(4))
    resume("2027-01-10T08:01:00")
    marked(home)
    marked(skill(0))
    marked(skill(1), False)
    marked(claim, False)  # Still viewing the later timer.
    page.evaluate("sessionStorage.now = Date.now() + 1000")
    page.locator(skill(1) + " i.bang").wait_for()
    marked(skill(0))
    marked(skill(3), False)
    marked(claim, False)
    assert training()["readyCount"] == 2 and saved() == timers
    tap(close)
    tap("[data-do=todayTasks]")
    recommendation("training")
    assert "2종목" in page.locator(tasks).inner_text()
    resume("2027-01-10T08:01:02")
    assert "3종목" in page.locator(tasks).inner_text()
    tap(tasks)
    tap(skill(1))
    marked(claim)
    tap(claim)
    marked(start)
    marked(skill(0))
    marked(skill(3))
    marked(skill(4), False)
    assert training()["readyCount"] == 2 and training()["startCount"] == 1
    assert [r["level"] for r in training()["rows"]] == [0, 1, 5, 0, 0]
    assert not errors, errors
    page.close()
    print("PASS 320×620 · parallel skill timers, independent red dots, manual claims, reload and recovery")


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
