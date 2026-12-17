"""Play across two isolated phones. Use a shared test room or local Firebase emulators only."""

from contextlib import contextmanager, suppress
from os import getenv
import re
from shutil import which
import traceback
from urllib.parse import urldefrag, urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

from tools.guest_fixture import capture_events, emulator_document, event_counts, guest_page


SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/").rstrip("/") + "/"
EMULATOR = getenv("GOLFER_EMULATOR") == "1"
HOME = "#schedule [data-do=friends]"
ROOM = "#online-room"
HOST, GUEST = "바닷길프로님", "한강주말골퍼"
CONFIG = """
export const firebaseConfig = { apiKey: 'demo-key', projectId: 'demo-golfer-maker', appId: '1:123:web:demo' }
export const emulator = true
"""
# Replace only the transport in the default suite. Each browser still has
# its own identity, saves, open room, clock, and independently rendered UI.
TRANSPORT = """
export async function connect() {
  const denied = () => Object.assign(Error('unavailable'), { code: 'permission-denied' })
  const room = token => window.roomRead(token)
  const read = async token => {
    const doc = await room(token)
    if (doc && !doc.players[window.phoneId]) throw denied()
    return doc
  }
  const preview = async token => {
    const doc = await room(token)
    if (!doc || doc.closed !== false) throw denied()
    return { course: doc.course, count: Object.keys(doc.players).length }
  }
  return {
    uid: window.phoneId,
    read, preview,
    async join(token, reserve) {
      const seat = reserve(await preview(token))
      const before = await room(token)
      if (before.closed || before.players[window.phoneId]) throw denied()
      const next = { ...before, players: { ...before.players, [window.phoneId]: seat } }
      if (!await window.roomCommit(token, before, next)) throw Error('Concurrent update')
      if (window.interruptJoin) {
        window.interruptJoin = false
        throw Error('Join response lost')
      }
    },
    async close(token) {
      const before = await read(token)
      if (before.host !== window.phoneId) throw denied()
      const next = { ...before, closed: true }
      if (!await window.roomCommit(token, before, next)) throw Error('Concurrent update')
      return next
    },
    async transact(token, edit) {
      if (!navigator.onLine) throw Error('Offline')
      if (window.rejectWrite) {
        window.rejectWrite = false
        throw Object.assign(Error('Rejected by rules'), { code: 'permission-denied' })
      }
      const before = await read(token)
      const next = edit(structuredClone(before))
      if (!await window.roomCommit(token, before, next)) throw Error('Concurrent update')
      return next
    },
    watch(token, changed) {
      let stopped = false, previous
      async function check() {
        if (navigator.onLine) {
          const doc = await read(token)
          const value = JSON.stringify(doc)
          if (!stopped && previous !== value) {
            previous = value
            changed(doc)
          }
        }
        if (!stopped) setTimeout(check, 120)
      }
      check()
      return () => { stopped = true }
    },
  }
}
"""


def mobile(browser, errors, *, large=False):
    width, height = (320, 620) if large else (390, 844)
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, is_mobile=True, has_touch=True,
        reduced_motion="reduce", timezone_id="Asia/Seoul", service_workers="block",
    )
    page.set_default_timeout(20000)

    def guard(route):
        # Never issue sign-in, reads, or writes against the production project.
        dest = urlsplit(route.request.url)
        if dest[:2] == urlsplit(SITE)[:2]:
            if EMULATOR and route.request.resource_type == "document":
                return emulator_document(route, page)
            if dest.path.endswith("/assets/firebase-config.js"):
                return route.fulfill(content_type="text/javascript", body=CONFIG)
            if not EMULATOR and dest.path.endswith("/assets/firebase-transport.js"):
                return route.fulfill(content_type="text/javascript", body=TRANSPORT)
            return route.continue_()
        if EMULATOR and dest.netloc in ("127.0.0.1:8080", "127.0.0.1:9099"):
            return route.continue_()
        errors.append(("forbidden external host", dest.hostname))
        route.abort()

    page.context.route("**/*", guard)
    page.on("pageerror", lambda error: errors.append((width, str(error))))
    page.on("response", lambda r: errors.append((width, r.status, urlsplit(r.url).path))
            if r.status >= 400 and r.url.startswith(SITE) else None)
    if large:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    return page


def phone(browser, url, name, rooms, errors):
    large = name == GUEST
    page = mobile(browser, errors, large=large)

    if not EMULATOR:
        def commit(token, before, after):
            if rooms.get(token) != before:
                return False
            rooms[token] = after
            return True

        uid = 'guest' if large else 'host' if name == HOST else 'visitor'
        page.add_init_script(f"window.phoneId = '{uid}'")
        page.expose_function("roomRead", lambda token: rooms.get(token))
        page.expose_function("roomCommit", commit)

    page.goto(url)
    page.evaluate("document.fonts.ready")
    capture_events(page)
    if large:
        page.locator("#creator .friend-welcome").wait_for()
    assert page.evaluate("document.documentElement.classList.contains('large')") == large
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    page.fill("#golfer-name", name)
    page.tap("[data-do=begin]")
    return page


def season(page):
    game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert page.evaluate("state") == game
    return game


def tap(page, action):
    selector = f'dialog [data-do="{action}"]'
    page.tap(selector)
    assert page.evaluate("""() => {
        const d = document.querySelector('dialog[open]')
        return document.documentElement.scrollWidth <= innerWidth && (!d || d.scrollWidth <= d.clientWidth)
    }"""), ("horizontal overflow", page.viewport_size, action)


def expect_events(page, **counts):
    seen = event_counts(page)
    assert all(seen[name] == n for name, n in counts.items()), (counts, dict(seen))


def wait_events(page, **counts):
    """Wait for asynchronous results to be reported, then check the exact counts."""
    with suppress(PlaywrightTimeoutError):
        page.wait_for_function("""counts => Object.entries(counts).every(([name, n]) =>
            signals.filter(([event]) => event === name).length >= n)""", arg=counts)
    expect_events(page, **counts)


def firestore_commit(url):
    dest = urlsplit(url)
    return dest.netloc == "127.0.0.1:8080" and dest.path.endswith("/documents:commit")


@contextmanager
def rejected_write(page):
    """Reject the next room write as security rules would. Firestore doesn't retry that."""
    if not EMULATOR:
        page.evaluate("window.rejectWrite = true")
        yield
        assert not page.evaluate("window.rejectWrite"), "No room write was rejected"
        return
    pending = [True]

    def reject(route):
        if not pending:
            return route.fallback()
        pending.clear()
        route.fulfill(status=403, json={"error": {
            "code": 403, "status": "PERMISSION_DENIED", "message": "Rejected by the smoke test"}})

    page.route(firestore_commit, reject)
    try:
        yield
    finally:
        page.unroute(firestore_commit, reject)
    assert not pending, "No room write was rejected"


def progress(page, seat, count):
    player = page.locator(f'{ROOM} :is(.online-seat, .friend-standing)[data-id="{seat}"][data-holes="{count}"]')
    try:
        player.wait_for()
    except Exception:
        message = page.locator("dialog [role=alert], dialog .online-status").all_text_contents()
        raise AssertionError(("Expected seat and holes", seat, count, message)) from None
    return int(player.get_attribute("data-total"))


def shot(page, number, pick, focused=False):
    current = f'{ROOM}[data-hole="{number}"]'
    if focused:
        tap(page, "onlineFocus")
    page.tap(f'{current} [data-do="onlinePlay"][data-n="{pick}"]')
    page.locator(f'{ROOM}[data-hole="{number + 1}"]').wait_for()


def check(browser):
    if EMULATOR and urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Run emulator checks only against a locally served checkout")
    errors = []
    rooms = {}
    host = phone(browser, SITE, HOST, rooms, errors)
    host_save = season(host)
    host.tap(HOME)
    tap(host, "online")
    tap(host, "onlineCreate")
    progress(host, 1, 0)
    host.locator(".online-summary[data-status=inviting]").filter(has_text="시작 전").wait_for()
    tap(host, "onlineShare")
    address, fragment = urldefrag(host.input_value("#friend-url"))
    assert address == SITE and re.fullmatch("match=v2-[0-9a-f]{32}", fragment), "Expected a room token only"
    invite = address + "#" + fragment
    if not EMULATOR:
        # A successful OS action does not prove a friend received the URL.
        host.evaluate("Object.defineProperty(navigator, 'clipboard', {value:{writeText:async()=>{}}, configurable:true})")
        tap(host, "friendCopy")
        host.locator('#friend-copy-note').filter(has_text='복사했어요').wait_for()
    tap(host, "onlineRoom")
    if not EMULATOR:
        host.locator(".online-summary[data-status=inviting]").filter(has_text="복사한 링크").wait_for()

    guest = phone(browser, invite, GUEST, rooms, errors)
    guest_save = season(guest)
    guest.locator("[data-do=onlineJoin]").wait_for()
    assert host.locator(ROOM + " .online-seat").count() == 1, "An invitation isn't consent to join"
    assert HOST not in guest.inner_text("dialog")
    assert not guest.locator("dialog .online-seat").count()
    if not EMULATOR:
        guest.evaluate("window.interruptJoin = true")
    tap(host, "online")
    host.locator('.online-room-link[data-status=inviting]').wait_for()
    assert host.locator('.match-golfer strong').inner_text() == '–'
    # A late session refresh for the same user must not unwatch the list.
    host.evaluate("OnlineSync.useAccount(null)")
    tap(guest, "onlineJoin")
    # The list must update without re-opening the room or manually refreshing.
    host.locator('.online-room-link[data-status=playing]').filter(has_text=GUEST).wait_for()
    tap(host, "onlineRoom")
    if not EMULATOR:
        # The server reserved a seat, but this phone never saw the acknowledgement.
        guest.locator("dialog [role=alert]").filter(has_text=re.compile("연결|인터넷")).wait_for()
        expect_events(guest, match_entry_failed=1, match_joined=0)
        token = fragment.split("v2-")[1]
        reserved = rooms[token]["players"]
        assert set(reserved) == {"host", "guest"} and reserved["guest"]["id"] == 2
        guest.reload()
        capture_events(guest)
        guest.locator(HOME + " i.bang").wait_for()
        guest.tap(HOME)
        tap(guest, "online")
        guest.locator("dialog .online-room-link").tap()
        progress(guest, 2, 0)
        assert rooms[token]["players"] == reserved and season(guest) == guest_save
    for page in (host, guest):
        progress(page, 2, 0)
        assert page.locator(HOME + " i.bang").count() == 1
    expect_events(host, match_created=1, match_entry_failed=0)
    if EMULATOR:
        expect_events(guest, match_joined=1, match_entry_failed=0)

    # An old preview is not permission to join after the host closes the
    # invitation. Existing players can finish all holes, including offline.
    visitor = phone(browser, invite, "친구선수", rooms, errors)
    visitor.locator("[data-do=onlineJoin]").wait_for()
    assert HOST not in visitor.inner_text("dialog") and GUEST not in visitor.inner_text("dialog")
    tap(host, "onlineShare")
    host.once("dialog", lambda prompt: prompt.dismiss())
    tap(host, "onlineCloseInvites")
    assert host.locator("#friend-url").is_visible()
    host.once("dialog", lambda prompt: prompt.accept())
    tap(host, "onlineCloseInvites")
    progress(host, 1, 0)
    assert not host.locator("[data-do=onlineShare]").count()
    tap(visitor, "onlineJoin")
    visitor.locator("dialog [role=alert]").filter(has_text="마감").wait_for()
    tap(visitor, "onlineInvite")
    visitor.locator("dialog [role=alert]").filter(has_text="마감").wait_for()
    assert not visitor.evaluate("OnlineSync.rooms().length")
    visitor.close()
    shot(host, 1, 0, focused=True)
    assert progress(guest, 1, 1) == progress(host, 1, 1)
    wait_events(host, score_sync_finished=1)
    # The guest continues while the host is away. Returning cannot consume
    # a second seat or restore a used focus boost.
    host.reload()
    capture_events(host)
    host.locator(HOME + " i.bang").wait_for()
    shot(guest, 1, 1)
    host.tap(HOME)
    tap(host, "online")
    host.tap("dialog .online-room-link")
    progress(host, 2, 1)
    assert not host.locator(ROOM + " [data-do=onlineFocus]:enabled").count()
    # Each upload is reported once it completes. Finish it before the next
    # shot, which would otherwise join the same upload.
    wait_events(guest, score_sync_finished=1)

    if not EMULATOR:
        guest.context.set_offline(True)
        guest.wait_for_function("() => !navigator.onLine")
    shot(guest, 2, 0, focused=True)
    if not EMULATOR:
        progress(host, 2, 1)
        # A score kept on the phone while offline isn't synced yet.
        expect_events(guest, score_sync_finished=1, score_sync_failed=0)
        guest.context.set_offline(False)
    assert progress(host, 2, 2) == progress(guest, 2, 2)
    wait_events(guest, score_sync_finished=2)
    with rejected_write(host):
        shot(host, 2, 1)
        host.locator(ROOM + " .online-status [data-do=onlineRoom]").wait_for()
    expect_events(host, score_sync_failed=1, score_sync_finished=0)
    # Reconnecting sends the kept score as a new upload.
    tap(host, "onlineRoom")
    progress(guest, 1, 2)
    wait_events(host, score_sync_finished=1)
    shot(host, 3, 1)
    progress(guest, 1, 3)
    guest.locator(ROOM + " .friend-target").wait_for()
    # Finishing alone clears only that phone's invitation to play.
    host.locator(HOME + " i.bang").wait_for(state="detached")
    assert guest.locator(HOME + " i.bang").count() == 1
    host.locator(".online-summary[data-status=waiting]").filter(has_text="친구 경기 중").wait_for()
    assert host.locator(ROOM + " .friend-standing").count() == 0
    host.locator(ROOM + " .turn-pending").filter(has_text="마지막 홀").wait_for()
    assert host.locator(ROOM + " .turn-chart circle").count() == 2
    assert not host.locator(ROOM + " .turn-verdict").count()
    if not EMULATOR:
        guest.context.set_offline(True)
        guest.wait_for_function("() => !navigator.onLine")
    tap(host, "online")
    host.locator("[data-do=onlineFilter][data-field=waiting]").tap()
    host.locator('.online-room-link[data-status=waiting]').filter(has_text='친구 2/3홀').wait_for()
    assert not host.locator('.online-room-link .bang').count()
    shot(guest, 3, 0)
    if not EMULATOR:
        guest.locator(".online-summary[data-status=syncing]").wait_for()
        guest.locator(ROOM + " .friend-sub").filter(has_text="임시 순위").wait_for()
        assert not guest.locator(ROOM + " .turn-verdict").count()
        guest.context.set_offline(False)
    host.locator("[data-do=onlineFilter][data-field=finished]").filter(has_text="1").wait_for()
    assert host.locator(".online-room-link").count() == 0
    host.locator("[data-do=onlineFilter][data-field=finished]").tap()
    host.locator('.online-room-link[data-status=finished]').filter(has_text="대결 완료").tap()
    totals = [progress(host, n, 3) for n in (1, 2)]
    for i, (page, before, opponent) in enumerate([(host, host_save, GUEST), (guest, guest_save, HOST)]):
        page.locator(HOME + " i.bang").wait_for(state="detached")
        page.locator(".online-summary[data-status=finished]").wait_for()
        assert page.locator(".match-holes b").count() == 3
        rows = page.locator(ROOM + " .friend-standing")
        rows.nth(1).wait_for()
        page.locator(ROOM + " .friend-turn[data-private] .turn-verdict").wait_for()
        assert page.locator(ROOM + " .turn-chart circle").count() == 3
        ranking = rows.evaluate_all("rs => rs.map(r => [+r.dataset.id, +r.dataset.total, +r.dataset.place])")
        assert len(ranking) == 2 and sorted(r[0] for r in ranking) == [1, 2]
        for seat, total, place in ranking:
            assert total == totals[seat - 1] and place == 1 + sum(t < total for t in totals)
        tap(page, "online")
        diff = totals[i] - totals[1 - i]
        record = f"{int(diff < 0)}승 {int(diff == 0)}무 {int(diff > 0)}패"
        history = page.locator(".online-history").filter(has_text=opponent)
        history.filter(has_text=record).wait_for(state="attached")
        assert page.locator(".online-room-link").count() == 1
        assert season(page) == before

    if not EMULATOR:
        assert len(rooms) == 1
        players = rooms[fragment.split("v2-")[1]]["players"]
        public = {"id", "name", "gender", "look", "body", "level", "scores", "picks", "focus"}
        assert all(set(player) == public for player in players.values())
        assert players["host"]["focus"] == 0 and players["guest"]["focus"] == 1
        assert players["host"]["picks"] == [0, 1, 1] and players["guest"]["picks"] == [1, 0, 0]
    wait_events(host, score_sync_finished=2, score_sync_failed=1)
    wait_events(guest, score_sync_finished=3, score_sync_failed=0)
    assert not errors, errors
    host.close()
    guest.close()
    print("PASS online rounds, invitations, live scores, resume and head-to-head history",
          "(Firebase emulators)" if EMULATOR else "(test transport)")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + trace[:620].replace("\n", " ") + " " + trace[-430:].replace("\n", " "))
            raise
        finally:
            browser.close()
