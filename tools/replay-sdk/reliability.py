"""Exercise the bundled Replay transport without forwarding any requests."""
import gzip
import json
from hashlib import sha256
from pathlib import Path
from shutil import which
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "product-standards"))
from capture import ConsentForm, ORIGIN, PUBLIC_LABEL, REPLAY_ID, Receiver, SCOPE, UPLOAD, add_probe, until


class SnapshotReceiver(Receiver):
    def __init__(self):
        super().__init__(guest=True, capture_guest=True)
        self.snapshots = []

    def intercept(self, route):
        request = route.request
        if request.method == "POST" and request.url.startswith(UPLOAD):
            data = request.post_data_buffer
            if request.headers.get("content-encoding") == "gzip":
                data = gzip.decompress(data)
            for raw in json.loads(data)["events"]:
                if json.loads(raw)["type"] == 2:
                    self.snapshots.append(sha256(data).digest())
                    if len(self.snapshots) == 1:
                        # Only fail the initial snapshot. Other batches still go
                        # through the same privacy checks and local receiver.
                        route.fulfill(status=503, headers={"Access-Control-Allow-Origin": ORIGIN})
                        return
        super().intercept(route)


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
        start, = receiver.properties("replay_started")
        assert {link for link, _ in receiver.frames} == {start[REPLAY_ID]}
    assert not receiver.errors, receiver.errors
    context.close()
    print("PASS", "withdrawal cancels Replay retry" if withdraw else "retry same snapshot, then send last hidden frames")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                     args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            for withdrawal in [False, True]:
                exercise(browser, withdrawal)
        finally:
            browser.close()
