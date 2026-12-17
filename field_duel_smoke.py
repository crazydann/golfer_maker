"""Mobile strategy, first-attempt preservation, account boundaries and playoff delivery."""
from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from friendly_smoke import HOME, SITE, phone, season, tap


def hit(page, key, n=None):
    suffix = f'[data-n="{n}"]' if n is not None else ""
    tap(page, f'dialog [data-do="field{key}"]{suffix}')


def book(page):
    return page.evaluate("JSON.parse(localStorage.getItem('golfer-maker-field-1:guest'))")


def check(browser, large):
    errors = []
    page = phone(browser, SITE, errors, large)
    page.fill("#golfer-name", "동백선수")
    tap(page, "[data-do=begin]")
    original = season(page)
    tap(page, HOME)
    hit(page, "Duel")
    numbers = page.locator(".fd-numbers")
    start = numbers.inner_text()
    hit(page, "Club", 6)
    assert numbers.inner_text() != start
    hit(page, "Shape", 2)
    hit(page, "Aim", 2)
    assert "오른쪽 2m" in page.locator(".fd-adjust").inner_text()
    hit(page, "Course")
    assert "솔숲" in page.locator(".fd-brief").inner_text()
    hit(page, "Strike")
    assert page.locator(".fd-arrival").count() == 1
    hit(page, "Notes")
    assert "1회" in page.locator(".fd-card").first.inner_text()
    hit(page, "Snapshot")
    assert "새 기준" in page.locator("[role=status]:visible").first.inner_text()
    hit(page, "Return")
    hit(page, "Retry")
    hit(page, "Strike")
    assert "나와 비교" in page.locator(".fd-card").inner_text()
    assert sum(c["count"] for c in book(page)["clubs"] if c) == 2
    hit(page, "Exit")
    hit(page, "Daily")
    assert page.evaluate("FieldDuel.pending()")
    hit(page, "Strike")
    first = page.locator(".fd-outcome").inner_text()
    first_book = book(page)
    assert not page.evaluate("FieldDuel.pending()")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async text => window.copied = text
    }})""")
    hit(page, "Copy")
    copy = page.evaluate("window.copied")
    assert "오늘의 나라면" in copy and "동백선수" not in copy and "?" not in copy.splitlines()[-1]
    hit(page, "Retry")
    hit(page, "Strike")
    assert first == page.locator(".fd-outcome").inner_text()
    hit(page, "Retry")
    hit(page, "Aim", -2)
    hit(page, "Strike")
    assert book(page) == first_book
    assert original == season(page)
    page.reload()
    page.locator(HOME).wait_for()
    assert not page.evaluate("FieldDuel.pending()")
    assert page.evaluate("""() => {
        const prior = MemberView.profile
        MemberView.profile = () => ({uid: "synthetic"})
        const pending = FieldDuel.pending()
        MemberView.profile = prior
        return pending
    }""")

    # Do not silently apply yesterday's setup after midnight.
    tap(page, HOME)
    hit(page, "Daily")
    page.evaluate("Date.now = () => Date.parse('2027-01-01T00:01:00+09:00')")
    hit(page, "Strike")
    assert page.evaluate("FieldDuel.pending() && FriendlyView.pending()") and book(page) == first_book
    hit(page, "Exit")
    assert page.locator('dialog [data-do="fieldDaily"] i.bang').count() == 1
    hit(page, "Daily")
    hit(page, "Strike")
    assert book(page)["daily"]["day"] > first_book["daily"]["day"]
    assert not page.evaluate("FriendlyView.pending()")
    today = book(page)

    # Shared conditions: cancelling sends nothing. Duplicate confirmation
    # cannot resubmit a score. Switching the local player cannot change it.
    page.evaluate("window.scores = []")
    for attempt in range(3):
        page.evaluate("FieldDuel.playoff(4567, n => window.scores.push(n), true)")
        if attempt == 0:
            hit(page, "Exit")
            assert page.evaluate("window.scores") == []
            continue
        hit(page, "Shape", 1)
        hit(page, "Strike")
        assert not page.locator("dialog [data-do=fieldRetry]").count()
        hit(page, "Confirm")
        page.evaluate("FieldDuel.actions.fieldConfirm()")
        if attempt == 1:
            page.evaluate("state.stats = [97, 99, 95, 96]")
    scores = page.evaluate("window.scores")
    assert len(scores) == 2 and 0 <= scores[0] <= 65535 and scores[0] == scores[1]
    assert book(page) == today

    # A storage failure must not erase a first attempt or claim local success.
    page.evaluate("""() => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function(key, value) {
            if (key.startsWith('golfer-maker-field-')) throw Error('storage unavailable')
            return set.call(this, key, value)
        }
        FieldDuel.open()
    }""")
    hit(page, "Strike")
    assert "저장하지 못했어요" in page.locator("#field-duel [role=alert]").inner_text()
    assert book(page) == today
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        for large in (False, True):
            check(browser, large)
        browser.close()
    print("OK mobile strategy, daily, notes, playoff, storage failure")
