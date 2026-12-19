"""Verify that Replay masks real shot adjustments without suppressing normal tap events."""
from pathlib import Path
from shutil import which
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "product-standards"))
from capture import ConsentForm, MEMBER, ORIGIN, REPLAY_ID, Receiver, SCOPE, dismiss_signup_guide, until

STAGE = (ROOT / "analytics/stages/duels.js").read_text()
ALLOWED = {"control_type", "shot_stage", "gesture_type", "adjustment_reversed",
           "display_mode", "entry_type", "visitor_type", "identity_scope", "service", "schema_version", "screen_id", REPLAY_ID}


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
    if scenario == "retake":
        assert all(p["screen_id"] == "retake" for p in receiver.properties("control_activated"))
    assert not receiver.errors, receiver.errors
    print("Verified private shot controls and HTTP events", scenario)


def verify_local_handlers(page, receiver, guest):
    # These controls run their own handlers instead of going through data-do.
    visitor = "guest" if guest else "member"
    # Exercise the runtime dispatch table too. Template scans cannot enumerate
    # values like the best-shot home recommendation or reset's back button.
    omitted = page.evaluate("""() => Object.keys(actions).filter(key => {
        const button = document.createElement("button")
        button.dataset.do = key
        return !GolfPortfolio.describe(button)
    })""")
    # Only public benefit offers can use do:member, never a bare button.
    assert set(omitted) == {
        "onlineCloseInvites", "usageInfo", "member", "memberLogin", "memberEmail",
        "emailJoin", "emailReset", "emailSubmit", "emailResend", "emailVerify",
        "memberRetry", "memberSwitch", "memberLeaveGuest", "memberKeepGuest",
        "memberRename", "memberRegister", "memberKeep", "memberRestore",
        "memberToggle", "memberBackup", "memberLogout", "confirmLogout",
    }, omitted
    receiver.events.clear()
    page.locator(".look-scale button").first.tap()
    page.locator("#golfer-look").press("ArrowRight")
    page.evaluate(STAGE, "statsHome")
    page.evaluate("actions.studio()")
    for selector in [".studio-layer", ".studio-play", ".studio-rate", ".studio-stops button"]:
        page.locator(selector).first.tap()
    page.locator(".studio-player input").press("ArrowRight")
    page.locator(".studio-back").tap()
    expected = [("creator", "ui:lookPreset"), ("creator", "id:golfer-look")]
    expected += [("swing_studio", "ui:studio" + name) for name in ("Layer", "Play", "Rate", "Moment", "Seek", "Back")]
    until(page, lambda: len(receiver.properties("control_activated")) >= len(expected), "Missing swing controls")
    taps = receiver.properties("control_activated")
    assert sorted((p["screen_id"], p["action_id"]) for p in taps) == sorted(expected), taps
    assert all(p["visitor_type"] == visitor for p in taps)
    assert not receiver.errors, receiver.errors
    print("Verified local swing and appearance handlers", visitor)


def check(browser, *, guest=True, studio=False):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=guest, capture_guest=True, remote_light=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on("pageerror", lambda e: receiver.errors.append(str(e)))
    page.goto(ORIGIN + SCOPE)
    if not guest:
        page.evaluate("""uid => {
            window.__member = uid
            localStorage.setItem('gm-session', uid)
            __client.activate()
        }""", MEMBER)
    ConsentForm(page).save()
    if guest:
        dismiss_signup_guide(page)
        until(page, lambda: receiver.properties("signup_guide_dismissed"), "Missing guest guide dismissal")
    until(page, lambda: receiver.properties("creator_viewed"), "Missing creator view")
    until(page, lambda: any(t == 2 for _, t in receiver.frames), "Missing initial Replay snapshot")
    # The studio has a public playback slider. Isolate its Replay frames from
    # the shot checks below, which assert that no slider value was exposed.
    if studio:
        verify_local_handlers(page, receiver, guest)
        context.close()
        return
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
             [".retake-message", ".retake-course"], ["data:retake", "ui:retakeAdjust"], 1)
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"))
        check(browser)
        check(browser, studio=True)
        check(browser, studio=True, guest=False)
        browser.close()
