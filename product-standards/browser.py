"""Prove reviewed UI bindings with a real click in an isolated, offline test page."""
import json
from pathlib import Path
from shutil import which
from time import monotonic
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:8236"
ATTRIBUTES = {"do": "data-do", "id": "id", "analytics": "data-analytics-id", "action": "data-action"}
# Observe intent at the adapter boundary. Consent and sanitized delivery are
# checked separately in payload.test.mjs. This code never ships in the app.
PROBE = """
;(() => {
  const module = typeof GolfPortfolio !== 'undefined' ? GolfPortfolio : window.BaroPortfolio
  const method = module.start ? 'start' : 'create'
  const create = module[method]
  window.qaSignals = []
  module[method] = (...args) => {
    const client = create(...args)
    client.record = async name => { window.qaSignals.push(name); return false }
    return client
  }
})()
"""


def staged(relative):
    # Synthetic state for controls a fresh page cannot reach. Only the app's
    # own files under analytics/stages/ can stand in for one of its modules.
    path = (ROOT / relative).resolve()
    if not path.is_relative_to(ROOT / "analytics" / "stages") or not path.is_file():
        raise ValueError(f"{relative} must be a file in analytics/stages/")
    return path


def local_asset(route, serve=None):
    url = urlsplit(route.request.url)
    relative = unquote(url.path).lstrip("/") or "index.html"
    # A replacement can still import the original with a query string.
    if serve and not url.query and relative in serve:
        return route.fulfill(path=staged(serve[relative]))
    path = (ROOT / relative).resolve()
    if (url.scheme + "://" + url.netloc != ORIGIN or not path.is_relative_to(ROOT)
            or not path.is_file() or ".git" in path.relative_to(ROOT).parts):
        route.abort()
    elif path.name == "portfolio.js":
        route.fulfill(body=path.read_text(encoding="utf-8") + PROBE, content_type="text/javascript")
    else:
        route.fulfill(path=path)


def selector(key):
    kind, value = key.split(":", 1)
    if kind == "data":
        return f'[data-{value}]'
    if kind == "route":
        return f'a[href="#{value}"]'
    if kind not in ATTRIBUTES:
        raise ValueError(f"{key} needs a stable control ID or an explicit review exclusion")
    return f'[{ATTRIBUTES[kind]}="{value}"]'


def exercise(browser, key, binding, *, check_start=False):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    try:
        serve = binding.get("serve", {})
        context.route("**/*", lambda route: local_asset(route, serve))
        page = context.new_page()
        page.set_default_timeout(5000)
        page.goto(ORIGIN + "/")
        if "stage" in binding:
            page.evaluate(staged(binding["stage"]).read_text(encoding="utf-8"))
        for control in binding.get("before", []):
            page.locator(selector(control)).tap()
        page.evaluate("window.qaSignals.length = 0")
        page.locator(selector(key)).tap()
        name = binding["event"]
        if check_start:
            page.locator("#play #quit").wait_for()
        else:
            page.wait_for_function("name => window.qaSignals.includes(name)", arg=name)
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        count = page.evaluate("name => window.qaSignals.filter(n => n === name).length", name)
        expected = 0 if check_start else 1
        if count != expected:
            raise AssertionError(f"{key} expected {expected} {name}, observed {count}")
        print("Verified", key, "→", name, count)
    finally:
        context.close()


def capture_bindings(browser, bindings):
    """Run app-specific scenarios as one consenting guest in an offline context."""
    from capture import ConsentForm, ORIGIN, SCOPE, Receiver
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    try:
        receiver = Receiver(guest=True)
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        ConsentForm(page).save()
        for key, binding in bindings:
            exercise_capture(page, receiver, key, binding)
    finally:
        context.close()


def exercise_capture(page, receiver, key, binding):
    """Verify an allowlisted tap and its outcome on the actual HTTP V2 transport."""
    page.evaluate(staged(binding["stage"]).read_text(encoding="utf-8"), binding.get("scenario"))
    for control in binding.get("before", []):
        page.locator(selector(control)).tap()
    # A screen transition can happen during the click. The action must
    # retain the source screen even if the destination appears immediately.
    target = page.locator(selector(key))
    if "index" in binding:
        target = target.nth(binding["index"])
    target.wait_for()
    frames = "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    page.evaluate(frames)
    receiver.events.clear()
    target.tap()
    name = binding["event"]
    deadline = monotonic() + 5
    while not receiver.properties("control_activated") or not receiver.properties(name):
        if monotonic() > deadline or receiver.errors:
            raise AssertionError((key, name, [e["event_type"] for e in receiver.events], receiver.errors))
        page.wait_for_timeout(50)
    page.evaluate(frames)
    taps = receiver.properties("control_activated")
    assert [(p["action_id"], p["screen_id"]) for p in taps] == [(key, binding["screen"])], (key, taps)
    assert len(receiver.properties(name)) == 1, (key, name, receiver.properties(name))
    assert not receiver.errors, (key, receiver.errors)
    print("Verified HTTP V2", binding["screen"], key, "→", name)


def main():
    reviewed = json.loads((ROOT / "analytics/components.json").read_text(encoding="utf-8"))["reviewed"]
    bindings = [(key, entry) for controls in reviewed.values()
                for key, entry in controls.items() if "event" in entry]
    service = json.loads((ROOT / "analytics/events.json").read_text(encoding="utf-8"))["service"]
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"))
        try:
            if service == "baro-align":
                exercise(browser, "data:start", {"event": "workout_completed"}, check_start=True)
            captures = [(key, entry) for key, entry in bindings if "screen" in entry]
            if captures:
                capture_bindings(browser, captures)
            for key, entry in bindings:
                if "screen" not in entry:
                    exercise(browser, key, entry)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
