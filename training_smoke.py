"""Exercise timed skill training, claiming and recovery on a small phone."""

from importlib import import_module
from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, fail_next_season_write, guest_page


def check_training_guide(browser):
    # The member, pending SDK and HTTP receiver stay entirely inside this fixture.
    capture = import_module("product-standards.capture")
    receiver = capture.Receiver()
    context = browser.new_context(service_workers="block", viewport={"width": 320, "height": 620},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.set_default_timeout(10000)
    page.add_init_script("""
        window.now = Date.parse('2026-12-15T11:00:00+09:00')
        Date.now = () => window.now
        window.ProductReplay = {start:async()=>false, stop(){}}
        window.guides = {ready:true, events:[]}
        window.ProductEngagement = {start(options) {
            guides.wake = options.onReady
            return {get ready(){return guides.ready}, visible(){}, forward(e){guides.events.push(e)}}
        }}
    """)
    page.goto(capture.ORIGIN + capture.SCOPE)
    page.evaluate("""uid => {
        window.__member = uid
        localStorage.setItem('gm-session', uid)
        __client.activate()
    }""", capture.MEMBER)
    capture.ConsentForm(page).save()
    page.tap("[data-do=begin]")
    page.wait_for_function("() => typeof guides.wake === 'function'")
    trigger = "pilot_training_home_viewed"
    assert not page.evaluate("name => usage.record(name)", trigger)
    page.evaluate("""() => {
        actions.training()
        for (let i = 0; i < 5; i++) actions.trainStart(i, Training.day(now))
    }""")

    def collect(index):
        page.evaluate("i => actions.training(i)", index)
        page.tap("#training [data-do=trainClaim]:enabled")
        page.locator("#training .training-earned").wait_for()

    def close():
        page.tap("#popup [data-do=close]")
        page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")

    # Five simultaneous skills must not collapse into one attempt.
    capture.until(page, lambda: len(receiver.properties("training_started")) == 5,
                  "Missing parallel starts")
    attempts = {p["training_id"] for p in receiver.properties("training_started")}
    assert len(attempts) == 5
    # Let the asynchronous records leave this authenticated session before
    # advancing the fixture clock by the full member verification lifetime.
    page.evaluate("window.now += 60000; actions.skillPick(0)")

    # Neither a new session nor another dialog can inherit a prior result.
    collect(0)
    page.evaluate("usage.reset(); usage.activate()")
    close()
    collect(1)
    page.evaluate("actions.trainStyles()")
    close()
    assert not receiver.properties(trigger)

    # Two parallel claims, one return. An unready SDK must not count the view.
    page.evaluate("guides.ready = false")
    collect(2)
    collect(3)
    close()
    assert not receiver.properties(trigger)
    page.evaluate("guides.ready = true; guides.wake()")
    capture.until(page, lambda: receiver.properties(trigger), "No eligible training return")
    collect(4)
    close()
    page.evaluate("guides.wake()")
    assert len(receiver.properties(trigger)) == 1
    assert page.evaluate("name => guides.events.filter(e => e.event_type === name)", trigger) == [
        {"event_type": trigger, "event_properties": {
            "service": "golfer-maker", "schema_version": 1, "display_mode": "browser"
        }}]
    assert not receiver.errors, receiver.errors
    context.close()
    print("PASS training guide · current member, same home, delayed SDK, session change and parallel claims")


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
        if action == "training" and training()["readyCount"]:
            assert "성장 보상 받기" in page.locator(lead).inner_text()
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
    # Attempting the same active training twice must play just one start cue.
    page.evaluate("""() => {
        window.trainingCues = []
        const cue = CourseAudio.cue
        CourseAudio.cue = name => { trainingCues.push(name); return cue(name) }
    }""")
    fail_next_season_write(page)
    tap(start)
    assert saved() == initial and "다시 시도" in page.inner_text(start)
    expect(training_started=0, season_save_failed=1)
    waiting = begin(1)
    due = page.locator("#training .training-time").inner_text()
    assert "오늘 23:41" in due and "한국 시간" in due, due
    page.evaluate("i => actions.trainStart(i, Training.day(Date.now()))", index)
    assert page.evaluate("trainingCues") == ["start"]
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
    fail_next_season_write(page)
    tap(claim)
    assert saved() == waiting and "다시 시도" in page.inner_text(claim)
    expect(training_claimed=0, skill_level_changed=0, season_save_failed=1)
    collect(1)
    expect(training_claimed=1, skill_level_changed=1)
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
    page.wait_for_function("() => signals.some(([name]) => name === 'form_recovery_offered')")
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
    # Both kinds of practice unlocked styles. Choosing one clears only its
    # own opportunity and gives the two focus skills an extra 10% off.
    styles = "#training [data-do=trainStyles]"
    pin = '#play-styles [data-do=trainStylePick][data-n="0"]'
    marked(select)
    marked(styles)
    assert "Lv.6 승급 준비 완료" in page.locator(".training-goal").inner_text()
    tap(styles)
    marked(pin)
    tap(back)
    marked(styles)
    assert not training()["style"]
    tap(styles)
    tap(pin)
    marked(styles, False)
    marked(start)
    assert page.locator(start).get_attribute("data-n") == str(index)
    assert training()["style"]["name"] == "핀 공략"
    tap(styles)
    assert not page.locator("#play-styles [data-do=trainStylePick]").count()
    tap(back)
    begin(378)  # Lv.6 at 9 hours less 20% consistency and 10% style discount.
    tap(close)
    tap("#schedule [data-do=invite]")
    assert "버디 +8%p" in page.locator("#invite .odds-effect summary").inner_text()
    tap("#invite .odds-effect summary")
    benefit = page.locator("#invite .odds-effect").inner_text()
    assert "자세 Lv.5" in benefit and "+2%p" in benefit and "핀 공략 1단계" in benefit, benefit
    tap(close)

    # All remaining skills can run alongside the long session.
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
    tap(select)
    resume("2027-01-10T14:17:59")
    marked(claim, False)
    resume("2027-01-10T14:18:00")
    marked(claim)
    tap(claim)
    assert training()["rows"][index]["level"] == 6
    assert training()["readyCount"] == 3
    assert saved()["journey"]["training"]["style"]["index"] == 0
    tap(close)

    # A returning player with the final promotion due at midnight. Skill
    # tabs and home should light up only when the final date arrives.
    page.evaluate("""() => {
        const d = Training.day(Date.now()), log = state.journey.training
        log.first = d - 363
        log.total = 200
        log.field.count = 64
        log.field.tracks.near.count = 64
        log.jobs = []
        for (let i = 0; i < 5; i++) log.skills[i] = {level: i === 2 ? 49 : 50, day: d}
        save()
        render()
    }""")
    page.reload()
    marked(home, False)
    tap(home)
    marked(select, False)
    assert "364/365일" in page.locator(".training-goal").inner_text()
    assert not page.locator(start).count()
    tap("#training summary")
    assert "Lv.50" in page.locator(".training-road").inner_text()
    tap("#training summary")
    resume("2027-01-11T00:00:00")
    marked(home)
    marked(select)
    marked(start)
    tap(start)
    end = training()["rows"][index]["job"]["end"]
    page.evaluate("time => sessionStorage.now = time", end)
    page.reload()
    tap(home)
    marked(claim)
    tap(claim)
    assert "자세 Lv.50 달성" in page.locator(".training-earned").inner_text()
    assert "전 종목 최고 레벨" in page.locator(home).inner_text()
    marked(home, False)
    assert saved()["journey"]["training"]["skills"]["2"]["level"] == 50
    assert not errors, errors
    page.close()
    print("PASS 320×620 · parallel training, style selection, Lv.50, red dots, persistence and recovery")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
            check_training_guide(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
