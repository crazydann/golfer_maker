"""Disposable Playwright guests. No real analytics or replay for test games."""

import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit


def fail_next_season_write(page):
    """Fail one game save without interrupting settings or authentication."""
    page.evaluate("""() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function(key, value) {
            if (this === localStorage && key === saveKey) {
                Storage.prototype.setItem = write
                throw new DOMException('Full', 'QuotaExceededError')
            }
            return write.call(this, key, value)
        }
    }""")


def emulator_document(route, page):
    """Allow only the two local Firebase emulators in the isolated test page."""
    url = urlsplit(route.request.url)
    if url.hostname not in ("127.0.0.1", "localhost") or url.scheme != "http":
        raise ValueError("Firebase emulator tests require a loopback server")
    # A fulfilled document has no network address in Chromium. Grant only the
    # test origin access to loopback. The request guard still checks both ports.
    if page.context.browser.browser_type.name == "chromium":
        page.context.grant_permissions(["local-network-access"], origin=f"http://{url.netloc}")
    response = route.fetch(max_redirects=0)
    assert response.ok
    body, count = re.subn(
        r'connect-src [^;"]+',
        "connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099",
        response.text(),
    )
    assert count == 1
    return route.fulfill(response=response, body=body)


def capture_events(page, consent=True):
    """Keep the app's analytics calls in the page and send nothing.

    The app checks consent before it reports asynchronous results, so the
    stub also reports consent unless a test needs the real answer. Call it
    again after each reload: calls made while a page loads are not kept.
    """
    page.evaluate("""consent => {
        window.signals = []
        usage.record = async (...args) => { signals.push(args); return false }
        if (consent) {
            usage.consent = () => true
            usage.deliveryReady = () => true
        }
    }""", consent)


def event_counts(page):
    """Count the captured analytics calls by event name."""
    return Counter(args[0] for args in page.evaluate("window.signals"))


def isolate_amplitude(page):
    """Serve only the approved head script locally, keeping all SDKs inert."""
    config = (Path(__file__).resolve().parents[1] / "assets/portfolio.js").read_text()
    key = re.search(r"projectKey: '([a-f0-9]{32})', region: 'US'", config)[1]

    def experiment(route):
        request = route.request
        assert request.method == "GET" and request.resource_type == "script"
        assert "referer" not in request.headers
        return route.fulfill(content_type="text/javascript", body="""
            window.webExperiment = {
                isStub: true, trackEvent() {},
                setConsentStatus(status) { this.isStub = status !== 'granted' }
            }
        """)

    page.route("**/*.amplitude.com/**", lambda route: route.abort())
    page.route(f"https://cdn.amplitude.com/script/{key}.experiment.js", experiment)


def isolate_analytics(page):
    """Use the real consent dialog while keeping test traffic in this browser."""
    isolate_amplitude(page)
    page.add_init_script("""
        // The app can be controlled by its service worker after a PWA reload.
        // Stub the SDKs and stop external fetches before they reach the worker.
        if (window === window.top && location.origin === 'https://crazydann.github.io') {
            // Do not create anonymous Firebase accounts during public URL QA,
            // even if the published service worker serves the JS directly.
            Object.defineProperty(window, 'GolfGuestEntry', {
                get: () => ({install() {}}), set() {}
            })
            window.ProductReplay = {start: async () => false, stop() {}}
            window.ProductEngagement = {start: () => ({forward() {}, visible() {}})}
            const original = window.fetch.bind(window)
            window.fetch = async (resource, options) => {
                const url = new URL(resource?.url || resource, location.href)
                // Published QA opts in to inspecting click payloads only.
                // Resolve locally, so even the live PWA never sends test taps.
                if (window.qaClicks && url.href === 'https://api2.amplitude.com/2/httpapi' &&
                    options?.method === 'POST') {
                    for (const { event_type, event_properties: p } of JSON.parse(options.body).events) {
                        if (event_type === 'pilot_notice_clicked') window.qaClicks.push(p.notice_target)
                        if (event_type === 'ui_clicked') window.qaClicks.push(p.action_id || p.click_target)
                    }
                    return new Response('{}', {status: 200})
                }
                if (url.origin !== location.origin) throw Error('External request blocked by QA')
                return original(resource, options)
            }
        }
    """)


def guest_page(browser, **options):
    """Isolate gameplay from participation without granting any permissions."""
    page = browser.new_page(**options)
    isolate_amplitude(page)
    page.add_init_script("""
        if (window === window.top && location.origin === 'https://crazydann.github.io' &&
            ['/golfer_maker/', '/golfer_maker/index.html'].includes(location.pathname)) {
            // These games advance the clock by days. Do not fabricate or
            // renew a 24h opt-in. Release and onboarding test the real dialog.
            let center
            Object.defineProperty(window, 'ConsentCenter', {
                get: () => center,
                set: api => { center = {...api, pending: () => false, open() {}} }
            })
        }
    """)
    return page


def drag_control(page, selector, dx, cancel=False):
    """Drag from the center of an on-screen control, using native pointer capture."""
    box = page.locator(selector).bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    if page.context.browser.browser_type.name == "chromium":
        # Playwright's high-level touchscreen supports taps only.
        session = page.context.new_cdp_session(page)

        def finger(event, points):
            session.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": points})

        try:
            finger("touchStart", [{"x": x, "y": y}])
            for i in range(1, 5):
                finger("touchMove", [{"x": x + dx * i / 4, "y": y}])
            finger("touchCancel" if cancel else "touchEnd", [])
        finally:
            session.detach()
    else:
        # WebKit has no CDP. Run the same pointer handlers with a mouse.
        assert not cancel, "Touch cancellation requires Chromium"
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y, steps=4)
        page.mouse.up()
