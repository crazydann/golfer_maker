"""Verify the published PWA and all of its cached bytes against the checkout."""

import hashlib
import os
from pathlib import Path
import re
import shutil
import time
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright, Error

ROOT = Path(__file__).resolve().parent.parent
SITE = os.environ.get("GOLFER_URL", "https://crazydann.github.io/golfer_maker/").rstrip("/") + "/"
VERSION = re.search(r"const version = (\d+)", (ROOT / "sw.js").read_text())[1]


def digest(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def check(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    try:
        page = context.new_page()
        page.set_default_timeout(30000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
        for path in ["", "sw.js", "app.js", "preview/field.mp3", "preview/practice.mp4"]:
            response = context.request.get(urljoin(SITE, path), headers={"Cache-Control": "no-cache"})
            assert response.ok, (response.status, response.url)
            assert hashlib.sha256(response.body()).hexdigest() == digest(path or "index.html"), (
                "Waiting for published revision", path or "index.html")
        assert page.goto(SITE).ok
        key = f"golfer-maker:{SITE}:{VERSION}"
        page.wait_for_function("""() => !!navigator.serviceWorker.controller &&
            offlineStatus.includes('준비 완료')""")
        hashes = page.evaluate("""async name => {
            const cache = await caches.open(name)
            const entries = await Promise.all((await cache.keys()).map(async req => {
                const data = await (await cache.match(req)).arrayBuffer()
                const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
                return [req.url, [...bytes].map(n => n.toString(16).padStart(2, '0')).join('')]
            }))
            return entries
        }""", key)
        hashes = dict(hashes)
        for url, actual in hashes.items():
            path = url.removeprefix(SITE) or "index.html"
            assert url.startswith(SITE) and (ROOT / path).resolve().is_relative_to(ROOT)
            assert digest(path) == actual, ("Stale published asset", path)
        for url in page.eval_on_selector_all("script[src], link[rel=stylesheet]", "els => els.map(e => e.src || e.href)"):
            assert url in hashes, ("Missing offline dependency", url)
        page.tap('[data-do=begin]')
        page.tap('[data-do=step]')
        before = page.evaluate("localStorage.getItem(saveKey)")
        assert before and page.evaluate("!!state.checkin")
        assert not errors, errors
        context.set_offline(True)
        page.reload()
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        page.tap('[data-do=near]')
        page.tap('#near-hit')
        page.wait_for_selector('.near-result')
        assert page.evaluate("state.near.shots") == 1
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("[data-do=signature]")
        page.tap("#shot-hit")
        page.wait_for_selector("#shot-result:not([hidden])")
        assert page.locator("canvas.field-view").get_attribute("data-phase") == "rest"
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("[data-do=putt]")
        page.wait_for_selector("canvas.field-view[data-phase=address]")
        page.tap("#putt-hit")
        page.wait_for_selector("#putt-result:not([hidden])")
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("#schedule [data-do=invite]")
        page.tap('#invite [data-do=invitePlay][data-n="0"]')
        page.wait_for_selector("#invite-result")
        page.tap("dialog .dialog-head button[data-do=close]")
        page.tap("#schedule [data-do=training]")
        page.tap("#training [data-do=trainStart]")
        job = page.evaluate("state.journey.training.job")
        page.reload()
        assert page.evaluate("state.journey.invite.holes.length") == 1
        assert page.evaluate("state.journey.training.job") == job
        page.tap("#schedule [data-do=training]")
        page.evaluate("() => { const end = state.journey.training.job.end; Date.now = () => end; Checkin.update() }")
        page.tap("#training [data-do=trainClaim]")
        assert page.evaluate("Training.read(state, Date.now()).rows.some(r => r.level === 1)")
        page.tap("dialog .dialog-head button[data-do=close]")
        before = page.evaluate("localStorage.getItem(saveKey)")
        page.tap("#schedule [data-do=friends]")
        page.tap("[data-do=friendStart]")
        page.tap("#friend-tee [data-do=friendPlay][data-n='0']")
        page.reload()
        page.tap("#schedule [data-do=friends]")
        page.tap(".friend-room")
        for n in (2, 3):
            page.tap(f"#friend-tee[data-hole='{n}'] [data-do=friendPlay][data-n='1']")
        page.tap("[data-do=friendShare]")
        invite = page.input_value("#friend-url")
        assert invite.startswith(SITE + "#friends=")
        assert page.evaluate("url => FriendlyLink.parse(url)[0].picks", invite) == [0, 1, 1]
        assert before == page.evaluate("localStorage.getItem(saveKey)")
        assert not errors, errors
        print(f"PASS {SITE} v{VERSION} · {len(hashes)} cached SHA-256 matches · check-in, offline reload, daily shot, approach, putt, invitation, training and friend match")
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        deadline = time.monotonic() + int(os.environ.get("PAGES_WAIT_SECONDS", "0"))
        while True:
            try:
                check(browser)
                break
            except (AssertionError, Error, OSError) as exc:
                if time.monotonic() >= deadline:
                    print(f"::error::Pages check failed {str(exc)[:450]}")
                    raise
                print(f"Waiting for the deployment. {str(exc)[:200]}", flush=True)
                time.sleep(15)
        browser.close()
