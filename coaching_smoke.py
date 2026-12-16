"""Exercise coaching, fine aiming and actual Web Audio starts in a new mobile profile."""

from os import getenv
import traceback
from shutil import which

from playwright.sync_api import sync_playwright

from tools.guest_fixture import guest_page


def check(browser):
    page = guest_page(
        browser, viewport={"width": 320, "height": 620}, has_touch=True,
        is_mobile=True, reduced_motion="reduce",
    )
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("""
      Date.now = () => Date.UTC(2026, 11, 14, 0, 30)
      localStorage.setItem('golfer-maker-large-text', 'on')
      // Observe real sources without replacing the playback implementation.
      window.started = []
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.started.push(this.buffer.duration)
        return start.apply(this, args)
      }
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    popup = page.locator("dialog#popup")

    def tap(selector):
        scope = popup if popup.is_visible() else page
        scope.locator(selector + ":visible").tap()
        assert page.evaluate("""() => {
            const d = document.querySelector('dialog[open]')
            return document.documentElement.scrollWidth <= innerWidth &&
              (!d || d.scrollWidth <= d.clientWidth)
        }"""), ("horizontal overflow", selector)

    def action(name):
        tap('.dialog-head [data-do="close"]' if name == "close" else f'[data-do="{name}"]')

    def saved():
        result = page.evaluate("state")
        assert result == page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
        return result

    action("settings")
    assert page.evaluate("started") == []
    tap('[data-do="volume"][data-n="0"]')
    page.wait_for_function("started.length === 1")
    action("sound")
    page.reload()
    assert page.evaluate("!sound && volume === 0")
    action("begin")
    action("step")
    assert "12:00" in page.locator(".next-check").inner_text()
    action("near")
    before = popup.locator("#near-read b").inner_text()
    tap("#near-more")
    assert "3.4 m" in popup.locator("#near-read small").inner_text()
    tap("#near-less")
    assert before == popup.locator("#near-read b").inner_text()
    for _ in range(5):
        tap("#near-more")
    tap("#near-hit")
    assert saved()["near"]["last"] == -3
    assert "3.0 m" in popup.locator(".near-distance").inner_text()
    action("near")
    assert "3.0 m" in popup.locator(".last-label").inner_text()
    assert popup.locator(".last-shot").is_visible()
    tap("#near-hit")
    assert saved()["near"]["shots"] == 2
    action("close")
    action("lesson")
    tap('[data-do="answer"][data-n="0"]')
    before = saved()
    action("coach")
    assert popup.locator("[data-retake]").count() == 3
    tap('[data-retake="1"]')
    assert saved()["stats"] == before["stats"]
    tap(".retake-shot")
    first = saved()
    assert first["stats"][1] == before["stats"][1] + 1
    assert "레슨 완료" in popup.locator(".retake-footer").inner_text()
    tap(".retake-shot")
    second = saved()
    assert "오차가" in popup.locator(".retake-message").inner_text()
    assert second["stats"] == first["stats"]
    for key in ("money", "energy", "checkin"):
        assert second[key] == before[key]
    assert page.evaluate("started") == []
    page.reload()
    assert saved() == second
    action("lesson")
    assert not popup.locator("[data-do=coach]").count()
    assert popup.locator(".coach-earned").is_visible()
    action("close")
    action("settings")
    assert popup.locator("[data-do=sound]").get_attribute("aria-pressed") == "false"
    action("sound")
    page.wait_for_function("started.length === 1")
    assert popup.locator('[data-do="volume"][aria-pressed="true"]').inner_text() == "작게"
    tap('[data-do="volume"][data-n="2"]')
    action("close")
    page.reload()
    assert page.evaluate("sound && volume === 2")
    action("putt")
    assert page.evaluate("started") == []
    tap("#putt-hit")
    page.wait_for_function("started.length === 1")
    assert not errors, errors
    page.close()
    print("PASS 320×620 · pre-season mute, levels, fine aim, coached retry, re-entry and real audio starts")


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
