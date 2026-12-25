"""Exercise the Wave home funnel using intercepted HTTP V2 payloads and synthetic saves."""

import json
from shutil import which

from playwright.sync_api import sync_playwright

from capture import (ConsentForm, MEMBER, ORIGIN, REPLAY_ID, RETURN, ROOT, SCOPE,
                     Receiver, dismiss_signup_guide, until)


def synthetic_member(page):
    # Use the real account checks and storage. Only replace Firebase, with a
    # deliberately delayed first receipt and a backup that survives refresh.
    page.route("**/assets/portfolio.js", lambda route: route.fulfill(path=ROOT / "assets/portfolio.js"))
    page.route("**/assets/arena-api.js", lambda route: route.fulfill(
        content_type="text/javascript", body="export const touchDirectory = async () => true"))
    page.route("**/assets/members-api.js", lambda route: route.fulfill(content_type="text/javascript", body="""
        export const ready = async () => localStorage.getItem('gm-session'), localAccount = ready
        export const sameAccount = uid => uid === localStorage.getItem('gm-session'), verifiedMember = sameAccount
        export const verifiedEmail = uid => sameAccount(uid) ? 'verified+profile@example.test' : null
        export const getProfile = async uid => ({uid, nickname:'테스트', number:'12345678', changes:0, accepts:true})
        export const watchSocial = () => () => {}
        export const readSave = async () => JSON.parse(sessionStorage.save || 'null')
        export async function writeSave(data, rev) {
            sessionStorage.save = JSON.stringify({ data, rev: rev + 1 })
            return rev + 1
        }
        export const readConsent = async () => JSON.parse(sessionStorage.receipt || 'null')
        export async function saveConsent(head, value, since) {
            await new Promise(resolve => { window.confirmReceipt = resolve })
            const receipt = { ...value, since, revision: head + 1, time: Date.now() }
            sessionStorage.receipt = JSON.stringify(receipt)
            return receipt
        }
    """))
    page.add_init_script("if (window === top) localStorage.setItem('gm-session', %s)" % json.dumps(MEMBER))


def check(page, receiver, visitor):
    if not receiver.guest:
        synthetic_member(page)
    # Keep the game inside one morning throughout the reloads, even if CI
    # runs over a Korean date change. The analytics clock still advances.
    page.add_init_script("""(() => {
        const now = Date.now
        const offset = Number(sessionStorage.testOffset ||= Date.UTC(2026,11,14,0,30) - now())
        Date.now = () => now() + offset
    })()""")
    page.goto(ORIGIN + SCOPE)
    form = ConsentForm(page)
    form.check_unselected()
    page.evaluate(RETURN)
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow'))")
    assert not receiver.calls
    form.save()
    if receiver.guest:
        until(page, lambda: receiver.properties('signup_guide_viewed'), 'No signup guide')
        assert not any(p.get('action_id') == 'do:begin' for p in receiver.properties('control_viewed'))
        dismiss_signup_guide(page)
    else:
        until(page, lambda: page.evaluate("typeof window.confirmReceipt === 'function'"), "No pending receipt")
        assert not receiver.calls, "Member tracking before server confirmation"
        page.evaluate("confirmReceipt()")

    def matches(name, **filters):
        return [p for p in receiver.properties(name) if all(p.get(k) == v for k, v in filters.items())]

    def expect(name, count=1, **filters):
        until(page, lambda: len(matches(name, **filters)) >= count, "Missing " + name + " " + str(filters))
        assert len(matches(name, **filters)) == count, "Duplicate " + name + " " + str(filters)

    primary = dict(screen_id="home", surface="home_primary", control_state="enabled", visitor_type=visitor)
    expect("service_opened", visitor_type=visitor, entry_context="pilot_start")
    expect("replay_started")
    expect("replay_snapshot_sent")
    expect("performance_measured", metric_id="first_screen")
    expect("control_viewed", action_id="do:trialShot")
    # The regular create button is now below the preview on small screens.
    page.locator("[data-do=begin]").evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
    expect("control_viewed", action_id="do:begin")
    page.tap("[data-do=begin]")
    expect("control_viewed", **primary, action_id="do:near", season_origin="new", intro_state="incomplete")
    expect("content_viewed", screen_id="home", section_id="today")
    expect("control_viewed", action_id="do:home", surface="navigation")
    # Schedule and lesson are already visible on the home card. Moving an
    # action to the primary slot cannot create a second view in this session.
    for action in ("do:step", "do:lesson"):
        expect("control_viewed", screen_id="home", action_id=action, surface="home_other")
    assert not matches("content_viewed", section_id="more")
    assert not matches("control_viewed", action_id="do:tour")
    page.locator(".club-links [data-do=tour]").scroll_into_view_if_needed()
    expect("content_viewed", screen_id="home", section_id="more")
    expect("control_viewed", action_id="do:tour", screen_id="home", surface="home_other")
    assert len(matches("control_viewed", action_id="do:home", surface="navigation")) == 1
    page.evaluate("document.getElementById('game-scroll').scrollTop = 100000")
    for depth in (25, 50, 75, 100):
        expect("scroll_depth_reached", screen_id="home", depth_pct=depth)
    main = page.locator(".club-main")
    close = page.locator("#popup .dialog-head [data-do=close]")
    main.tap()
    page.tap("#popup #near-hit")
    page.locator("#popup .near-result").wait_for()
    expect("intro_mission_completed")
    # The next task is already rendered behind the results dialog.
    assert main.get_attribute("data-do") == "step"
    assert not matches("control_viewed", **primary, action_id="do:step")
    close.tap()
    expect("screen_viewed", 2, screen_id="home")
    assert len(matches("control_viewed", screen_id="home", action_id="do:step")) == 1

    page.reload()
    expect("replay_started", 2)
    step = dict(primary, action_id="do:step", has_dot=True, season_origin="restored", intro_state="incomplete")
    expect("control_viewed", **step)
    expect("control_viewed", 2, screen_id="home", action_id="do:lesson", surface="home_other")
    exits = len(receiver.properties("screen_exited"))
    page.evaluate("schedule()")
    main.tap()
    expect("schedule_slot_completed")
    expect("intro_mission_completed", 2)
    assert main.get_attribute("data-do") == "lesson"
    assert len(matches("control_viewed", screen_id="home", action_id="do:lesson")) == 2
    assert len(receiver.properties("screen_exited")) == exits, "Schedule success stays on home"
    assert len(matches("control_viewed", **step)) == 1, "A redraw is not a second exposure"
    for event in ("control_activated", "opportunity_selected"):
        expect(event, **step)
        assert matches(event, **step)[0][REPLAY_ID] == receiver.properties("replay_started")[-1][REPLAY_ID]

    # Opening the list is a dotted action on a different surface, not a primary tap.
    page.tap(".today-link")
    expect("opportunity_selected", screen_id="home", action_id="do:todayTasks", surface="home_other", has_dot=True)
    close.tap()
    main.tap()
    page.tap('#popup [data-do=answer][data-n="0"]')
    close.tap()
    expect("intro_reward_claimed")
    page.tap(".story-pin")
    page.tap('#popup [data-do=pickDream][data-field="trip"]')
    close.tap()
    page.reload()
    expect("replay_started", 3)
    story = dict(primary, action_id="do:storyPlay", has_dot=False, season_origin="restored", intro_state="complete")
    expect("control_viewed", **story)
    assert page.locator(".story-wait").is_disabled()
    until(page, lambda: matches("control_viewed", screen_id="home", surface="home_other",
                                action_id="do:step", control_state="disabled"), "Missing inactive schedule")
    assert not matches("control_activated", control_state="disabled")
    prior_story = len(matches("screen_viewed", screen_id="story"))
    main.tap()
    expect("control_activated", **story)
    expect("screen_viewed", prior_story + 1, screen_id="story")
    assert not matches("opportunity_selected", action_id="do:storyPlay"), "No dot on the trip invitation"

    for prop in receiver.properties("opportunity_selected"):
        assert prop["action_id"] and prop["screen_id"] and prop["surface"] and prop["has_dot"] is True

    previous = len(receiver.properties("session_backgrounded"))
    page.evaluate(RETURN)
    expect("session_backgrounded", previous + 1)
    expect("page_exited", screen_id="story", page_state="hidden", replay_state="ready")
    expect("session_resumed")
    cached = not receiver.guest
    page.evaluate("persisted => window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted}))", cached)
    expect("page_exited", screen_id="story", page_state="cached" if cached else "unloaded")
    for name in ("session_backgrounded", "page_exited"):
        last = receiver.properties(name)[-1]
        assert last["screen_id"] == "story" and last["replay_state"] == "ready"
    if cached:
        # WebKit may suspend a cached page before visibilitychange or restore
        # one via pageshow alone. The subsequent visible signal must not double count.
        page.evaluate("""() => {
            window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}))
            document.dispatchEvent(new Event('visibilitychange'))
        }""")
        expect("session_resumed", 2)
    assert len(receiver.properties("session_started")) == 3
    assert [p.get("entry_context") for p in receiver.properties("service_opened")] == ["pilot_start", None, None]
    keys = [(e['device_id'], e['session_id'], e['event_id']) for e in receiver.events]
    assert len(keys) == len(set(keys)), 'Duplicate session event sequence'
    controls = [(e['device_id'], e['session_id'], e['event_properties']['screen_id'], e['event_properties']['action_id'])
                for e in receiver.events if e['event_type'] == 'control_viewed']
    assert len(controls) == len(set(controls)), 'Duplicate control view per screen and session'
    if receiver.heatmaps:
        for view in ("near", "home"):
            url = ORIGIN + SCOPE + ("" if view == "home" else view)
            for kind in ("click", "scroll"):
                until(page, lambda: any(item["type"] == kind and item["pageUrl"] == url
                                        for item in receiver.interactions), "Missing " + view + " " + kind)
    assert not receiver.errors, receiver.errors
    print("Verified Wave home exposure, dotted and unmarked actions, outcomes and page lifecycle", visitor)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                     args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            for visitor in ("guest", "member"):
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                         has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
                    receiver = Receiver(guest=visitor == "guest", capture_guest=True, heatmaps=True)
                    context.route("**/*", receiver.intercept)
                    context.route_web_socket("**/*", lambda socket: socket.close())
                    page = context.new_page()
                    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
                    check(page, receiver, visitor)
        finally:
            browser.close()
