"""Check semantic events at the adapter boundary with a synthetic, local-only golfer."""

from collections import Counter
from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, guest_page


def check(browser):
    page = guest_page(
        browser,
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", service_workers="block",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(10000)
    page.add_init_script("""
        window.now = Date.parse('2026-12-14T09:00:00+09:00')
        Date.now = () => window.now
        Object.defineProperty(navigator, 'share', { value: async () => {
            throw new DOMException('Private sharing error', 'AbortError')
        } })
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"), timeout=30000)
    # No real consent or credentials. The shared transport tests exercise
    # consent and HTTP separately. Never send synthetic games to Amplitude.
    capture_events(page)

    def expect(**expected):
        signals = page.evaluate("window.signals")
        # Near-pin has no setup metadata. Its optional argument is undefined in JS.
        for signal in signals:
            name, *details = signal
            assert isinstance(name, str), signal
            if name == "shot_setup_changed":
                assert details == [None], signal
            elif name in {"training_started", "training_ready_seen", "training_claimed"}:
                # This spy observes the local adapter input. The HTTP check in
                # exposure_smoke validates only the grant-specific ID leaves it.
                assert len(details) == 1 and set(details[0]) == {"trainingKey"}
                assert type(details[0]["trainingKey"]) is int and details[0]["trainingKey"] > 0
            elif name == "ui_clicked":
                # On the published origin the guest counter also sees public
                # clicks. Never accept free text or element attributes.
                assert len(details) == 1, signal
                click = details[0]
                assert set(click) <= {"click_target", "click_method", "action_id"}, signal
                assert click["click_method"] in {"mouse", "touch", "pen", "keyboard", "other"}, signal
                assert click["click_target"] in {"button", "summary", "input", "label", "canvas", "select",
                                                  "link", "media", "disabled", "background", "other"}, signal
            elif name in {"opportunity_selected", "control_activated"}:
                assert len(details) == 1, signal
                control = details[0]
                if name == "opportunity_selected":
                    assert control["has_dot"] is True and control["control_state"] == "enabled", signal
                    assert control["action_id"].startswith(("do:", "task:", "id:")), signal
                else:
                    assert isinstance(control["has_dot"], bool) and control["control_state"] in {"enabled", "disabled"}, signal
                    assert control["action_id"].startswith(("do:", "task:", "id:", "data:")) or control["action_id"] == "summary", signal
                assert set(control) <= {"action_id", "has_dot", "control_state", "surface",
                                        "season_origin", "intro_state"}, signal
            elif name in {"match_hole_played", "match_result_viewed"}:
                assert len(details) == 1, signal
            else:
                assert not details, signal
        counts = Counter(s[0] for s in signals)
        for event, count in expected.items():
            assert counts[event] == count, (event, count, counts)
        assert not errors, errors

    def tap(selector):
        page.locator(selector).first.tap()

    def advance(time):
        page.evaluate("""t => {
            window.now = t
            document.dispatchEvent(new Event('visibilitychange'))
        }""", time)

    close = 'dialog .dialog-head [data-do=close]'
    page.locator("#golfer-name").fill("<bad>")
    tap("[data-do=begin]")
    expect(golfer_created=0)
    if page.url.startswith("https://crazydann.github.io/"):
        # An invalid draft can be clicked once without creating a golfer.
        expect(ui_clicked=1, control_activated=1)
    page.locator("#golfer-name").fill("연습")
    tap("[data-do=older]")
    tap("[data-do=begin]")
    tap("#schedule [data-do=training]")
    tap("#training [data-do=trainStart]")
    page.evaluate("""() => {
        const { index } = Training.read(state, now).jobs[0]
        actions.trainStart(index, Training.day(now))
        actions.trainClaim(index)
        actions.skillPick(index)
    }""")
    expect(golfer_created=1, golfer_option_changed=1, training_started=1, training_claimed=0,
           training_ready_seen=0, practice_day_credited=0)
    advance(page.evaluate("Training.read(state, now).jobs[0].end"))
    claim = "#training [data-do=trainClaim]:enabled"
    page.locator(claim).scroll_into_view_if_needed()
    page.wait_for_function("() => signals.some(([name]) => name === 'training_ready_seen')")
    # Reopening cannot count another impression of the same pending job.
    tap(close)
    tap("#schedule [data-do=training]")
    tap(claim)
    expect(training_ready_seen=1, training_claimed=1, skill_level_changed=1, practice_day_credited=1)
    assert len({signal[1]["trainingKey"] for signal in page.evaluate("window.signals")
                if signal[0] in {"training_started", "training_ready_seen", "training_claimed"}}) == 1
    tap(close)

    page.evaluate("""() => {
        actions.step(0, 0)
        actions.step(0, 0)
        actions.answer(0, Training.day(now))
        actions.answer(0, Training.day(now))
        popup.close()
        actions.near()
    }""")
    tap("#near-more")
    tap("#near-hit:enabled")
    tap(".near-result [data-do=near]")
    tap("#near-hit:enabled")
    tap(close)
    expect(schedule_slot_completed=1, daily_lesson_answered=1, intro_mission_completed=3,
           intro_reward_claimed=1, practice_started=1, practice_retried=1, shot_setup_changed=1,
           shot_played=2, shot_result_viewed=2, practice_day_credited=1, field_practice_credited=2)
    page.evaluate("""() => {
        for (let i = 0; i < 9; i++) {
            actions.invitePlay(0, Training.day(now))
            actions.invitePlay(0, Training.day(now))
            window.now += 86400000
        }
        popup.close()
        actions.friendStart()
    }""")
    for hole in range(1, 4):
        if hole == 2:
            tap('[data-do=friendFocus]')
            expect(match_hole_played=1)
        tap(f'#friend-tee[data-hole="{hole}"] [data-do=friendPlay][data-n="{int(hole == 2)}"]')
    plays = page.evaluate("signals.filter(([name]) => name === 'match_hole_played').map(([, values]) => values)")
    assert plays == [
        {"mode": "link", "strategy": pick, "use_focus": pick == "bold", "match_rules": "course", "match_format": "stroke"}
        for pick in ("safe", "bold", "safe")
    ], plays
    tap("[data-do=friendShare]")
    tap("[data-do=friendSend]")
    tap("[data-do=friendCopy]")
    expect(daily_hole_completed=9, daily_series_completed=1, field_practice_credited=11,
           link_round_created=1, match_hole_played=3,
           link_round_completed=1, share_cancelled=1, share_finished=1, share_failed=0)

    # Drive the season through actual handlers. Reading results repeatedly
    # must not pay out another completion or include the separate friendly holes.
    page.evaluate("""() => {
        popup.close()
        state = g.create(state.player)
        for (let n = 0; state.phase !== 'end' && n < 64; n++) {
            if (state.phase === 'plan') {
                for (let slot = 0; slot < 21; slot++) {
                    if (!g.life.confirm(state, state.checkin?.readyAt || now)) throw Error('slot')
                }
                refresh()
            } else if (state.phase === 'choice') actions.choice(0)
            else if (state.phase === 'round') actions.shot(0)
            else actions.proceed()
        }
        if (state.phase !== 'end') throw Error('season')
        // Each slot above opened at a later time. Training in the next year
        // starts after the last of them, never on a clock set back.
        window.now = Math.max(now, state.checkin.confirmedAt)
        renderCareer()
        actions.newYear()
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key === saveKey) throw Error('intentional storage failure')
            return write.call(this, key, value)
        }
        actions.trainStart(0, Training.day(now))
        Storage.prototype.setItem = write
    }""")
    expect(tournament_entered=3, hole_completed=9, tournament_completed=3, season_completed=1,
           next_season_started=1, training_started=1, season_save_failed=1)

    # A clock set back cannot start training. The notice counts once per
    # opened panel, however often the clock refreshes or the skill changes.
    notice = "#training .training-behind"
    for opened in (1, 2):
        page.evaluate("""() => {
            window.now -= 3600000
            popup.close()
            actions.training()
            actions.skillPick(1)
        }""")
        page.locator(notice).scroll_into_view_if_needed()
        page.wait_for_function("n => signals.filter(([name]) => name === 'training_clock_blocked').length === n",
                               arg=opened)
        assert not page.locator("#training [data-do=trainStart]").count()
        page.evaluate("""() => {
            actions.skillPick(2)
            Checkin.update()
            actions.skillPick(1)
        }""")
        page.locator(notice).scroll_into_view_if_needed()
        expect(training_clock_blocked=opened)
        # Back on time, the open panel offers training again by itself.
        advance(page.evaluate("now") + 3600000)
        page.locator("#training [data-do=trainStart]").wait_for()
    expect(training_clock_blocked=2, training_started=1)
    # Unlock a style by claiming a result. Escape and storage failure
    # must leave today's choice available without recording a selection.
    page.evaluate("""() => {
        popup.close()
        const day = Training.day(now)
        state.journey.training = {skills:{2:{level:4,day}}, days:[day],
            jobs:[{index:2,start:now-8*3600000,end:now,restore:false}]}
        Training.practice(state, now, 'near')
        save()
        render()
        actions.training()
    }""")
    tap(claim)
    expect(play_style_advanced=1, play_style_selected=0)
    styles = '#training [data-do=trainStyles]'
    pick = '#play-styles [data-do=trainStylePick]'
    tap(styles)
    page.wait_for_function("() => signals.some(([key]) => key === 'play_styles_viewed')")
    tap('dialog .dialog-head [data-do=menuBack]')
    expect(play_style_selected=0)
    tap(styles)
    page.evaluate("""() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key === saveKey) throw Error('intentional storage failure')
            return write.call(this, key, value)
        }
        try { actions.trainStylePick(0, Training.day(now)) }
        finally { Storage.prototype.setItem = write }
    }""")
    expect(play_style_selected=0, season_save_failed=2)
    assert not page.evaluate("state.journey.training.style")
    tap(pick)
    page.evaluate("""() => actions.trainStylePick(0, Training.day(now))""")
    expect(play_style_selected=1, play_style_blocked=1, play_style_advanced=1)

    # A solo completion isn't a win. A shared golfer, identical plan and
    # identical playoff produce a genuine tie, regardless of seat order.
    expect(match_result_viewed=0)
    page.evaluate("""() => {
        popup.close()
        window.signals.length = 0
        const book = FriendlyBook
        let host = book.create([], state, 1234, now, 4, 345)
        for (let i = 0; i < 3; i++) host = book.play(host, 1234, i, i % 2, i === 1, now)
        const joined = book.join([], state, book.players(host[0]), 4321, now, 345)
        localStorage.setItem('golfer-maker-friends-1', JSON.stringify(joined))
        actions.friends()
        actions.friendRoom(1234)
    }""")
    tap('[data-do="friendPlan"][data-day="1"][data-n="1"]')
    tap('[data-do="friendPlanFocus"][data-n="1"]')
    expect(match_plan_submitted=0, match_hole_played=0, match_result_viewed=0)
    tap('[data-do="friendSubmit"]')
    row = page.locator(".friend-table .friend-standing").nth(1)
    verdict = page.locator(".friend-turn[data-private] .turn-verdict")
    offer = page.locator("#friend-board [data-do=memberBenefits]")
    row.scroll_into_view_if_needed()
    page.wait_for_function("() => signals.some(([name]) => name === 'match_result_viewed')")
    verdict.scroll_into_view_if_needed()
    page.wait_for_function("() => signals.some(([name]) => name === 'match_turn_viewed')")
    offer.scroll_into_view_if_needed()
    page.wait_for_function("() => signals.some(([name]) => name === 'membership_offer_viewed')")
    # Scrolling between the two impressions must neither drop nor double either.
    row.scroll_into_view_if_needed()
    verdict.scroll_into_view_if_needed()
    offer.scroll_into_view_if_needed()
    page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    expect(match_plan_submitted=1, match_hole_played=3, link_round_completed=1,
           leaderboard_viewed=1, match_result_viewed=1, match_turn_viewed=1,
           membership_offer_viewed=1, membership_offer_opened=0)
    assert page.evaluate("signals.find(([name]) => name === 'match_result_viewed')[1]") == {
        "mode": "link", "match_rules": "course", "match_format": "standard", "result_band": "tie"
    }
    assert page.evaluate("signals.filter(([name]) => name === 'match_hole_played').map(([, d]) => d)") == [
        {**play, "match_format": "standard"} for play in plays
    ]

    # Distinguish stale-card and local storage failures from successful saves.
    page.evaluate("""() => {
        Relay.open()
        localStorage.setItem('gm-relay-1-guest', '[]')
        actions.relayNew(0)
        FieldDuel.open(0)
        actions.fieldNotes()
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('golfer-maker-field-')) throw Error('intentional storage failure')
            return write.call(this, key, value)
        }
        try { actions.fieldSnapshot() }
        finally { Storage.prototype.setItem = write }
    }""")
    expect(relay_save_failed=1, relay_started=0, field_save_failed=1, field_snapshot_saved=0)
    page.close()
    print("PASS semantic events · drills, daily credits, shots, matches, sharing, season and save failure")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium") or which("google-chrome")))
        try:
            check(browser)
        finally:
            browser.close()
