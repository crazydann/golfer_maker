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
    if key in ("do:memberGuideStart", "do:memberGuideLater"):
        for external in (False, True):
            exercise_signup_guide(browser, key, binding["event"], external)
        return
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    try:
        serve = binding.get("serve", {})
        context.route("**/*", lambda route: local_asset(route, serve))
        page = context.new_page()
        page.set_default_timeout(5000)
        page.goto(ORIGIN + "/", wait_until="domcontentloaded", timeout=20000)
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


def exercise_signup_guide(browser, key, event, external):
    """Use a fresh guest for each choice because the guide only appears once."""
    from capture import ConsentForm, ORIGIN, SCOPE, Receiver, until
    options = {"user_agent": "Mozilla/5.0 (Linux; Android 13) KAKAOTALK"} if external else {}
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce", **options)
    try:
        receiver = Receiver(guest=True)
        context.route("**/*", receiver.intercept)
        context.route("**/assets/members-api.js", lambda route: route.fulfill(path=staged("analytics/stages/members-api.js")))
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        form = ConsentForm(page)
        form.check_dialog()
        assert not receiver.calls and not page.locator("#popup[open] #signup-guide").count()
        form.save()
        screen = "signup_guide_external" if external else "signup_guide"
        props = receiver.properties
        until(page, lambda: props("signup_guide_viewed") and
              any(p["screen_id"] == screen for p in props("screen_viewed")), "Missing " + screen)
        page.locator("#popup[open] #signup-guide " + selector(key)).tap()
        start = key == "do:memberGuideStart"
        destination = "auth_screen_viewed" if start else "creator_viewed"
        until(page, lambda: props("ui_clicked") and props("control_activated") and props(event) and props(destination), key)
        assert len(props("signup_guide_viewed")) == len(props(event)) == 1
        assert not props("signup_guide_dismissed" if start else "signup_guide_started")
        assert not props("auth_started"), "Opening the membership screen is not authentication"
        if start:
            def viewed(route):
                until(page, lambda: props("screen_viewed")[-1]["screen_id"] == route, "Missing " + route)
            if external:
                viewed("external_browser_help")
            else:
                for button, route in (("emailJoin", "email_signup"), ("memberEmail", "email_login"),
                                      ("emailReset", "email_recovery")):
                    page.tap(f"#membership [data-do={button}]")
                    viewed(route)
                    # The dialog header lives outside the protected form. Wait
                    # for its impression before checking which controls were seen.
                    until(page, lambda: any(p["screen_id"] == route and p["action_id"] == "do:close"
                                            for p in props("control_viewed")), "Missing dialog header on " + route)
                assert not props("auth_started")
                assert {p["action_id"] for p in props("control_viewed")
                        if p["screen_id"].startswith("email_")} == {"do:close"}
        assert [(p["screen_id"], p["action_id"]) for p in props("control_activated")] == [(screen, key)]
        assert [(p["screen_id"], p.get("action_id")) for p in props("ui_clicked")] == [(screen, key)], \
            "Authentication form taps must stay private"
        assert not receiver.errors, receiver.errors
        print("Verified HTTP V2", screen, key, "→", event)
    finally:
        context.close()


def exercise_clicks(browser, guest):
    """Count physical clicks at HTTP V2, including taps the official SDK cannot observe."""
    from capture import COMMON, GOLF, MEMBER, ORIGIN, SCOPE, ConsentForm, Receiver, dismiss_signup_guide, until
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = Receiver(guest=guest, capture_guest=True)
        props = receiver.properties
        waiting = []

        def stop_sdk(route):
            if route.request.method != "GET":
                return receiver.intercept(route)
            flag = {"key": "on", "value": "on", "metadata": {"default": False}}
            route.fulfill(json={"pilot-autocapture-stop": flag}, headers={"Access-Control-Allow-Origin": ORIGIN})

        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        if guest:
            context.route("**/vendor/amplitude/analytics.js", lambda route: waiting.append(route))
        else:
            context.route("https://api.lab.amplitude.com/sdk/v2/vardata*", stop_sdk)
        page = context.new_page()
        # Model a trusted Safari compatibility click with only some of the
        # preceding input events available. Vary event time without sleeping.
        page.add_init_script("""{
            const media = window.matchMedia.bind(window)
            window.matchMedia = q => window.clickProbe && q === '(pointer: coarse)'
                ? {matches: window.clickProbe.coarse} : media(q)
            for (const name of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click']) {
                window.addEventListener(name, e => {
                    const probe = window.clickProbe
                    if (!probe) return
                    if (name !== 'click' && name !== probe.keep) return e.stopImmediatePropagation()
                    Object.defineProperty(e, 'timeStamp', {value: name === 'click' ? 1000 + probe.age : 1000})
                    if (name === 'click') {
                        Object.defineProperty(e, 'pointerType', {value: probe.kind})
                        Object.defineProperty(e, 'sourceCapabilities', {value: null})
                    }
                }, true)
            }
        }""")
        page.set_default_timeout(15000)
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        if not guest:
            page.evaluate("""([uid,golf]) => {
                window.__member = uid
                if (golf) localStorage.setItem('gm-session', uid)
                __client.activate()
            }""", [MEMBER, GOLF])
        ConsentForm(page).save()
        until(page, lambda: props("screen_viewed") and (waiting if guest else props("$exposure")),
              "Missing first screen, script request or stop decision")
        state = "loading" if guest else "off"
        assert not props("ui_clicked"), "Notice clicks entered the participation stream"

        # The first navigation must keep its source screen and registered key, even on a slow load.
        expected = []
        if GOLF:
            if guest:
                dismiss_signup_guide(page)
                expected.append(("signup_guide", "button", "touch", "loading", "do:memberGuideLater"))
            page.tap("[data-do=begin]")
            expected.append(("creator", "button", "touch", state, "do:begin"))
            screen = "home"
        else:
            page.tap("#tabs [data-r=exercises]")
            expected.append(("home", "link", "touch", state, "route:exercises"))
            screen = "exercises"
        until(page, lambda: any(p["screen_id"] == screen for p in props("screen_viewed")), "No " + screen)

        # Insert unregistered controls after startup. Golf registers every summary.
        page.evaluate("""() => {
            const box = document.createElement('div')
            box.id = 'click-probe'
            box.style.cssText = 'position:fixed;top:6px;left:6px;z-index:2147483647;display:grid;grid-template-columns:repeat(4,88px);gap:4px'
            box.innerHTML = `
              <h2>Heading</h2><button id="dynamic" data-analytics-id="unregistered"><span>Dynamic</span></button>
              <label for="forward">Toggle</label><input id="forward" type="checkbox" value="NeverSendThisValue">
              <button disabled>Disabled</button><button aria-disabled="true">Inactive</button>
              <details><summary>More</summary></details><div role="button">Role</div>
              <canvas></canvas><video></video><select size="2"><option>One</option><option>Two</option></select>
              <form><button type="button">Login</button></form><input id="pin" type="password">
              <label for="pin">Password</label><div role="tab">Tab</div>
              <button data-private>Private</button><div contenteditable>Editable</div>
              <input autocomplete="one-time-code"><input autocomplete="cc-number">
              <div class="amp-private"><button>Account</button></div>`
            for (const el of box.children) el.style.cssText = 'width:88px;height:50px;margin:0;padding:0;pointer-events:auto'
            box.addEventListener('auxclick', e => e.preventDefault())
            document.body.append(box)
        }""")
        probe = page.locator("#click-probe")
        probe.locator("h2").tap()
        expected.append((screen, "background", "touch", state, None))
        until(page, lambda: len(props("ui_clicked")) >= len(expected), "Missing clicks without SDK")
        assert not props("[Amplitude] Element Clicked")
        if guest:
            receiver.intercept(waiting.pop())
            until(page, lambda: props("[Amplitude] Page Viewed"), "SDK did not resume")
            state = "ready"

        # Script dispatch, protected regions and sensitive fields must add zero clicks.
        probe.locator("#dynamic").evaluate("""el => {
            el.click()
            el.dispatchEvent(new MouseEvent('auxclick', {bubbles:true, button:1}))
        }""")
        for selector in ("form button", "input[type=password]", "label[for=pin]", "[data-private]", "[contenteditable]",
                         "[autocomplete=one-time-code]", "[autocomplete=cc-number]", ".amp-private button"):
            probe.locator(selector).tap()

        for keep, age, coarse, kind, method in [
            ("touchstart", 699, False, "mouse", "touch"),
            ("touchstart", 700, False, "mouse", "mouse"),
            ("pointerdown", 699, False, "mouse", "touch"),
            ("pointerdown", 700, False, "", "other"),
            (None, 0, True, "mouse", "touch"),
            (None, 0, True, "", "touch"),
            (None, 0, False, "", "other"),
        ]:
            page.evaluate("probe => window.clickProbe = probe", dict(keep=keep, age=age, coarse=coarse, kind=kind))
            probe.locator("#dynamic span").tap()
            expected.append((screen, "button", method, state, None))
        page.evaluate("delete window.clickProbe")

        # Preserve the real pointer stream but give the final trusted click
        # a compatibility mouse type, with and without a usable pointer type
        # at press time. The next real mouse click must still be a mouse.
        page.evaluate("""() => {
            const proto = PointerEvent.prototype
            const original = Object.getOwnPropertyDescriptor(proto, 'pointerType')
            window.restorePointer = () => {
                Object.defineProperty(proto, 'pointerType', original)
                delete proto.sourceCapabilities
            }
            Object.defineProperty(proto, 'sourceCapabilities', {configurable: true, value: null})
            Object.defineProperty(proto, 'pointerType', {configurable: true, get() {
                if (this.type === 'click') return 'mouse'
                return window.noPointerType ? '' : original.get.call(this)
            }})
            window.noPointerType = true
        }""")
        probe.locator("#dynamic span").tap()
        page.evaluate("window.noPointerType = false")
        probe.locator("#dynamic span").tap()
        expected.extend([(screen, "button", "touch", state, None)] * 2)

        # Playwright exposes pen input through Chromium's protocol.
        tab = probe.locator("[role=tab]").bounding_box()
        cdp = context.new_cdp_session(page)
        for event in ("mousePressed", "mouseReleased"):
            cdp.send("Input.dispatchMouseEvent", {"type": event, "pointerType": "pen", "button": "left",
                                                  "clickCount": 1, "x": tab["x"] + 10, "y": tab["y"] + 10})
        cdp.detach()
        page.evaluate("window.restorePointer()")
        probe.locator("#dynamic span").dblclick()
        probe.locator("#dynamic").press("Enter")
        probe.locator("#dynamic").click(button="middle")
        probe.locator("label[for=forward]").tap()
        assert probe.locator("#forward").is_checked(), "The browser should forward label activation"
        probe.locator("#forward").click()
        probe.locator("button:disabled").click(force=True)
        probe.locator("button[aria-disabled]").tap(force=True)
        for selector in ("summary", "[role=button]", "canvas", "video", "select"):
            probe.locator(selector).click()
        for target, method in [
            ("other", "pen"), ("button", "mouse"), ("button", "mouse"), ("button", "keyboard"), ("button", "auxiliary"),
            ("label", "touch"), ("input", "mouse"), ("disabled", "mouse"), ("disabled", "touch"),
            ("summary", "mouse"), ("button", "mouse"), ("canvas", "mouse"), ("media", "mouse"), ("select", "mouse")
        ]:
            action = "summary" if GOLF and target == "summary" else None
            expected.append((screen, target, method, state, action))
        # HTTP arrival order is independent of the physical click order.
        until(page, lambda: len(props("ui_clicked")) >= len(expected) and
              any(p["click_target"] == "select" for p in props("ui_clicked")), "Incomplete click sequence")
        clicks = sorted((e for e in receiver.events if e["event_type"] == "ui_clicked"), key=lambda e: e["event_id"])
        assert len({e["event_id"] for e in clicks}) == len(clicks) and not receiver.resent
        actual = []
        for event in clicks:
            p = event["event_properties"]
            assert p["visitor_type"] == ("guest" if guest else "member")
            assert set(p) - COMMON - {"action_id"} == {"click_target", "click_method", "autocapture_state"}
            assert "action_id" not in p or p["action_id"]
            actual.append((p["screen_id"], p["click_target"], p["click_method"], p["autocapture_state"], p.get("action_id")))
        assert actual == expected, (actual, expected)
        assert sorted(p["action_id"] for p in props("control_activated")) == sorted(a for *_, a in expected if a)
        if not guest:
            assert not props("[Amplitude] Element Clicked")
        assert not receiver.errors, receiver.errors
        print("Verified HTTP V2 ui_clicked", receiver.scope, len(clicks), "clicks", sorted({p[3] for p in actual}))


def capture_bindings(browser, bindings):
    """Run app-specific scenarios as one consenting guest in an offline context."""
    from capture import ConsentForm, ORIGIN, SCOPE, Receiver, dismiss_signup_guide
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    try:
        receiver = Receiver(guest=True)
        context.route("**/*", receiver.intercept)
        context.route("**/assets/arena-api.js", lambda route: route.fulfill(path=staged("analytics/stages/arena-api.js")))
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        ConsentForm(page).save()
        dismiss_signup_guide(page)
        nested = {}
        for key, binding in bindings:
            if binding.get("frame") == "club-jobs":
                nested[key] = binding
                continue
            exercise_capture(page, receiver, key, binding)
        if nested:
            exercise_club_jobs(page, receiver, nested)
        if any(key == "do:golfInvite" for key, _ in bindings):
            exercise_directory(page, receiver)
        if any(key == "do:ghostResume" for key, _ in bindings):
            exercise_ghost(page, receiver)
        if any(key == "do:tourStart" for key, _ in bindings):
            exercise_tour(page, receiver)
            exercise_shot_controls(page, receiver)
    finally:
        context.close()


def exercise_capture(page, receiver, key, binding):
    """Verify an allowlisted tap and its outcome on the actual HTTP V2 transport."""
    from capture import until
    receiver.events.clear()
    if key == "do:autoSwing":
        page.emulate_media(reduced_motion="no-preference")
    page.evaluate(staged(binding["stage"]).read_text(encoding="utf-8"), binding.get("scenario"))
    for control in binding.get("before", []):
        page.locator(selector(control)).tap()
    if key == "do:socialPin":
        page.locator(".rival-compare table[data-private]").scroll_into_view_if_needed()
        until(page, lambda: receiver.properties("friend_comparison_viewed"), "Missing comparison impression")
        assert len(receiver.properties("friend_comparison_viewed")) == 1
    # Adjustment is enabled only once the course image has loaded.
    if key in ("id:shot-reset", "id:putt-reset"):
        receiver.events.clear()
        page.locator("#" + binding["screen"] + "-hit:enabled").wait_for()
        page.locator('#shot-right' if key == "id:shot-reset" else '[data-aim="1"]').tap()
        until(page, lambda: receiver.properties("shot_setup_changed"), "Missing initial adjustment")
    # A screen transition can happen during the click. The action must
    # retain the source screen even if the destination appears immediately.
    target = page.locator(selector(key))
    if "index" in binding:
        target = target.nth(binding["index"])
    target.wait_for()
    frames = "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    page.evaluate(frames)
    if key in ("do:golfListMe", "do:golfNotNow"):
        page.locator("#golfer-offer").scroll_into_view_if_needed()
        until(page, lambda: receiver.properties("golfer_listing_offered"), "Missing visible home offer")
        page.evaluate("actions.home()")
        if key == "do:golfListMe":
            page.evaluate("arenaFixture.unavailable = true")
            target.tap()
            until(page, lambda: receiver.properties("golfer_publish_failed"), "Missing failed home listing")
            page.evaluate("arenaFixture.unavailable = false")
            assert not page.evaluate("arenaFixture.directory.some(p => p.basic)")
        page.evaluate(frames)
        assert len(receiver.properties("golfer_listing_offered")) == 1
        assert not receiver.properties("golfer_profile_published")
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
    if key in ("do:golfListMe", "do:golfNotNow"):
        assert not receiver.properties("golfer_profile_hidden")
        assert page.evaluate("arenaFixture.directory.some(p => p.basic)") == (key == "do:golfListMe")
        assert len(receiver.properties("golfer_profile_published")) == int(key == "do:golfListMe")
        assert not receiver.properties("golfer_listing_offered")
    assert not receiver.errors, (key, receiver.errors)
    if name == "setting_changed":
        kind = "large_text" if key == "do:textSize" else "auto_swing"
        target.tap()
        until(page, lambda: len(receiver.properties(name)) == 2, "Missing second settings save")
        changes = receiver.properties(name)
        assert [p["setting_id"] for p in changes] == [kind, kind]
        assert {p["option_id"] for p in changes} == {"on", "off"}
        page.evaluate("""() => {
          const save = Storage.prototype.setItem
          Storage.prototype.setItem = function(key, value) {
            if (key === fontKey || key === swingKey) {
              Storage.prototype.setItem = save
              throw Error('private-toggle-failure')
            }
            return save.call(this, key, value)
          }
        }""")
        target.tap()
        until(page, lambda: receiver.properties("setting_save_failed"), "Missing settings failure")
        assert len(receiver.properties(name)) == 2 and len(receiver.properties("setting_save_failed")) == 1
        assert "private-toggle-failure" not in json.dumps(receiver.events)
        target.tap()
        until(page, lambda: len(receiver.properties(name)) == 3, "Missing settings retry")
        page.emulate_media(reduced_motion="reduce")
    if name == "audio_preferences_changed":
        exercise_audio(page, receiver, key, target)
    if key == "do:statsPreview":
        target.tap()
        until(page, lambda: len(receiver.properties("control_activated")) == 2, "Missing second preview tap")
        assert len(receiver.properties(name)) == 1
        assert not receiver.properties("schedule_changed")
    if key == "do:arenaShareStats":
        target.tap()
        until(page, lambda: receiver.properties("arena_stats_hidden"), "Missing sharing revocation")
        assert len(receiver.properties("arena_stats_shared")) == len(receiver.properties("arena_stats_hidden")) == 1
    if key == "do:arenaConfirm":
        until(page, lambda: receiver.properties("arena_matched"), "Registration must confirm the accepted invitation")
    if key == "do:arenaPlay":
        assert receiver.properties(name)[0]["tour_type"] == "duel"
    if key == "do:arenaSubmit":
        until(page, lambda: receiver.properties("arena_settled"), "Missing saved settlement")
        page.evaluate("Arena.refresh()")
        page.evaluate(frames)
        assert [p["result_band"] for p in receiver.properties("arena_settled")] == ["tie"]
    if key.startswith("do:arena"):
        assert "ab" * 16 not in json.dumps(receiver.events), "Raw competition identifier in telemetry"
        assert not receiver.errors, receiver.errors
    if key == "do:onlineFilter":
        # Re-selecting the same filter is a tap, not another change.
        target.tap()
        until(page, lambda: len(receiver.properties("control_activated")) >= 2, "Missing repeat filter tap")
        page.locator("#online-list [data-do=onlineRoom]").tap()
        page.locator("#online-room .online-summary").scroll_into_view_if_needed()
        until(page, lambda: receiver.properties("online_status_viewed")
              and any(p["screen_id"] == "online_round" for p in receiver.properties("screen_viewed"))
              and any(p["screen_id"] == "online_list" for p in receiver.properties("screen_exited")),
              "Missing match status or list-to-room transition")
        assert [p["room_filter"] for p in receiver.properties(name)] == ["finished"]
        assert [p["room_status"] for p in receiver.properties("online_status_viewed")] == ["finished"]
        assert "e" * 32 not in json.dumps(receiver.events), "Room identifier sent in analytics"
        assert not receiver.errors, receiver.errors
    print("Verified HTTP V2", binding["screen"], key, "→", name)


def exercise_ghost(page, receiver):
    """Run one recorded-opponent round, then reopen the result without settling again."""
    from capture import until
    stage = staged("analytics/stages/duels.js").read_text(encoding="utf-8")
    receiver.events.clear()
    page.evaluate(stage, "ghost:setup")
    result = page.evaluate("""() => {
      TourView.actions.tourStart()
      const p = TourPlay.actions
      for (let i = 0; i < 18; i++) {
        p.tourStrike()
        p.tourPutt(0)
        p.tourPutt(0)
        p.tourNext()
      }
      if (!$('ghost-board')) throw Error('Missing ghost scorecard')
      Ghost.open()
      Ghost.board()
      return state.journey.ghost.last.result
    }""")
    props = receiver.properties
    until(page, lambda: len(props("ghost_result_viewed")) == 2 and props("tour_round_completed")
          and props("ghost_reward_claimed") and props("ghost_settled"), "Missing ghost results")
    for event in ("tour_setup_viewed", "tour_round_started", "tour_round_completed"):
        assert [p["tour_type"] for p in props(event)] == ["ghost"], (event, props(event))
    assert [p["result_band"] for p in props("ghost_settled")] == [result]
    assert len(props("ghost_reward_claimed")) == 1
    assert not any(props(e) for e in ("ghost_save_failed", "arena_settled", "arena_score_sent"))
    assert not receiver.errors, receiver.errors
    print("Verified HTTP V2 · 18 ghost holes, one reward and two scorecard views")


def exercise_directory(page, receiver):
    """Verify that default browsing, a search, a suggestion and a server confirmation are distinct."""
    from capture import until
    stage = staged("analytics/stages/duels.js").read_text(encoding="utf-8")
    props = receiver.properties
    receiver.events.clear()
    page.evaluate(stage, "directory:browse")
    until(page, lambda: props("golfer_directory_loaded"), "Missing default roster")
    rows = page.locator('#golf-directory [data-do=golfPlayer]')
    query = page.locator("#golf-query")
    assert not query.input_value() and rows.count() >= 2
    assert not props("golfer_search_applied") and not props("golfer_sort_changed")
    query.fill("샘플23")
    until(page, lambda: props("golfer_search_applied"), "Missing applied nickname filter")
    assert len(props("golfer_search_applied")) == rows.count() == 1
    query.fill("샘플999")
    until(page, lambda: len(props("golfer_search_applied")) == 2, "Missing zero-result search")
    assert not rows.count() and not props("golfer_directory_empty")
    page.locator('#golf-directory [data-do=golfClear]').tap()
    rows.first.tap()
    until(page, lambda: props("golfer_comparison_viewed"), "Missing public comparison")
    page.locator('#golf-profile [data-do=golfInvite]').tap()
    confirm = page.locator('#arena-setup [data-do=arenaConfirm]')
    confirm.wait_for()
    assert not any(props(name) for name in ("golfer_invited", "arena_reserved", "arena_invited"))
    confirm.tap()
    until(page, lambda: props("golfer_invited") and props("arena_invited") and props("arena_reserved"),
          "Missing direct invitation confirmation")
    page.locator("#arena-detail").wait_for()
    for event in ("golfer_invited", "arena_invited", "arena_reserved"):
        assert len(props(event)) == 1
    assert not props("arena_matched")
    page.evaluate(stage, "directory:quick")
    until(page, lambda: props("golfer_quick_suggested"), "Missing suggestion")
    assert len(props("golfer_quick_suggested")) == 1
    page.evaluate(stage, "directory:contact")
    until(page, lambda: props("golfer_history_listed"), "Missing past participant in directory")
    assert not props("golfer_directory_empty") and not props("golfer_history_failed")
    page.locator('[data-do=golfContact]').tap()
    page.locator("#social").wait_for()
    assert not props("friend_request_sent") and len(props("arena_reserved")) == 1
    page.evaluate(stage, "directory:partial")
    until(page, lambda: props("golfer_history_failed"), "Missing partial directory")
    assert not props("golfer_directory_empty") and len(props("golfer_history_listed")) == 1
    page.evaluate(stage, "directory:failed")
    until(page, lambda: props("golfer_directory_failed"), "Missing directory read failure")
    assert not props("golfer_directory_empty")
    # A quick suggestion can also show a comparison before we leave it.
    comparisons = len(props("golfer_comparison_viewed"))
    page.evaluate(stage, "directory:basic")
    rows.first.tap()
    page.locator("#golf-profile [data-do=golfInvite]").wait_for()
    assert not page.locator("#golf-profile table").count()
    page.evaluate(stage, "directory:empty")
    until(page, lambda: props("golfer_directory_empty"), "Missing successful empty list")
    assert not rows.count()
    page.evaluate("GolferDirectory.relationsChanged()")
    page.evaluate(stage, "directory:publish")
    assert not page.locator("#golf-share-stats").is_checked()
    assert not page.locator("#golf-share-ghost").is_checked()
    page.evaluate("window.arenaFixture.unavailable = true")
    page.locator('#golf-publication [data-do=golfSave]').tap()
    until(page, lambda: props("golfer_publish_failed"), "Missing publication failure")
    assert not props("golfer_profile_published")
    page.evaluate("window.arenaFixture.unavailable = false")
    page.locator('#golf-publication [data-do=golfSave]').tap()
    until(page, lambda: props("golfer_profile_published"), "Missing successful listing after retry")
    assert page.evaluate("arenaFixture.directory.some(p => p.uid === 'test' && p.basic && !p.ghost)")
    assert len(props("golfer_comparison_viewed")) == comparisons, "Nickname-only profiles have no comparison"
    for event in ("golfer_directory_empty", "golfer_publish_failed", "golfer_profile_published"):
        assert len(props(event)) == 1, (event, props(event))
    data = json.dumps(receiver.events, ensure_ascii=False)
    assert not any(secret in data for secret in ("샘플23", "샘플999", "SyntheticGolfer391", "SensitiveMarker391"))
    assert not receiver.errors, receiver.errors
    # A successful save reopens the directory and loads its own visitor page.
    # Wait for that request before measuring the next fixture, even when the
    # two HTTP requests arrive in the opposite order.
    published = next(e["event_id"] for e in receiver.events if e["event_type"] == "golfer_profile_published")
    until(page, lambda: any(e["event_type"] == "visitor_page_loaded" and e["event_id"] > published
                            for e in receiver.events), "Missing visit page after saving profile")
    visits = len(props("visitor_page_loaded"))
    page.evaluate(stage, "directory:visits")
    until(page, lambda: len(props("visitor_page_loaded")) == visits + 1, "Missing visit page")
    page.locator("[data-do=golfVisitsMore]").tap()
    until(page, lambda: len(props("visitor_page_loaded")) == visits + 2, "Missing visit page turn")
    assert sum(p.get("action_id") == "do:golfVisitsMore" for p in props("ui_clicked")) == 1
    assert page.locator("#golf-visit-list li").count() == 13
    page.evaluate(stage, "directory:visits-failed")
    until(page, lambda: props("visitor_page_failed"), "Missing visitor failure")
    assert len(props("visitor_page_failed")) == 1
    assert not receiver.errors, receiver.errors
    # Both visit fixtures above have successfully read an empty player directory.
    until(page, lambda: len(props("golfer_directory_empty")) == 3, "Missing empty player directories")
    page.evaluate(stage, "directory:duel-failed")
    until(page, lambda: props("duel_roster_failed"), "Missing duel roster failure")
    page.evaluate(stage, "directory:duel")
    until(page, lambda: props("duel_roster_listed"), "Missing duel roster result")
    assert len(props("duel_roster_listed")) == len(props("duel_roster_failed")) == 1
    assert len(props("golfer_directory_empty")) == 3
    rows.filter(has_text="버디87a41c").tap()
    page.locator('#golf-profile [data-do=golfInvite]').tap()
    confirm.tap()
    until(page, lambda: len(props("golfer_invited")) == 2, "Missing confirmed alias invitation")
    assert not receiver.errors and "87a41c" not in json.dumps(receiver.events, ensure_ascii=False)
    print("Verified HTTP V2 · empty and public lists, nickname-only, duel names, search, invite and retry")


def exercise_club_jobs(page, receiver, bindings):
    """Trace real taps inside the iframe through the parent guest's HTTP V2 client."""
    from capture import until
    page.evaluate(staged("analytics/stages/duels.js").read_text(encoding="utf-8"), "jobs")
    receiver.events.clear()
    page.locator("[data-do=clubJobs]").first.tap()
    frame = page.frame_locator("#club-jobs")
    props = receiver.properties
    seen = set()

    def tap(key, control=None, *, index=0, item=None, keyboard=False):
        action = control or "tap_" + key.split(":")[1]
        query = selector(key)
        if item is not None:
            query += f'[data-i="{item}"]'
        node = frame.locator(query + ":visible").nth(index)
        start = len(props("club_job_action"))
        if keyboard:
            node.press("ArrowRight")
        else:
            node.tap()
        until(page, lambda: len(props("club_job_action")) > start, "Missing iframe action " + action)
        assert [p["job_control"] for p in props("club_job_action")[start:]] == [action], key
        seen.add(key)

    def receipt():
        frame.locator(".receipt").wait_for()

    tap("do:sound")
    until(page, lambda: any(p["screen_id"] == "club_jobs" for p in props("ui_clicked")), "Missing iframe tap")
    # The iframe's sound control must not inherit the parent's settings action of the same name.
    assert [(p["click_target"], p["click_method"], p.get("action_id")) for p in props("ui_clicked")
            if p["screen_id"] == "club_jobs"] == [("button", "touch", None)]
    tap("do:start", item=0)
    tap("analytics:picker-stop", "picker_add")
    tap("analytics:picker-undo", "picker_undo")
    for i in range(3):
        tap("analytics:picker-stop", "picker_add", index=i)
    tap("analytics:picker-start", "picker_start")
    receipt()
    tap("do:again")
    tap("do:back")
    tap("id:cancel")
    assert not props("club_job_cancelled")
    tap("do:back")
    tap("id:accept")
    tap("do:start", item=1)
    for _ in range(15):
        if frame.locator(".wg-polish").is_visible():
            break
        tap("analytics:wedge-assist", "wedge_assist")
    tap("analytics:wedge-polish", "wedge_polish")
    receipt()
    tap("do:work")
    tap("do:start", item=2)
    tap("data:cf-remove", "cafe_remove")
    for i in range(2):
        tap("data:cf-add", "cafe_add", index=i)
    tap("data:cf-submit", "cafe_serve")
    tap("do:back")
    tap("id:accept")

    tap("do:golf")
    tap("do:start", item=3)
    tap("analytics:drive-power", "drive_power")
    tap("analytics:drive-nudge", "drive_nudge")
    tap("analytics:drive-aim", "drive_aim", keyboard=True)
    for action in ["drive_hit", "drive_next", "drive_hit", "drive_review"]:
        tap("analytics:drive-go", action)
    receipt()
    tap("do:golf")
    tap("do:start", item=4)
    tap("analytics:advice", "caddie_requested")
    tap("id:accept")
    tap("data:delta", "putt_line")
    tap("data:delta", "putt_length", index=3)
    tap("analytics:putt-hit", "putt_hit")
    receipt()
    tap("do:again")
    tap("analytics:putt-hit", "putt_hit")
    receipt()
    tap("do:golf")
    tap("do:start", item=5)
    tap("data:hj-club", "hole_club")
    tap("data:hj-aim", "hole_aim")
    tap("data:hj-hit", "hole_shot")
    receipt()

    tap("do:fit")
    tap("do:select")
    tap("do:finish")
    tap("do:buy")
    tap("do:trial")
    tap("do:fit")
    tap("do:store")
    tap("analytics:effects", "tap_effects")
    tap("do:category", item=1)
    tap("do:item", item=1)
    tap("analytics:rates", "tap_rates")
    tap("do:purchase")
    tap("id:cancel")
    tap("do:purchase")
    tap("id:accept")
    tap("do:equip")
    tap("do:preview", item=1)
    tap("do:skin")
    tap("id:accept")
    assert not props("club_job_load_failed") and not props("club_job_save_failed")
    # A local rollback must never generate a successful upgrade.
    tap("do:purchase")
    page.evaluate("""() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) {
        if (key === saveKey) {
          Storage.prototype.setItem = set
          throw Error('private-club-error')
        }
        return set.call(this, key, value)
      }
    }""")
    tap("id:accept")
    until(page, lambda: props("club_job_save_failed"), "Missing rollback")
    tap("do:log")
    tap("do:exit")
    until(page, lambda: any(p["screen_id"] == "club_jobs" for p in props("screen_exited")), "Missing exit")
    assert all(entry["event"] == "club_job_action" and key in seen for key, entry in bindings.items()), set(bindings) - seen
    assert [p["job_kind"] for p in props("club_job_cancelled")] == ["picker", "cafe"]
    assert [(p["job_kind"], p["job_reward"]) for p in props("club_job_completed")] == [
        ("picker", "paid"), ("wedge", "paid"), ("drive", "paid"), ("putt", "paid"), ("putt", "free"), ("hole", "paid")]
    assert [p["job_kind"] for p in props("club_job_feedback")] == ["drive", "drive", "putt", "putt", "hole"]
    assert [p["caddie_change"] for p in props("club_caddie_changed")] == ["earned", "used", "earned"]
    assert [p["equipment_change"] for p in props("club_equipment_changed")] == [
        "club_upgraded", "gear_bought", "gear_unequipped", "skin_bought"]
    assert [p["action_id"] for p in props("control_activated")] == ["do:clubJobs"]
    assert len(props("club_job_save_failed")) == len(props("season_save_failed")) == 1
    assert "private-club-error" not in json.dumps(receiver.events)
    # A shell without a working game must not report a rendered activity.
    page.route("**/assets/jobs/index.html", lambda route: route.fulfill(content_type="text/html", body=""))
    receiver.events.clear()
    page.locator("[data-do=clubJobs]").first.tap()
    until(page, lambda: props("club_job_load_failed"), "Missing load failure")
    assert len(props("club_job_load_failed")) == 1 and not props("club_job_viewed")
    page.unroute("**/assets/jobs/index.html")
    page.evaluate("popup.close()")
    assert not receiver.errors, receiver.errors
    print("Verified HTTP V2 club activities, rewards, caddie and shop", len(seen), "control IDs")


def exercise_audio(page, receiver, key, target):
    """Separate settings taps from actual saves and failed persistence."""
    from capture import until
    channel = {"do:musicVolume": "music", "do:volume": "effects", "do:sound": "master"}[key]
    levels = ["off", "on"] if channel == "master" else ["off", "high"]
    if channel == "master":
        target.tap()
    else:
        assert target.get_attribute("data-n") == "-1"
        target.tap()  # same level, tap only
        page.locator(selector(key) + '[data-n="2"]').tap()
    if channel == "music":
        page.evaluate("""() => {
          const save = Storage.prototype.setItem
          Storage.prototype.setItem = function (key, value) {
            if (key === 'golfer-maker-mix') {
              Storage.prototype.setItem = save
              throw Error('private-storage-error')
            }
            return save.call(this, key, value)
          }
        }""")
        page.locator(selector(key) + '[data-n="0"]').tap()
        until(page, lambda: receiver.properties("audio_preferences_failed"), "Missing audio save failure")
    taps = {"music": 4, "effects": 3, "master": 2}[channel]
    until(page, lambda: len(receiver.properties("control_activated")) >= taps
          and len(receiver.properties("audio_preferences_changed")) >= 2, "Missing audio taps or saves")
    assert [(p["action_id"], p["screen_id"]) for p in receiver.properties("control_activated")] == [(key, "settings")] * taps
    assert [(p["audio_channel"], p["audio_level"]) for p in receiver.properties("audio_preferences_changed")] == [
        (channel, level) for level in levels]
    failures = receiver.properties("audio_preferences_failed")
    assert len(failures) == (1 if channel == "music" else 0)
    assert not any({"audio_level", "audio_channel"}.intersection(p) for p in failures)
    assert "private-storage-error" not in json.dumps(receiver.events)
    assert not receiver.errors, receiver.errors


def exercise_shot_controls(page, receiver):
    """Inspect adjustment payloads after gesture, cancellation and keyboard input."""
    from capture import until
    stage = staged("analytics/stages/duels.js").read_text(encoding="utf-8")
    touch = page.context.new_cdp_session(page)

    def gesture(selector, offset, cancel=False):
        bounds = page.locator(selector).bounding_box()
        x = bounds["x"] + bounds["width"] / 2
        y = bounds["y"] + bounds["height"] / 2

        def send(kind, points):
            touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

        send("touchStart", [{"x": x, "y": y}])
        for delta in (offset / 2, offset):
            send("touchMove", [{"x": x + delta, "y": y}])
        send("touchCancel" if cancel else "touchEnd", [])

    def verify(event, expected):
        until(page, lambda: len(receiver.properties(event)) >= len(expected), event)
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        actual = receiver.properties(event)
        assert [(p["shot_stage"], p["control_type"], p["gesture_type"]) for p in actual] == expected, actual
        assert not receiver.errors, receiver.errors
        return actual

    page.evaluate(stage, "putt")
    page.locator("#putt-hit:enabled").wait_for()
    receiver.events.clear()
    gesture(".field-view", 0)
    gesture(".field-view", 55, cancel=True)
    gesture(".field-view", 55)
    gesture(".field-view", -55)
    gesture("#putt-power", 42)
    page.locator("#putt-power").press("ArrowLeft")
    page.locator('[data-step="0.1"]').tap()
    drag = ("putt", "aim", "drag")
    cancelled, = verify("shot_setup_cancelled", [drag])
    assert "adjustment_reversed" not in cancelled
    changes = verify("shot_setup_changed", [drag, drag, ("putt", "power", "slider"),
                                             ("putt", "power", "keyboard"), ("putt", "power", "button")])
    assert [p.get("adjustment_reversed") for p in changes] == [None, True, None, True, True], changes
    assert not receiver.properties("shot_played")
    page.evaluate(stage, "shot")
    page.locator("#shot-hit:enabled").wait_for()
    receiver.events.clear()
    page.locator("#shot-left").tap()
    page.locator("#shot-right").tap()
    verify("shot_setup_changed", [("approach", "aim", "button")] * 2)
    until(page, lambda: len(receiver.properties("control_activated")) == 2, "Missing aim taps")
    assert [p["action_id"] for p in receiver.properties("control_activated")] == ["data:aim"] * 2
    page.evaluate(stage, "tourTee")
    receiver.events.clear()
    gesture("#tp-forecast", 60)
    page.locator('[data-do="tourAim"][data-n="-2"]').tap()
    changes = verify("tour_setup_changed", [("tour_approach", "aim", "drag"),
                                            ("tour_approach", "aim", "button")])
    assert [p.get("adjustment_reversed") for p in changes] == [None, True], changes
    assert not receiver.properties("tour_shot_played")
    page.evaluate(stage, "tourRead")
    receiver.events.clear()
    gesture("#tp-read", 60)
    gesture("#tp-ruler", 35, cancel=True)
    page.locator("#tp-ruler").press("ArrowRight")
    verify("shot_setup_cancelled", [("tour_putt", "power", "slider")])
    verify("tour_setup_changed", [("tour_putt", "aim", "drag"), ("tour_putt", "power", "keyboard")])
    assert not receiver.properties("tour_putt_played") and not receiver.properties("shot_setup_changed")
    touch.detach()
    print("Verified HTTP V2 · taps, drag release, sliders, reversals, keyboard and cancellation")


def exercise_tour(page, receiver):
    """Verify saved gameplay, duplicate taps, card reads and failures on HTTP V2."""
    from capture import until
    stage = staged("analytics/stages/duels.js").read_text(encoding="utf-8")
    # In addition to the trusted taps above, run a whole seeded round with
    # the same adapter. Repeating an action after a save must have no effect.
    receiver.events.clear()
    page.evaluate(stage, "tourInvite")
    result = page.evaluate("""() => {
      const a = TourView.actions, p = TourPlay.actions
      a.tourAccept()
      a.tourStart()
      a.tourStart()
      for (let i = 0; i < 18; i++) {
        if (i % 2 && document.querySelector('[data-do=tourRoute]')) p.tourRoute(1)
        p.tourStrike()
        p.tourStrike()
        const direct = i % 2 && TourView.current().holes[i].green.distance > 0
        if (direct) p.tourRead()
        p.tourPutt(direct)
        p.tourPutt(direct)
        if (i === 8) {
          a.tourHub()
          if (!$('tour-hub')) throw Error('Missing tour lobby')
          a.tourResume(0)
        }
        p.tourNext()
      }
      return $('tour-board').dataset.result
    }""")
    props = receiver.properties
    until(page, lambda: props("tour_comparison_viewed") and len(props("tour_hole_completed")) >= 18,
          "Missing persisted tour outcomes")
    for name in ["tour_setup_viewed", "tour_round_started", "tour_round_completed"]:
        assert [p["tour_type"] for p in props(name)] == ["friendly"], (name, props(name))
    for name in ["tour_invite_viewed", "tour_invite_accepted", "tour_result_viewed"]:
        assert len(props(name)) == 1, name
    assert [p["result_band"] for p in props("tour_comparison_viewed")] == [result]
    for name in ["tour_shot_played", "tour_hole_completed"]:
        assert sorted(p["half"] for p in props(name)) == ["back"] * 9 + ["front"] * 9
        assert sorted(p["hole_index"] for p in props(name)) == list(range(1, 19))
    for name in ["tour_round_exited", "tour_round_resumed"]:
        assert [(p["half"], p["hole_index"]) for p in props(name)] == [("back", 10)]
    for p in props("tour_shot_played"):
        expected = "none" if p["par"] == 3 else "safe" if p["hole_index"] % 2 else "attack"
        assert p["shot_route"] == expected
    assert sum(p["par"] for p in props("tour_shot_played")) == 72
    assert {p["putt_mode"] for p in props("tour_putt_played")} == {"direct", "auto"}
    assert not props("tour_save_failed") and not props("tour_load_failed")

    # Change storage from under a draft, then try malformed data and a
    # card for a previous day without any matching round on this device.
    receiver.events.clear()
    page.evaluate(stage, "tourSetup")
    page.evaluate("""() => {
      const key = TourBook.storageKey()
      localStorage.setItem(key, '[]')
      TourView.actions.tourStart()
      localStorage.setItem(key, 'unreadable')
      TourView.actions.tourHub()
      TourView.fromLink('#tour=invalid')
    }""")
    page.evaluate(stage, "tourExpired")
    for name in ["tour_save_failed", "tour_load_failed", "tour_invite_rejected", "tour_entry_blocked"]:
        until(page, lambda: props(name), name)
        assert len(props(name)) == 1
    assert not props("tour_round_started") and not props("tour_invite_accepted")
    assert not receiver.errors, receiver.errors
    print("Verified HTTP V2 tour · 18 holes, par 72, comparison and storage/link failures")


def main():
    reviewed = json.loads((ROOT / "analytics/components.json").read_text(encoding="utf-8"))["reviewed"]
    bindings = [(key, entry) for controls in reviewed.values()
                for key, entry in controls.items() if "event" in entry]
    service = json.loads((ROOT / "analytics/events.json").read_text(encoding="utf-8"))["service"]
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"))
        try:
            for guest in (True, False):
                exercise_clicks(browser, guest)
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
