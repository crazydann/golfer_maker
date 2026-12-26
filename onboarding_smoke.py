"""Test a first visit on mobile Chromium. Override the server with GOLFER_URL."""

from importlib import import_module
from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, fail_next_season_write, guest_page, isolate_analytics


def check_first_shot_fallback(browser):
    """A browser without canvas buffers or resize observers still supports a first shot."""
    capture = import_module("product-standards.capture")
    receiver = capture.Receiver(guest=True)
    context = browser.new_context(service_workers="block", viewport={"width": 375, "height": 667},
                                  has_touch=True, is_mobile=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.add_init_script("""
        delete window.ResizeObserver
        HTMLCanvasElement.prototype.getContext = () => null
    """)
    page.goto(capture.ORIGIN + capture.SCOPE)
    page.tap("[data-do=trialShot]")
    page.tap("#near-hit")
    page.tap("#trial-start")
    page.locator(".club-home").wait_for()
    assert page.evaluate("state.near.shots") == 1
    # An interrupted save must never be fed into the home header or replaced
    # while reading. Keep the original available for recovery.
    page.evaluate("localStorage.setItem(saveKey, JSON.stringify({game: {week: 1}}))")
    page.reload()
    page.locator("#creator [data-do=begin]").wait_for()
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey))") == {"game": {"week": 1}}
    assert page.locator("#save-status").text_content()
    assert not receiver.errors, receiver.errors
    assert not receiver.totals["guestCounters"]["event_client_error_observed"]
    context.close()
    print("PASS first-shot fallback and incomplete saved game")


def check_creator_events(browser):
    # Serve the app and intercept Analytics locally, including the real guest form.
    capture = import_module("product-standards.capture")
    receiver = capture.Receiver(guest=True)
    context = browser.new_context(service_workers="block", viewport={"width": 320, "height": 620},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(capture.ORIGIN + capture.SCOPE)
    form = capture.ConsentForm(page)
    guide = page.locator("#popup[open] #signup-guide")
    offer = page.locator('.guest-participation[data-do="usageInfo"]:visible')
    assert page.locator('[data-do=trialShot]').is_visible()
    assert not form.dialog.count() and not guide.count()
    assert offer.count() == 1 and offer.evaluate("""el => {
        const rect = el.getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= innerHeight && rect.height >= 44 && el.scrollWidth <= el.clientWidth
    }""")
    offer.tap()
    form.dialog.wait_for()
    form.check_unselected()
    form.finish("continue")
    assert not receiver.events and not page.evaluate("usage.consent()")
    offer.tap()
    form.dialog.wait_for()
    assert not receiver.events and not guide.count()
    form.save()
    guide.wait_for()
    assert not offer.count()
    assert guide.evaluate("el => el.scrollWidth <= el.clientWidth && el.closest('dialog').matches(':modal')")
    # A mobile banner must not cover the sticky dialog header.
    page.locator("#popup .dialog-head [data-do=close]").tap(trial=True)
    assert guide.locator("[data-do=memberGuideStart]").is_enabled()
    guide.locator("[data-do=memberGuideLater]").tap()
    guide.wait_for(state="hidden")
    assert page.evaluate("usage.consent() && !MemberView.profile()")
    capture.until(page, lambda: receiver.properties("creator_viewed"), "First visible creator after consent")
    page.evaluate(capture.RETURN)
    page.tap("[data-do=induction]")
    page.tap(".induction-tools [data-do=close]")
    fail_next_season_write(page)
    page.tap("[data-do=begin]")
    capture.until(page, lambda: receiver.properties("season_save_failed"), "First save failure")
    assert page.evaluate("!localStorage.getItem(saveKey)")
    assert not receiver.properties("golfer_created")
    assert len(receiver.properties("creator_viewed")) == 1

    page.reload()
    capture.until(page, lambda: len(receiver.properties("creator_viewed")) == 2, "Fresh creator after reload")
    assert not guide.count() and not offer.count()
    page.tap("[data-do=begin]")
    capture.until(page, lambda: receiver.properties("golfer_created"), "First successful save")
    assert len(receiver.properties("golfer_created")) == 1
    assert len(receiver.properties("creator_viewed")) == 2
    assert not offer.count()
    check_returning_signup(page)
    assert not receiver.errors, receiver.errors
    context.close()
    print("PASS creator · consent, repeated visibility, failed write and saved golfer")


def check_returning_signup(page):
    # Recreate the upgrade from a release without the guide. Preserve both
    # the real participation decision and the golfer that was just saved.
    before = page.evaluate("localStorage.getItem(saveKey)")
    assert before and page.evaluate("localStorage.getItem('gm.signup-guide.v1') === '1'")
    page.evaluate("""() => {
        localStorage.removeItem('gm.signup-guide.v1')
        localStorage.setItem('golfer-maker-large-text', 'on')
    }""")
    # Only the local session lookup is needed. Do not initiate Google login
    # or request a verification email, even in the intercepted test browser.
    page.route("**/assets/members-api.js", lambda route: route.fulfill(
        content_type="text/javascript", body="export const ready = async () => null"))
    page.reload()
    guide = page.locator("#popup[open] #signup-guide")
    guide.wait_for()
    assert page.locator("#career").is_visible()
    assert page.evaluate("usage.consent() && document.documentElement.classList.contains('large')")
    assert page.locator("#popup").evaluate("el => el.scrollWidth <= el.clientWidth")
    guide.locator("[data-do=memberGuideStart]").tap()
    panel = page.locator("#popup[open] #membership")
    panel.locator("[data-do=memberLogin]").wait_for()
    assert not guide.count() and panel.locator("[data-do=memberEmail]").is_visible()
    assert not panel.locator("#member-season").is_checked()
    panel.locator("#member-season").check()
    panel.locator("[data-do=emailJoin]").tap()
    assert panel.locator("#auth-password").get_attribute("autocomplete") == "new-password"
    assert panel.locator("#member-season").is_checked()
    page.tap('#popup .dialog-head [data-do=close]')
    page.reload()
    page.locator("#career").wait_for()
    assert page.evaluate("usage.consent() && !localStorage.getItem('gm-session')")
    assert not guide.count() and page.evaluate("localStorage.getItem(saveKey)") == before
    print("PASS 320×620 · returning guest, one-time guide, direct email signup and intact local save")


def check_onboarding(browser):
    # Review the previous release's opt-out, then verify that the new decision
    # survives the first golfer save and reload.
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, has_touch=True, reduced_motion="reduce"
    )
    isolate_analytics(page)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.set_default_timeout(15000)
    # 09:30 KST on the first day. Keep the same clock across a reload.
    page.add_init_script("""Date.now = () => Number(sessionStorage.getItem('now')) || Date.UTC(2026,11,14,0,30)""")
    page.add_init_script("""
        if (location.origin === 'https://crazydann.github.io' &&
            !localStorage.getItem('golfer-maker.analytics.v3.declined')) {
            localStorage.setItem('golfer-maker.analytics.v3.declined', '20261216')
        }
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    popup = page.locator("dialog#popup")

    def saved():
        game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        assert game == page.evaluate("state")
        return game

    def check_width(label):
        assert page.evaluate("""() => {
          const dialog = document.querySelector('dialog[open]')
          return document.documentElement.scrollWidth <= innerWidth &&
            (!dialog || dialog.scrollWidth <= dialog.clientWidth)
        }"""), (label, "horizontal overflow")

    def click(action, n=None):
        selector = f'[data-do="{action}"]'
        if n is not None:
            selector += f'[data-n="{n}"]'
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").first.click()
        check_width(action)

    def expect(**counts):
        seen = event_counts(page)
        assert all(seen[name] == n for name, n in counts.items()), (counts, seen)

    def badge(action, active=True):
        prefix = "nav " if action == "putt" else ""
        button = page.locator(f'{prefix}[data-do="{action}"]:visible')
        assert button.count() == 1, (action, "expected one visible button")
        assert button.locator(".bang").count() == int(active), (action, active)

    def hit_pin():
        click("near")
        aim = popup.locator("#near-aim")
        assert aim.is_visible()
        aim.evaluate("""input => {
          input.valueAsNumber = Math.round(Club.target(state, Date.now()).center * 1000)
          input.dispatchEvent(new Event('input', {bubbles: true}))
        }""")
        popup.locator("#near-hit").click()
        assert popup.locator(".near-result").is_visible()
        check_width("near result")
        click("close")
        assert not popup.is_visible()

    customize = page.locator("#creator details.customize")
    assert customize.is_visible() and not customize.evaluate("el => el.open")
    banner = page.locator(".usage-invite, .usage-invite-slot, [data-do=usageSetup], [data-do=usageDecline]")
    assert not banner.count(), "Participation must not add a creator banner"
    configured = page.evaluate("usage.configured")
    if configured:
        notice = page.locator("#consent-center[open]")
        assert not notice.count()
        page.evaluate("window.ConsentCenter.open()")
        notice.wait_for()
        assert page.evaluate("usage.choice().pending && !usage.consent()")
        assert not notice.locator("input:checked").count()
        notice.locator("[data-choice=all]").click()
        notice.locator("[data-consent=age]").click()
        notice.locator("[data-consent=overseas]").click()
        notice.locator("[data-consent=accept]").click()
        notice.wait_for(state="hidden")
        assert page.evaluate("!usage.choice().pending && usage.marketingEnabled()")
        popup.locator("#signup-guide").wait_for()
        check_width("signup guide")
        popup.locator('.dialog-head [data-do="close"]').click()
        popup.wait_for(state="hidden")
    click("begin")
    assert not banner.count(), "Participation must not add a daily action banner"
    initial = saved()
    assert initial["player"]["gender"] == "male" and initial["player"]["age"] == 45
    assert page.locator("nav [aria-current=page]").inner_text() == "홈"
    assert page.locator(".club-hero h2").inner_text() == "오늘의 니어핀"
    assert page.locator(".club-main").get_attribute("data-do") == "near"
    assert "첫 샷 날리기" in page.locator(".club-main").inner_text()
    assert page.locator(".ratings:visible b").all_text_contents() == [str(n) for n in initial["stats"]]
    assert page.evaluate("""() => {
        const rows = [...document.querySelectorAll('.club-row')]
        const limit = document.getElementById('nav').getBoundingClientRect().top
        return rows.length > 0 && rows.every(row => row.getBoundingClientRect().bottom <= limit)
    }"""), "Navigation covers a daily action"
    assert not page.locator(".timeline:visible").count()
    for action in ("near", "step", "lesson", "putt"):
        badge(action)

    hit_pin()
    first = saved()
    assert page.locator(".club-main").get_attribute("data-do") == "step"
    assert "이어서 플레이" in page.locator(".club-main").inner_text()
    assert first["near"]["best"] == 0 and first["near"]["shots"] == 1
    assert first["money"] == initial["money"] + 100 and not first.get("introPaid")
    badge("near", False)
    hit_pin()
    retry = saved()
    assert retry["near"]["shots"] == 2 and retry["near"]["best"] == 0
    assert retry["money"] == first["money"]
    badge("near", False)

    click("step")
    checked = saved()
    assert page.locator(".club-main").get_attribute("data-do") == "lesson"
    assert checked["money"] == retry["money"] and not checked.get("introPaid")
    badge("step", False)
    click("lesson")
    click("answer", 0)
    paid = saved()
    assert paid["introPaid"] is True and paid["lesson"]["prize"] in (30, 60)
    assert paid["money"] == checked["money"] + paid["lesson"]["prize"] + 100
    click("close")
    badge("lesson")  # The weekly coaching shot remains available after the quiz.

    # Before a goal is pinned, suggest the open daily invitation in free time.
    assert page.locator(".club-main").get_attribute("data-do") == "invite"
    assert page.locator(".story-pin").get_attribute("data-do") == "journey"
    assert page.locator(".story-wait").is_disabled()
    assert "12:00" in page.locator(".story-wait").inner_text()
    assert page.locator(".story-wait .confirm-slot").inner_text()
    click("journey")
    assert popup.locator(".dream").count() == 5
    click("close")
    assert saved() == paid
    click("schedule")
    assert page.locator("nav [aria-current=page]").inner_text() == "일정"
    assert page.locator(".timeline").is_visible() and not page.locator(".club-home").count()
    click("home")
    assert saved() == paid
    # Opening an offer spends nothing. Confirming saves one purchase in game G.
    capture_events(page)
    click("shop")
    click("buy", 4)
    assert saved() == paid
    expect(shop_offer_viewed=1, gear_purchased=0)
    click("confirm", 4)
    bought = saved()
    price = page.evaluate("g.gear[4].price")
    assert bought["owned"] == [4] and bought["money"] == paid["money"] - price
    assert popup.locator('[data-do=buy][data-n="4"]').is_disabled()
    expect(shop_offer_viewed=1, gear_purchased=1)
    click("close")
    click("markers")
    click("equip", 1)
    equipped = saved()
    assert equipped["marker"] == 1 and equipped["money"] == bought["money"]
    page.reload()
    assert not banner.count()
    if configured:
        assert not page.locator('#consent-center[open]').count()
        assert not popup.locator("#signup-guide:visible").count()
        assert page.evaluate("!usage.choice().pending && usage.marketingEnabled()")
    assert saved() == equipped
    for action in ("near", "step", "lesson"):
        badge(action, action == "lesson")

    # Midnight in Korea opens new challenges without awarding anything for elapsed time.
    page.evaluate("""() => {
      sessionStorage.setItem('now', Date.UTC(2026, 11, 14, 15))
      document.dispatchEvent(new Event('visibilitychange'))
    }""")
    for action in ("near", "step", "lesson"):
        badge(action)
    assert saved() == equipped
    check_width("next day")
    assert not errors, errors
    page.close()
    print("PASS 390×844 — first visit, near pin, intro rewards, marker, reload and KST rollover")


def check_first_shot(browser):
    """Preview with a real golfer, then require an explicit save before crediting the shot."""
    page = guest_page(
        browser, viewport={"width": 320, "height": 620}, has_touch=True, is_mobile=True,
        reduced_motion="reduce", service_workers="block",
    )
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""{
        localStorage.setItem('golfer-maker-large-text', 'on')
        Date.now = () => Number(sessionStorage.getItem('now')) || Date.UTC(2026, 11, 14, 14, 59)
    }""")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    assert not page.locator("dialog[open]").count()
    first = page.locator("#creator [data-do=trialShot]")
    assert first.evaluate("el => el.getBoundingClientRect().bottom <= innerHeight")
    page.tap("#creator [data-do=customizePlayer]")
    assert page.evaluate("document.activeElement.id === 'creator-title'")
    age = page.locator("#golfer-age")
    age.scroll_into_view_if_needed()
    assert age.evaluate("""el => {
        const r = el.getBoundingClientRect()
        return r.height >= 44 && r.width >= 64 && [3, r.width - 8].every(
            x => document.elementFromPoint(r.left + x, r.top + r.height / 2) === el)
    }""")
    age.select_option("68")
    page.tap('#creator [data-field=gender][data-n="0"]')
    page.fill("#golfer-name", "내골퍼")
    before = page.evaluate("draft")
    assert before["age"] == 68 and before["name"] == "내골퍼"
    capture_events(page)
    first.tap()
    page.tap("#near-hit")
    page.locator("#trial-start").wait_for()
    assert page.evaluate("!localStorage.getItem(saveKey) && !state.near && !hasSeason")
    assert page.evaluate("document.querySelector('dialog').scrollWidth <= innerWidth")
    assert page.evaluate("signals.map(s => s[0]).filter(n => n.startsWith('shot_') || n === 'practice_started')") == [
        "practice_started", "shot_played", "shot_result_viewed"
    ]
    page.tap("#popup [data-do=customizePlayer]")
    assert before == page.evaluate("draft") and not page.evaluate("localStorage.getItem(saveKey)")
    assert not event_counts(page)["golfer_created"] and not event_counts(page)["practice_day_credited"]
    first.tap()
    page.tap("#near-hit")
    page.locator("#trial-start").wait_for()
    page.evaluate("sessionStorage.setItem('now', Date.UTC(2026, 11, 14, 15, 1))")
    page.tap("#trial-start")
    saved = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert saved["player"] == before and saved["near"]["shots"] == 1
    assert saved["near"]["day"] == page.evaluate("Training.day(Date.now()) - 1")
    assert saved["money"] == 1240 and saved["journey"]["training"]["days"] == [saved["near"]["day"]]
    events = event_counts(page)
    assert events["golfer_created"] == events["practice_day_credited"] == events["intro_mission_completed"] == 1
    assert events["shot_played"] == 2 and events["practice_started"] == 2
    page.reload()
    page.locator(".club-home").wait_for()
    assert not first.is_visible() and saved == page.evaluate("state")
    assert "이어서 플레이" in page.locator(".club-main").inner_text()
    assert not errors, errors
    page.close()
    print("PASS first-shot trial, accessible age picker, uncommitted edits and single credit after midnight")


def check_animation(browser):
    page = guest_page(
        browser,
        viewport={"width": 375, "height": 667}, has_touch=True, is_mobile=True,
        reduced_motion="no-preference",
    )
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("Date.now = () => Date.UTC(2026, 11, 14, 0, 30)")
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.click('[data-do="begin"]')
    page.click('[data-do="near"]')
    page.wait_for_function("""() => {
        const canvas = document.querySelector('.pin-landscape canvas')
        return canvas && canvas.getContext('2d').getImageData(10,10,1,1).data[3] > 0
    }""")
    assert page.locator("#near-aim").is_hidden()
    page.click("#near-mode")
    assert page.locator("#near-aim").is_visible()
    page.click("#near-mode")
    # Press at the displayed position. Do not rely on the test runner's timing.
    page.wait_for_function("""() => {
        if (!document.querySelector('.needle.inside')) return false
        document.querySelector('#near-hit').click()
        return true
    }""")
    page.wait_for_selector("#near-skip")
    assert page.evaluate("state.near.best <= 3 && state.near.shots === 1")
    page.wait_for_selector(".near-result")
    page.click('dialog [data-do="near"]')
    page.click("#near-hit")
    page.click("#near-skip")
    assert page.locator(".near-result").is_visible()
    page.click('dialog [data-do="near"]')
    page.click("#near-hit")
    before = page.evaluate("state")
    page.reload()
    assert before["near"]["shots"] == 3 and before == page.evaluate("state")
    assert not errors, errors
    page.close()
    print("PASS 375×667 — timed shot, manual toggle, swing, skip and mid-flight reload")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        try:
            check_first_shot_fallback(chromium)
            check_creator_events(chromium)
            check_onboarding(chromium)
            check_first_shot(chromium)
            check_animation(chromium)
        finally:
            chromium.close()
