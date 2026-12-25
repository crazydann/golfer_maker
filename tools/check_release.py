"""Verify the published PWA and all of its cached bytes against the checkout."""

import hashlib
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import re
import shutil
import time
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright, Error

if __package__:
    from .guest_fixture import isolate_analytics
else:
    from guest_fixture import isolate_analytics

ROOT = Path(__file__).resolve().parent.parent
SITE = os.environ.get("GOLFER_URL", "https://crazydann.github.io/golfer_maker/").rstrip("/") + "/"
VERSION = re.search(r"const version = (\d+)", (ROOT / "sw.js").read_text())[1]


def digest(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def review_guest_consent(page):
    """Exercise entry, withdrawal and re-entry with all external calls blocked."""
    dialog = page.locator("#consent-center[open]")
    all_options = dialog.locator('[data-choice="all"]')
    terms = dialog.locator('[data-consent=terms]')
    decline = dialog.locator('[data-consent=decline]')
    accept = dialog.locator('[data-consent=accept]')
    age = dialog.locator('[data-consent=age]')
    overseas = dialog.locator('[data-consent=overseas]')
    back = dialog.locator('[data-consent=back]')

    def paused():
        back.wait_for()
        page.keyboard.press("Escape")
        assert dialog.is_visible() and not dialog.locator("[data-consent=close]").count()
        assert page.evaluate("!usage.consent() && !usage.marketingEnabled()")
        assert not page.locator("#popup[open] #signup-guide").count()

    def participate():
        assert not dialog.locator("input:checked").count()
        all_options.tap()
        assert all_options.is_checked() and terms.is_checked()
        assert not age.is_checked() and not overseas.is_checked()
        assert accept.is_disabled()
        age.tap()
        assert accept.is_disabled(), "Transfer permission is required"
        overseas.tap()
        assert accept.is_enabled()
        age.tap()
        assert accept.is_disabled(), "Age confirmation is required"
        age.tap()
        for purpose in ("stats", "replay", "engage", "marketing", "link"):
            item = dialog.locator(f'[data-choice="{purpose}"]')
            assert item.is_checked()
            item.tap()
            assert not item.is_checked() and not all_options.is_checked() and accept.is_disabled()
            all_options.tap()
            assert accept.is_enabled()
        terms.tap()
        assert accept.is_disabled()
        terms.tap()
        assert accept.is_enabled() and not page.evaluate("usage.consent()")
        accept.tap()
        dialog.wait_for(state="hidden")
        assert page.evaluate("""() => {
            const choice = usage.choice()
            return !choice.pending && choice.golf === 15 && !choice.baro && !choice.link &&
                   usage.consent() && usage.marketingEnabled()
        }"""), "The participant must only grant permission for this app"

    # Fresh visitors can play an entire trial before reviewing any optional
    # settings. Both the aggregate counter and SDK requests are isolated.
    assert not dialog.count() and page.evaluate("!usage.consent() && usage.counting()")
    page.tap('[data-do=trialShot]')
    page.tap('#near-hit')
    page.locator('#trial-start').wait_for()
    assert not page.evaluate("localStorage.getItem(saveKey)") and not dialog.count()
    page.tap('#popup [data-do=customizePlayer]')
    page.wait_for_function("""() => ['event_first_open','event_practice_started','event_shot_played',
          'event_first_shot_after_practice','action_do_trialShot','screen_trial_near']
        .every(key => qaTotals.includes(key))""")
    assert page.evaluate("qaEvents") == []
    page.evaluate("window.ConsentCenter.open()")
    dialog.wait_for()
    guide = page.locator("#popup[open] #signup-guide")
    assert not guide.count() and page.evaluate("localStorage.getItem('gm.signup-guide.v1') === null")
    assert not page.locator(".usage-invite, .usage-invite-slot, [data-do=usageSetup], [data-do=usageDecline]").count()
    assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert dialog.locator(".cc-wrap").evaluate("el => el.scrollWidth <= el.clientWidth")
    assert "시범 서비스 테스트 참여" in dialog.inner_text()
    intro = dialog.locator("#cc-intro").inner_text()
    assert "사용자 행동을 추적" in intro and "시범 서비스" in intro and "Amplitude" not in intro
    transfer = dialog.locator(".cc-transfer").inner_text()
    assert all(item in transfer for item in ("미국", "Amplitude, Inc.", "privacy@amplitude.com"))
    ad_test = dialog.locator('label:has([data-choice="marketing"])').inner_text()
    assert "가상 광고·팝업 반응 테스트" in ad_test
    assert "실제 구매나 마케팅 수신 신청은 없어요" in ad_test
    assert "미국" in dialog.text_content() and "30일" in dialog.text_content()
    assert not dialog.locator("input:checked").count()
    assert accept.is_disabled() and decline.is_enabled()
    page.keyboard.press("Escape")
    assert dialog.is_visible() and not dialog.locator("[data-consent=close]").count()
    dialog.locator('[data-consent=continue]').tap()
    dialog.wait_for(state="hidden")
    assert page.evaluate("!usage.consent() && usage.counting()")
    page.evaluate("window.ConsentCenter.open()")
    decline.tap()
    paused()
    assert page.evaluate("qaEvents") == [] and not page.evaluate("usage.counting()")
    assert page.evaluate("localStorage.getItem('gm.signup-guide.v1') === null")
    back.tap()
    participate()
    guide.wait_for()
    assert guide.locator("[data-do=memberGuideStart]").is_enabled()
    assert guide.locator("[data-do=memberGuideLater]").is_enabled()
    page.keyboard.press("Escape")
    guide.wait_for(state="hidden")
    assert page.evaluate("usage.consent() && localStorage.getItem('gm.signup-guide.v1') === '1'")
    page.evaluate("window.qaClicks = []")
    page.tap('[data-do=settings]')
    page.tap('#popup [data-do=usageInfo]')
    dialog.wait_for()
    dialog.locator('[data-consent=close]').tap()
    dialog.wait_for(state="hidden")
    # The entry and close controls of participation settings are private.
    assert page.evaluate("window.qaClicks") == ["do:settings"], "Missing, duplicate or private app click"
    assert page.evaluate("usage.marketingEnabled()")
    page.tap('#popup [data-do=usageInfo]')
    decline.tap()
    paused()
    dialog.locator('[data-consent=continue]').tap()
    dialog.wait_for(state="hidden")
    page.reload()
    page.locator('[data-do=trialShot]').wait_for()
    assert not dialog.count() and not page.evaluate('usage.counting()')
    page.evaluate("window.ConsentCenter.open()")
    all_options.wait_for()
    assert not page.evaluate("usage.consent()")
    participate()
    assert not guide.count()
    print("PASS instant guest trial, aggregate counts, optional analytics, one-time signup guide, per-app isolation, withdrawal and re-entry")


def check(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    try:
        page = context.new_page()
        isolate_analytics(page)
        page.set_default_timeout(30000)
        errors = []

        def static_only(route):
            request = route.request
            if request.method in ("GET", "HEAD") and request.url.startswith(SITE):
                return route.continue_()
            errors.append(("Unexpected network request", request.method))
            route.abort()

        context.route("**/*", static_only)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
        for path in [
            "", "sw.js", "app.js", "firestore.rules", "setup.html",
            "preview/field.mp3", "preview/score.mp3", "preview/birdie-club.mp3",
            "preview/practice.mp4", "preview/swing.mp4",
        ]:
            response = context.request.get(urljoin(SITE, path), headers={"Cache-Control": "no-cache"})
            assert response.ok, (response.status, response.url)
            assert hashlib.sha256(response.body()).hexdigest() == digest(path or "index.html"), (
                "Waiting for published revision", path or "index.html")
        assert page.goto(SITE).ok
        key = f"golfer-maker:{SITE}:{VERSION}"
        page.wait_for_function("""() => !!navigator.serviceWorker.controller &&
            offlineStatus.includes('준비 완료')""")
        hashes = page.evaluate("""async name => {
            const cache = await caches.open(name)
            const entries = await Promise.all((await cache.keys()).map(async req => {
                const data = await (await cache.match(req)).arrayBuffer()
                const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
                return [req.url, [...bytes].map(n => n.toString(16).padStart(2, '0')).join('')]
            }))
            return entries
        }""", key)
        hashes = dict(hashes)
        for url, actual in hashes.items():
            path = url.removeprefix(SITE) or "index.html"
            assert url.startswith(SITE) and (ROOT / path).resolve().is_relative_to(ROOT)
            assert digest(path) == actual, ("Stale published asset", path)
        for clip in (ROOT / "assets/sound").glob("*"):
            if clip.suffix in {".wav", ".mp3"}:
                url = urljoin(SITE, clip.relative_to(ROOT).as_posix())
                assert url in hashes, ("Missing offline audio", url)
        for url in page.eval_on_selector_all("script[src]:not(#amplitude-web-experiment), link[rel=stylesheet]", "els => els.map(e => e.src || e.href)"):
            assert url in hashes, ("Missing offline dependency", url)
        if SITE == "https://crazydann.github.io/golfer_maker/":
            review_guest_consent(page)
        else:
            assert not page.locator("#consent-center").is_visible()
        page.tap('[data-do=begin]')
        assert not page.locator(".usage-invite, .usage-invite-slot").count()
        page.tap('[data-do=step]')
        before = page.evaluate("localStorage.getItem(saveKey)")
        assert before and page.evaluate("!!state.checkin")
        assert not errors, errors
        context.set_offline(True)
        page.reload()
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        page.tap('[data-do=near]')
        page.tap('#near-hit')
        page.wait_for_selector('.near-result')
        assert page.evaluate("state.near.shots") == 1
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("[data-do=signature]")
        page.tap("#shot-hit")
        page.wait_for_selector("#shot-result:not([hidden])")
        assert page.locator("canvas.field-view").get_attribute("data-phase") == "rest"
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("[data-do=putt]")
        page.wait_for_selector("canvas.field-view[data-phase=address]")
        page.tap("#putt-hit")
        page.wait_for_selector("#putt-result:not([hidden])")
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("#schedule [data-do=invite]")
        page.tap('#invite [data-do=invitePlay][data-n="0"]')
        page.wait_for_selector("#invite-result")
        page.tap("dialog .dialog-head button[data-do=close]")
        # Give both sessions the same deadline and leave one reward unclaimed.
        start = datetime.now(timezone.utc)
        page.clock.set_fixed_time(start)
        page.tap("#schedule [data-do=training]")
        picks = "#training [data-do=skillPick]"
        for index in (1, 3):
            skill = f'{picks}[data-n="{index}"]'
            assert page.locator(skill + " .bang").is_visible()
            page.tap(skill)
            page.tap("#training [data-do=trainStart]")
            assert not page.locator(skill + " .bang").count()
        assert page.locator(picks + " .bang").count() == 3
        assert page.locator("#schedule [data-do=training] .bang").count() == 1
        jobs = page.evaluate("state.journey.training.jobs")
        assert sorted(job["index"] for job in jobs) == [1, 3]
        page.reload()
        assert page.evaluate("state.journey.invite.holes.length") == 1
        assert page.evaluate("state.journey.training.jobs") == jobs
        page.tap("#schedule [data-do=training]")
        page.clock.set_fixed_time(start + timedelta(minutes=1))
        page.evaluate("Checkin.update()")
        assert page.locator(picks + " .bang").count() == 5
        page.tap(f'{picks}[data-n="3"]')
        page.tap("#training [data-do=trainClaim]")
        status = page.evaluate("Training.read(state, Date.now())")
        assert [row["level"] for row in status["rows"]] == [0, 0, 0, 1, 0]
        assert status["readyCount"] == 1 and status["jobs"][0]["index"] == 1
        assert page.locator(f'{picks}[data-n="1"] .bang').is_visible()
        page.tap("dialog .dialog-head button[data-do=close]")
        before = page.evaluate("localStorage.getItem(saveKey)")
        page.tap("#schedule [data-do=friends]")
        page.tap("[data-do=friendStart]")
        page.tap("#friend-tee [data-do=friendPlay][data-n='0']")
        page.reload()
        page.tap("#schedule [data-do=friends]")
        page.tap(".friend-room")
        for n in (2, 3):
            page.tap(f"#friend-tee[data-hole='{n}'] [data-do=friendPlay][data-n='1']")
        page.tap("[data-do=friendShare]")
        invite = page.input_value("#friend-url")
        assert invite.startswith(SITE + "#friends=")
        assert page.evaluate("url => FriendlyLink.parse(url)[0].picks", invite) == [0, 1, 1]
        # An installed, disconnected player can leave between the approach
        # and the first putt. Opening the tour must restore that exact lie.
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("#schedule [data-do=friends]")
        page.tap("#friendly [data-do=tourHub]")
        page.tap('#tour-hub [data-do=tourSetup][data-n="0"]')
        page.tap("#tour-setup [data-do=tourStart]")
        page.tap("#tour-play [data-do=tourStrike]")
        lie = page.evaluate("TourView.current()")
        assert len(lie["holes"]) == 1 and "strokes" not in lie["holes"][0]
        page.reload()
        page.tap("#schedule [data-do=friends]")
        page.tap("#friendly [data-do=tourHub]")
        page.tap("#tour-hub [data-do=tourResume]")
        assert page.evaluate("TourView.current()") == lie
        page.tap('#tour-play [data-do=tourPutt][data-n="0"]')
        assert page.evaluate("TourView.current().holes[0].strokes > 0 && TourMatch.par === 72")
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        assert not errors, errors
        print(f"PASS {SITE} v{VERSION} · {len(hashes)} cached SHA-256 matches · check-in, offline reload, daily shot, approach, putt, invitation, parallel training, friend match and 18-hole resume")
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        deadline = time.monotonic() + int(os.environ.get("PAGES_WAIT_SECONDS", "0"))
        while True:
            try:
                check(browser)
                break
            except (AssertionError, Error, OSError) as exc:
                if time.monotonic() >= deadline:
                    print(f"::error::Pages check failed {str(exc)[:450]}")
                    raise
                print(f"Waiting for the deployment. {str(exc)[:200]}", flush=True)
                time.sleep(15)
        browser.close()
