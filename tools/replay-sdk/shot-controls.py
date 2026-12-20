"""Verify that Replay shows the player's own shot settings and results next to normal tap events."""
from pathlib import Path
from shutil import which
import re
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

    # v66: the player's own aim, power, club and results are readable in
    # Replay. A part still marked as hidden stays out. Flush a public sibling
    # as a positive control so a stopped recorder cannot pass either check.
    texts = page.evaluate("""selectors => selectors.flatMap(q => {
      const out = [], walker = document.createTreeWalker(document.querySelector(q), 4)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.trim()) out.push(n.data.trim())
      return out
    })""", readouts)
    marker = "ReplayEnd-" + scenario
    page.evaluate("""([targets, marker]) => {
      for (const selector of targets) {
        const target = document.querySelector(selector)
        if (!target) throw Error(selector)
        const shown = document.createElement('span')
        shown.textContent = 'ShotStateProbe'
        const hidden = document.createElement('span')
        hidden.dataset.ampBlock = ''
        hidden.textContent = 'SecretShotProbe'
        target.append(shown, hidden)
      }
      const publicNode = document.createElement('span')
      publicNode.textContent = marker
      document.body.append(publicNode)
    }""", [protected, marker])
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    until(page, lambda: marker in receiver.additions, "Missing Replay control for " + scenario)
    recorded = {x.strip() if isinstance(x, str) else x for x in receiver.snapshot | receiver.changes | receiver.additions}
    assert texts and all(value in recorded for value in [*texts, "ShotStateProbe"]), (scenario, texts)
    assert "SecretShotProbe" not in recorded, scenario
    # Sliders replay their numeric position only.
    values = [item[1] for item in recorded if isinstance(item, tuple)]
    assert all(re.fullmatch(r"-?\d+(?:\.\d+)?", value) for value in values), (scenario, values)

    event = "tour_setup_changed" if scenario.startswith("tour") else "shot_setup_changed"
    props = receiver.properties(event)
    assert len(props) == changes and all(set(p) <= ALLOWED for p in props), (scenario, props)
    controls = [p["action_id"] for p in receiver.properties("control_activated")]
    assert sorted(controls) == sorted(actions), (scenario, controls)
    if scenario == "retake":
        assert all(p["screen_id"] == "retake" for p in receiver.properties("control_activated"))
    assert not receiver.errors, receiver.errors
    print("Verified readable shot controls, hidden parts and HTTP events", scenario)


def verify_member_entries(page, receiver):
    # Only the public buttons can be reported, even though "other login
    # methods" inside the account dialog also uses data-do=member.
    for screen, selector in (("creator", "#member-intro"), ("settings", ".preferences"), ("player", "#popup .content")):
        if screen == "settings":
            page.tap("#tools [data-do=settings]")
        if screen == "player":
            page.tap("#creator [data-do=begin]")
            page.tap("#profile [data-do=player]")

        def entries(event):
            return [p for p in receiver.properties(event) if p.get("action_id") == "do:member" and p["screen_id"] == screen]

        entry = page.locator(selector + " [data-do=member]")
        entry.scroll_into_view_if_needed()
        until(page, lambda: entries("control_viewed"), "Missing visible member entry on " + screen)
        entry.tap()
        page.locator("#membership [data-do=memberEmail]").wait_for()
        until(page, lambda: entries("ui_clicked") and entries("control_activated"), "Missing member click on " + screen)
        for event in ("control_viewed", "control_activated", "ui_clicked"):
            assert len(entries(event)) == 1, entries(event)
        assert entries("ui_clicked")[0]["click_target"] == "button"
        if screen == "creator":
            page.tap("#membership [data-do=memberEmail]")
            page.tap("#auth-email")
            page.tap("#membership [data-do=member]")
            page.locator("#membership [data-do=memberEmail]").wait_for()
            until(page, lambda: len(receiver.properties("auth_screen_viewed")) == 2, "Missing return to login")
            for event in ("control_activated", "ui_clicked"):
                assert not any(p["screen_id"] in ("email_login", "membership") for p in receiver.properties(event))
            assert not any(p.get("action_id") == "do:member" and p["screen_id"] == "email_login"
                           for p in receiver.properties("control_viewed"))
        page.tap("#popup .dialog-head [data-do=close]")
    assert not receiver.properties("auth_started")
    assert not receiver.errors, receiver.errors
    print("Verified creator, settings and player member entries and protected login controls")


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
    # Only known public entry points can use do:member, never a bare button.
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


def check(browser, *, guest=True, studio=False, entries=False):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=guest, capture_guest=True, remote_light=True)
    context.route("**/*", receiver.intercept)
    if entries:
        context.route("**/assets/members-api.js", lambda route: route.fulfill(path=ROOT / "analytics/stages/members-api.js"))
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
    if entries:
        verify_member_entries(page, receiver)
        context.close()
        return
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
        check(browser, entries=True)
        check(browser)
        check(browser, studio=True)
        check(browser, studio=True, guest=False)
        browser.close()
