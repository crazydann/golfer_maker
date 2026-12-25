"""Exercise the bundled Replay transport without forwarding any requests."""
import gzip
import json
from hashlib import sha256
from pathlib import Path
from shutil import which
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "product-standards"))
from capture import (CONFIG, ConsentForm, GOLF, ORIGIN, PUBLIC_LABEL, REPLAY_ID, Receiver, SCOPE, UPLOAD,
                     add_probe, dismiss_signup_guide, until)


class SnapshotReceiver(Receiver):
    def __init__(self, *, held=False, failures=1):
        super().__init__(guest=True, capture_guest=True, production=held)
        self.failures = failures
        self.snapshots = []
        self.disabled = False
        self.pause_retry = False
        self.waiting = []

    def intercept(self, route):
        request = route.request
        if request.method == "POST" and request.url.startswith(UPLOAD) and "type=replay" in request.url:
            data = request.post_data_buffer
            if request.headers.get("content-encoding") == "gzip":
                data = gzip.decompress(data)
            for raw in json.loads(data)["events"]:
                if json.loads(raw)["type"] == 2:
                    self.snapshots.append(sha256(data).digest())
                    if self.disabled:
                        header = "X-Session-Replay-Event-Skipped"
                        route.fulfill(status=200, headers={"Access-Control-Allow-Origin": ORIGIN,
                                                          "Access-Control-Expose-Headers": header, header: "4005"})
                        return
                    if self.pause_retry and len(self.snapshots) == 2:
                        self.waiting.append(route)
                        return
                    if len(self.snapshots) <= self.failures:
                        route.fulfill(status=503, headers={"Access-Control-Allow-Origin": ORIGIN})
                        return
        super().intercept(route)


def ordinary_retry(browser, recover):
    """A retry in flight must hold both normal batches and hidden-tab flushes."""
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = SnapshotReceiver()
        receiver.pause_retry = True
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        add_probe(page)
        ConsentForm(page).save()
        until(page, lambda: receiver.waiting and receiver.properties("replay_started"), "No ordinary retry")
        assert len(receiver.snapshots) == 2 and receiver.snapshots[0] == receiver.snapshots[1]
        page.evaluate("""() => {
            const node = document.createElement('span')
            node.textContent = 'DuringSnapshotRetry'
            document.body.append(node)
        }""")
        # Let the MutationObserver see the change before the hide flush.
        page.evaluate("""() => {
            Object.defineProperty(document, 'hidden', {configurable: true, value: true})
            Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'})
            document.dispatchEvent(new Event('visibilitychange'))
        }""")
        page.wait_for_timeout(700)
        assert not receiver.frames and not receiver.properties("replay_snapshot_sent")
        request, = receiver.waiting
        if recover:
            Receiver.intercept(receiver, request)
            until(page, lambda: "DuringSnapshotRetry" in receiver.additions, "Buffered change lost")
            until(page, lambda: receiver.properties("replay_snapshot_sent"), "No snapshot acceptance")
            assert PUBLIC_LABEL in receiver.snapshot and not receiver.properties("replay_unavailable")
            assert next(t for _, t in receiver.frames if t in (2, 3)) == 2
        else:
            request.fulfill(status=503, headers={"Access-Control-Allow-Origin": ORIGIN})
            until(page, lambda: receiver.properties("replay_unavailable"), "Missing terminal failure")
            page.evaluate("""() => {
                document.body.append(document.createTextNode('AfterSnapshotFailure'))
                window.dispatchEvent(new Event('blur'))
            }""")
            page.wait_for_timeout(800)
            assert not receiver.frames and not receiver.properties("replay_snapshot_sent")
            assert page.evaluate("Object.keys(ProductReplay.properties()).length") == 0
            assert len(receiver.properties("replay_unavailable")) == 1
        assert len(receiver.snapshots) == 2 and not receiver.errors, receiver.errors
        print("PASS ordinary snapshot", "recovered" if recover else "exhausted")


def exercise(browser, withdraw):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = SnapshotReceiver()
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(ORIGIN + SCOPE)
    add_probe(page)
    assert not receiver.calls and not receiver.snapshots
    if withdraw:
        # End the guest grant after the failure but before the SDK's retry.
        page.evaluate("""() => {
            const original = window.fetch
            window.fetch = async (...args) => {
                const response = await original(...args)
                if (response.status === 503) usage.clearGuest()
                return response
            }
        }""")
    ConsentForm(page).save()
    until(page, lambda: receiver.snapshots, "Missing initial Replay upload")
    if withdraw:
        until(page, lambda: page.evaluate("!usage.consent()"), "Guest grant still live")
        page.wait_for_timeout(1300)
        assert len(receiver.snapshots) == 1 and not receiver.frames
        assert not receiver.properties("replay_snapshot_sent")
    else:
        until(page, lambda: PUBLIC_LABEL in receiver.snapshot, "Lost snapshot after a transient failure")
        until(page, lambda: receiver.properties("replay_started"), "No recording signal")
        page.evaluate("""() => {
            const node = document.createElement('span')
            node.textContent = 'LastVisibleAction'
            document.body.append(node)
        }""")
        page.evaluate("""() => {
            Object.defineProperty(document, 'hidden', {configurable: true, value: true})
            Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'})
            document.dispatchEvent(new Event('visibilitychange'))
        }""")
        until(page, lambda: "LastVisibleAction" in receiver.additions, "Hidden tab lost pending frames")
        assert len(receiver.snapshots) == 2 and receiver.snapshots[0] == receiver.snapshots[1]
        until(page, lambda: receiver.properties("replay_snapshot_sent"), "No accepted snapshot signal")
        start, = receiver.properties("replay_started")
        sent, = receiver.properties("replay_snapshot_sent")
        assert sent[REPLAY_ID] == start[REPLAY_ID]
        assert sent["duration_band"] in ("under_1s", "1_to_3s", "3_to_10s", "10s_plus")
        assert {link for link, _ in receiver.frames} == {start[REPLAY_ID]}
    assert not receiver.errors, receiver.errors
    context.close()
    print("PASS", "withdrawal cancels Replay retry" if withdraw else "retry same snapshot, then send last hidden frames")


def slow_policy(browser, enabled, transient=False):
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = Receiver(guest=True, capture_guest=enabled, heatmaps=True)
        waiting = []

        def intercept(route):
            if route.request.url.startswith(CONFIG) and route.request.method == "GET":
                waiting.append(route)
            else:
                receiver.intercept(route)

        context.route("**/*", intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.goto(ORIGIN + SCOPE)
        ConsentForm(page).save()
        until(page, lambda: waiting and receiver.properties("service_opened"), "No policy request")
        page.wait_for_timeout(1800)
        assert not receiver.frames and not receiver.interactions and not receiver.properties("replay_started")
        assert not receiver.properties("replay_unavailable"), "SDK raced the policy lookup"
        request, = waiting
        if transient:
            request.fulfill(status=503, headers={"Access-Control-Allow-Origin": ORIGIN})
            until(page, lambda: len(waiting) == 2, "Missing policy retry")
            assert not receiver.frames and not receiver.properties("replay_started")
            request = waiting[-1]
        receiver.intercept(request)
        if enabled:
            until(page, lambda: receiver.properties("replay_snapshot_sent") and
                  receiver.properties("replay_started"), "Slow policy lost first snapshot")
            assert receiver.frames and len(receiver.properties("replay_started")) == 1
        else:
            until(page, lambda: receiver.properties("replay_unavailable"), "Kill switch ignored")
            assert not receiver.frames and not receiver.interactions and not receiver.properties("replay_started")
        assert len(waiting) == (2 if transient else 1) and not receiver.errors, receiver.errors
        print("PASS delayed policy", "retry" if transient else "enabled" if enabled else "disabled")


def held_notice(browser, outcome):
    """Only the post-consent recorder may await remote policy."""
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = SnapshotReceiver(held=True, failures=2 if outcome == "exhausted" else 1)
        receiver.disabled = outcome == "disabled"
        waiting = []

        def intercept(route):
            if route.request.url.startswith(CONFIG) and route.request.method == "GET":
                waiting.append(route)
            else:
                receiver.intercept(route)

        context.route("**/*", intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        assert not page.evaluate("!!window.ProductReplay"), "Recorder loaded before participation"
        form = ConsentForm(page)
        form.prepare()
        assert not waiting and not receiver.snapshots and not receiver.interactions
        assert not page.evaluate("!!window.ProductReplay")
        form.finish("accept")
        until(page, lambda: waiting and receiver.properties("service_opened"), "Missing policy after joining")
        if outcome not in ("exhausted", "disabled"):
            # Switch views before policy, without uploading any coordinates.
            dismiss_signup_guide(page)
            if GOLF:
                page.tap("[data-do=begin]")
            routes = [("[data-do=schedule]", "daily"), ("[data-do=weekTab]", "weekly")] if GOLF else [
                ('#tabs [data-r=exercises]', "exercises"), ('#tabs [data-r=home]', "home")]
            for button, view in routes:
                page.tap(button)
                until(page, lambda: any(e["screen_id"] == view for e in receiver.properties("screen_viewed")),
                      "Missing view " + view)
        assert not receiver.interactions and not receiver.snapshots and not receiver.frames
        assert not any(REPLAY_ID in e["event_properties"] for e in receiver.events)
        request, = waiting
        if outcome == "denied":
            request.fulfill(json={"configs": {"sessionReplay": {
                "sr_sampling_config": {"capture_enabled": False, "sample_rate": 0}}}},
                headers={"Access-Control-Allow-Origin": ORIGIN})
        else:
            receiver.intercept(request)
        if outcome == "recovered":
            until(page, lambda: receiver.properties("replay_snapshot_sent"), "Held retry not accepted")
            # Before policy confirmation there was no recorder. Exercise
            # both views again now and verify only these taps are recorded.
            taps = ["[data-do=dayTab]", "[data-do=weekTab]"] if GOLF else [button for button, _ in routes]
            for button in taps:
                page.tap(button)
                page.wait_for_timeout(240)
            until(page, lambda: sum(e["type"] == "click" for e in receiver.interactions) >= 2,
                  "Missing authorized public taps after confirming Replay")
            assert len(receiver.snapshots) == 2 and receiver.snapshots[0] == receiver.snapshots[1]
            start, = receiver.properties("replay_started")
            sent, = receiver.properties("replay_snapshot_sent")
            assert sent[REPLAY_ID] == start[REPLAY_ID]
            assert {link for link, _ in receiver.frames} == {start[REPLAY_ID]}
            clicks = [e["pageUrl"] for e in receiver.interactions if e["type"] == "click"]
            paths = ("daily", "weekly") if GOLF else ("", "exercises")
            assert sorted(clicks) == [ORIGIN + SCOPE + path for path in paths], clicks
        else:
            until(page, lambda: receiver.properties("replay_unavailable"), "No recording failure signal")
            page.wait_for_timeout(800)
            assert len(receiver.snapshots) == {"denied": 0, "disabled": 1, "exhausted": 2}[outcome]
            assert not receiver.interactions and not receiver.frames and not receiver.properties("replay_snapshot_sent")
            assert len(receiver.properties("replay_unavailable")) == 1
            if outcome == "denied":
                assert not receiver.properties("replay_started")
                assert not any(REPLAY_ID in e["event_properties"] for e in receiver.events)
            else:
                # The authorized recorder starts before the first POST. As in
                # ordinary_retry, a failed snapshot must retire that recorder.
                assert len(receiver.properties("replay_started")) == 1
                assert page.evaluate("Object.keys(ProductReplay.properties()).length") == 0
        assert not receiver.errors, receiver.errors
        print("PASS no pre-consent recorder and delayed policy", outcome)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                     args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            for recover in [False, True]:
                ordinary_retry(browser, recover)
            for outcome in ["recovered", "denied", "exhausted", "disabled"]:
                held_notice(browser, outcome)
            for withdrawal in [False, True]:
                exercise(browser, withdrawal)
            for enabled in [True, False]:
                slow_policy(browser, enabled)
            slow_policy(browser, True, transient=True)
        finally:
            browser.close()
