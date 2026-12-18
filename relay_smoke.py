"""Separate phone saves exchange one public card, with no automatic account merge."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from friendly_smoke import CLOSE, GUEST, HOME, HOST, SITE, phone, season, tap
from tools.guest_fixture import capture_events, event_counts


def button(page, action, number=None):
    selector = f'#relay [data-do=relay{action}]'
    if number is not None:
        selector += f'[data-n="{number}"]'
    tap(page, selector)


def start(page, name):
    page.fill("#golfer-name", name)
    tap(page, "[data-do=begin]")
    return season(page)


def lobby(page):
    tap(page, HOME)
    tap(page, "dialog [data-do=relay]")


def link(page):
    result = page.input_value("#relay-url")
    assert result.startswith(SITE + "#relay=1.") and HOST not in result and GUEST not in result
    assert len(result) - len(SITE) <= 32
    return result


def check(browser):
    errors = []
    host = phone(browser, SITE, errors)
    original = start(host, HOST)
    lobby(host)
    button(host, "New", 0)
    button(host, "Play", 0)
    assert host.evaluate("Relay.pending()")
    first = link(host)
    # No actual clipboard or OS contacts in QA.
    host.evaluate("""Object.defineProperty(navigator, 'clipboard', {
      value: {writeText: async url => {window.copied = url}}
    })""")
    button(host, "Copy")
    assert host.evaluate("window.copied") == first
    assert not host.evaluate("Relay.pending()")
    guest = phone(browser, first, errors, large=True)
    assert guest.evaluate("location.hash.startsWith('#relay=') && !document.getElementById('relay')")
    capture_events(guest)
    guest_original = start(guest, GUEST)
    button(guest, "Decline")
    assert event_counts(guest)["invite_opened"] == 1
    assert not guest.evaluate("Relay.pending()")
    button(guest, "Paste")
    guest.fill("#relay-input", "#relay=invalid")
    button(guest, "Read")
    assert event_counts(guest)["relay_link_rejected"] == 1
    assert event_counts(guest)["invite_opened"] == 1
    button(guest, "Paste")
    guest.fill("#relay-input", first)
    button(guest, "Read")
    button(guest, "Accept")
    assert guest.evaluate("signals.filter(([name]) => name === 'invite_opened')") == [["invite_opened"]] * 2
    guest.reload()
    lobby(guest)
    button(guest, "Resume", 0)
    assert "어프로치" in guest.inner_text("#relay .relay-hero")
    button(guest, "Play", 1)
    answer = link(guest)
    tap(host, CLOSE)
    host.goto(answer)
    button(host, "Accept")
    button(host, "Play", 0)
    result = link(host)
    assert not host.evaluate("Relay.pending()")
    tap(guest, CLOSE)
    guest.goto(result)
    button(guest, "Accept")
    assert link(guest) == result
    assert guest.inner_text("#relay .relay-summary") == host.inner_text("#relay .relay-summary")
    assert not guest.evaluate("Relay.pending()")
    # A past reply must not roll the card back.
    tap(host, CLOSE)
    host.goto(first)
    button(host, "Resume", 0)
    assert link(host) == result
    button(host, "")
    button(host, "New", 2)
    loan = link(host)
    tap(guest, CLOSE)
    guest.goto(loan)
    button(guest, "Accept")
    assert "대여 골퍼" in guest.inner_text("#relay")
    button(guest, "Play", 0)
    assert guest.evaluate("Relay.decode(document.getElementById('relay-url').value.split('/').at(-1)).mode >= 2")
    button(guest, "")
    button(guest, "New", 1)
    for i in range(6):
        if i:
            button(guest, "Next")
        button(guest, "Play", i % 2)
    assert "A팀" in guest.inner_text("#relay .relay-summary")
    assert "B팀" in guest.inner_text("#relay .relay-summary")
    assert season(host) == original and season(guest) == guest_original
    tap(host, CLOSE)
    host.goto(SITE + "#relay=invalid")
    host.locator('#relay [role=alert]').wait_for()
    assert not errors, errors
    print("PASS relay · two phones, opt-in loan, return link, stale card, 2v2, 320 px large text")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        finally:
            browser.close()
