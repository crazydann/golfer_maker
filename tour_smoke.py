"""Two independent phones exchange tour cards, including an identical daily round."""

from os import getenv
from shutil import which
import traceback
from urllib.parse import urldefrag, urlsplit

from playwright.sync_api import sync_playwright

import arena_smoke
import member_smoke
from friendly_smoke import CLOSE, GUEST, HOME, HOST, SITE, phone, season, tap
from tools.guest_fixture import drag_control


def button(page, action, number=None):
    suffix = f'[data-n="{number}"]' if number is not None else ""
    tap(page, f'dialog [data-do="tour{action}"]{suffix}')


def create(page, name):
    page.fill("#golfer-name", name)
    tap(page, "[data-do=begin]")
    return season(page)


def lobby(page):
    tap(page, HOME)
    tap(page, "#friendly [data-do=tourHub]")


def start(page, specialty):
    button(page, "Style", specialty)
    button(page, "Start")
    page.locator("#tour-play").wait_for()
    assert page.evaluate("TourView.current().specialty") == specialty


def quick_hole(page, index):
    # Exercise the same DOM controls for the middle holes without scrolling
    # to each shot on the slowest devices. Keep native touches at both turns.
    page.evaluate("""index => {
        for (const action of ['tourStrike', 'tourPutt', 'tourNext']) {
            const target = document.querySelector('#tour-play [data-do=' + action + ']')
            if (!target || target.disabled) throw Error('Missing ' + action + ' on hole ' + (index + 1))
            target.click()
            if (action === 'tourStrike') {
                const putt = document.querySelector('#tour-play [data-do=tourPutt]')
                if (getComputedStyle(putt).pointerEvents !== 'none') throw Error('Unguarded follow-up putt')
            }
        }
        if (!TourView.current().holes[index]?.strokes) throw Error('Unscored hole ' + (index + 1))
    }""", index)


def reload_round(page, expected):
    page.reload()
    page.locator(HOME + " i.bang").wait_for()
    lobby(page)
    button(page, "Resume", 0)
    assert page.evaluate("TourView.current()") == expected


def on_screen(page, selectors):
    # Check before a locator can scroll the dialog to find the next button.
    assert page.locator(selectors).evaluate_all("""items => items.length > 0 && items.every(el => {
        const r = el.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight && r.width >= 44 && r.height >= 44 &&
            el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2))
    })"""), (page.viewport_size, selectors)


def check_aim(page):
    on_screen(page, '#tp-forecast, [data-do=tourAim], [data-do=tourStrike]')
    line = page.locator('#tp-aim')
    before = line.inner_text()
    page.locator('#tp-forecast').tap(position={'x': 35, 'y': 85})
    assert line.inner_text() == before
    if page.context.browser.browser_type.name == 'chromium':
        drag_control(page, '#tp-forecast', 48, cancel=True)
        assert line.inner_text() == before
    drag_control(page, '#tp-forecast', 32)
    assert line.inner_text() == '오른쪽 4m'
    drag_control(page, '#tp-forecast', -32)
    assert line.inner_text() == before
    assert not page.evaluate("TourView.current().holes.length")


def check_green(page):
    page.locator('#tour-play.tp-settling').wait_for(state='detached')
    on_screen(page, '#tp-read, #tp-ruler, [data-do=tourPutt], [data-do=tourLine], [data-do=tourPace]')
    drag_control(page, '#tp-read', -48)
    assert page.inner_text('#tp-line') == '왼쪽 1 컵'
    drag_control(page, '#tp-read', 48)
    ruler = page.locator('#tp-ruler')
    before = float(ruler.get_attribute('aria-valuenow'))
    drag_control(page, '#tp-ruler', 36)
    assert float(ruler.get_attribute('aria-valuenow')) > before
    drag_control(page, '#tp-ruler', -36)
    assert float(ruler.get_attribute('aria-valuenow')) == before
    ruler.press('ArrowRight')
    assert float(ruler.get_attribute('aria-valuenow')) == round(before + .1, 2)
    ruler.press('ArrowLeft')
    assert not page.evaluate("TourView.current().holes[0].strokes")


def play(page, *, checkpoint=None, manual=False, quick=False):
    pars = page.evaluate("""Array.from({length: 18}, (_, i) =>
        TourMatch.course(TourView.current(), i).par)""")
    assert sorted(pars) == [3] * 4 + [4] * 10 + [5] * 4, pars
    assert sum(pars[:9]) == sum(pars[9:]) == 36
    for n, par in enumerate(pars):
        if quick or n not in (0, 1, 2, 8, 17):
            quick_hole(page, n)
            continue
        if n == 0:
            check_aim(page)
        if par > 3:
            if n == 17:
                assert "투온" in page.inner_text('[data-do=tourRoute][data-n="1"]')
            button(page, "Route", 1)
        else:
            assert not page.locator("#tour-play [data-do=tourRoute]").count()
        # Pick one of the clubs actually in this golfer's bag.
        option = page.locator("#tour-play [data-do=tourClub][aria-pressed=false]").first
        club = int(option.get_attribute("data-n"))
        button(page, "Club", club)
        button(page, "Shape", n % 3)
        button(page, "Aim", 2)
        button(page, "Strike")
        partial = page.evaluate("TourView.current()")
        assert len(partial["holes"]) == n + 1
        hole = partial["holes"][n]
        setup = hole["setup"]
        assert (setup["club"], setup["shape"], setup["aim"]) == (club, n % 3, 2)
        assert setup.get("route", 0) == int(par > 3)
        if par == 5:
            assert len(hole["lead"]["shots"]) == (1 if n == 17 else 2)
        assert "strokes" not in hole
        if checkpoint == "approach" and n == 0:
            # The shot belongs to this round even before a putt is chosen.
            reload_round(page, partial)

        # A hole-in-one needs confirmation but no putt.
        direct = (manual or n == 0) and n != 1 and hole["green"]["distance"] > 0
        if direct:
            button(page, "Read")
            if n == 0:
                check_green(page)
            button(page, "Line", -0.5)
            button(page, "Pace", 0.1)
            assert page.text_content("#tour-play output.tp-sr") == page.text_content("#tp-power")
        button(page, "Putt", int(direct))
        score = page.evaluate("TourView.current().holes.at(-1)")
        assert score["strokes"] == score["before"] + score["putts"]
        if direct:
            assert score["putt"]["aim"] == -0.5
            assert score["putt"]["power"] == round(hole["green"]["distance"] + 0.1, 2)
        else:
            assert score["putt"] is None
        if checkpoint == "turn" and n == 8:
            # The invited golfer can pause at the turn without losing the
            # original opponent, restarting the front nine or rerolling a shot.
            first_nine = page.evaluate("TourView.current()")
            button(page, "Hub")
            reload_round(page, first_nine)
            assert "전반 9홀 완료" in page.inner_text("#tour-play")
        button(page, "Next")
    page.locator("#tour-board").wait_for()
    card = page.evaluate("TourMatch.card(TourView.current())")
    assert len(card["holes"]) == 18
    return card


def share(page):
    button(page, "Share")
    link = page.input_value("#tour-share textarea")
    base, fragment = urldefrag(link)
    assert base == SITE and fragment.startswith("tour=")
    assert len(link) <= 4096 and not any(name in link for name in (HOST, GUEST))
    assert page.evaluate("""hash => {
        const card = TourBook.decode('#' + hash)
        return card && !('player' in card) && card.holes.length === 18
    }""", fragment)
    return link


def accept_reply(page, link, malformed=False):
    # Exercise the home-screen paste path, without involving the OS clipboard.
    tap(page, CLOSE)
    tap(page, HOME)
    tap(page, "dialog [data-do=friendPaste]")
    if malformed:
        page.fill("#friend-input", link[:-3] + "!!!")
        tap(page, "dialog [data-do=friendRead]")
        page.locator("dialog [role=alert]").wait_for()
    page.fill("#friend-input", link)
    tap(page, "dialog [data-do=friendRead]")
    button(page, "Accept")


def compare(page, mine, other):
    def score(card):
        strokes = sum(h["strokes"] for h in card["holes"])
        distance = sum(round(100 * h["result"]["miss"]) for h in card["holes"])
        return strokes, distance

    a, b = score(mine), score(other)
    expected = "win" if a < b else "loss" if a > b else "tie"
    page.locator(f"#tour-board[data-compared=true][data-result={expected}]").wait_for()
    button(page, "Scorecard")
    rows = page.locator("#tour-board details[open] .tv-table > div:visible")
    assert rows.count() == 19  # heading and all 18 holes
    assert rows.evaluate_all("""list => list.slice(1).map(row =>
        [...row.querySelectorAll('span')].map(cell => Number(cell.textContent)))""") == [
        [h["par"], h["strokes"], rival["strokes"]]
        for h, rival in zip(mine["holes"], other["holes"])
    ]
    button(page, "Scorecard")
    button(page, "Review")
    page.locator("#tour-review").wait_for()
    tap(page, '#tr-holes [data-do=tourReviewHole][data-n="17"]')
    button(page, "Board")
    button(page, "Hub")
    button(page, "DNA")
    page.locator("#tour-dna").wait_for()
    button(page, "Hub")


def check(browser):
    errors = []
    host = phone(browser, SITE, errors)
    original = create(host, HOST)
    lobby(host)
    button(host, "Setup", 0)
    start(host, 1)
    mine = play(host, checkpoint="approach", manual=True)
    assert not mine["daily"]
    assert not host.evaluate("TourView.pending()")
    first = share(host)

    # New golfer, narrow screen, large text and a different local date.
    guest = phone(browser, first, errors, large=True)
    assert guest.locator("#tour-invite").count() == 0
    other_save = create(guest, GUEST)
    guest.locator("#tour-invite").wait_for()
    assert not guest.locator("#tour-board").count()
    button(guest, "Accept")
    start(guest, 2)
    other = play(guest, checkpoint="turn")
    assert mine["seed"] == other["seed"] and mine["day"] == other["day"]
    reply = share(guest)
    button(guest, "Board")
    accept_reply(host, reply, malformed=True)
    compare(host, mine, other)
    compare(guest, other, mine)
    assert season(host) == original and season(guest) == other_save
    assert not errors, errors
    guest.context.close()
    host.context.close()


def check_daily(browser):
    # Both devices get the same date, rental golfer, choices and draw.
    errors = []
    host = phone(browser, SITE, errors)
    guest = phone(browser, SITE, errors)
    for page, name in ((host, HOST), (guest, GUEST)):
        create(page, name)
        lobby(page)
        button(page, "Setup", 1)
        start(page, 1)
    mine = play(host, quick=True)
    assert mine["daily"] and mine == play(guest, quick=True)

    # An incoming card adds a comparison, never replaces the local first try.
    accept_reply(host, share(guest))
    compare(host, mine, mine)
    host.reload()
    lobby(host)
    button(host, "Setup", 1)
    host.locator("#tour-board[data-result=tie]").wait_for()
    assert host.evaluate("TourMatch.card(TourView.current())") == mine
    assert not errors, errors
    guest.context.close()
    host.context.close()


def check_submission(browser, large):
    """Back keeps the card on this phone. Retry sends the same card once."""
    room, attempts, errors = {}, [], []
    now = 1797476400000

    def exchange(method, uid, key, extra=None):
        if method == "list":
            return dict(now=now, mine=[room] if room else [], open=[], weeks=[], weekly=None)
        if method == "create":
            room.update(id=key, players=[uid], week=0, host=uid, to="", names={uid: HOST},
                        done=[], cards={}, createdAt=now, status="open")
            return
        assert method == "submit" and key == room["id"]
        attempts.append(extra)
        if len(attempts) == 1:
            raise RuntimeError("unavailable")
        room["done"].append(uid)
        room["cards"][uid] = extra

    page = member_smoke.phone(browser, errors, large=large)
    page.expose_function("exchange", exchange)
    page.route("**/assets/arena-api.js", lambda r: r.fulfill(content_type="text/javascript", body=arena_smoke.TRANSPORT))
    member_smoke.create(page, HOST)
    arena_smoke.attach(page, "alice")
    for action in ["arenaPublic", "arenaConfirm", "arenaPlay", "tourStart"]:
        member_smoke.tap(page, action)
    for i in range(17):
        quick_hole(page, i)
    button(page, "Strike")
    button(page, "Putt", 0)
    assert "점수 보내기" in page.inner_text("[data-do=tourNext]")
    card = page.evaluate("TourBook.encode(TourMatch.card(TourView.current()))")
    button(page, "Hub")
    row = page.locator("#arena-hub [data-do=arenaDetail]")
    assert "전송" in row.inner_text()
    assert not attempts
    member_smoke.expect_events(page, tour_round_completed=1, arena_score_sent=0)

    page.reload()
    arena_smoke.attach(page, "alice")
    assert "전송" in row.inner_text() and not attempts
    member_smoke.tap(page, "arenaDetail")
    member_smoke.tap(page, "arenaSubmit")
    assert "전송" in row.inner_text() and attempts == [card]
    member_smoke.expect_events(page, arena_sync_failed=1, arena_score_sent=0)
    member_smoke.tap(page, "arenaDetail")
    page.evaluate("""() => {
        const send = document.querySelector('[data-do=arenaSubmit]')
        send.click()
        actions.arenaSubmit(0, 0, send.dataset.field)
    }""")
    assert "제출 완료" in page.inner_text("#arena-detail")
    assert room["done"] == ["alice"] and attempts == [card, card]
    member_smoke.expect_events(page, arena_score_sent=1, tour_round_completed=0)
    assert not errors, errors
    page.context.close()


def check_offline_owner(browser):
    """Restore the local identity while the server profile stays unavailable."""
    errors = []
    page = phone(browser, SITE, errors, large=True)
    page.wait_for_function("() => navigator.serviceWorker.controller && offlineStatus.includes('준비 완료')", timeout=45000)
    member_smoke.create(page, HOST)
    # Replace only the identity provider in this disposable handset's installed shell.
    account_api = """
        export const localAccount = async () => sessionStorage.identity
        export const ready = localAccount
        export const sameAccount = uid => uid === sessionStorage.identity
        export const getProfile = async () => { window.profileFailed = true; throw Error('offline') }
        export const errorText = () => '연결 안 됨'
        export const logout = async () => { delete sessionStorage.identity }
    """
    page.evaluate("""async source => {
        const name = (await caches.keys()).find(k => k.startsWith('golfer-maker:'))
        const cache = await caches.open(name)
        await cache.put('assets/members-api.js', new Response(source, {headers: {'Content-Type':'text/javascript'}}))
        sessionStorage.identity = 'one'
        for (const uid of ['one', 'two']) {
            localStorage.setItem(guestSeason + '-' + uid, localStorage.getItem(saveKey))
            localStorage.setItem('gm-season-sync-' + uid, JSON.stringify({uid, rev:1}))
        }
        localStorage.setItem('gm-session', 'one')
        const round = TourMatch.create(state, 721, 20000, false, 2)
        const key = TourBook.storageKey('one', 'one')
        TourBook.save(localStorage, key, TourBook.read(localStorage, key), round, null, 20000)
    }""", account_api)
    page.context.set_offline(True)
    page.reload()
    page.wait_for_function("() => window.profileFailed === true")
    assert page.evaluate("!navigator.onLine && !MemberView.profile() && MemberView.localOwner() === 'one' && TourView.pending()")
    lobby(page)
    button(page, "Resume", 0)
    assert page.evaluate("TourView.current().seed") == 721
    button(page, "Strike")
    saved = page.evaluate("TourView.current()")
    reload_round(page, saved)
    # Simulate an identity switch before the auth listener requests a reload.
    page.evaluate("sessionStorage.identity = 'two'")
    button(page, "Hub")
    assert page.locator("#tour-hub [role=alert]").is_visible()
    assert not page.evaluate("TourView.pending()")
    page.evaluate("localStorage.setItem('gm-session', 'two')")
    page.reload()
    lobby(page)
    assert not page.locator("[data-do=tourResume]").count()
    assert page.evaluate("MemberView.localOwner()") == "two"
    page.evaluate("localStorage.setItem('gm-session', '!two')")
    page.reload()
    lobby(page)
    assert page.evaluate("MemberView.isGuest() && !localStorage.getItem('gm-session')")
    assert not page.locator("[data-do=tourResume]").count()
    assert page.evaluate("TourBook.read(localStorage, TourBook.storageKey('one','one')).rows[0].round") == saved
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
            check_daily(browser)
            for large in (False, True):
                check_submission(browser, large)
            if urlsplit(SITE).hostname in ("localhost", "127.0.0.1"):
                check_offline_owner(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
    print("PASS 18-hole tour, shot recovery, direct putt, guest reply, review, DNA and daily first draw")
