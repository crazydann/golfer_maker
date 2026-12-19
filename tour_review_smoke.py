"""Read-only shot review and coaching on mobile, including 320px large text."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from friendly_smoke import SITE, phone, season, tap


def check(browser, large):
    errors = []
    # Load with the actual device preference. WebKit may defer a change made
    # after navigation until after the replay markup has already been built.
    page = phone(browser, SITE, errors, large, reduced_motion="reduce" if large else "no-preference")
    assert page.evaluate("reducedMotion.matches") == large, ("motion preference", large)
    page.fill("#golfer-name", "복기선수")
    tap(page, "[data-do=begin]")
    original = season(page)
    page.evaluate("""() => {
        // Generate both sides through the real simulator and the same public
        // projection a recipient uses. No private golfer is required for a replay.
        const T = TourMatch
        function play(side) {
            let round = T.create(state, 33, 20820, false, side)
            for (let i = 0; i < T.length; i++) {
                const route = T.course(round, i).par === 3 ? 0 : side
                const club = T.bag(round, i, route)[1]
                round = T.hit(round, { route, club, shape: (side + i) % 3, aim: side ? 4 : -6 })
                const g = round.holes.at(-1).green
                round = T.putt(round, side || !g.distance ? null : { aim: 1.5, power: g.distance })
            }
            return T.card(round)
        }
        window.cards = [play(0), play(1)]
        TourReview.open(...cards)
    }""")
    cards = page.evaluate("window.cards")
    assert page.locator("#tr-holes button").count() == 18
    assert page.locator(".tr-map[data-private] .tr-trace").count() == 2
    # SVG local names retain their case even in HTML documents.
    motions = page.locator(".tr-trace").evaluate_all("""traces => traces.map(trace =>
        trace.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'animateMotion').length)""")
    assert all(bool(count) != large for count in motions), ("shot motion", large, motions)
    tap(page, '#tr-holes [data-n="17"]')
    assert page.locator('button[aria-label="다음 홀"]').is_disabled()
    assert "투온" in page.locator(".tr-entry.tr-p1").inner_text()
    assert page.evaluate("""() => {
        const rows = [...document.querySelectorAll(".tr-compare > div")].slice(1)
        return cards.every((card, i) => TourMatch.gross(card) === rows.reduce((total, row) =>
            total + Number(row.children[i + 1].textContent), 0))
    }""")
    tap(page, 'button[aria-label="이전 홀"]')
    assert page.locator('#tr-holes [data-n="16"][aria-pressed=true]').count() == 1
    tap(page, '#tr-holes [data-n="0"]')
    assert page.locator('button[aria-label="이전 홀"]').is_disabled()
    first = cards[0]["holes"][0]
    assert "우드" in page.locator(".tr-entry.tr-p0").inner_text()
    assert "드라이버" in page.locator(".tr-entry.tr-p1").inner_text()
    for side in (0, 1):
        mark = page.locator(f".tr-trace.tr-p{side} .tr-rest")
        recorded = cards[side]["holes"][0]["result"]
        assert float(mark.get_attribute("cx")) == recorded["x"]
        assert float(mark.get_attribute("cy")) == -recorded["y"]
    tap(page, '[data-do=tourReviewStage][data-n="1"]')
    assert "세기" in page.locator(".tr-roll").inner_text()
    assert page.locator(".tr-map polyline").count() == 1
    assert bool(page.locator(".tr-map animate").count()) != large
    tap(page, '[data-do=tourReviewStage][data-n="2"]')
    assert "선수에게 맡김" in page.locator(".tr-roll").inner_text()
    points = page.locator(".tr-map polyline").get_attribute("points")
    tap(page, "[data-do=tourReviewMotion]")
    assert page.locator(".tr-map polyline").get_attribute("points") == points
    title = page.locator(".tr-coach strong").inner_text()
    assert first["par"] == 4 and "1홀" in title
    tap(page, "[data-do=tourReviewTrain]")
    skill = page.locator(".training-picks [aria-pressed=true]").inner_text().splitlines()[0]
    assert skill in title
    page.evaluate("TourReview.open(cards[0])")
    assert page.locator(".tr-map .tr-trace").count() == 1
    assert page.locator('[data-do=tourReviewStage][data-n="2"]').count() == 0
    page.evaluate("TourReview.dna([])")
    assert "첫 18홀" in page.locator("#tour-dna").inner_text()
    page.evaluate("TourReview.dna([cards[0]])")
    # Since v66 the player's own DNA awards are readable in a replay.
    assert page.locator("#tour-dna .tr-award").count() == 5
    assert not page.locator("#tour-dna [data-private], #tour-dna .amp-private").count()
    assert "18홀" in page.locator(".tr-fine").last.inner_text()
    assert page.evaluate("popup.scrollWidth <= popup.clientWidth")
    assert original == season(page) and page.evaluate("window.cards") == cards
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        for large in (False, True):
            check(browser, large)
        browser.close()
    print("OK mobile 18-hole replay, comparison, coaching and tour titles")
