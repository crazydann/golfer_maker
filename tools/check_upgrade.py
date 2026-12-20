"""Upgrade a mobile save from --from-ref to this checkout, then stage a local next release."""

import argparse
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

if __package__:
    from .guest_fixture import isolate_amplitude
else:
    from guest_fixture import isolate_amplitude

ROOT = Path(__file__).resolve().parents[1]
SCOPE = "golfer_maker"


def extract(ref, directory):
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}"],
        cwd=ROOT, text=True,
    ).strip()
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git", "archive", commit], cwd=ROOT, stdout=archive, check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as files:
            files.extractall(directory, filter="data")


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_head(self):
        # A CI checkout and its parent can have identical second-resolution mtimes.
        del self.headers["If-Modified-Since"]
        return super().send_head()

    def end_headers(self):
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            path /= "index.html"
        if path.is_file():
            self.send_header("ETag", '"' + hashlib.sha256(path.read_bytes()).hexdigest() + '"')
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(ThreadingHTTPServer):
    # An update requests dozens of validators and concurrently installs the shell.
    request_queue_size = 64


def version(directory):
    return re.search(r"const version = (\d+)", (directory / "sw.js").read_text())[1]


def staged_release(current, target, *, increment=1):
    """Serve a distinguishable next shell without changing the checkout."""
    target.mkdir(parents=True)
    old = version(current)
    new = str(int(old) + increment)
    for src in current.iterdir():
        dest = target / src.name
        if src.name == "sw.js":
            dest.write_text(src.read_text().replace(f"const version = {old}", f"const version = {new}"))
        elif src.name == "pwa.js":
            source, count = re.subn(rf"\bversion:\s*{old}\b", f"version: {new}", src.read_text())
            assert count == 1, "The service worker and page must agree on the version"
            dest.write_text(source)
        elif src.name == "index.html":
            marker = f'<meta name="upgrade-probe" content="{new}">'
            dest.write_text(src.read_text().replace("</head>", marker + "</head>"))
        elif not src.name.startswith("."):
            dest.symlink_to(src, target_is_directory=src.is_dir())
    return new


def reconnect(page):
    page.context.set_offline(True)
    page.wait_for_function("() => !navigator.onLine")
    page.context.set_offline(False)


def set_hidden(page, hidden):
    # A home-screen app can be foregrounded without another navigation.
    page.evaluate("""hidden => {
        if (hidden) {
            Object.defineProperty(document, 'hidden', {configurable: true, value: true})
            Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'})
        } else {
            delete document.hidden
            delete document.visibilityState
        }
        document.dispatchEvent(new Event('visibilitychange'))
    }""", hidden)


def check_auto_update(page, site, release, before):
    # Observe the real worker acknowledgement, not just a newer cache name.
    page.evaluate("""() => {
        navigator.serviceWorker.addEventListener('message', event => {
            if (event.source === navigator.serviceWorker.controller &&
                event.data?.type === 'golfer-maker:assets' && event.data.ready)
                window.__readyRelease = event.data.version
        })
    }""")
    reconnect(page)
    page.wait_for_function("version => window.__readyRelease === version", arg=int(release))
    key = ready(page, site, release)
    set_hidden(page, True)
    set_hidden(page, False)
    # Wait longer than both the 5 s quiet period and the 2 s retry interval.
    page.wait_for_timeout(7500)
    assert page.is_visible("#near-hit") and not page.is_visible("#update")
    assert saved(page) == before, "Installing a worker interrupted a shot"
    page.tap("dialog .dialog-head [data-do=close]")
    page.tap("[data-do=settings]")
    page.tap("[data-do=restart]")
    page.fill("#golfer-name", "수정중")
    set_hidden(page, True)
    set_hidden(page, False)
    page.wait_for_timeout(7500)
    assert page.input_value("#golfer-name") == "수정중", "Update discarded unsaved edits"
    assert page.evaluate("!popup.open && !document.hidden && !document.querySelector('[name=upgrade-probe]')")

    # Cancelling the draft leaves an idle home. No update button or reload call.
    with page.expect_event("load"):
        page.tap("[data-do=abandon]")
    assert page.locator("meta[name=upgrade-probe]").get_attribute("content") == release
    assert ready(page, site, release) == key and saved(page) == before
    assert not page.is_visible("#update")
    print(f"PASS automatic v{release} · held during a shot and editing, reloaded on idle Home")
    return key


def check_same_version(page):
    # A persisted page returning with the same release must stay open.
    page.evaluate("""() => {
        window.__samePage = true
        window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}))
    }""")
    page.wait_for_timeout(1000)
    assert page.evaluate("window.__samePage === true"), "Same version reloaded again"


def check_return(page, site, release, before):
    # Measure only the wait after the new worker confirms the complete shell.
    page.evaluate("""release => {
        let readyAt
        navigator.serviceWorker.addEventListener('message', event => {
            if (event.source === navigator.serviceWorker.controller &&
                event.data?.type === 'golfer-maker:assets' && event.data.ready &&
                event.data.version === release) readyAt ??= performance.now()
        })
        window.addEventListener('pagehide', () => {
            if (readyAt !== undefined)
                sessionStorage.returnDelay = performance.now() - readyAt
        }, {once: true})
    }""", int(release))
    with page.expect_event("load"):
        set_hidden(page, False)
    assert page.locator("meta[name=upgrade-probe]").get_attribute("content") == release
    delay = page.evaluate("Number(sessionStorage.returnDelay)")
    assert 0 <= delay < 4500, ("Expected immediate return after worker readiness", delay)
    key = ready(page, site, release)
    assert saved(page) == before, "Foreground update changed the save"

    check_same_version(page)
    print(f"PASS foreground v{release} · applied on return in {delay:.0f} ms after ready, no reload loop")
    return key


def ready(page, site, release):
    key = f"golfer-maker:{site}:{release}"
    # A worker can answer the readiness probe before activation removes old files.
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        keys, status, active = page.evaluate("""async () => [
            await caches.keys(), offlineStatus, navigator.serviceWorker.controller?.state
        ]""")
        if keys == [key] and active == "activated" and "준비 완료" in status:
            return key
        page.wait_for_timeout(100)
    raise AssertionError(("Expected ready cache", key, keys, status, active))


def saved(page):
    snapshot = page.evaluate("localStorage.getItem(saveKey)")
    data = json.loads(snapshot)
    assert data["game"]["checkin"] and data["game"] == page.evaluate("state"), "Save mismatch"
    assert data["sound"] is False and page.evaluate("sound === false"), "Mute was lost"
    return snapshot


def friend_book(page):
    return page.evaluate("JSON.parse(localStorage.getItem('golfer-maker-friends-1'))")


def check_focus(page, me, *, gain, relief, ceiling, floor):
    hole = len(me["scores"])
    tee = page.locator(f'#friend-tee[data-hole="{hole + 1}"]')
    tee.wait_for()
    labels = tee.locator("[data-do=friendPlay] small")

    def displayed():
        return [[int(n) for n in re.findall(r"(\d+)%", text)] for text in labels.all_text_contents()]

    chances = me["chances"][hole]
    assert displayed() == chances
    tee.locator("[data-do=friendFocus]").tap()
    expected = []
    for birdie, _, bogey in chances:
        bogey = max(floor, bogey - relief)
        birdie = min(ceiling, 100 - bogey, birdie + gain)
        expected.append([birdie, 100 - birdie - bogey, bogey])
    assert displayed() == expected, (displayed(), expected)


def check(page, temp, ref):
    previous = temp / "previous" / SCOPE
    extract(ref, previous)
    current = temp / "current" / SCOPE
    current.parent.mkdir()
    current.symlink_to(ROOT, target_is_directory=True)
    old, new = version(previous), version(current)
    legacy_training = old == "21" and int(new) >= 22
    annual_training = old == "37" and int(new) >= 38
    friendly_rules = old == "38" and int(new) >= 39
    if legacy_training:
        page.clock.set_fixed_time("2026-12-15T00:00:00Z")

    errors = []
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)

    # Keep the origin, service worker scope and browser storage across releases.
    folder = previous.parent
    with Server(("127.0.0.1", 0), lambda *a: Handler(*a, directory=folder)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        site = f"http://127.0.0.1:{server.server_port}/{SCOPE}/"
        try:
            page.goto(site)
            ready(page, site, old)
            page.tap("[data-do=begin]")
            page.tap("[data-do=step]")
            page.tap("[data-do=settings]")
            page.tap("dialog [data-do=sound]")
            page.tap("dialog [data-do=close]")
            if friendly_rules:
                page.tap("#schedule [data-do=friends]")
                page.tap("[data-do=friendStart]")
                page.tap('#friend-tee [data-do=friendPlay][data-n="0"]')
                page.wait_for_selector('#friend-tee[data-hole="2"]')
                page.tap("dialog .dialog-head [data-do=close]")
                previous_round, = friend_book(page)
                assert "rules" not in previous_round["me"]
                # Capture the v38 engine's expected finish without saving either shot.
                previous_scores = page.evaluate("""({id, me}) => {
                    const second = Friendly.play(id, me, 1, true)
                    return Friendly.play(id, second, 0).scores
                }""", previous_round)
            if annual_training:
                # Preserve the former cap AND an in-flight lesson across the upgrade.
                page.evaluate("""() => {
                  const now = Date.now(), day = Training.day(now)
                  state.journey = { ...state.journey, training: {
                    skills: { 2: { level: 5, day } }, days: [day - 2, day - 1],
                  }}
                  if (!Training.start(state, 4, now)) throw Error('Unable to prepare old lesson')
                  save()
                }""")
            if legacy_training:
                # Create the original single-timer save through the old UI.
                page.tap("#schedule [data-do=training]")
                page.tap('#training [data-do=skillPick][data-n="2"]')
                page.tap("#training [data-do=trainStart]")
                page.tap("dialog .dialog-head [data-do=close]")
                legacy_job = page.evaluate("state.journey.training.job")
                assert legacy_job["index"] == 2
            before = saved(page)
            if old == "12":
                assert page.evaluate("localStorage.getItem('golfer-maker-sound') === null")

            folder = current.parent
            watched = ("index.html", "app.js", "style.css", "pwa.js")
            automatic = (previous / "vendor/auto-update.js").is_file()
            current_auto = (current / "vendor/auto-update.js").is_file()
            changed = any((previous / f).read_bytes() != (current / f).read_bytes() for f in watched)
            if automatic and old != new:
                with page.expect_event("load"):
                    reconnect(page)
            elif not automatic and changed:
                # Already-open v41 and earlier pages still run the legacy prompt.
                reconnect(page)
                page.wait_for_selector("#update:visible")
                assert saved(page) == before
                with page.expect_event("load"):
                    page.tap("#update")
            else:
                # Documentation-only pushes do not need a new worker or a prompt.
                assert not changed, "An automatic shell update requires a new worker version"
                page.reload()
            key = ready(page, site, new)
            assert saved(page) == before, "Update changed the save"
            print(f"PASS {ref} v{old} → v{new} · save and mute preserved")
            if current_auto:
                assert page.evaluate("typeof window.AppUpdates?.watch === 'function'")
                future = temp / "future" / SCOPE
                new = staged_release(current, future)
                page.tap("[data-do=near]")
                page.wait_for_selector("#near-hit")
                folder = future.parent
                key = check_auto_update(page, site, new, before)
                returning = temp / "returning" / SCOPE
                new = staged_release(current, returning, increment=2)
                # Publish while away, within the old 30 s cooldown and just
                # after a tap. No reconnect or manual update can do the work.
                check_same_version(page)
                page.tap("[data-do=settings]")
                page.tap("dialog [data-do=close]")
                set_hidden(page, True)
                folder = returning.parent
                key = check_return(page, site, new, before)
            assert not errors, errors
        finally:
            server.shutdown()

    # Stop the origin too so even worker-initiated fetches must use cached files.
    page.context.set_offline(True)
    response = page.reload()
    assert response.from_service_worker
    ready(page, site, new)
    if current_auto:
        assert page.locator("meta[name=upgrade-probe]").get_attribute("content") == new
    assert saved(page) == before, "Offline reload changed the save"
    cached = page.evaluate("async key => (await (await caches.open(key)).keys()).map(r => r.url)", key)
    for url in page.eval_on_selector_all("script[src]:not(#amplitude-web-experiment), link[rel=stylesheet]", "els => els.map(e => e.src || e.href)"):
        assert url in cached, ("Missing offline asset", url)
    assert site + "assets/audio.js" in cached and page.evaluate("mixer === CourseAudio && !!mixer")
    if friendly_rules:
        assert friend_book(page) == [previous_round]
        page.tap("#schedule [data-do=friends]")
        page.tap(".friend-room")
        check_focus(page, previous_round["me"], gain=10, relief=5, ceiling=97, floor=0)
        page.tap('#friend-tee [data-do=friendPlay][data-n="1"]')
        page.tap('#friend-tee[data-hole="3"] [data-do=friendPlay][data-n="0"]')
        page.wait_for_selector("#friend-board")
        finished, = friend_book(page)
        assert finished["me"]["scores"] == previous_scores and finished["me"]["focus"] == 1
        assert finished["me"]["chances"] == previous_round["me"]["chances"]
        page.tap("#friendly [data-do=friends]")
        page.tap("[data-do=friendStart]")
        fresh, retained = friend_book(page)
        assert retained == finished and fresh["me"]["rules"] == 2
        check_focus(page, fresh["me"], gain=4, relief=2, ceiling=49, floor=4)
        page.tap("dialog .dialog-head [data-do=close]")
        assert saved(page) == before, "Friend matches changed the season"
        print("PASS v38 match resumed and finished offline, new match uses revised focus odds")
    if legacy_training:
        # Reading the old timer did not rewrite it. Starting a different
        # skill offline must preserve both the old skill and its deadline.
        page.clock.set_fixed_time("2026-12-15T00:00:30Z")
        page.tap("#schedule [data-do=training]")
        first = '#training [data-do=skillPick][data-n="2"]'
        second = '#training [data-do=skillPick][data-n="4"]'
        assert not page.locator(first + " .bang").count()
        assert page.locator(second + " .bang").is_visible()
        page.tap(second)
        page.tap("#training [data-do=trainStart]")
        log = json.loads(saved(page))["game"]["journey"]["training"]
        assert "job" not in log and len(log["jobs"]) == 2 and legacy_job in log["jobs"], log
        other = next(job for job in log["jobs"] if job["index"] == 4)
        assert other["end"] == legacy_job["end"] + 30000

        page.clock.set_fixed_time("2026-12-15T00:01:00Z")
        page.reload()
        ready(page, site, new)
        page.tap("#schedule [data-do=training]")
        assert page.locator(first + " .bang").is_visible()
        assert not page.locator(second + " .bang").count()
        page.tap(first)
        page.tap("#training [data-do=trainClaim]")
        log = json.loads(saved(page))["game"]["journey"]["training"]
        assert log["skills"]["2"]["level"] == 1 and log["jobs"] == [other], log
        page.tap("dialog .dialog-head [data-do=close]")
        print("PASS migrated the v21 timer offline and claimed it without changing the second timer")
    if old == "15":
        # A player created before appearance selection gets one optional choice.
        page.tap("#profile [data-do=player]")
        assert page.input_value("#saved-look") == "2"
        page.fill("#saved-look", "3")
        assert page.locator("dialog .bio img").get_attribute("src").endswith("/3-4.webp")
        page.tap("dialog [data-do=close] >> nth=0")
        assert saved(page) == before, "Previewing a different face changed the save"
        page.tap("#profile [data-do=player]")
        assert page.input_value("#saved-look") == "2"
        page.fill("#saved-look", "0")
        page.tap("dialog [data-do=saveLook]")
        assert page.locator("#saved-look").count() == 0
        expected = json.loads(before)
        expected["game"]["player"]["look"] = 0
        assert json.loads(saved(page)) == expected, "Appearance changed other player data"
        page.reload()
        ready(page, site, new)
        assert json.loads(saved(page)) == expected
        assert page.locator(".club-home .player").get_attribute("src").endswith("/0-4.webp")
    page.tap("[data-do=near]")
    page.tap("#near-hit")
    page.wait_for_selector(".near-result")
    page.tap("[data-do=toggleFavorite]")
    assert page.evaluate("state.near.shots === 1 && state.journey.favorites.length === 1")
    if annual_training:
        page.tap("dialog .dialog-head [data-do=close]")
        page.tap("#schedule [data-do=training]")
        page.tap('#training [data-do=skillPick][data-n="2"]')
        page.tap('#training [data-do=trainStyles]')
        page.tap('#play-styles [data-do=trainStylePick][data-n="0"]')
        page.tap('#training [data-do=trainStart][data-n="2"]')
        log = json.loads(saved(page))["game"]["journey"]["training"]
        old_log = json.loads(before)["game"]["journey"]["training"]
        assert log["skills"]["2"]["level"] == 5 and log["total"] == 3
        assert log["jobs"][0] == old_log["jobs"][0] and len(log["jobs"]) == 2
        assert log["style"]["index"] == 0 and log["field"]["count"] == 1
        print("PASS former Lv.5, retained timer, new offline style and Lv.6 lesson")
    after = saved(page)
    page.reload()
    ready(page, site, new)
    assert saved(page) == after, "Offline shot was lost"
    assert not errors, errors
    print(f"PASS v{new} · save, mute, {len(cached)} cached files, offline shot and favorite")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-ref", default="HEAD^")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                                has_touch=True, reduced_motion="reduce")
        isolate_amplitude(page)
        check(page, Path(temp), args.from_ref)
        browser.close()
