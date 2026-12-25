"""Exercise the engagement bridge in Chromium, with every request served locally.

The normal run uses controllable SDK doubles. AMPLITUDE_SDK_DIR selects uncompressed
CDN builds staged as web.js and gs.js instead. Neither mode publishes any data.
"""
import json
import os
import re
import sys
from base64 import b64decode
from pathlib import Path
from shutil import which
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
from capture import CONFIG, ENDPOINT, GOLF, MEMBER, ORIGIN, PRIVATE, SCOPE, SERVICE, ConsentForm, Receiver, check_key, until

SDK_DIR = os.environ.get("AMPLITUDE_SDK_DIR")
WEB = re.compile(r"https://cdn\.amplitude\.com/script/([a-f0-9]{32})\.experiment\.js")
GUIDES = "https://cdn.amplitude.com/engagement-browser/prod/index.min.js.gz"
IMPRESSION = "$impression"
EXPOSURE = "$exposure"
VIEW = "[Guides-Surveys] Guide Viewed"
# The doubles retain the callbacks deliberately. A delayed callback must not track
# a previous user's events once the consent scope or current page changes.
WEB_DOUBLE = """
(() => {
  const qa = window.engagementTest
  qa.initial = window.experimentConfig?.consentOptions?.consentStatus
  window.webExperiment = {
    isStub: true,
    isRunning: false,
    setConsentStatus(status) {
      qa.status = status
      this.isRunning = status === 'granted'
      if (this.isRunning) {
        // Like the official deferred client, read the integration on grant.
        const { getUser, track } = window.experimentIntegration
        this.isStub = false
        qa.starts++
        qa.webUser = getUser()
        qa.getUser = getUser
        qa.impression = (variant = 'B') => track({eventType:'$impression', eventProperties:{
          flag_key:'cta', variant, metadata:{url:'SensitiveMarker391'}
        }})
        qa.exposure = (variant = 'B') => track({eventType:'$exposure', eventProperties:{
          flag_key:'qa_treatment', variant, metadata:{url:'SensitiveMarker391'}
        }})
      }
    },
    revertVariants() { qa.reverts++ },
    applyVariants() {},
    trackEvent(name, props) {
      qa.forwarded.push(name)
      qa.webViews?.push(props.screen_id)
    }
  }
})()
"""
GS_DOUBLE = """
(() => {
  const qa = window.engagementTest
  const gs = window.engagement || {}
  gs._analytics = {hasBooted:false}
  gs.boot = async options => {
    qa.boots++
    if (qa.waitForBoot) await qa.waitForBoot
    qa.gsUser = typeof options.user === 'function' ? options.user() : options.user
    qa.guide = () => options.integrations[0].track({
      event_type:'[Guides-Surveys] Guide Viewed',
      event_properties:{
        '[Guides-Surveys] Key':'tutorial',
        '[Guides-Surveys] Page':{title:'SensitiveMarker391'}
      }
    })
    gs._analytics.hasBooted = true
  }
  gs.disable = () => { qa.disabled = true }
  gs.enable = () => { qa.disabled = false }
  gs.shutdown = () => { qa.stops++; gs._analytics.hasBooted = false }
  gs.forwardEvent = event => {
    qa.forwarded.push(event.event_type)
    qa.views.push(event.event_properties.screen_id)
    qa.guideEvents?.push(event)
  }
  window.engagement = gs
})()
"""
# No campaign targeting, guide responses or remote page mutations in the sandbox.
GS_DATA = {
    "config": {"organization": {}, "themes": [], "nudges": []},
    "state": {"nudgeInteractions": {}},
    "decide": {},
    "resource_center": {"themes": [], "resourceCenters": []},
}


class EngagementReceiver(Receiver):
    def __init__(self, *, guest=True):
        super().__init__(guest=guest)
        self.scripts = []
        self.resources = []
        self.phase = "browser startup"

    def diagnostics(self):
        # Never print a page exception, URL, server value or account identifier.
        flags = {"webScript": "web" in self.scripts, "guideScript": "gs" in self.scripts,
                 "config": "config" in self.resources, "state": "state" in self.resources,
                 "decide": "decide" in self.resources, "rejected": bool(self.errors)}
        return " ".join(f"{key}={int(value)}" for key, value in flags.items())

    def intercept(self, route):
        try:
            return self.serve(route)
        except Exception:
            # Playwright can print the full URL for unhandled network errors.
            self.errors.append("Request contract violation")
            route.abort()

    def serve(self, route):
        req = route.request
        url = urlsplit(req.url)
        if req.url.startswith((ORIGIN + SCOPE, CONFIG, "https://firestore.googleapis.com/v1/")) or req.url == ENDPOINT:
            return super().intercept(route)
        assert PRIVATE not in unquote(req.url) + json.dumps(req.headers)
        headers = {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "GET",
                   "Access-Control-Allow-Headers": req.headers.get("access-control-request-headers", "*")}
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers)
        match = WEB.fullmatch(req.url)
        if match or req.url == GUIDES:
            assert req.method == "GET" and req.resource_type == "script"
            if match:
                assert "referer" not in req.headers
                check_key(match.group(1))
            name = "web" if match else "gs"
            self.scripts.append(name)
            source = (WEB_DOUBLE if match else GS_DOUBLE) if not SDK_DIR else (
                Path(SDK_DIR) / (name + ".js")).read_text()
            return route.fulfill(body=source, content_type="text/javascript", headers=headers)
        if req.method == "GET" and url.hostname == "gs.amplitude.com" and url.path.startswith("/sdk/v1/"):
            resource = url.path.removeprefix("/sdk/v1/")
            assert resource in GS_DATA
            check_key(req.headers["authorization"].removeprefix("Api-Key "))
            if "x-amp-user" in req.headers:
                user = json.loads(b64decode(req.headers["x-amp-user"]))
                assert PRIVATE not in json.dumps(user)
                assert "user_id" not in user and user["device_id"] == self.events[0]["device_id"]
            self.resources.append(resource)
            return route.fulfill(json=GS_DATA[resource], headers=headers)
        if req.method == "GET" and req.url == "https://flag.lab.amplitude.com/sdk/v2/flags?delivery_method=web":
            self.resources.append("web_flags")
            return route.fulfill(json=[], headers=headers)
        if url.hostname in {"api.lab.amplitude.com", "flag.lab.amplitude.com"}:
            # The v65 flag client evaluates remotely. The capture receiver checks its contract.
            return super().intercept(route)
        self.errors.append("Unexpected network request")
        route.abort()


def exercise(browser, receiver):
    context = browser.new_context(service_workers="block", viewport={"width": 320, "height": 568},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda _: receiver.errors.append("Browser script error"))
    page.on("console", lambda msg: receiver.errors.append("Content Security Policy violation")
            if msg.type == "error" and "content security policy" in msg.text.lower() else None)
    page.add_init_script("window.engagementTest = {starts:0, reverts:0, boots:0, stops:0, forwarded:[], views:[], webViews:[]}")
    if GOLF:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    ui = ConsentForm(page)

    def home():
        ui.leave_settings()
        page.locator('.club-main' if GOLF else '#view[data-r="home"]').wait_for()

    receiver.phase = "guest pilot"
    page.goto(ORIGIN + SCOPE)
    page.evaluate("document.fonts.ready")
    tag = page.locator('head > script#amplitude-web-experiment')
    assert tag.count() == 1 and all(tag.get_attribute(attr) is None for attr in ("type", "async", "defer"))
    check_key(WEB.fullmatch(tag.get_attribute("src")).group(1))
    assert tag.get_attribute("referrerpolicy") == "no-referrer"
    assert page.evaluate("""service => window.experimentConfig?.instanceName === service &&
        experimentConfig.consentOptions?.consentRequired === true &&
        experimentConfig.consentOptions.consentStatus === "denied" &&
        window.webExperiment?.isStub === true && !webExperiment.isRunning &&
        typeof webExperiment.setConsentStatus === "function" """, SERVICE)
    assert receiver.scripts == ["web"] and not receiver.errors
    ui.check_unselected()
    ui.decline()
    ui.back()
    ui.prepare()
    ui.marketing.tap()
    assert ui.step("accept").is_disabled()
    page.wait_for_timeout(300)
    assert receiver.scripts == ["web"] and not receiver.resources and not receiver.calls
    assert page.evaluate("webExperiment.isStub === true && !webExperiment.isRunning")
    if GOLF:
        assert not page.locator("#popup[open] #signup-guide").count()
    ui.marketing.tap()
    assert ui.step("accept").is_enabled()
    ui.finish("accept")
    until(page, lambda: receiver.properties("service_opened"), "Missing guest event")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if GOLF:
        from capture import dismiss_signup_guide
        receiver.phase = "guest signup guide"
        until(page, lambda: receiver.properties("signup_guide_viewed"), "Missing guest guide view")
        assert receiver.scripts == ["web"] and not receiver.resources, "Engagement started on the signup guide"
        assert page.evaluate("webExperiment.isStub === true && !webExperiment.isRunning")
        dismiss_signup_guide(page)
        until(page, lambda: receiver.properties("signup_guide_dismissed"), "Missing guest guide dismissal")
        assert len(receiver.properties("signup_guide_viewed")) == len(receiver.properties("signup_guide_dismissed")) == 1
        assert not receiver.properties("signup_guide_started")
        page.wait_for_timeout(300)
        assert receiver.scripts == ["web"] and not receiver.resources, "Engagement started on a private screen"
        assert page.evaluate("webExperiment.isStub === true && !webExperiment.isRunning")
        page.locator('[data-do="begin"]').tap()
    receiver.phase = "safe screen SDK load"
    until(page, lambda: len(receiver.scripts) >= 2, "Missing SDK scripts")
    assert sorted(receiver.scripts) == ["gs", "web"]
    assert page.locator('head script[src*="cdn.amplitude.com/script/"]').count() == 1
    receiver.phase = "Web Experiment grant"
    page.wait_for_function("() => window.webExperiment?.isRunning === true")
    receiver.phase = "Guides & Surveys boot"
    if SDK_DIR:
        until(page, lambda: {"config", "state"}.issubset(receiver.resources), "Missing SDK config or state")
        page.wait_for_function("() => window.engagement?._analytics?.hasBooted === true")
    else:
        page.wait_for_function("() => engagementTest.boots === 1 && engagementTest.starts === 1")
        assert page.evaluate("engagementTest.initial === 'denied' && engagementTest.status === 'granted'")
        assert page.evaluate("""id => [engagementTest.webUser, engagementTest.gsUser].every(
            user => user?.device_id === id && !user.user_id)""", receiver.events[0]["device_id"])
        receiver.phase = "native event privacy"
        assert page.evaluate("engagementTest.impression()") is True
        assert page.evaluate("engagementTest.impression()") is True  # identical exposure
        assert page.evaluate("engagementTest.exposure()") is True
        assert page.evaluate("engagementTest.exposure()") is True
        page.evaluate("engagementTest.guide()")
        until(page, lambda: all(receiver.properties(e) for e in (IMPRESSION, EXPOSURE, VIEW)), "Missing native events")
        impression, = receiver.properties(IMPRESSION)
        exposure, = receiver.properties(EXPOSURE)
        viewed, = receiver.properties(VIEW)
        assert viewed["screen_id"] == impression["screen_id"] == exposure["screen_id"] == "home"
        assert impression["flag_key"] == "cta" and impression["variant"] == "B" and "metadata" not in impression
        assert exposure["flag_key"] == "qa_treatment" and exposure["variant"] == "B" and "metadata" not in exposure
        assert viewed["[Guides-Surveys] Key"] == "tutorial" and "[Guides-Surveys] Page" not in viewed
        receiver.phase = "return to the same participating session from the back-forward cache"
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}))")
        assert page.evaluate("Object.keys(engagementTest.getUser()).length === 0")
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))")
        page.wait_for_function("() => !!engagementTest.getUser().device_id")
        assert page.evaluate("engagementTest.webUser.device_id === engagementTest.getUser().device_id")
        receiver.phase = "idempotent activation"
        page.evaluate("""() => {
            window.dispatchEvent(new Event('pageshow'))
            window.dispatchEvent(new Event('pageshow'))
        }""")
        page.wait_for_timeout(250)
        assert page.evaluate("engagementTest.boots === 1 && engagementTest.starts === 1")
        assert page.evaluate("engagementTest.forwarded.filter(x => x === 'screen_viewed').length === 2")
        assert not page.evaluate("names => engagementTest.forwarded.some(x => names.includes(x))", [IMPRESSION, EXPOSURE, VIEW])
        assert len(receiver.properties(IMPRESSION)) == len(receiver.properties(EXPOSURE)) == 1
    assert sorted(receiver.scripts) == ["gs", "web"] and not receiver.errors
    assert page.locator('head script[src*="cdn.amplitude.com/script/"]').count() == 1
    assert not page.evaluate("Boolean(window.amplitude?.init)")
    receiver.phase = "Analytics singleton"
    views = "[Amplitude] Page Viewed"
    clicks = "[Amplitude] Element Clicked"
    until(page, lambda: any(p["screen_id"] == "home" for p in receiver.properties(views)), "No home page view")
    # Probe a real tap without changing the view while both SDKs are active.
    page.evaluate("""() => {
        const probe = document.createElement('button')
        probe.id = 'qa-engagement-click'
        probe.textContent = 'QA'
        probe.style.cssText = 'position:fixed;top:10px;left:10px;z-index:2147483647'
        document.body.append(probe)
    }""")
    before = len(receiver.properties(clicks))
    page.tap("#qa-engagement-click")
    until(page, lambda: len(receiver.properties(clicks)) > before, "No auto-captured tap")
    page.wait_for_timeout(300)
    assert len(receiver.properties(clicks)) == before + 1
    assert sum(p["screen_id"] == "home" for p in receiver.properties(views)) == 1
    page.evaluate("document.getElementById('qa-engagement-click').remove()")
    receiver.phase = "revoke engagement"
    ui.open_settings()
    ui.check_settings()
    if not SDK_DIR:
        # Test retained callbacks before withdrawal, on the protected settings screen.
        page.evaluate("engagementTest.impression('C'); engagementTest.exposure('C'); engagementTest.guide()")
        page.wait_for_timeout(150)
        assert len(receiver.properties(IMPRESSION)) == len(receiver.properties(EXPOSURE)) == len(receiver.properties(VIEW)) == 1
        receiver.phase = "return from private view"
        ui.finish("close")
        home()
        page.wait_for_timeout(350)
        assert page.evaluate("engagementTest.views.filter(Boolean).every(v => ['home','daily','weekly','exercises'].includes(v))")
        assert page.evaluate("""engagementTest.webViews.includes('home') && !engagementTest.webViews.some(v =>
            ['account','membership','settings','email_login','creator','signup_guide','pilot_notice'].includes(v))""")
        ui.open_settings()
        ui.check_settings()
    receiver.phase = "engagement withdrawal"
    ui.decline()
    page.wait_for_timeout(300)
    if receiver.page_loads == 1:
        sent = len(receiver.calls)
        ui.back()
        if not SDK_DIR:
            assert page.evaluate("""engagementTest.status === 'denied' && engagementTest.stops > 0
                                  && engagementTest.reverts > 0""")
            assert page.evaluate("Object.keys(engagementTest.getUser()).length === 0")
            page.evaluate("engagementTest.impression('D'); engagementTest.exposure('D'); engagementTest.guide()")
            page.wait_for_timeout(250)
            assert len(receiver.properties(IMPRESSION)) == len(receiver.properties(EXPOSURE)) == len(receiver.properties(VIEW)) == 1
            assert len(receiver.calls) == sent
            receiver.phase = "rejoin without reviving old assignments"
            ui.save()
            ui.open()
            assert ui.step("reload").is_visible()
            ui.check_settings()
            page.wait_for_timeout(250)
            assert page.evaluate("engagementTest.boots === 1"), "Engagement restarted on a private screen"
            ui.finish("close")
            home()
            page.wait_for_function("() => engagementTest.boots === 2 && engagementTest.disabled === false")
            assert page.evaluate("engagementTest.starts === 1 && engagementTest.status === 'denied'")
            ui.open_settings()
            receiver.phase = "revoke analytics"
            ui.decline()
            sent = len(receiver.calls)
        page.wait_for_timeout(250)
        assert len(receiver.calls) == sent
    else:
        # Reloading disposes all callbacks. The head tag returns to its denied stub.
        page.wait_for_load_state()
        ui.check_unselected()
        assert page.evaluate("webExperiment.isStub === true && !webExperiment.isRunning")
    assert sorted(receiver.scripts) == ["gs"] + ["web"] * receiver.page_loads and not receiver.errors
    context.close()


def training_return(browser, receiver):
    # Exercise the shipped ProductEngagement bridge with a delayed CDN double.
    # A trigger is not a guide impression.
    receiver.phase = "member training return before Guides & Surveys boot"
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda _: receiver.errors.append("Browser script error"))
        page.add_init_script("""
            Date.now = () => Date.parse('2026-12-15T11:00:00+09:00')
            window.ProductReplay = {start: async () => false, stop() {}}
            window.engagementTest = {starts:0, reverts:0, boots:0, stops:0, forwarded:[], views:[], guideEvents:[]}
            engagementTest.waitForBoot = new Promise(resolve => { engagementTest.finishBoot = resolve })
        """)
        page.goto(ORIGIN + SCOPE)
        page.evaluate("""uid => {
            window.__member = uid
            localStorage.setItem('gm-session', uid)
            __client.activate()
        }""", MEMBER)
        ConsentForm(page).save()
        page.tap("[data-do=begin]")
        page.wait_for_function("() => engagementTest.boots === 1 && engagementTest.starts === 1")
        trigger = "pilot_training_home_viewed"
        assert page.evaluate("Training.start(state, 0, Date.now() - 60000)")
        page.evaluate("actions.training(0)")
        page.tap("#training [data-do=trainClaim]:enabled")
        page.locator("#training .training-earned").wait_for()
        page.tap("#popup [data-do=close]")
        until(page, lambda: receiver.properties("training_claimed"), "No saved training claim")
        page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")
        assert not receiver.properties(trigger)
        receiver.phase = "late Guides & Surveys boot after training"
        page.evaluate("engagementTest.finishBoot()")
        until(page, lambda: receiver.properties(trigger), "Missing training trigger")
        page.evaluate("window.dispatchEvent(new Event('pageshow'))")
        page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")
        assert len(receiver.properties(trigger)) == 1
        # Each integration receives the trigger once, Analytics receives it once.
        assert page.evaluate("name => engagementTest.forwarded.filter(x => x === name).length", trigger) == 2
        assert page.evaluate("name => engagementTest.guideEvents.filter(e => e.event_type === name)", trigger) == [
            {"event_type": trigger,
             "event_properties": {"service": SERVICE, "schema_version": 1, "display_mode": "browser"}}]
        assert not receiver.properties(VIEW) and not receiver.errors


if __name__ == "__main__":
    receiver = EngagementReceiver()
    mode = "CDN artifacts" if SDK_DIR else "isolated contracts"
    try:
        with sync_playwright() as pw:
            chromium = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                          args=["--host-resolver-rules=MAP * ~NOTFOUND"])
            try:
                exercise(chromium, receiver)
                if SDK_DIR:
                    from editor import check_editor
                    receiver.phase = "Visual Editor and preview browser checks"
                    check_editor(chromium, EngagementReceiver)
                if GOLF and not SDK_DIR:
                    receiver = EngagementReceiver(guest=False)
                    training_return(chromium, receiver)
            finally:
                chromium.close()
    except Exception:
        product = "golfer-maker" if GOLF else "baro-align"
        print(f"::error title=Engagement QA::{product} {mode} failed at {receiver.phase} {receiver.diagnostics()}")
        raise SystemExit(1) from None
    print(SERVICE, mode, "verified engagement consent, SDK boot and shutdown")
