"""Exercise coaching, fine aiming and independent music and effects in a mobile profile."""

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
    tracks = []
    page.on("request", lambda r: tracks.append(r.url.rsplit("/", 1)[-1]) if r.url.endswith(".mp3") else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("""
      Date.now = () => Date.UTC(2026, 11, 14, 0, 30)
      localStorage.setItem('golfer-maker-large-text', 'on')
      // Observe real sources without replacing the playback implementation.
      window.started = {music: [], effects: []}
      window.playingLoops = 0
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args)
        if (this.loop) {
          started.music.push({when: args[0], offset: args[1], duration: this.buffer.duration})
          playingLoops++
          this.addEventListener('ended', () => playingLoops--, {once: true})
        } else started.effects.push(this.buffer.duration)
        return result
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

    def levels(effects, music):
        for name, expected in (("volume", effects), ("musicVolume", music)):
            buttons = popup.locator(f'[data-do="{name}"]')
            assert buttons.evaluate_all("bs => bs.map(b => Number(b.dataset.n))") == [-1, 0, 1, 2]
            assert buttons.all_inner_texts() == ["끔", "작게", "보통", "크게"]
            assert buttons.evaluate_all("bs => bs.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)")
            selected = popup.locator(f'[data-do="{name}"][aria-pressed="true"]')
            assert selected.get_attribute("data-n") == str(expected)

    assert page.evaluate("started") == {"music": [], "effects": []}
    action("settings")
    levels(1, 1)
    page.wait_for_function("() => playingLoops === 1")
    page.evaluate("CourseAudio.preload()")
    tap('[data-do="volume"][data-n="0"]')
    page.wait_for_function("() => started.effects.length > 0")
    tap('[data-do="musicVolume"][data-n="0"]')
    levels(0, 0)
    action("sound")
    page.wait_for_function("() => playingLoops === 0")
    page.reload()
    assert page.evaluate("!sound && volume === 0 && musicVolume === 0")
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
    assert page.evaluate("started") == {"music": [], "effects": []}
    page.reload()
    assert saved() == second
    action("lesson")
    assert not popup.locator("[data-do=coach]").count()
    assert popup.locator(".coach-earned").is_visible()
    action("close")
    action("settings")
    assert popup.locator("[data-do=sound]").get_attribute("aria-pressed") == "false"
    action("sound")
    levels(0, 0)
    tap('[data-do="musicVolume"][data-n="-1"]')
    tap('[data-do="volume"][data-n="2"]')
    levels(2, -1)
    action("close")
    page.reload()
    assert page.evaluate("sound && volume === 2")
    action("putt")
    # Opening a menu can play a short tap. Only count the putt itself here.
    page.evaluate("CourseAudio.preload()")
    before_hit = page.evaluate("started.effects.length")
    tap("#putt-hit")
    page.wait_for_function("n => started.effects.length === n + 1", arg=before_hit)
    assert page.evaluate("started.music") == []
    action("close")
    action("settings")
    levels(2, -1)
    tap('[data-do="musicVolume"][data-n="2"]')
    tap('[data-do="volume"][data-n="-1"]')
    action("close")
    tracks.clear()
    page.reload()
    action("settings")
    levels(-1, 2)
    action("close")
    page.wait_for_function("() => playingLoops === 1")
    before_green = page.evaluate("started.music.length")
    action("putt")
    page.wait_for_function("n => started.music.length > n && playingLoops === 1", arg=before_green)
    assert "green.mp3" in tracks, tracks
    previous, current = page.evaluate("started.music.slice(-2)")
    expected = (previous["offset"] + current["when"] - previous["when"]) % current["duration"]
    assert abs(current["offset"] - expected) < 0.001, (previous, current)
    tap("#putt-hit")
    assert page.evaluate("started.effects") == []
    assert page.evaluate("playingLoops === 1")
    assert not errors, errors
    page.close()
    print("PASS 320×620 · fine aim, coaching, mute, separate levels, effects-only putt and green music")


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
