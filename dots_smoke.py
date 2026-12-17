"""Trace the red dots from the navigation bar to each available action."""

from os import getenv
from shutil import which
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


def check(browser):
    page = guest_page(
        browser,
        viewport={"width": 320, "height": 620}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", timezone_id="America/Los_Angeles",
    )
    errors = []
    page.set_default_timeout(15000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("""
        localStorage.setItem('golfer-maker-large-text', 'on')
        Date.now = () => Number(sessionStorage.now) || Date.parse('2026-12-15T09:30+09:00')
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')")
    capture_events(page)

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def resume(kst):
        page.evaluate("""time => {
            sessionStorage.now = Date.parse(time + '+09:00')
            document.dispatchEvent(new Event('visibilitychange'))
        }""", kst)

    def tap(selector):
        page.locator(selector).tap()
        assert page.evaluate("""() => {
            const d = document.querySelector('dialog[open]')
            return document.documentElement.scrollWidth <= innerWidth &&
                (!d || d.scrollWidth <= d.clientWidth)
        }"""), ("horizontal overflow", selector)

    def dot(selector, active=True, count=1):
        buttons = page.locator(selector + ":visible")
        buttons.first.wait_for()
        assert buttons.count() == count, (selector, buttons.count())
        if active:
            page.locator(selector + ":enabled:visible").first.wait_for()
        for button in buttons.all():
            marks = button.locator("i.bang")
            assert marks.count() == int(active), (selector, active, marks.count())
            assert (button.get_attribute("aria-describedby") == "task-hint") == active, selector
            if active:
                assert button.is_enabled() and marks.is_visible(), selector
                assert marks.evaluate("""mark => {
                    const css = getComputedStyle(mark)
                    const [r, g, b] = css.backgroundColor.match(/[0-9.]+/g).map(Number)
                    const {width, height} = mark.getBoundingClientRect()
                    return r > 180 && r > g + 60 && r > b + 60 &&
                        width >= 6 && width <= 10 && Math.abs(width - height) < 0.1 &&
                        parseFloat(css.borderRadius) >= width / 2 && !mark.textContent.trim()
                }"""), ("expected a small round red dot", selector)

    # Each tap on a dotted button reports one selection, including the field buttons
    # whose own click handler clears the dot before the click reaches the document.
    def follow(selector):
        dot(selector)
        selected = event_counts(page)["opportunity_selected"]
        tap(selector)
        assert event_counts(page)["opportunity_selected"] == selected + 1, selector

    def routes(scope, *names):
        return [f"#{scope} [data-do={name}]" for name in names]

    home, schedule, putt, records = routes("nav", "home", "schedule", "putt", "records")
    step, near, lesson, signature = routes("schedule", "step", "near", "lesson", "signature")
    daily, weekly, practice, markers = routes("schedule", "dayTab", "weekTab", "practice", "markers")
    close = "dialog .dialog-head [data-do=close]"
    tasks = "[data-do=todayTasks]"

    def pending(*names):
        follow(tasks)
        rows = page.locator("#today-tasks [data-do]").evaluate_all(
            "buttons => buttons.map(button => button.dataset.do)"
        )
        assert sorted(rows) == sorted(names), rows
        for route in routes("today-tasks", *names):
            dot(route)

    def check_dock():
        # A fixed overlay could appear aligned while covering the final controls.
        # Only the content area may scroll, even with a shorter browser viewport.
        page.wait_for_function("""() => {
            const content = document.getElementById('game-scroll')
            const menu = document.getElementById('nav')
            const bar = menu.getBoundingClientRect()
            return Math.abs(bar.bottom - innerHeight) <= 1 &&
                Math.abs(content.getBoundingClientRect().bottom - bar.top) <= 1 &&
                scrollY === 0 && document.documentElement.scrollHeight <= innerHeight + 1 &&
                Array.from(menu.children).every(button => {
                    const r = button.getBoundingClientRect()
                    return button.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2))
                })
        }""")

    tap("[data-do=begin]")
    for route in (home, schedule, step, near, lesson, signature, putt, records, markers):
        dot(route)
    dot("#nav [data-do=shop]", False)
    initial = saved()
    check_dock()
    assert not page.locator("#install").is_visible()
    tap("#tools [data-do=settings]")
    assert page.locator("dialog [data-do=install]").is_visible()
    tap(close)
    # Buttons without a dot are not selections, even beside dotted ones.
    assert not event_counts(page)["opportunity_selected"]
    content = page.locator("#game-scroll")
    for target in (180, 10000):
        content.evaluate("(el, target) => el.scrollTop = target", target)
        assert content.evaluate("el => el.scrollTop > 0")
        check_dock()
    assert page.evaluate("""() => document.getElementById('speech').getBoundingClientRect().bottom
        <= document.getElementById('nav').getBoundingClientRect().top + 1""")
    page.set_viewport_size({"width": 320, "height": 560})
    check_dock()
    tap(records)
    tap(close)
    check_dock()
    tap(schedule)
    assert content.evaluate("el => el.scrollTop === 0")
    content.evaluate("el => el.scrollTop = el.scrollHeight")
    check_dock()
    tap(home)
    assert content.evaluate("el => el.scrollTop === 0")
    assert saved() == initial
    page.set_viewport_size({"width": 568, "height": 320})
    check_dock()
    assert page.evaluate("""() => ['.club-main', '.today-link'].every(selector => {
        const rect = document.querySelector(selector).getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= document.querySelector('nav').getBoundingClientRect().top
    })""")
    page.set_viewport_size({"width": 320, "height": 620})
    pending("near", "invite", "training", "toSlot", "lesson", "putt", "signature")
    # A nested full-screen field keeps both Back and the right-hand tools usable.
    for action, utility in (("near", ".near-guide summary"), ("signature", "#shot-notes")):
        follow(f"#today-tasks [data-do={action}]")
        back = "dialog .dialog-head [data-do=menuBack]"
        page.locator(utility).wait_for()
        assert page.locator(back).bounding_box()["x"] < 25
        assert page.locator(utility).evaluate("""el => {
            const box = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        }"""), utility
        tap(back)
        assert saved() == initial
    tap(close)
    follow(markers)
    for action in ("near", "toSlot", "lesson"):
        dot(f".intro-task [data-do={action}]")
    tap(close)
    assert saved() == initial

    # A submitted answer still has an optional coaching shot. All answers
    # have identical cues so the indicator cannot give away the right one.
    follow(schedule)
    dot(home)
    dot(daily)
    dot(step)
    follow(lesson)
    dot("dialog [data-do=answer]", count=2)
    wrong = page.evaluate("1 - RangeLessons[Training.day(Date.now()) % RangeLessons.length].answer")
    tap(f'dialog [data-do=answer][data-n="{wrong}"]')
    assert saved()["journey"]["training"]["field"]["tracks"]["lesson"]["count"] == 1
    dot("dialog [data-do=coach]")
    tap(close)
    dot(lesson)
    follow(home)
    pending("near", "invite", "training", "toSlot", "coach", "putt", "signature")
    tap(close)
    follow(lesson)
    follow("dialog [data-do=coach]")
    dot("dialog [data-retake]:enabled", count=3)
    tap('dialog [data-retake="1"]')
    follow(".retake-shot")
    dot(".retake-shot", False)
    tap(close)
    dot(lesson, False)
    assert saved()["lesson"]["coached"]

    # Both ways into the same weekly reward should clear at once.
    follow(putt)
    dot("#putt-hit")
    tap(close)
    follow(schedule)
    follow(weekly)
    follow(practice)
    follow("#putt-hit")
    tap(close)
    for route in (putt, weekly, practice):
        dot(route, False)
    dot(schedule)
    dot(daily)
    dot(step)
    follow(home)
    dot(schedule)
    dot(near)
    follow(markers)
    follow(".intro-task [data-do=near]")
    follow("#near-hit")
    tap(close)
    dot(near, False)
    follow(step)
    dot(step, False)
    assert page.locator(step).is_disabled()
    dot(schedule)
    dot(markers, False)
    follow("#schedule [data-do=training]")
    skill = '#training [data-do=skillPick]'
    dot(skill, count=5)
    for i in range(5):
        target = f'{skill}[data-n="{i}"]'
        follow(target)
        follow("#training [data-do=trainStart]")
        dot(target, False)
        dot("#training [data-do=trainClaim]", False)
        assert page.locator(skill + " .bang").count() == 4 - i
        dot(schedule, i < 4)
        dot("#schedule [data-do=training]", i < 4)
        dot("#schedule [data-do=invite]")
        dot(signature)
        if i == 0:
            tap(close)
            pending("invite", "signature", "training")
            follow("#today-tasks [data-do=training]")
    tap(close)
    dot(schedule, False)

    # A field shot only counts after the player explicitly saves it.
    dot(signature)
    follow(records)
    follow("dialog [data-do=shotBook]")
    follow("#shot-retry")
    page.locator("#shot-hit:enabled").wait_for()
    aim = page.evaluate("""() => {
        const {bend, drift} = g.signature.target(state, 'draw', Date.now())
        return Math.round(-bend - drift)
    }""")
    page.locator("#shot-aim").fill(str(aim))
    follow("#shot-hit")
    dot(records)
    follow("#shot-register")
    dot("#shot-retry", False)
    tap(close)
    # The invitation is the only remaining activity, including in Records.
    dot(records)
    pending("invite")
    follow("#today-tasks [data-do=invite]")
    dot("dialog [data-do=invitePlay]", count=2)
    tap('dialog [data-do=invitePlay][data-n="0"]')
    tap(close)
    dot("#schedule [data-do=invite]", False)
    finished = saved()
    # Five activities in one KST day advance five styles but only one
    # calendar day. Today's quiz and coached shot share the lesson track.
    training = finished["journey"]["training"]
    day = finished["lesson"]["day"]
    assert training["total"] == 1 and training["days"] == [day]
    assert training["field"] == {
        "count": 1, "last": day,
        "tracks": {key: {"count": 1, "last": day} for key in ("lesson", "near", "shot", "putt", "hole")},
    }
    page.reload()
    capture_events(page)
    for route in (home, schedule, putt, records, tasks, step, near, lesson, signature):
        dot(route, False)
    assert saved() == finished

    # The afternoon check-in and the new daily rewards are separate clocks.
    tap(tasks)
    assert not page.locator("#today-tasks [data-do]").count()
    assert not event_counts(page)["opportunity_selected"]  # No dot, no selection.
    resume("2026-12-15T12:00")
    dot("#today-tasks [data-do=toSlot]")
    tap(close)
    dot(step)
    dot(schedule)
    pending("toSlot", "training")
    tap("#today-tasks [data-do=toSlot]")
    dot(step)
    dot(lesson, False)
    dot(records)  # Training can also be collected via Records → Growth.
    resume("2026-12-16T00:00")
    dot(lesson)
    dot(records)
    dot(putt)
    follow(home)
    for route in (step, near, lesson, signature, "#schedule [data-do=invite]"):
        dot(route)
    assert saved() == finished
    # The weekly prize stays claimed. A second day's putt still counts
    # for its own style, even when another activity earned today's credit.
    follow(lesson)
    tap('dialog [data-do=answer][data-n="0"]')
    tap(close)
    after_lesson = saved()
    follow(putt)
    follow("#putt-hit")
    dot(putt, False)
    practiced = saved()
    assert practiced["practice"] == finished["practice"] and practiced["money"] == after_lesson["money"]
    field = practiced["journey"]["training"]["field"]
    assert field["count"] == 2 and field["tracks"]["putt"] == {"count": 2, "last": day + 1}
    assert not errors, errors
    page.close()
    print("PASS 320×620 · red dots for nested actions, completion, reload and Korean time")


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
