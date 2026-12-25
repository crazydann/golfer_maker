"""Check invitation handoff and home-screen onboarding without live accounts."""

from os import getenv
from shutil import which
from urllib.parse import urlsplit
import traceback

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/").rstrip("/") + "/"
IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36"
CLUB = "#club=01234567"
MATCH = "#match=" + "f1" * 16


def handset(browser, errors, agent, script=""):
    page = guest_page(
        browser,
        viewport={"width": 320, "height": 620}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", service_workers="block", user_agent=agent, timezone_id="Asia/Seoul",
    )
    page.set_default_timeout(20000)
    page.on("pageerror", lambda error: errors.append(str(error)))

    def guard(route):
        dest = urlsplit(route.request.url)
        if dest[:2] != urlsplit(SITE)[:2]:
            errors.append(("unexpected external request", dest.hostname))
            return route.abort()
        # These checks require only a local golfer and the public UI.
        if dest.path.endswith("/assets/firebase-config.js"):
            return route.fulfill(content_type="text/javascript", body="""
                export const firebaseConfig = { apiKey: '' }
                export const emulator = false
            """)
        route.continue_()

    page.context.route("**/*", guard)
    page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on');" + script)
    return page


def tap(page, selector):
    page.locator(selector).tap()
    assert page.evaluate("""() => {
        const dialog = document.querySelector('dialog[open]')
        const root = document.querySelector('#game-scroll')
        return document.documentElement.scrollWidth <= innerWidth &&
            root.scrollWidth <= root.clientWidth && (!dialog || dialog.scrollWidth <= dialog.clientWidth)
    }"""), ("horizontal overflow", selector)


def check(browser):
    errors = []
    page = handset(browser, errors, IOS + " KAKAOTALK 12.0", """
        Object.defineProperty(navigator, 'clipboard', {value: {
          async writeText(url) { window.copied = url }
        }})
    """)
    # A user must be able to take this exact invitation from an in-app
    # browser to Safari. A tracking parameter should not travel with it.
    page.goto(SITE + "?campaign=test" + CLUB)
    page.locator(".invitation-card .gate-help").filter(has_text="Safari").wait_for()
    tap(page, ".invitation-card [data-do=gateCopy]")
    assert page.evaluate("window.copied") == SITE + CLUB
    assert page.evaluate("InviteGate.pendingFriend()") == "01234567"
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    page.reload()
    capture_events(page)
    assert page.evaluate("InviteGate.pendingFriend()") == "01234567"
    assert not page.evaluate("InviteGate.fromLink('https://example.invalid/#club=01234567')")
    assert not page.evaluate("InviteGate.fromLink('#club=01234567#club=12345678')")
    # The invitation opens once a golfer exists. A guest sees the membership
    # dialog first, and closing it must neither reopen it nor count the link again.
    tap(page, "#creator [data-do=begin]")
    page.locator("dialog #member-pending").wait_for()
    assert event_counts(page)["invite_opened"] == 1, event_counts(page)
    # 'close' fires after the tap. The app's own listener runs before this one.
    page.evaluate("popup.addEventListener('close', () => { window.dismissed = true }, {once: true})")
    tap(page, "dialog .dialog-head [data-do=close]")
    # A function can be polled across frames without re-evaluating a string
    # under the published site's Content Security Policy.
    page.wait_for_function("() => window.dismissed")
    assert not page.evaluate("popup.open")
    assert event_counts(page)["invite_opened"] == 1, event_counts(page)
    page.close()

    page = handset(browser, errors, ANDROID + " Instagram 320", """
        Object.defineProperty(navigator, 'clipboard', {value: undefined})
    """)
    page.goto(SITE + MATCH)
    page.locator(".invitation-card .gate-help").filter(has_text="Chrome").wait_for()
    tap(page, ".invitation-card [data-do=gateCopy]")
    field = page.locator(".invitation-card input[readonly]")
    field.wait_for()
    assert field.input_value() == SITE + MATCH
    page.close()

    page = handset(browser, errors, IOS)
    page.goto(SITE)
    capture_events(page)
    tap(page, "#install")
    page.locator("dialog .install-steps").filter(has_text="Safari").wait_for()
    page.wait_for_function("() => signals.some(([event]) => event === 'install_prompt_viewed')")
    tap(page, "dialog .dialog-head [data-do=close]")
    tap(page, "#creator [data-do=begin]")
    before = page.evaluate("localStorage.getItem(saveKey)")
    tap(page, "#schedule [data-do=friends]")
    tap(page, "dialog [data-do=friendStart]")
    for hole in (1, 2, 3):
        tap(page, f'#friend-tee[data-hole="{hole}"] [data-do=friendPlay][data-n="0"]')
    assert event_counts(page)["install_prompt_viewed"] == 1
    tap(page, "#friend-board [data-do=install]")
    page.locator("#friend-board .gate-install .install-steps").filter(has_text="Safari").wait_for()
    page.wait_for_function("() => signals.filter(([event]) => event === 'install_prompt_viewed').length === 2")
    tap(page, "#friend-board [data-do=gateLater]")
    assert event_counts(page)["install_prompt_viewed"] == 2
    assert not event_counts(page)["install_prompt_resolved"]
    assert not page.locator("#friend-board .gate-install").count()
    assert page.locator("#friend-board [data-do=friendShare]").is_visible()
    assert page.evaluate("localStorage.getItem(saveKey)") == before
    page.reload()
    assert page.evaluate("InviteGate.afterMatch()") == ""
    page.close()

    page = handset(browser, errors, ANDROID)
    page.goto(SITE)
    capture_events(page)
    tap(page, "#install")
    page.locator("dialog .install-steps").filter(has_text="Chrome").wait_for()
    page.wait_for_function("() => signals.some(([event]) => event === 'install_prompt_viewed')")
    tap(page, "dialog .dialog-head [data-do=close]")
    # Simulate browser support. No prompt fires until the user asks for it.
    page.evaluate("""() => {
        window.prompts = 0
        window.offer = outcome => {
            const e = new Event('beforeinstallprompt', {cancelable:true})
            e.prompt = async () => {
                window.prompts++
                if (outcome === 'failed') throw Error('withdrawn')
            }
            e.userChoice = outcome ? Promise.resolve({outcome, platform:'not-collected'})
                : new Promise(resolve => { window.finish = resolve })
            window.dispatchEvent(e)
        }
        offer('dismissed')
    }""")
    assert page.evaluate("window.prompts") == 0
    tap(page, "#install")
    assert not page.locator("dialog[open]").count()
    page.evaluate("offer('failed')")
    tap(page, "#install")
    page.wait_for_function("() => signals.filter(([event]) => event === 'install_prompt_viewed').length === 2")
    tap(page, "dialog .dialog-head [data-do=close]")
    page.evaluate("offer()")
    tap(page, "#install")
    page.evaluate("""() => {
        usage.counting = () => false
        usage.deliveryReady = () => false
        finish({outcome:'dismissed'})
    }""")
    page.evaluate("() => { usage.deliveryReady = () => true; offer('accepted') }")
    tap(page, "#install")
    page.locator("#install").wait_for(state="hidden")
    assert page.evaluate("window.prompts") == 4
    assert event_counts(page)["install_prompt_viewed"] == 2
    assert page.evaluate("signals.filter(([event]) => event === 'install_prompt_resolved')") == [
        ["install_prompt_resolved", {"decision": value}] for value in ("dismissed", "failed", "accepted")
    ]
    assert page.evaluate("InviteGate.afterMatch()") == ""
    page.close()

    page = handset(browser, errors, IOS, "Object.defineProperty(navigator, 'standalone', {value:true})")
    page.goto(SITE)
    assert page.locator("#install").is_hidden()
    assert page.evaluate("InviteGate.afterMatch()") == ""
    page.close()
    assert not errors, errors
    print("PASS invitation URL handoff, install help, results, snooze, deferred prompt and standalone mode")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:620].replace("\n", " ") + " " + trace[-430:].replace("\n", " "))
            raise
        finally:
            browser.close()
