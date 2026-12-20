"""Exercise the official Web Experiment tag offline, including its cross-origin opener."""
import sys

sys.dont_write_bytecode = True
from capture import GOLF, ORIGIN, SCOPE, ConsentForm, dismiss_signup_guide

EDITOR = "https://app.amplitude.com/qa-editor"
OVERLAY = "https://cdn.amplitude.com/web-experiment/qa-overlay.js"
CONFIGS = "https://api.lab.amplitude.com/web/v1/configs"
FLAG = "gm_training_copy_v1" if GOLF else "ba_camera_copy_v1"


# The fixture's default assignment is control. Only the explicit preview
# query should select A. This mutates an inert probe, never the real page UI.
MUTATION = {"action": "set", "selector": "#qa-exp-target", "attribute": "html",
            "metadata": {"type": "text", "value": "previewed"}, "value": "previewed"}
PREVIEW = {
    "flags": [{
        "key": FLAG,
        "metadata": {"deployed": True, "evaluationMode": "local", "flagType": "experiment",
                     "flagVersion": 1, "deliveryMethod": "web"},
        "segments": [{"metadata": {"segmentName": "All Other Users"}, "variant": "control"}],
        "variants": {
            "off": {"key": "off", "metadata": {"default": True}},
            "control": {"key": "control", "value": "control", "payload": []},
            "A": {"key": "A", "value": "A", "payload": [
                {"action": "mutate", "data": {"mutations": [MUTATION]}}]},
        },
    }],
    "pageObjects": {FLAG: {"s": {"id": "s", "name": "page", "trigger_type": "url_change"}}},
}


def check_editor(browser, receiver_type):
    class ToolReceiver(receiver_type):
        def serve(self, route):
            req = route.request
            if req.url == EDITOR:
                assert req.resource_type == "document"
                return route.fulfill(content_type="text/html", body="<title>QA opener</title>")
            if req.url == OVERLAY:
                assert req.resource_type == "script"
                self.resources.append("overlay")
                return route.fulfill(content_type="text/javascript", body="window.qaOverlay = true")
            if req.url == CONFIGS and req.method == "GET":
                self.resources.append("preview")
                return route.fulfill(json=PREVIEW,
                                     headers={"Access-Control-Allow-Origin": ORIGIN})
            return super().serve(route)

    for editor in (True, False):
        receiver = ToolReceiver()
        context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                      has_touch=True, is_mobile=True, reduced_motion="reduce")
        context.set_default_timeout(15000)
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        context.add_init_script("""window.qaCsp = [];
            addEventListener('securitypolicyviolation', e => qaCsp.push(e.effectiveDirective))""")
        context.on("weberror", lambda _: receiver.errors.append("Browser script error"))
        try:
            if editor:
                opener = context.new_page()
                opener.goto(EDITOR)
                with opener.expect_popup() as popup:
                    opener.evaluate("() => { window.site = window.open() }")
                page = popup.value
                page.goto(ORIGIN + SCOPE + "?VISUAL_EDITOR=true")
                assert page.evaluate("!!window.opener && !window.opener.closed")
            else:
                page = context.new_page()
                page.goto(ORIGIN + SCOPE + "?PREVIEW=true&" + FLAG + "=A")
            page.evaluate("document.fonts.ready")
            assert page.evaluate("window.webExperiment?.isStub && !webExperiment.isRunning")
            assert not receiver.resources and not receiver.calls
            if not editor:
                page.evaluate("""() => {
                    const target = document.createElement('span')
                    target.id = 'qa-exp-target'
                    target.textContent = 'control'
                    document.body.appendChild(target)
                }""")
            ConsentForm(page).save()
            if GOLF:
                dismiss_signup_guide(page)
                page.locator('[data-do="begin"]').tap()
            page.wait_for_function("() => webExperiment.isRunning && !location.search")
            if editor:
                # A browser-generated origin and a real postMessage exercise the SDK's
                # channel check and overlay script loader under the application's CSP.
                opener.evaluate("""([origin, injectSrc]) => site.postMessage({
                    type:'OpenOverlay', context:{injectSrc, amplitudeWindowUrl:location.href}
                }, origin)""", [ORIGIN, OVERLAY])
                page.wait_for_function("() => window.qaOverlay === true")
                assert receiver.resources.count("overlay") == 1
            else:
                assert receiver.resources.count("preview") == 1
                page.wait_for_function("() => document.querySelector('#qa-exp-target')?.textContent === 'previewed'")
            assert receiver.scripts == ["web"]
            assert not page.evaluate("qaCsp") and not receiver.errors
        finally:
            context.close()


if __name__ == "__main__":
    from shutil import which
    from playwright.sync_api import sync_playwright
    from engagement import SDK_DIR, EngagementReceiver

    if not SDK_DIR:
        raise SystemExit("Set AMPLITUDE_SDK_DIR to the directory containing the official web.js")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                     args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            check_editor(browser, EngagementReceiver)
        except Exception as error:
            raise SystemExit(f"Editor or preview QA failed ({type(error).__name__})") from None
        finally:
            browser.close()
    print("Verified the official SDK with an isolated Visual Editor opener and preview fixture")
