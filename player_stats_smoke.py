"""Check forecasting, real check-in gates and equipment. GOLFER_URL can target Pages."""

from os import getenv
from shutil import which

from playwright.sync_api import expect, sync_playwright

from tools.guest_fixture import guest_page


def check(browser):
    page = guest_page(
        browser, viewport={"width": 390, "height": 844}, is_mobile=True,
        has_touch=True, reduced_motion="reduce", timezone_id="Asia/Seoul",
        service_workers="block",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)
    page.add_init_script("""
        Date.now = () => Number(sessionStorage.now) || Date.parse('2026-12-17T07:00:00+09:00')
    """)
    page.goto(getenv("GOLFER_URL", "http://127.0.0.1:8000/"))
    page.evaluate("document.fonts.ready")
    page.tap("#creator [data-do=begin]")
    home = page.locator(".club-home [data-do=playerStats]")
    dialog = page.locator("#popup")
    stats = dialog.locator("#player-stats")

    def saved():
        return page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")

    def fits():
        assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth")
        assert stats.evaluate("el => el.scrollWidth <= el.clientWidth")

    def open_stats():
        home.tap()
        stats.wait_for()
        fits()

    initial = saved()
    # Since v66 the player's own condition and stats are readable in a replay.
    hidden = "el => !!el.closest('.amp-block, [data-amp-block], .amp-private, [data-private]')"
    assert not home.locator("[data-amp-block], .amp-block").count()
    assert not home.evaluate(hidden)
    page.evaluate("window.observed = []; usage.record = name => observed.push(name)")
    open_stats()
    assert not stats.evaluate(hidden)
    assert not stats.locator("[data-amp-block], .amp-block, [data-private]").count()
    assert stats.locator(".ps-rating").count() == 4
    assert stats.locator(".ps-skill").count() == 5
    expect(stats.locator(".ps-condition strong")).to_have_text("80")
    expect(stats.locator(".ps-ratings")).to_contain_text("기록 1일째")
    assert initial["statHistory"]["opening"] == initial["stats"]
    expect(stats.locator(".ps-result")).to_contain_text("85 → 70")
    stats.locator('[data-do=statsPreview][data-n="4"]').tap()
    stats.locator('[data-do=statsPreview][data-n="4"]').tap()
    expect(stats.locator(".ps-result")).to_contain_text("85 → 100")
    assert page.evaluate("""observed.filter(name =>
        name === 'activity_previewed' || name === 'player_stats_viewed')""") == [
        "player_stats_viewed", "activity_previewed"]
    assert saved() == initial == page.evaluate("state")
    stats.locator("[data-do=set]").tap()
    assert saved() == {**initial, "plan": [4] + initial["plan"][1:]}
    assert page.evaluate("observed.filter(name => name === 'schedule_changed').length") == 1
    assert page.reload().ok
    open_stats()
    expect(stats.locator('[aria-pressed=true]')).to_contain_text("휴식")
    stats.locator("[data-do=toSlot]").tap()
    for i, expected in enumerate((91, 85, 100)):
        if i:
            page.evaluate("sessionStorage.now = state.checkin.readyAt; Checkin.update()")
        page.tap("#schedule [data-do=step]")
        assert saved()["energy"] == expected
        assert page.locator("#schedule [data-do=step]").is_disabled()
    assert saved()["stats"] == initial["stats"]
    page.tap("#nav [data-do=home]")
    open_stats()
    expect(stats.locator(".ps-condition strong")).to_have_text("100")
    expect(stats.locator('[aria-pressed=true]')).to_contain_text("아이언")

    # Running, ready and claimed statuses must stay separate, even while the panel is open.
    skill = stats.locator('.ps-skill[data-n="1"]')
    skill.tap()
    page.tap('#training [data-do=trainStart][data-n="1"]')
    dialog.locator("[data-do=menuBack]").tap()
    expect(skill).to_contain_text("남음")
    assert not skill.locator(".bang").count()
    assert stats.locator(".ps-skill .bang").count() == 4
    page.evaluate("sessionStorage.now = Date.now() + 60000; Checkin.update()")
    expect(skill).to_contain_text("완료 확인")
    assert skill.locator(".bang").count() == 1
    skill.tap()
    page.tap('#training [data-do=trainClaim][data-n="1"]')
    dialog.locator("[data-do=menuBack]").tap()
    expect(skill).to_contain_text("Lv.1")
    assert saved()["energy"] == 100

    # Exercise both stores with a real purchase in each.
    stats.locator("[data-do=shop]").tap()
    dialog.locator('[data-do=buy][data-n="1"]').tap()
    dialog.locator("[data-do=confirm]").tap()
    dialog.locator(".dialog-head [data-do=close]").tap()
    open_stats()
    expect(stats).to_contain_text("포지드 아이언")
    expect(stats.locator(".ps-result")).to_contain_text("정확도 +4")
    stats.locator("[data-do=clubStore]").tap()
    pro = page.frame_locator("#club-jobs")
    pro.locator('[data-do=item][data-i="1"]').tap()
    pro.locator("[data-do=purchase]").tap()
    pro.locator("#accept").tap()
    pro.locator("[data-do=back]").tap()
    pro.locator("[data-do=exit]").tap()
    page.locator("#club-jobs").wait_for(state="detached")

    page.set_viewport_size({"width": 320, "height": 620})
    page.evaluate("localStorage.setItem('golfer-maker-large-text','on')")
    assert page.reload().ok
    open_stats()
    expect(stats).to_contain_text("투어 장갑")
    expect(stats).to_contain_text("티샷 제어 +2")
    expect(stats.locator(".ps-result")).to_contain_text("정확도 +4")
    stats.locator('[data-do=statsPreview][data-n="3"]').tap()
    fits()
    dialog.locator(".dialog-head [data-do=close]").tap()

    # The same opening remains after a reload and an absence. Weekly gains
    # and the seven-day comparison diverge as the real calendar advances.
    page.evaluate("""() => {
        for (let k = 0; k < 3; k++) {
            sessionStorage.now = state.checkin.readyAt
            actions.step(k, 1)
        }
        sessionStorage.now = Date.parse('2026-12-23T23:59:59+09:00')
    }""")
    assert saved()["stats"][1] == initial["stats"][1] + 4
    assert page.reload().ok
    open_stats()
    expect(stats.locator(".ps-ratings")).to_contain_text("기록 7일째")
    page.evaluate("sessionStorage.now = Date.now() + 1000; Checkin.update()")
    expect(stats.locator(".ps-ratings")).to_contain_text("7일 전 대비")
    expect(stats.locator(".ps-rating").nth(1).locator("b ~ span")).to_have_text(["+4", "+4"])
    fits()
    page.evaluate("sessionStorage.now = Date.now() + 2 * 86400000; Checkin.update()")
    expect(stats.locator(".ps-rating").nth(1).locator("b ~ span")).to_have_text(["+4", "0"])
    dialog.locator(".dialog-head [data-do=close]").tap()

    # Previewing a blocked activity can offer a replacement but cannot spend energy.
    page.evaluate("""() => {
        state = g.create(state.player)
        state.energy = 0
        render()
    }""")
    open_stats()
    expect(stats).to_contain_text("부족해요")
    assert stats.locator("[data-do=set]").count() == 0
    stats.locator('[data-do=statsPreview][data-n="4"]').tap()
    expect(stats).to_contain_text("5 → 40")
    assert page.evaluate("state.energy") == 0
    assert not errors, errors
    page.context.close()
    print("PASS player stats · forecasts, timers, both shops, large text and Korean seven-day trends")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=which("chromium"))
        try:
            check(browser)
        finally:
            browser.close()
