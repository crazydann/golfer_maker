"""Disposable Playwright guests. No real analytics or replay for test games."""

from collections import Counter


def capture_events(page, consent=True):
    """Keep the app's analytics calls in the page and send nothing.

    The app checks consent before it reports asynchronous results, so the
    stub also reports consent unless a test needs the real answer. Call it
    again after each reload: calls made while a page loads are not kept.
    """
    page.evaluate("""consent => {
        window.signals = []
        usage.record = async (...args) => { signals.push(args); return false }
        if (consent) usage.consent = () => true
    }""", consent)


def event_counts(page):
    """Count the captured analytics calls by event name."""
    return Counter(args[0] for args in page.evaluate("window.signals"))


def isolate_analytics(page):
    """Use the real consent dialog while keeping test traffic in this browser."""
    page.route("**/*.amplitude.com/**", lambda route: route.abort())
    page.add_init_script("""
        // The app can be controlled by its service worker after a PWA reload.
        // Stub the SDKs and stop external fetches before they reach the worker.
        if (window === window.top && location.origin === 'https://crazydann.github.io') {
            window.ProductReplay = {start: async () => false, stop() {}}
            window.ProductEngagement = {start: () => ({forward() {}, visible() {}})}
            const original = window.fetch.bind(window)
            window.fetch = async (resource, options) => {
                const url = new URL(resource?.url || resource, location.href)
                if (url.origin !== location.origin) throw Error('External request blocked by QA')
                return original(resource, options)
            }
        }
    """)


def guest_page(browser, **options):
    """Isolate gameplay from participation without granting any permissions."""
    page = browser.new_page(**options)
    page.route("**/*.amplitude.com/**", lambda route: route.abort())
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
