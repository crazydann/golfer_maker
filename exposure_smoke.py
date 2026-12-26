"""Exercise public impressions in a browser without sending data or loading an SDK."""
import re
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
            actions: new Set(['do:golfPlayer', 'do:onlinePlay']), action: el => 'do:' + el.dataset.do,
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

    page.evaluate("""() => {
        results.length = 0
        currentView = 'online_round'
        window.hole = n => {
            document.body.innerHTML = '<div class="online-status">status</div>' +
              '<section id="friend-tee" data-hole="' + n + '">' +
              '<button data-do="onlinePlay">1</button><button data-do="onlinePlay">2</button></section>'
            sync()
        }
    }""")
    online = dict(enabled, action_id="do:onlinePlay")
    for hole in (1, 1, 2, 3):
        page.evaluate("n => hole(n)", hole)
        assert collect() == [dict(section_id="online_status")] + [online] * (2 * hole)

    for screen, before, after, start, finish in (
        ("near", 'class="near-play"', 'class="near-result"', "near_controls", "near_result"),
        ("shot", 'class="field-bottom approach-controls"', 'class="field-bottom" id="shot-result"',
         "shot_controls", "shot_result"),
        ("putt", 'class="field-bottom putt-controls"', 'class="field-bottom" id="putt-result"',
         "putt_controls", "putt_result"),
    ):
        page.evaluate("id => { results.length = 0; currentView = id }", screen)
        for attrs in (before, before, after, before, after):
            page.evaluate("""attrs => {
                document.body.innerHTML = '<div ' + attrs + '>practice</div>'
                sync()
            }""", attrs)
            collect()
        assert collect() == [dict(section_id=start), dict(section_id=finish)] * 2

    page.evaluate("""() => {
        results.length = 0
        currentView = 'club_group'
        document.body.innerHTML = '<div class="cup-standings"><ol class="cup-board amp-private">' +
          '<li><button data-do="golfPlayer">private-name</button></li></ol></div>'
        sync()
    }""")
    assert collect() == [dict(section_id="club_standings")]


def check_training(page, receiver):
    from capture import until

    def controls(action, event="control_viewed"):
        return [p["control_state"] for p in receiver.properties(event) if p["action_id"] == "do:" + action]

    page.tap("#schedule [data-do=training]")
    page.tap("#training [data-do=trainStart]")
    until(page, lambda: controls("trainClaim") == ["disabled"], "Missing initial locked reward")
    # Place a solid cover within the open dialog before the lesson unlocks.
    skill = page.evaluate("""() => {
        const { index, end } = Training.read(state, Date.now()).jobs[0]
        const cover = document.createElement('div')
        cover.id = 'cover'
        cover.style.cssText = 'position:fixed;inset:0;z-index:99999;background:black'
        popup.append(cover)
        const clock = Date.now
        Date.now = () => clock() + 61000
        actions.skillPick(index)
        return index
    }""")
    page.locator("#training [data-do=trainClaim]:enabled").wait_for()
    page.wait_for_timeout(250)
    assert not receiver.properties("training_ready_seen") and controls("trainClaim") == ["disabled"]
    page.evaluate("document.querySelector('#cover').remove()")
    until(page, lambda: receiver.properties("training_ready_seen"),
          "Removing the cover should expose the pending reward")
    # Starting a different job clones the save. It must not turn the original
    # completed lesson into a different pending reward.
    page.tap(f"#training [data-do=skillPick][data-n='{(skill + 1) % 5}']")
    page.tap("#training [data-do=trainStart]")
    page.tap(f"#training [data-do=skillPick][data-n='{skill}']")
    page.locator("#training [data-do=trainClaim]:enabled").wait_for()
    until(page, lambda: controls("trainStart", "control_activated") == ["enabled", "enabled"],
          "Missing second training start")
    assert controls("trainStart") == ["enabled"]
    assert controls("trainClaim") == ["disabled"]
    assert len(receiver.properties("training_ready_seen")) == 1
    page.tap("#training [data-do=trainClaim]:enabled")
    until(page, lambda: receiver.properties("training_claimed"), "Missing saved training result")
    starts = [p["training_id"] for p in receiver.properties("training_started")]
    assert len(set(starts)) == len(starts) == 2 and all(re.fullmatch(r"[0-9a-f]{64}", key) for key in starts)
    assert receiver.properties("training_ready_seen")[0]["training_id"] == starts[0]
    assert receiver.properties("training_claimed")[0]["training_id"] == starts[0]
    assert all("trainingKey" not in event["event_properties"] for event in receiver.events)
    page.tap("#popup .dialog-head [data-do=close]")


def check_swing_exits(page, receiver):
    from capture import until

    def count(name, screen):
        return sum(p.get("screen_id") == screen for p in receiver.properties(name))

    for start, screen, close, target in (
        ("preview", "swing", "[data-do=skip]", "home"),
        ("studio", "swing_studio", "[data-do=close]", "home"),
        ("studio", "swing_studio", ".studio-back", "story"),
    ):
        visits = count("screen_viewed", screen)
        exits = count("screen_exited", screen)
        returned = count("screen_viewed", target)
        page.evaluate("key => actions[key]()", start)
        until(page, lambda: count("screen_viewed", screen) == visits + 1, "Missing review view")
        page.tap("#popup " + close)
        until(page, lambda: count("screen_viewed", target) == returned + 1, "Missing return from review")
        until(page, lambda: count("screen_exited", screen) == exits + 1, "Missing review exit")
    page.tap("#popup .dialog-head [data-do=close]")
    until(page, lambda: count("screen_exited", "story") == 1, "Missing story exit")
    assert count("screen_exited", "swing") == 1 and count("screen_exited", "swing_studio") == 2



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
    check_training(page, receiver)
    check_swing_exits(page, receiver)
    page.tap(".club-list [data-do=clubJobs]")
    game = page.frame_locator("#club-jobs")

    def views():
        return [p["job_control"] for p in receiver.properties("club_job_control_viewed")
                if p["screen_id"] == "club_jobs"]

    until(page, lambda: "tap_start" in views(), "Missing visible job selection")
    assert "tap_item" not in views() and "tap_cancel" not in views()
    game.locator("#nav [data-do=golf]").tap()
    game.locator('[data-do=start][data-i="3"]').tap()
    for n, action in enumerate(("drive_hit", "drive_next", "drive_hit", "drive_review")):
        count = 2 if n == 2 else 1
        until(page, lambda: views().count(action) == count, "Missing driver action " + action)
        game.locator(".dj-go").tap()
    game.locator("[data-do=back]").first.tap()
    game.locator("#nav [data-do=store]").tap()
    until(page, lambda: "tap_item" in views(), "Missing visible shop item")
    previous = views().count("tap_item")
    game.locator("[data-do=category]").nth(1).tap()
    until(page, lambda: views().count("tap_item") > previous, "Missing filtered items")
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
