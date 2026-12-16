"""Play one shared round on two phones with separate saves, then merge their scores."""

from os import getenv
from shutil import which
import traceback
from urllib.parse import urldefrag

from playwright.sync_api import sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/")
HOME = "#schedule [data-do=friends]"
CLOSE = "dialog .dialog-head [data-do=close]"
FOCUS = "#friend-tee [data-do=friendFocus]"
SECOND_ROW = "#friend-board .friend-table .friend-standing:nth-child(2)"
HOST = "바닷길친구들"
GUEST = "마지막홀버디"


def phone(browser, url, errors, large=False):
    width, height = (320, 620) if large else (390, 844)
    # Each player has a fresh browser context and storage.
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", timezone_id="Asia/Seoul",
    )
    page.on("pageerror", lambda error: errors.append((width, str(error))))
    page.on("response", lambda r: errors.append((width, r.status, r.url)) if r.status >= 400 else None)
    page.set_default_timeout(15000)
    if large:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    # A friend can accept after the host's local date changes.
    day = "31" if large else "30"
    page.add_init_script(f"Date.now = () => Date.parse('2026-12-{day}T12:30:00+09:00')")
    page.goto(url)
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.classList.contains('large')") == large
    return page


def season(page):
    game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert page.evaluate("state") == game
    return game


def tap(page, selector):
    page.locator(selector).tap()
    assert page.evaluate("""() => {
        const d = document.querySelector('dialog[open]')
        const content = document.getElementById('game-scroll')
        return document.documentElement.scrollWidth <= innerWidth &&
            content.scrollWidth <= content.clientWidth && (!d || d.scrollWidth <= d.clientWidth)
    }"""), ("horizontal overflow", page.viewport_size, selector)


def hole(page, number, pick, focus=False):
    page.locator(f'#friend-tee[data-hole="{number}"]').wait_for()
    if focus:
        odds = page.locator("#friend-tee [data-do=friendPlay] small")
        before = odds.all_text_contents()
        tap(page, FOCUS)
        assert odds.all_text_contents() != before
    if number == 3:
        assert not page.locator(FOCUS + ":enabled").count(), "Focus available twice"
    tap(page, f'#friend-tee [data-do=friendPlay][data-n="{pick}"]')


def share(page):
    tap(page, "dialog [data-do=friendShare]")
    link = page.locator("#friend-url").input_value()
    base, fragment = urldefrag(link)
    assert base == SITE and fragment.startswith("friends="), link
    players = page.evaluate("link => FriendlyLink.parse(link)", link)
    assert players and all(len(p["scores"]) == 3 for p in players)
    return link, players


def board(page, count):
    page.locator("#friend-board").wait_for()
    rows = page.locator("#friend-board .friend-standing")
    assert rows.count() == count, rows.all_text_contents()
    return rows.evaluate_all("""rows => rows.map(r => ({
        id: Number(r.dataset.id), total: Number(r.dataset.total), place: Number(r.dataset.place)
    }))""")


def par_labels(page):
    tap(page, "dialog .friend-details summary")
    labels = page.locator("dialog .friend-scores").first.locator("small").all_text_contents()
    assert sorted(labels) == ["파3", "파4", "파5"], labels
    tap(page, "dialog .friend-details summary")
    return labels


def expect(page, **counts):
    found = event_counts(page)
    for event, count in counts.items():
        assert found[event] == count, (event, count, found)


def leaderboard(page, views):
    # An open board counts once, when its second row is at least half visible.
    page.locator(SECOND_ROW).scroll_into_view_if_needed()
    page.wait_for_function("n => signals.filter(([e]) => e === 'leaderboard_viewed').length >= n", arg=views)
    expect(page, leaderboard_viewed=views)


def check(browser):
    errors = []
    host = phone(browser, SITE, errors)
    host.fill("#golfer-name", HOST)
    tap(host, "[data-do=begin]")
    host_save = season(host)
    host.reload()
    assert not host.locator(HOME + " i.bang").count()
    tap(host, HOME)
    tap(host, "dialog [data-do=friendStart]")
    hole(host, 1, 1, focus=True)
    host.locator('#friend-tee[data-hole="2"]').wait_for()

    # Reloading must resume without rerolling a hole or restoring spent focus.
    host.reload()
    capture_events(host)
    assert host.locator(HOME + " i.bang").count() == 1
    tap(host, "#nav [data-do=records]")
    assert host.locator(".record-menu [data-do=friends] i.bang").count() == 1
    tap(host, CLOSE)
    tap(host, "#schedule [data-do=todayTasks]")
    assert host.locator("#today-tasks [data-do=friends] i.bang").count() == 1
    tap(host, "#today-tasks [data-do=friends]")
    assert host.locator(".friend-room").count() == 1
    assert host.locator(".friend-room i.bang").count() == 1
    host.locator(".friend-room").first.tap()
    assert not host.locator(FOCUS + ":enabled").count()
    hole(host, 2, 0)
    hole(host, 3, 1)
    first = board(host, 1)
    assert not host.locator(HOME + " i.bang").count()
    order = par_labels(host)
    invite, players = share(host)
    assert len(players) == 1
    owner = players[0]
    assert (owner["name"], owner["picks"], owner["focus"]) == (HOST, [1, 0, 1], 0)
    assert first == [{"id": owner["id"], "total": sum(owner["scores"]), "place": 1}]
    assert season(host) == host_save
    # A solo scorecard has no second row and is not a leaderboard.
    expect(host, leaderboard_viewed=0)

    guest = phone(browser, invite, errors, large=True)
    capture_events(guest)
    guest.locator("#creator .friend-welcome").wait_for()
    assert guest.evaluate("localStorage.getItem(saveKey)") is None
    tap(guest, '#creator [data-field=gender][data-n="0"]')
    guest.fill("#golfer-name", GUEST)
    # The link waits for a golfer, then opens as an invitation to join.
    tap(guest, "[data-do=begin]")
    expect(guest, invite_opened=1, match_invite_viewed=1, link_round_joined=0)
    guest_save = season(guest)
    assert guest_save["player"]["gender"] == "female"
    assert par_labels(guest) == order
    tap(guest, "dialog [data-do=friendJoin]")
    expect(guest, link_round_joined=1)
    # A double tap with animations disabled must never play the following hole.
    guest.locator('#friend-tee [data-do=friendPlay][data-n="0"]').dblclick(delay=20)
    guest.locator('#friend-tee[data-hole="2"]').wait_for()
    hole(guest, 2, 1, focus=True)
    assert guest.locator("#friend-tee .friend-target").inner_text().strip()
    hole(guest, 3, 0)
    standings = board(guest, 2)
    leaderboard(guest, 1)
    assert par_labels(guest) == order
    team = guest.locator(".friend-team strong").inner_text()
    reply, players = share(guest)
    expect(guest, invite_opened=1, match_invite_viewed=1, link_round_joined=1, leaderboard_viewed=1)
    assert players[0] == owner and len(players) == 2
    other = players[1]
    assert other["id"] != owner["id"]
    assert (other["name"], other["picks"], other["focus"]) == (GUEST, [0, 1, 0], 1)
    totals = {p["id"]: sum(p["scores"]) for p in players}
    assert {r["id"]: r["total"] for r in standings} == totals
    for row in standings:
        assert row["place"] == 1 + sum(score < row["total"] for score in totals.values())

    # A home-screen app can paste the reply even if links open in another browser.
    tap(host, CLOSE)
    tap(host, HOME)
    tap(host, "dialog [data-do=friendPaste]")
    host.fill("#friend-input", reply[:-2] + "!!")
    tap(host, "dialog [data-do=friendRead]")
    host.locator('dialog [role=alert]').wait_for()
    expect(host, invite_opened=0)
    host.fill("#friend-input", reply)
    tap(host, "dialog [data-do=friendRead]")
    # A result link previews the merged standings. It is not an invitation,
    # merging is not a join, and only the saved board counts as a leaderboard.
    expect(host, invite_opened=1, match_invite_viewed=0, leaderboard_viewed=0)
    assert par_labels(host) == order
    assert host.locator("#friendly .friend-standing").count() == 2
    assert host.locator(".friend-team strong").inner_text() == team
    assert host.evaluate("JSON.parse(localStorage['golfer-maker-friends-1'])[0].others") == []
    tap(host, "dialog [data-do=friendMerge]")
    assert board(host, 2) == standings
    leaderboard(host, 1)
    expect(host, link_round_joined=0)

    # Opening the received link again must not add a seat or duplicate the room.
    tap(host, CLOSE)
    host.goto(reply)
    assert board(host, 2) == standings
    # Only the hash changed, so this page took the link without reloading.
    # It counts as another opening and another board, never as a join.
    leaderboard(host, 2)
    expect(host, invite_opened=2, match_invite_viewed=0, link_round_joined=0)
    tap(host, CLOSE)
    host.reload()
    tap(host, HOME)
    assert host.locator(".friend-room").count() == 1
    host.locator(".friend-room").first.tap()
    assert board(host, 2) == standings
    tap(host, "dialog [data-do=friendRemove]")
    tap(host, "dialog [data-do=friendRoom]")
    assert board(host, 2) == standings
    tap(host, "dialog [data-do=friendRemove]")
    tap(host, "dialog [data-do=friendDelete]")
    assert not host.locator(".friend-room").count()
    assert season(host) == host_save and season(guest) == guest_save
    assert not errors, errors
    guest.close()
    host.close()
    print("PASS 390×844 + 320×620 · two golfers, resume, invite, reply, standings and duplicate links")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:700].replace("\n", " ") + " " + trace[-420:].replace("\n", " "))
            raise
        finally:
            browser.close()
