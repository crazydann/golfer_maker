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

    def click(action, n=None, field=None):
        selector = f'button[data-do="{action}"]'
        if n is not None:
            selector += f'[data-n="{n}"]'
        if field:
            selector += f'[data-field="{field}"]'
        scope = dialog if dialog.is_visible() else page
        scope.locator(selector).first.click()
        assert page.evaluate("""() => {
          const dlg = document.querySelector('dialog')
          return document.body.scrollWidth <= innerWidth && dlg.scrollWidth <= dlg.clientWidth
        }"""), (width, action, "horizontal overflow")

    def game():
        return page.evaluate("state")

    def portrait():
        return page.locator("#athlete").evaluate("async img => { await img.decode(); return img.src }")

    dialog = page.locator("dialog")
    creator = page.locator("#creator")
    assert creator.is_visible() and not page.locator("#career").is_visible()
    click("guide")
    click("close")
    name = page.locator("#golfer-name")
    name.fill("<bad>")
    click("begin")
    assert creator.is_visible() and name.evaluate("input => !input.validity.valid")

    player = {"name": "유하늘", "age": 35, "gender": "male", "body": 2, "personality": 2}
    name.fill(player["name"])
    portraits = [portrait()]
    click("select", 1, "gender")
    portraits.append(portrait())
    page.select_option("#golfer-age", "34")
    portraits.append(portrait())
    click("older")
    portraits.append(portrait())
    click("select", 2, "body")
    portraits.append(portrait())
    assert len(set(portraits)) == len(portraits)
    click("select", 2, "personality")
    assert page.locator("#preview-name").inner_text() == player["name"]
    assert page.locator("#ratings b").all_text_contents() == ["50", "41", "46", "38"]
    assert page.locator("#ratings").evaluate("el => el.scrollWidth <= el.clientWidth"), (
        width, "clipped player ratings",
    )
    click("begin")
    page.reload()
    assert not creator.is_visible() and game()["player"] == player
    assert game()["stats"] == [50, 41, 46, 38]
    assert page.locator(".player").evaluate("img => img.src") == portraits[-1]
    click("settings")
    assert "20 회복" in dialog.inner_text()
    click("player")
    for label in [player["name"], "남성", "35세", "근력형", "긍정형", "+20"]:
        assert label in dialog.inner_text(), label
    click("close")

    for menu in ["tour", "shop", "records"]:
        click(menu)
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
        if week == 5:
            legacy = game()
            del legacy["player"]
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
            assert game()["phase"] == "summary" and game()["player"] == player
            post_training = game()["energy"]
        click("proceed")
        if week == 1:
            assert game()["energy"] == min(100, post_training + 20)
        if week in (2, 5, 7, 10):
            click("choice", 1)
        if week % 4 == 0:
            click("shot", 1)
            page.reload()
            assert len(game()["round"]) == 1 and game()["player"] == player
            click("shot", 0)
            click("shot", 0)
            assert page.locator(".standings li").count() == 8
            assert player["name"] in page.locator(".standings .mine").inner_text()
            click("proceed")
        if week == 11:
            click("records")
            assert page.locator(".record").count() == week
            click("close")

    assert game()["phase"] == "end" and len(game()["results"]) == 3
    finished = game()
    click("restart")
    assert creator.is_visible()
    click("begin")
    click("cancel")
    click("abandon")
    page.reload()
    assert game() == finished and dialog.is_visible()
    click("restart")
    click("begin")
    click("reset")
    assert game()["week"] == 1 and game()["money"] == 1200
    assert game()["player"]["name"] == "한여름"

    # Simulate a pre-creator save with real training, gear, and a completed tournament.
    page.evaluate("game => localStorage.setItem(saveKey, JSON.stringify({game, sound: false}))", legacy)
    page.reload()
    assert game() == legacy and not creator.is_visible()
    click("player")
    page.fill("#golfer-name", "새이름")
    click("abandon")
    page.reload()
    assert game() == legacy
    click("settings")
    click("player")
    page.fill("#golfer-name", "최지우")
    click("select", 0, "body")
    click("begin")
    page.reload()
    registered = game()
    assert registered.pop("player")["name"] == "최지우"
    assert registered == legacy and not page.evaluate("sound")
    assert not errors, errors
    page.close()
    print(f"PASS {width}x{height} — creation, season, reload, reset and legacy registration", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=which("chromium"))
        for size in [(1366, 768), (390, 844), (320, 620)]:
            check_season(chromium, *size)
        chromium.close()
