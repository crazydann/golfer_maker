"""Verify that Replay masks real shot adjustments without suppressing normal tap events."""
from pathlib import Path
from shutil import which
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "product-standards"))
from capture import ConsentForm, ORIGIN, REPLAY_ID, Receiver, SCOPE, until

STAGE = (ROOT / "analytics/stages/duels.js").read_text()
ALLOWED = {"control_type", "shot_stage", "gesture_type", "adjustment_reversed",
           "display_mode", "entry_type", "visitor_type", "identity_scope", "service", "schema_version", REPLAY_ID}


def exercise(page, receiver, scenario, taps, readouts, protected, actions, changes):
    receiver.events.clear()
    receiver.additions.clear()
    receiver.changes.clear()
    receiver.snapshot.clear()
    if scenario == "retake":
        page.evaluate("() => { resetDuels(); ReturnShot.open() }")
        page.locator('[data-retake="0"]').tap()
        until(page, lambda: receiver.properties("control_activated"), "Missing retake entry")
    elif scenario in ("near", "shotBook"):
        page.evaluate("key => { resetDuels(); actions[key]() }", scenario)
    else:
        page.evaluate(STAGE, scenario)
    before = [page.locator(q).text_content() for q in readouts]
    for selector in taps:
        page.locator(selector).first.tap()
    after = [page.locator(q).text_content() for q in readouts]
    assert all(x != y for x, y in zip(before, after)), (scenario, before, after)

    # Also cover hidden choices and result panels. Flush a public sibling as a
    # positive control so a disabled recorder cannot pass the privacy check.
    marker = "ReplayEnd-" + scenario
    page.evaluate("""([targets, marker]) => {
      for (const selector of targets) {
        const target = document.querySelector(selector)
        if (!target) throw Error(selector)
        target.append('SecretShotProbe')
      }
      const publicNode = document.createElement('span')
      publicNode.textContent = marker
      document.body.append(publicNode)
    }""", [protected, marker])
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    until(page, lambda: marker in receiver.additions, "Missing Replay control for " + scenario)
    recorded = receiver.snapshot | receiver.changes | receiver.additions
    for value in [*after, "SecretShotProbe"]:
        assert value not in recorded, (scenario, value)
    # The tested gameplay panels have no public range controls.
    assert not any(isinstance(item, tuple) and item[0] in ("input", "range") for item in recorded), \
        (scenario, "Exposed slider")

    event = "tour_setup_changed" if scenario.startswith("tour") else "shot_setup_changed"
    props = receiver.properties(event)
    assert len(props) == changes and all(set(p) <= ALLOWED for p in props), (scenario, props)
    controls = [p["action_id"] for p in receiver.properties("control_activated")]
    assert sorted(controls) == sorted(actions), (scenario, controls)
    assert not receiver.errors, receiver.errors
    print("Verified private shot controls and HTTP events", scenario)


def check(browser):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True, capture_guest=True, remote_light=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on("pageerror", lambda e: receiver.errors.append(str(e)))
    page.goto(ORIGIN + SCOPE)
    ConsentForm(page).save()
    until(page, lambda: any(t == 2 for _, t in receiver.frames), "Missing initial Replay snapshot")
    exercise(page, receiver, "putt", ['[data-step="0.1"]'] * 2 + ['[data-aim="1"]'],
             ["[for=putt-power]", ".putt-line output"], ["#putt-result", "#putt-guide"],
             ["data:step", "data:step", "data:aim"], 3)
    exercise(page, receiver, "shot", ["#shot-right", "[data-quick-club][aria-pressed=false]",
             "#shot-bag", "[data-shape][aria-pressed=false]"], ["#shot-line"],
             ["#shot-result", ".field-read", ".field-distance", ".quick-bag", "#bag-hint"],
             ["data:aim", "data:quick-club", "id:shot-bag", "data:shape"], 3)
    exercise(page, receiver, "tourTee", ['[data-do=tourAim][data-n="2"]', "[data-do=tourClub][aria-pressed=false]",
             "[data-do=tourShape][aria-pressed=false]"], ["#tp-aim"],
             ["[data-do=tourClub]", "[data-do=tourShape]"], ["do:tourAim", "do:tourClub", "do:tourShape"], 3)
    exercise(page, receiver, "tourRead", ['[data-do=tourPace][data-n="0.1"]', '[data-do=tourLine][data-n="0.5"]'],
             ["#tp-power", "#tp-line"], ["#tp-ruler"], ["do:tourPace", "do:tourLine"], 2)
    exercise(page, receiver, "field", ['[data-do=fieldAim][data-n="2"]'], [".fd-adjust span"],
             ["[data-do=fieldClub]", "[data-do=fieldShape]"], ["do:fieldAim"], 1)
    exercise(page, receiver, "near", ["#near-more"], ["#near-read b"], [".near-result"], ["id:near-more"], 1)
    exercise(page, receiver, "shotBook", ["[data-shape][aria-pressed=false]"], ["#shot-retry"],
             [".shot-tabs", ".shot-card", "#shot-retry"], ["data:shape"], 0)
    exercise(page, receiver, "retake", [".retake-control button:last-child"], ["[for=retake-range]"],
             [".retake-message", ".retake-course"], ["data:retake"], 1)
    context.close()


if __name__ == "__main__":
    import os, sys, traceback
    def annotate(exc, value, tb):
        local = [f for f in traceback.extract_tb(tb) if f.filename.startswith(os.getcwd() + '/')]
        import re
        msg = re.sub('[^ a-zA-Z()._/:=-]', '', str(value).splitlines()[0])[:190] if str(value) else ''
        print('::error::' + msg + ' ' + exc.__name__ + ' on ' + ', '.join(os.path.basename(f.filename) + ' ' + str(f.lineno) + ' ' + f.name for f in local[-9:]), flush=True)
        sys.__excepthook__(exc, value, tb)
    sys.excepthook = annotate
    print('::notice::Running ' + os.path.basename(__file__), flush=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"))
        check(browser)
        browser.close()
