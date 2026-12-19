"""Exercise public impressions in a browser without sending data or loading an SDK."""
import sys
from pathlib import Path
from shutil import which

from playwright.sync_api import sync_playwright


def check(page):
    page.set_content("""<!doctype html>
    <style>
      body { margin: 0 }
      button, .ps-effect, .training-action { display:block; height:40px; width:280px }
      :disabled { pointer-events:none }
      #blocker { position:absolute; top:0; left:0; width:280px; height:40px; background:green }
    </style>
    <div id="list">
      <button data-do="golfPlayer" data-field="private-id">private-name</button>
      <button data-do="golfPlayer">second</button>
      <button data-do="golfPlayer" disabled>third</button>
    </div>
    <div class="ps-effect">private-gear</div><div class="ps-effect">private-gear</div>
    <div style="opacity:0" id="fade"><div class="training-action">private-state</div></div>
    <div id="blocker"></div>
    <div data-private><button data-do="golfPlayer">private-name</button></div>
    <section id="membership"><button data-do="golfPlayer">private-name</button></section>
    <form><button data-do="golfPlayer">private-name</button></form>
    <div style="height:720px"></div>
    <div class="putt-controls">public</div>""")
    page.add_script_tag(path=Path(__file__).parent / "assets/control-views.js")
    page.evaluate("""() => {
        window.results = []
        window.currentView = 'golf_directory'
        window.active = true
        const product = {
            actions: new Set(['do:golfPlayer']), action: el => 'do:' + el.dataset.do,
            screen: () => currentView,
        }
        const report = detail => results.push(detail)
        const observer = GolfViews.observe(window, product, () => active, report, report)
        window.sync = () => observer.sync(product.screen(), true)
        window.tap = () => {
            const el = document.querySelector('#list button')
            observer.tap(el, GolfViews.describe(el, product), product.screen())
        }
        sync()
    }""")

    def collect():
        # Allow both layout and delivery of pending IntersectionObserver entries.
        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))")
        return page.evaluate("results")

    enabled = dict(action_id="do:golfPlayer", surface="screen", has_dot=False, control_state="enabled")
    disabled = dict(enabled, control_state="disabled")
    equipment = dict(section_id="player_equipment")
    assert collect() == [enabled, disabled, equipment, equipment]
    page.evaluate("blocker.remove(); fade.style.opacity = 1; sync()")
    expected = [enabled, disabled, equipment, equipment, enabled, dict(section_id="training_action")]
    assert collect() == expected
    page.evaluate("list.innerHTML = list.innerHTML; sync(); tap()")
    assert collect() == expected, "Redraw and tap must not double-count a visible slot"
    page.evaluate("active = false; scrollTo(0, document.body.scrollHeight); sync()")
    assert collect() == expected
    page.evaluate("active = true; sync()")
    assert collect() == [*expected, dict(section_id="putt_controls")]

    # Advancing a hole creates a new exposure, while a redraw in the same
    # phase does not. The screen ID remains tour_play throughout.
    page.evaluate("""() => {
        results.length = 0
        currentView = 'tour_play'
        document.body.innerHTML = '<section class="tp-tee"><div class="tp-map">shot</div></section>'
        window.step = phase => {
            document.querySelector('section').className = phase
            sync()
        }
        sync()
    }""")
    shot_map = dict(section_id="tour_map")
    assert collect() == [shot_map]
    page.evaluate("step('tp-tee')")
    assert collect() == [shot_map]
    page.evaluate("step('tp-result')")
    collect()
    page.evaluate("step('tp-tee')")
    assert collect() == [shot_map, shot_map, shot_map]


def check_frame(browser):
    sys.path.insert(0, str(Path(__file__).parent / "product-standards"))
    from capture import ConsentForm, ORIGIN, SCOPE, Receiver, until, dismiss_signup_guide

    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                  has_touch=True, service_workers="block", reduced_motion="reduce")
    receiver = Receiver(guest=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(ORIGIN + SCOPE)
    ConsentForm(page).save()
    dismiss_signup_guide(page)
    page.tap("[data-do=begin]")
    page.tap(".club-list [data-do=clubJobs]")
    game = page.frame_locator("#club-jobs")

    def views():
        return [p["job_control"] for p in receiver.properties("club_job_control_viewed")
                if p["screen_id"] == "club_jobs"]

    until(page, lambda: "tap_start" in views(), "Missing visible job selection")
    assert "tap_item" not in views() and "tap_cancel" not in views()
    game.locator("#nav [data-do=store]").tap()
    until(page, lambda: "tap_item" in views(), "Missing visible shop item")
    game.locator("[data-do=item]").first.tap()
    until(page, lambda: "tap_preview" in views(), "Missing visible equipment design")
    assert "tap_cancel" not in views()
    game.locator("[data-do=purchase]").tap()
    until(page, lambda: "tap_cancel" in views() and "tap_accept" in views(), "Missing purchase dialog")
    assert views().count("tap_cancel") == views().count("tap_accept") == 1
    assert not receiver.errors, receiver.errors
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=which("google-chrome") or which("chromium")) as browser:
            check(browser.new_page(viewport={"width": 390, "height": 650}, offline=True))
            check_frame(browser)
    print("Verified list impressions, redraw, occlusion, visibility and protected fields")
