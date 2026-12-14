"""Run against the local development server with Python Playwright and Chromium."""

from shutil import which

from playwright.sync_api import sync_playwright


def check_season(browser, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("requestfailed", lambda request: errors.append(request.url))
    page.on("response", lambda response: errors.append((response.status, response.url)) if response.status >= 400 else None)
    page.set_default_timeout(5000)
    page.goto("http://127.0.0.1:8000/")
    page.evaluate("document.fonts.ready")
    assert page.title() == "골퍼 메이커"

    def click(action, n=None):
        selector = f'button[data-do="{action}"]'
        if n is not None:
            selector += f'[data-n="{n}"]'
        page.locator(selector).first.click()
        assert page.evaluate("""() => {
          const dlg = document.querySelector('dialog')
          return document.body.scrollWidth <= innerWidth && dlg.scrollWidth <= dlg.clientWidth
        }"""), (width, action, "horizontal overflow")

    def game():
        return page.evaluate("state")

    for name in ["tour", "shop", "settings", "records"]:
        click(name)
        click("close")
    click("sound")
    click("clear")
    assert not page.locator('button[data-do="train"]').is_enabled()
    click("edit", 1)
    click("set", 3)
    page.reload()
    assert game()["plan"][1] == 3 and not page.evaluate("sound")
    click("auto")
    click("shop")
    click("buy", 0)
    click("confirm")
    click("close")
    assert game()["money"] == 300

    for week in range(1, 13):
        assert game()["week"] == week
        for _ in range(4):
            assert page.evaluate("""() =>
                document.querySelector('#speech').getBoundingClientRect().bottom <
                document.querySelector('#profile').getBoundingClientRect().top
            """), (width, week, page.locator("#speech").inner_text())
            click("talk")
        click("train")
        if week == 1:
            page.keyboard.press("Escape")
            assert page.locator("dialog").is_visible()
            page.reload()
            assert game()["phase"] == "summary"
        click("proceed")
        if week in (2, 5, 7, 10):
            click("choice", 1)
        if week % 4 == 0:
            click("shot", 1)
            page.reload()
            assert len(game()["round"]) == 1
            click("shot", 0)
            click("shot", 0)
            assert page.locator(".standings li").count() == 8
            click("proceed")
        if week == 11:
            click("records")
            assert page.locator(".record").count() == week
            click("close")

    assert game()["phase"] == "end" and len(game()["results"]) == 3
    click("restart")
    click("cancel")
    click("restart")
    click("reset")
    assert game()["week"] == 1 and game()["money"] == 1200
    assert not errors, errors
    page.close()
    print(f"PASS {width}x{height} — season, reload and reset", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        for size in [(1366, 768), (390, 844), (320, 620)]:
            check_season(chromium, *size)
        chromium.close()
