"""Play the real 18 holes on a small phone against an isolated directory fixture."""

from datetime import datetime, timezone
from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from directory_smoke import STAGE, TRANSPORT
from member_smoke import CLOSE, HOME, create, phone, tap
from tools.guest_fixture import capture_events, event_counts


# An earlier TourMatch round on this seed. The opponent has no social link
# to this player. Neither account nor the scorecard ever leaves the browser.
CARD = dict(seed=7231804, day=20803, daily=False,
            scores=[6, 6, 3, 5, 5, 4, 4, 6, 7, 4, 3, 4, 7, 5, 6, 3, 4, 5])
OPPONENT = dict(uid='visitor_qa', nickname='새벽티오프', accepts=True,
                level=7, distance=195, average=87, rounds=3, wins=1, ties=1,
                losses=1, form='WDL', updatedAt=1797476400000, ghost=CARD)


def hub(page, resuming=False):
    page.locator(HOME).wait_for()
    capture_events(page)
    page.evaluate(STAGE)
    page.evaluate('p => fixture.profiles.push(p)', OPPONENT)
    if resuming:
        assert page.locator(HOME + ' i.bang').is_visible()
    page.tap(HOME)
    assert page.locator('#friendly [data-do=ghostHub] i.bang').is_visible() == resuming
    tap(page, 'ghostHub')
    page.locator('#ghost-hub').wait_for()
    assert page.locator('#ghost-hub [data-do=ghostResume] i.bang').is_visible() == resuming
    assert event_counts(page)['ghost_hub_viewed'] == 1


def start(page):
    tap(page, 'golfGhosts')
    # Of all the public profiles, only this player chose to share 18 holes.
    row = page.locator('#golf-results [data-do=golfPlayer]')
    assert OPPONENT['nickname'] in row.inner_text() and row.count() == 1
    assert not page.input_value('#golf-query') and not event_counts(page)['golfer_search_applied']
    row.tap()
    tap(page, 'golfPlayGhost')
    assert page.inner_text('#ghost-opponent[data-amp-block]') == OPPONENT['nickname']
    tap(page, 'tourStart')
    page.locator('#tour-play').wait_for()
    assert page.evaluate("""card => {
        const r = TourView.current()
        return r.seed === card.seed && r.day === card.day && r.daily === card.daily && !r.holes.length
    }""", CARD)
    for event in ('tour_setup_viewed', 'tour_round_started'):
        assert properties(page, event) == [{'tour_type': 'ghost'}]


def properties(page, event):
    return page.evaluate('name => signals.filter(([e]) => e === name).map(([, props]) => props)', event)


def snapshot(page):
    return page.evaluate("""() => {
        const saved = JSON.parse(localStorage.getItem(saveKey)).game
        return {money: saved.money, book: saved.journey?.ghost, arena: saved.journey?.arena,
                practice: Object.keys(localStorage).filter(k => k.startsWith('gm-tour-1-'))}
    }""")


def check_privacy(page):
    assert page.evaluate("""p => {
        const data = JSON.stringify([signals, state.journey?.ghost])
        const events = JSON.stringify(signals)
        return !data.includes(p.uid) && !data.includes(p.nickname)
            && !events.includes(p.ghost.seed) && !events.includes(JSON.stringify(p.ghost.scores))
    }""", OPPONENT)


def play(page, start_at, end_at):
    # Use the rendered buttons for every hole. The opening and closing holes
    # also use native taps to check touch targets and horizontal overflow.
    page.evaluate("""([scores, start, end]) => {
        function checkPace(n, reveal) {
            const spans = document.querySelectorAll('#tour-play .ghost-pace span')
            const shown = [...spans].map(s => s.textContent).filter(s => s.startsWith('고스트 '))
            const total = scores.slice(0, n).reduce((a, b) => a + b, 0)
            const expected = n ? ['고스트 ' + total + '타'] : []
            if (reveal) expected.unshift('고스트 ' + scores[n-1] + '타')
            if (shown.join() !== expected.join()) throw Error('Incorrect ghost reveal after ' + n + ' holes')
        }
        for (let i = start - 1; i < end; ++i) {
            checkPace(i, false)
            for (const action of ['tourStrike', 'tourPutt', 'tourNext']) {
                const b = document.querySelector('#tour-play [data-do=' + action + ']')
                if (!b || b.disabled) throw Error(action + ' unavailable')
                b.click()
                if (action === 'tourStrike') checkPace(i, false)
                if (action === 'tourPutt') checkPace(i + 1, true)
            }
        }
    }""", [CARD['scores'], start_at, end_at])


def check(browser):
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    page.clock.set_fixed_time(datetime(2026, 12, 17, 3, tzinfo=timezone.utc))
    page.route('**/assets/arena-api.js', lambda r: r.fulfill(content_type='text/javascript', body=TRANSPORT))
    create(page, '한강')
    page.tap(HOME)
    tap(page, 'ghostHub')
    assert page.locator('#ghost-hub [data-do=member]').is_visible()
    assert not page.locator('#ghost-hub [data-do=golfGhosts]').count()
    page.tap(CLOSE)
    hub(page)
    before = snapshot(page)
    start(page)
    tap(page, 'tourStrike')
    saved = snapshot(page)
    assert saved['money'] == before['money']
    pending = saved['book']['active']
    assert pending['card'] == CARD and 'strokes' not in pending['round']['holes'][0]
    assert '이번 홀' not in page.inner_text('#tour-play')
    check_privacy(page)

    page.reload()
    hub(page, resuming=True)
    tap(page, 'ghostResume')
    assert page.evaluate('TourView.current()') == pending['round']
    assert '이번 홀' not in page.inner_text('#tour-play')
    tap(page, 'tourPutt')
    pace = page.locator('#tour-play .ghost-pace')
    assert '이번 홀' in pace.inner_text() and f"고스트 {CARD['scores'][0]}타" in pace.inner_text()
    assert pace.evaluate("el => !!el.closest('[data-amp-block]')")
    tap(page, 'tourNext')
    play(page, 2, 17)
    tap(page, 'tourStrike')
    pending = snapshot(page)
    assert pending['money'] == before['money']
    assert len(pending['book']['active']['round']['holes']) == 18

    # A failed final write must leave both the live and stored saves playable,
    # with no award or completion events until the player retries successfully.
    page.evaluate("""() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (k, v) {
            if (this === localStorage && k === saveKey) {
                Storage.prototype.setItem = write
                throw new DOMException('Synthetic failure', 'QuotaExceededError')
            }
            write.call(this, k, v)
        }
    }""")
    tap(page, 'tourPutt')
    assert snapshot(page) == pending
    assert page.evaluate('state.money') == before['money']
    counts = event_counts(page)
    assert counts['ghost_save_failed'] == 1
    assert not (counts['ghost_settled'] or counts['ghost_reward_claimed'] or counts['tour_round_completed'])
    tap(page, 'tourPutt')
    assert f"고스트 {CARD['scores'][-1]}타" in pace.inner_text()
    tap(page, 'tourNext')
    page.locator('#ghost-board').wait_for()
    after = snapshot(page)
    book = after['book']
    last = book['last']
    assert not book.get('active') and last['card'] == CARD and len(last['scores']) == 18
    diff = sum(last['scores']) - sum(CARD['scores'])
    result, reward = ('win', 4) if diff < 0 else ('loss', 1) if diff > 0 else ('tie', 2)
    assert (last['result'], last['reward']) == (result, reward)
    assert after['money'] == before['money'] + reward
    assert [book[k] for k in ('wins', 'ties', 'losses')] == [int(result == k) for k in ('win', 'tie', 'loss')]
    assert all(before.get(k) == after.get(k) for k in ('arena', 'practice'))
    tap(page, 'tourScorecard')
    visible = page.locator('#ghost-board details .tv-table[data-amp-block] > div > span:last-child')
    assert list(map(int, visible.all_text_contents()[1:])) == CARD['scores']
    assert properties(page, 'tour_round_completed') == [{'tour_type': 'ghost'}]
    assert properties(page, 'ghost_settled') == [{'result_band': result}]
    counts = event_counts(page)
    assert counts['ghost_reward_claimed'] == 1 and counts['tour_hole_completed'] == 18
    assert not counts['arena_settled']
    check_privacy(page)

    # Opening the scorecard and playing again on the same Korean day must
    # never double the balance or the separate win/draw/loss record.
    page.reload()
    hub(page)
    tap(page, 'ghostBoard')
    page.locator('#ghost-board').wait_for()
    assert snapshot(page) == after
    assert event_counts(page)['ghost_result_viewed'] == 1 and not event_counts(page)['ghost_settled']
    tap(page, 'ghostHub')
    start(page)
    play(page, 1, 18)
    page.locator('#ghost-board').wait_for()
    replay = snapshot(page)
    assert replay['money'] == after['money'] and replay['book']['last']['reward'] == 0
    assert all(replay['book'][k] == book[k] for k in ('wins', 'ties', 'losses'))
    assert not event_counts(page)['ghost_reward_claimed']
    check_privacy(page)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as driver:
        browser = (driver.webkit.launch() if getenv('GOLFER_BROWSER') == 'webkit'
                   else driver.chromium.launch(executable_path=which('chromium') or which('google-chrome')))
        check(browser)
        browser.close()
    print('PASS ghost directory, 18-hole resume, private scores, storage retry and single payout')
