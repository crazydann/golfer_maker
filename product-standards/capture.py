"""Tap both PWAs with a synthetic member. Never forward a request to a real service."""
import gzip
import json
import re
from hashlib import sha256
from pathlib import Path
from shutil import which
from time import monotonic
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SERVICE = json.loads((ROOT / "analytics/events.json").read_text())["service"]
GOLF = SERVICE == "golfer-maker"
ORIGIN = "https://crazydann.github.io"
SCOPE = "/golfer_maker/" if GOLF else "/baro-align/"
KEY_DIGEST = {
    "golfer-maker": "04d54b62ca8afb931fedc51d279153190b327c0361378e930abbe062c15c4f15",
    "baro-align": "235ef2d8549c0e275d8750226e0e5fa2815990f5ba4c5357d6a446aa41dcb9f1",
}[SERVICE]
MEMBER = "demoSharedMember01"
PSEUDONYM = sha256(f"app:v3:{SERVICE}:{MEMBER}".encode()).hexdigest()
REPLAY_ID = "[Amplitude] Session Replay ID"
ENDPOINT = "https://api2.amplitude.com/2/httpapi"
CONFIG = "https://sr-client-cfg.amplitude.com/config/"
UPLOAD = "https://api-sr.amplitude.com/sessions/v2/track?"
# Use the real production settings, browser client, network stack and SDK.
# Only replace the Firebase identity provider, in memory in this page.
PROBE = """
;(() => {
  const golf = typeof GolfPortfolio !== 'undefined'
  const mod = golf ? GolfPortfolio : window.BaroPortfolio
  const create = mod.create
  mod[golf ? 'start' : 'create'] = () => {
    const config = golf ? mod.config : window.BaroConfig.amplitude
    return window.__client = create(config, () => window.__member, window)
  }
})()
"""
PRIVATE = "SensitiveMarker391"
INSERT = """
marker => {
  const box = document.createElement('div')
  box.title = marker
  box.setAttribute('aria-label', marker)
  box.dataset.private = marker
  box.innerHTML = '<div class="amp-private">' + marker + '</div><input value="' + marker + '">'
  box.append(document.createTextNode(marker))
  document.body.append(box)
}
"""


def check_key(value):
    assert sha256(value.encode()).hexdigest() == KEY_DIGEST, "Wrong Amplitude project"


class Receiver:
    def __init__(self, *, guest=False):
        self.guest = guest
        self.events = []
        self.frames = []
        self.calls = []
        self.errors = []

    def intercept(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.scheme + "://" + url.netloc == ORIGIN and url.path.startswith(SCOPE):
            path = (ROOT / (unquote(url.path[len(SCOPE):]) or "index.html")).resolve()
            if not path.is_relative_to(ROOT) or ".git" in path.parts or not path.is_file():
                route.abort()
            elif not self.guest and path.name == "portfolio.js":
                route.fulfill(body=path.read_text() + PROBE, content_type="text/javascript")
            else:
                route.fulfill(path=path)
            return

        # Fail closed. Nothing in this test ever calls route.continue_() or route.fetch().
        headers = {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, GET",
                   "Access-Control-Allow-Headers": request.headers.get("access-control-request-headers", "*")}
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        self.calls.append(url.hostname)
        data = request.post_data_buffer or b""
        if request.headers.get("content-encoding") == "gzip":
            data = gzip.decompress(data)
        payload = json.loads(data) if data else None
        wire = unquote(request.url) + json.dumps(request.headers) + json.dumps(payload)
        assert PRIVATE not in wire and MEMBER not in wire, "Private text or source UID in request"
        result = {}
        if request.url.startswith(CONFIG):
            assert request.method == "GET"
            check_key(url.path.split("/")[-1])
            # Leave sample rate at the app default to test the local 100% setting.
            result = {"configs": {"sessionReplay": {"sr_sampling_config": {"capture_enabled": not self.guest}}}}
        elif request.url == ENDPOINT:
            assert request.method == "POST"
            check_key(payload["api_key"])
            assert "referer" not in request.headers
            for event in payload["events"]:
                if self.guest:
                    assert "user_id" not in event, "Guest linked to an account"
                else:
                    assert event["user_id"] == PSEUDONYM
                assert event["event_properties"]["service"] == SERVICE
                assert event["event_properties"]["identity_scope"] == ("guest_app" if self.guest else "member_app")
                assert event["session_id"] > 0 and event["device_id"]
                self.events.append(event)
            result = {"code": 200, "events_ingested": len(payload["events"])}
        elif request.url.startswith(UPLOAD):
            assert not self.guest, "Replay uploaded despite a remote kill switch"
            assert "x-client-url" not in request.headers and "referer" not in request.headers
            assert request.method == "POST"
            check_key(request.headers["authorization"].removeprefix("Bearer "))
            assert float(request.headers["x-client-sample-rate"]) == 1
            params = parse_qs(url.query)
            link = params["device_id"][0] + "/" + params["session_id"][0]
            for raw in payload["events"]:
                frame = json.loads(raw) if isinstance(raw, str) else raw
                self.frames.append((link, frame["type"]))
        else:
            self.errors.append("unexpected host or path " + str(url.hostname))
            route.abort()
            return
        route.fulfill(json=result, headers=headers)

    def properties(self, event_type):
        return [e["event_properties"] for e in self.events if e["event_type"] == event_type]


def until(page, condition, reason):
    deadline = monotonic() + 30
    while not condition():
        if monotonic() > deadline:
            raise AssertionError(reason)
        page.wait_for_timeout(50)


class GuestConsent:
    """Drive the actual guest controls without granting permission from a test hook."""

    def __init__(self, page):
        self.page = page
        self.dialog = page.locator('#consent-center[open]')
        self.settings = page.locator('[data-do="settings"]' if GOLF else '#settingsLink')
        self.launcher = page.locator('[data-do="usageInfo"]' if GOLF else '#baroUsage')
        self.both = self.dialog.locator('[data-choice="both"]')
        self.link = self.dialog.locator('[data-choice="link"]')
        app = "golf" if GOLF else "baro"
        self.stats, self.replay, self.engage = (
            self.dialog.locator(f'[data-choice="{app}:{purpose}"]')
            for purpose in ("stats", "replay", "engage")
        )

    def step(self, name):
        return self.dialog.locator(f'[data-consent="{name}"]')

    def open_settings(self):
        self.settings.tap()
        if not GOLF:
            self.page.locator('#accountOpen').tap()
            self.page.locator('#baroEmail').fill(PRIVATE + '@example.test')
        self.open()

    def open(self):
        self.launcher.tap()
        self.check_dialog()

    def check_dialog(self):
        self.dialog.wait_for()
        assert self.dialog.evaluate("el => !!el.closest('.amp-private')")
        self.check_width()

    def check_unselected(self):
        self.check_dialog()
        assert self.stats.is_visible() and self.both.is_visible()
        assert self.link.is_disabled() and not self.dialog.locator('input:checked').count()
        assert self.step("accept").is_disabled()
        assert self.step("age").is_visible() and self.step("overseas").is_visible()
        text = self.dialog.inner_text()
        assert all(item in text for item in ["미국", "Amplitude", "14세", "1년", "30일"])

    def options(self):
        if not self.replay.is_visible():
            self.step("options").tap()
        self.replay.wait_for()
        self.engage.wait_for()
        self.check_width()

    def check_width(self):
        assert self.dialog.evaluate("""el => el.scrollWidth <= el.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth""")

    def save(self):
        assert not self.step("overseas").is_checked() and not self.step("age").is_checked()
        assert self.step("accept").is_disabled()
        self.step("age").tap()
        assert self.step("accept").is_disabled()
        self.step("overseas").tap()
        assert self.step("accept").is_enabled()
        self.finish("accept")

    def finish(self, action):
        self.step(action).tap()
        self.dialog.wait_for(state="hidden")

    def leave_settings(self):
        self.page.locator('#popup .dialog-head [data-do="close"]' if GOLF else '#sheetBody > .close').tap()
        if not GOLF:
            self.settings.tap()


def exercise(browser):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver()
    context.route("**/*", receiver.intercept)
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(ORIGIN + SCOPE)
    page.evaluate("document.fonts.ready")
    page.evaluate("""uid => {
        window.__member = uid
        if (typeof GolfPortfolio !== 'undefined') localStorage.setItem('gm-session', uid)
        __client.activate()
    }""", MEMBER)
    assert not page.locator('#consent-center[open]').count(), "Guest prompt shown for a member"
    button = page.locator('[data-do="induction"]' if GOLF else '#settingsLink')
    close = page.locator('.induction-tools [data-do="close"]' if GOLF else '#settingsLink')
    action = "do:induction" if GOLF else "id:settingsLink"
    screen = "creator" if GOLF else "home"
    panel = "induction" if GOLF else "settings"

    def check_path(*views):
        def screen_ids(name):
            return [p["screen_id"] for p in receiver.properties(name)]
        until(page, lambda: len(screen_ids("screen_viewed")) >= len(views)
              and len(screen_ids("screen_exited")) >= len(views) - 1, "Missing screen transition")
        assert screen_ids("screen_viewed") == list(views)
        assert screen_ids("screen_exited") == list(views[:-1]), "Expected the screen that was left"

    def open_panel():
        button.tap()
        page.locator('.induction-tools' if GOLF else '#settingsPanel').wait_for()

    def close_panel():
        close.tap()
        page.locator('.induction-tools' if GOLF else '#settingsPanel').wait_for(state="hidden")

    def grant(level):
        assert page.evaluate("""level => {
            const draft = __client.choice()
            return draft.save({golf: 0, baro: 0, link: false, [draft.here]: level}, !!level)
        }""", level)

    open_panel()
    close_panel()
    assert not receiver.calls, "Network traffic before consent"
    grant(1)
    check_path(screen)
    open_panel()
    check_path(screen, panel)
    until(page, lambda: receiver.properties("control_activated"), "Missing tap event")
    assert len(receiver.properties("service_opened")) == 1
    taps = receiver.properties("control_activated")
    assert len(taps) == 1 and taps[0]["action_id"] == action and taps[0]["screen_id"] == screen
    close_panel()
    check_path(screen, panel, screen)
    assert set(receiver.calls) == {"api2.amplitude.com"}, "Replay network traffic before replay consent"
    assert all(REPLAY_ID not in e["event_properties"] for e in receiver.events)

    page.evaluate(INSERT, PRIVATE)
    grant(3)
    until(page, lambda: any(t == 2 for _, t in receiver.frames), "SDK did not upload a full snapshot")
    page.evaluate(INSERT, PRIVATE)
    open_panel()
    check_path(screen, panel, screen, panel)
    until(page, lambda: any(REPLAY_ID in p for p in receiver.properties("control_activated")),
          "No event linked to replay")
    # Simulate switching away. The SDK flushes pending mutations on blur.
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    until(page, lambda: any(t == 3 for _, t in receiver.frames), "SDK did not upload incremental events")
    links = {key for key, _ in receiver.frames}
    assert len(links) == 1 and len(receiver.properties("replay_started")) == 1
    assert len(receiver.properties("service_opened")) == 1, "Upgrading consent reopened the page"
    for event in receiver.events:
        props = event["event_properties"]
        if REPLAY_ID in props:
            assert props[REPLAY_ID] in links
            assert props[REPLAY_ID] == f'{event["device_id"]}/{event["session_id"]}'
    assert len({e["insert_id"] for e in receiver.events}) == len(receiver.events)

    grant(0)
    count = len(receiver.calls)
    close_panel()
    assert not page.evaluate("__client.record('service_opened')")
    page.wait_for_timeout(350)
    assert len(receiver.calls) == count, "Traffic after withdrawal"
    assert page.evaluate("typeof ProductReplay === 'object' && !Object.keys(ProductReplay.properties()).length")

    page.evaluate("marker => history.replaceState(null, '', '?invite=' + marker + '#match=' + marker)", PRIVATE)
    grant(3)
    open_panel()
    until(page, lambda: len(receiver.calls) > count, "Expected a sanitized event at a private URL")
    page.wait_for_timeout(350)
    assert set(receiver.calls[count:]) == {"api2.amplitude.com"}, "Replay started on a private URL"
    assert REPLAY_ID not in receiver.events[-1]["event_properties"]
    assert receiver.events[-1]["device_id"] != receiver.events[0]["device_id"], "Consent reused an old session"
    page.evaluate("window.__member = null; __client.reset()")
    count = len(receiver.calls)
    close_panel()
    assert not page.evaluate("__client.record('service_opened')")
    page.wait_for_timeout(200)
    assert len(receiver.calls) == count, "Traffic after logout"
    assert not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified consent, isolated HTTP V2, screen transitions, taps, masked replay, private URL and logout")


def guest_entry(browser, query=""):
    # Follow a real first visit from the public route. No patched identity or SDK
    # hooks, and the receiver terminates every request locally.
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    base = ORIGIN + SCOPE
    page.goto(base + query)
    page.evaluate("document.fonts.ready")
    ui = GuestConsent(page)
    sms = query == "?via=sms"
    if query and not sms:
        # A private or unrecognised route keeps the inline invitation only.
        launch = page.locator('#creator [data-do=usageSetup]' if GOLF else '#baroInviteSetup')
        launch.wait_for()
        assert not ui.dialog.count() and page.url == base + query
        assert launch.evaluate("""button => {
            const b = button.getBoundingClientRect()
            return b.top >= 0 && b.bottom <= innerHeight &&
                button.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2))
        }"""), "Inline opt-in is hidden or covered"
        launch.tap()
        ui.check_unselected()
        ui.finish("close")
        assert not receiver.calls and not receiver.errors
        context.close()
        return
    ui.check_unselected()
    assert ui.stats.evaluate("""input => {
        const target = input.closest('label') || input
        const b = target.getBoundingClientRect()
        return b.top >= 0 && b.bottom <= innerHeight &&
            target.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2))
    }"""), "First opt-in is hidden or covered"
    ui.stats.tap()
    assert ui.stats.is_checked() and not ui.both.is_checked() and ui.link.is_disabled()
    assert not ui.replay.is_checked() and not ui.engage.is_checked()
    assert not receiver.calls, "Traffic while only drafting consent"
    ui.save()
    until(page, lambda: receiver.properties("screen_viewed"), "Missing first guest screen")
    assert page.url == base
    assert receiver.properties("screen_viewed")[0]["screen_id"] == ("creator" if GOLF else "home")
    assert not receiver.properties("control_activated"), "Consent controls must remain private"
    page.tap('[data-do=induction]' if GOLF else 'a[href="#exercises"]')
    until(page, lambda: len(receiver.properties("screen_viewed")) == 2, "Missing first navigation")
    assert len(receiver.properties("service_opened")) == len(receiver.properties("session_started")) == 1
    action, = receiver.properties("control_activated")
    assert action["action_id"] == ("do:induction" if GOLF else "route:exercises")
    assert len({e["device_id"] for e in receiver.events}) == 1
    for event in receiver.events:
        props = event["event_properties"]
        assert props["visitor_type"] == "guest" and props["entry_type"] == ("sms_link" if sms else "unmarked")
        assert "user_id" not in event and "via=" not in json.dumps(event)
    assert not receiver.errors and set(receiver.calls) == {"api2.amplitude.com"}, receiver.errors
    context.close()
    print(SERVICE, "verified voluntary guest entry and first action", "SMS" if sms else "plain")


def guest_controls(browser, legacy):
    # Keep both the production identity provider and the app's actual preferences
    # controls. The mock project disables Replay despite opting in on this device.
    context = browser.new_context(service_workers="block", viewport={"width": 320, "height": 568},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    if GOLF:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    # Both old formats represent a valid local grant, for the previous terms only.
    config = ROOT / ("assets/portfolio.js" if GOLF else "vendor/account/config.js")
    key = re.search(r"projectKey: '([a-f0-9]{32})', region: 'US'", config.read_text())[1]
    check_key(key)
    if legacy == 2:
        old = f"'US:{key}:replay'"
    else:
        app = 'golf' if GOLF else 'baro'
        old = f"""JSON.stringify({{
            golf: 0, baro: 0, link: false, ['{app}']: 7, projects: {{'{app}': 'US:{key}'}},
            time: Date.now(), version: '20261216', revision: 0, dirty: false, age: true, overseas: true
        }})"""
    page.add_init_script(f"sessionStorage.setItem('{SERVICE}.analytics.v{legacy}.visit', {old})")
    page.goto(ORIGIN + SCOPE)
    ui = GuestConsent(page)
    ui.check_unselected()
    assert not receiver.calls, "Legacy consent was reused"
    if legacy == 2:
        ui.finish("decline")
        page.reload()
        page.evaluate("document.fonts.ready")
        assert not ui.dialog.count(), "A declined invitation reappeared on reload"
        ui.open_settings()
        ui.check_unselected()
        assert not receiver.calls and not receiver.errors
        context.close()
        return
    ui.both.tap()
    assert ui.link.is_enabled() and not ui.link.is_checked()
    ui.link.tap()
    ui.stats.tap()
    assert ui.link.is_disabled() and not ui.link.is_checked()
    ui.options()
    ui.replay.tap()
    ui.engage.tap()
    assert ui.stats.is_checked() and ui.replay.is_checked() and ui.engage.is_checked()
    ui.step("overseas").tap()
    assert ui.step("accept").is_disabled(), "Transfer alone must not enable collection"
    ui.step("age").tap()
    assert ui.step("accept").is_enabled()
    assert not receiver.calls, "Traffic before saving"
    ui.finish("close")
    ui.open_settings()
    ui.check_unselected()
    ui.finish("decline")
    ui.open()
    assert not receiver.calls and not receiver.errors, "Traffic before explicit acceptance"
    assert not ui.stats.is_checked() and ui.replay.is_disabled() and ui.engage.is_disabled()
    ui.stats.tap()
    ui.save()
    until(page, lambda: receiver.properties("service_opened"), "Guest could not enable analytics")
    assert set(receiver.calls) == {"api2.amplitude.com"}
    ui.open()
    ui.options()
    assert ui.stats.is_checked() and not ui.replay.is_checked()
    ui.replay.tap()
    assert set(receiver.calls) == {"api2.amplitude.com"}
    ui.save()
    until(page, lambda: "sr-client-cfg.amplitude.com" in receiver.calls, "Guest could not enable replay")
    page.wait_for_timeout(450)
    assert not receiver.properties("replay_started") and not receiver.frames
    assert len(receiver.properties("service_opened")) == 1
    assert len({(e["device_id"], e["session_id"]) for e in receiver.events}) == 1
    assert not receiver.properties("control_activated"), "Changes in consent controls were tracked"
    assert all(REPLAY_ID not in e["event_properties"] for e in receiver.events)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    ui.open()
    ui.options()
    assert ui.replay.is_checked() and not ui.engage.is_checked()
    ui.finish("decline")
    count = len(receiver.calls)
    ui.open()
    assert not ui.stats.is_checked() and ui.replay.is_disabled() and ui.engage.is_disabled()
    ui.finish("close")
    ui.leave_settings()
    page.wait_for_timeout(250)
    assert len(receiver.calls) == count and not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified guest opt-in, remote disable and withdrawal at 320px")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                      args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            guest_entry(chromium)
            guest_entry(chromium, "?via=sms")
            guest_entry(chromium, "?via=sms&extra=" + PRIVATE)
            guest_controls(chromium, 2)
            guest_controls(chromium, 3)
            exercise(chromium)
        finally:
            chromium.close()
