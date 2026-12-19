"""Published 18-hole competition, using two isolated phones and an in-memory transport."""
from shutil import which
import traceback
from playwright.sync_api import sync_playwright
from member_smoke import phone, create, tap, HOME, CLOSE
from tools.guest_fixture import guest_page

# Stand in for the Firestore module only. Rules and the real SDK are exercised
# separately in the Firebase Emulator Suite. Both phones use the production engine.
TRANSPORT = """
export const stats = async (uid, other) => uid === other ? window.sharedStats ?? null : null
export const shareStats = async (uid, value) => { window.sharedStats = value }
export const list = (uid,w) => exchange('list',uid,w)
export const create = (uid,id,to='') => exchange('create',uid,id,to)
export const join = (uid,id) => exchange('join',uid,id)
export const enterWeek = async (uid,w) => {
    if (window.deferWeek) await new Promise((resolve,reject) => {
        window.finishWeek = ok => ok ? resolve() : reject({code:'permission-denied'})
    })
    return exchange('week',uid,w)
}
export const cancel = (uid,id) => window.denyCancel ? Promise.reject({code:'permission-denied'}) : exchange('cancel',uid,id)
export const decline = (uid,id) => exchange('decline',uid,id)
export const submit = (uid,id,card) => exchange('submit',uid,id,card)
"""
STAGE = """uid => {
    window.signals = []
    usage.record = (event, props) => signals.push([event, props])
    usage.consent = usage.deliveryReady = () => true
    const api = {
      member:()=>({uid}),
      watchSocial(cb) {
        window.roster = relations => cb({relations, challenges:[]})
        roster([])
        return () => {}
      },
    }
    Object.assign(MemberView, {profile:()=>({uid}), api:()=>api, syncArena:async()=>true})
    SocialView.friendName = () => '골프친구'
}"""


def attach(page, uid):
    page.locator(HOME).wait_for()
    page.evaluate(STAGE, uid)
    page.tap(HOME)
    tap(page, 'arenaHub')
    page.locator('#arena-hub [data-do=arenaPublic]').wait_for()


def check(browser):
    games = {}
    names = {'alice': '하늘', 'bob': '아침이슬'}
    timestamp = 1797476400000

    def exchange(method, uid, key, extra=None):
        if method == 'list':
            mine = [r for r in games.values() if uid in r['players'] or uid == r['to']]
            return dict(now=timestamp, mine=[r for r in mine if not r['week']],
                        weeks=[r for r in mine if r['week']], weekly=games.get('w'+str(key)),
                        open=[r for r in games.values() if r['status']=='open' and r['host'] != uid])
        if method in ('create', 'week'):
            week = key if method == 'week' else 0
            rid = 'w'+str(key) if week else key
            assert rid not in games
            games[rid] = dict(id=rid, players=[uid], week=week, host=uid, to=extra or '',
                              names=names, done=[], cards={}, createdAt=timestamp,
                              status='playing' if week else 'invited' if extra else 'open')
            return
        room = games[key]
        if method == 'join':
            assert uid not in room['players']
            room['players'].append(uid)
            room['status'] = 'playing'
        elif method == 'submit':
            assert uid in room['players'] and uid not in room['done']
            room['cards'][uid] = extra
            room['done'].append(uid)
        elif method in ('cancel','decline'):
            room['status'] = 'cancelled' if method == 'cancel' else 'declined'
        else:
            raise AssertionError(method)

    errors = []
    class SharedTabs:
        # browser.new_page() owns its private context and disallows siblings.
        def new_page(self, **options):
            return browser.new_context(**options).new_page()

    a = phone(SharedTabs(), errors, large=True)
    b = phone(browser, errors)
    for p, name in [(a, '하늘'), (b, '아침이슬')]:
        p.expose_function('exchange', exchange)
        p.context.route('**/assets/arena-api.js', lambda route: route.fulfill(content_type='text/javascript',body=TRANSPORT))
        create(p, name)
    def balance(p):
        return p.evaluate('JSON.parse(localStorage.getItem(saveKey)).game.money')

    def detail(p):
        p.locator('#arena-detail').wait_for()
        return p.inner_text('#arena-detail')

    def lobby(p):
        tap(p, 'arenaHub')
        p.locator('#arena-hub [data-do=arenaPublic]').wait_for()

    def first(p):
        tap(p, 'arenaPlay')
        tap(p, 'tourStart')
        p.locator('#tour-play').wait_for()

    def protect_season(p):
        before = p.evaluate('state.journey.arena')
        if p.locator(CLOSE).is_visible():
            p.tap(CLOSE)
        p.tap('[data-do=settings]:visible')
        tap(p, 'restart')
        p.locator('#arena-hub .ar-note').wait_for()
        assert not p.evaluate("!!creating")
        assert p.evaluate('state.journey.arena') == before

    def block(p, sender):
        p.evaluate("from => roster(from ? [{from,pair:['alice','bob'],status:'blocked'}] : [])", sender)

    def friend_snapshot(local_rounds, *eligible_cards):
        # Read the actual outbound payload, independently of the comparison
        # shown to the owner. Never publish on refresh or attach metrics to events.
        a.evaluate("actions.social()")
        button = a.locator('#social [data-do=arenaShareStats]:enabled')
        button.wait_for()
        assert a.evaluate('window.sharedStats ?? null') is None
        assert a.evaluate("Arena.rival('bob').mine.rounds") == local_rounds
        assert a.evaluate("Arena.personal().rounds") == len(eligible_cards)
        expected = a.evaluate("cards => ArenaBook.stats(state.stats, cards.map(TourBook.decode))", eligible_cards)
        events = "signals.filter(([e])=>e==='arena_stats_shared'||e==='arena_stats_hidden')"
        count = len(a.evaluate(events))
        tap(a, 'arenaShareStats')
        button.filter(has_text='공유 중지하기').wait_for()
        assert a.evaluate('window.sharedStats') == expected
        tap(a, 'arenaShareStats')
        button.filter(has_text='친구에게 내 기록 공유').wait_for()
        assert a.evaluate('window.sharedStats') is None
        assert a.evaluate(events)[count:] == [['arena_stats_shared', None], ['arena_stats_hidden', None]]
        lobby(a)

    def play(p, count):
        p.evaluate("""count => {
            for (let i = 0; i < count; i++) {
                for (const action of ['tourStrike','tourPutt','tourNext']) {
                    const button = document.querySelector('#tour-play [data-do=' + action + ']')
                    if (!button || button.disabled) throw Error(action + ' hole ' + (i + 1))
                    button.click()
                }
            }
        }""", count)

    a.tap(HOME)
    tap(a, 'arenaHub')
    assert a.locator('#arena-hub [data-do=member]').is_visible()
    a.tap(CLOSE)
    attach(a, 'alice')
    # A fee warning below the fold should count only on actual exposure.
    a.evaluate("ArenaView.setup({balance:0, kind:'weekly'})")
    warning = a.locator('#arena-setup [role=alert]')
    warning.wait_for()
    assert not a.evaluate("signals.some(([e])=>e==='interaction_blocked')")
    warning.scroll_into_view_if_needed()
    a.wait_for_function("() => signals.some(([e])=>e==='interaction_blocked')")
    a.locator('#arena-setup h3').first.scroll_into_view_if_needed()
    warning.scroll_into_view_if_needed()
    assert a.evaluate("signals.filter(([e])=>e==='interaction_blocked')") == [['interaction_blocked', None]]
    lobby(a)
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    assert '모집' in detail(a) and balance(a) == 1197
    protect_season(a)
    tap(a, 'arenaDetail')
    first(a)
    play(a, 2)
    saved = a.evaluate('TourView.current()')
    assert len(saved['holes']) == 2
    a.reload()
    attach(a, 'alice')
    protect_season(a)
    tap(a, 'arenaDetail')
    tap(a, 'arenaPlay')
    assert a.evaluate('TourView.current()') == saved
    play(a, 16)
    assert '제출 완료' in detail(a) and balance(a) == 1197
    friend_snapshot(1)

    attach(b, 'bob')
    block(b, 'alice')
    assert b.locator('[data-do=arenaDetail]').count() == 0
    block(b, None)
    tap(b, 'arenaDetail')
    tap(b, 'arenaJoin')
    block(b, 'bob')
    assert not b.locator('[data-do=arenaConfirm]').count() and balance(b) == 1200
    block(b, None)
    tap(b, 'arenaDetail')
    tap(b, 'arenaJoin')
    # A block can also arrive before the menu repaint reaches the user.
    b.evaluate("window.originalBlock = SocialView.blocked; SocialView.blocked = () => true")
    tap(b, 'arenaConfirm')
    b.locator('[data-do=arenaPublic]').wait_for()
    assert balance(b) == 1200 and not b.evaluate('Arena.unsettled()')
    assert not b.evaluate("signals.some(([e])=>e==='arena_reserved'||e==='arena_refunded')")
    b.evaluate("SocialView.blocked = originalBlock")
    block(b, None)
    tap(b, 'arenaDetail')
    tap(b, 'arenaJoin')
    tap(b, 'arenaConfirm')
    assert '시작' in detail(b)
    block(b, 'alice')
    assert b.evaluate('Arena.pending()')  # Already paid rounds remain playable.
    first(b)
    assert b.evaluate('TourView.current().seed') == saved['seed']
    play(b, 18)
    assert '타' in detail(b)
    block(b, None)
    lobby(a)
    assert balance(a) + balance(b) == 2400
    assert a.evaluate('Arena.recent()[0].uid') == 'bob'
    tap(a, 'arenaDetail')
    tap(a, 'arenaReview')
    assert a.locator('#tr-holes [data-do=tourReviewHole]').count() == 18
    tap(a, 'tourBoard')
    detail(a)
    lobby(a)
    assert a.evaluate("signals.filter(([e])=>e==='arena_settled').length") == 1
    assert b.evaluate("signals.filter(([e])=>e==='arena_score_sent').length") == 1
    duel = next(iter(games.values()))
    own_card = duel['cards']['alice']
    friend_snapshot(1, own_card)
    base = balance(a)
    a.evaluate("actions.arenaFriend(0,0,'bob')")
    tap(a, 'arenaConfirm')
    assert '수락' in detail(a)
    block(a, 'bob')
    assert not a.evaluate("Arena.pending()")
    assert a.locator('[data-do=arenaCancel]').is_visible()
    assert not a.locator('[data-do=arenaPlay]').count()
    block(a, None)
    lobby(b)
    assert b.evaluate("Arena.pending()")
    block(b, 'alice')
    assert not b.evaluate("Arena.pending()")
    assert not b.locator('[data-do=arenaDetail]').filter(has_text='받은 초대').count()
    b.evaluate("actions.arenaInbox()")
    assert '받은 초대' not in b.inner_text('#arena-inbox')
    block(b, None)
    assert '받은 초대' in b.inner_text('#arena-inbox')
    b.locator('[data-do=arenaDetail]').filter(has_text='받은 초대').tap()
    tap(b, 'arenaDecline')
    b.locator('[data-do=arenaPublic]').wait_for()
    responses = "signals.filter(([e])=>e==='arena_declined'||e==='arena_cancelled')"
    assert b.evaluate(responses) == [['arena_declined', None]]
    lobby(a)
    assert balance(a) == base and not a.evaluate(responses)
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    a.evaluate("window.denyCancel = true")
    tap(a, 'arenaCancel')
    a.locator('[data-do=arenaPublic]').wait_for()
    assert balance(a) == base - 3 and not a.evaluate(responses)
    a.evaluate("window.denyCancel = false")
    a.locator('[data-do=arenaDetail]').filter(has_text='상대 모집 중').tap()
    tap(a, 'arenaCancel')
    a.locator('[data-do=arenaPublic]').wait_for()
    assert balance(a) == base and a.evaluate(responses) == [['arena_cancelled', None]]
    for accepted in (False, True):
        refunds = a.evaluate("signals.filter(([e])=>e==='arena_refunded').length")
        a.evaluate("window.deferWeek = true; delete window.finishWeek")
        tap(a, 'arenaWeekly')
        tap(a, 'arenaConfirm')
        # Web Locks can defer the callback beyond the first poll. A function
        # predicate also works on later polls under the site's script policy.
        a.wait_for_function("() => typeof window.finishWeek === 'function'")
        assert balance(a) == base - 10
        # Even a read more than five minutes later must not release an active
        # transaction in another tab. Exercise both server outcomes.
        timestamp += 360000
        second = guest_page(a.context)
        second.expose_function('exchange', exchange)
        second.on("pageerror", lambda err: errors.append(str(err)))
        second.goto(a.url)
        second.locator(HOME).wait_for()
        second.evaluate(STAGE, 'alice')
        second.evaluate("Arena.refresh(null, true)")
        assert balance(second) == base - 10
        assert second.evaluate("Object.values(state.journey.arena.holds)[0].pending")
        protect_season(second)
        assert not second.evaluate("signals.some(([e])=>e==='arena_refunded')")
        a.evaluate("ok => finishWeek(ok)", accepted)
        if not accepted:
            a.locator('#arena-hub [data-do=arenaPublic]').wait_for()
            lobby(a)
            assert balance(a) == base and not a.evaluate("Arena.unsettled()")
            assert a.evaluate("signals.filter(([e])=>e==='arena_refunded').length") == refunds + 1
        else:
            detail(a)
            assert a.evaluate("signals.filter(([e])=>e==='arena_refunded').length") == refunds
            second.reload()
            attach(second, 'alice')
            tap(second, 'arenaWeekly')
            assert '시작' in detail(second) and balance(second) == base - 10
        second.close()
    assert '파72' in detail(a) and '클럽 오픈' in a.inner_text('#title') and balance(a) == base - 10
    first(a)
    play(a, 18)
    assert '대기' in detail(a)
    protect_season(a)
    cup = next(r for r in games.values() if r['week'])
    cup_card = cup['cards']['alice']
    friend_snapshot(2, own_card)
    timestamp = (cup['week'] + 7) * 86400000 - 32400000
    lobby(a)
    assert balance(a) == base + 40
    lobby(a)
    assert a.evaluate("signals.filter(([e])=>e==='weekly_reward_claimed').length") == 1
    assert balance(a) == base + 40
    friend_snapshot(2, own_card, cup_card)
    # A valid personal card alone does not make a valid duel. Simulate
    # cancellation after solo submission and a conflicting opponent fixture.
    games[duel['id']] = dict(duel, status='cancelled', players=['alice'],
                             done=['alice'], cards={'alice': own_card})
    friend_snapshot(2, cup_card)
    games[duel['id']] = dict(duel, cards={'alice': own_card, 'bob': cup_card})
    friend_snapshot(2, cup_card)
    games[duel['id']] = duel
    # A backup failure must never enter a new room or leave any G missing.
    before = len(games)
    a.evaluate('MemberView.syncArena = async () => false')
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    a.locator('#arena-hub [role=status].ar-note').wait_for()
    assert balance(a) == base + 40 and len(games) == before
    # A legacy save without a fee record has no path to earn a second payout.
    timestamp -= 3600000
    a.reload()
    attach(a, 'alice')
    assert not a.evaluate('Arena.pending()')
    tap(a, 'arenaWeekly')
    assert '저장 확인 필요' in detail(a)
    assert not a.locator('[data-do=arenaPlay], [data-do=arenaConfirm]').count()
    assert balance(a) == base + 40
    a.tap(CLOSE)
    a.tap('[data-do=settings]:visible')
    tap(a, 'restart')
    assert a.evaluate('creating') == 'replace'
    assert not errors, errors


if __name__ == '__main__':
    try:
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=which('chromium') or which('google-chrome'),
                                             args=['--no-sandbox'])
            check(browser)
            browser.close()
        print('PASS 18-hole competition, blocked entries, restart guard, two-tab fees and payouts')
    except Exception:
        print('::error::Arena QA ' + ' > '.join(f'{f.name} line {f.lineno}' for f in traceback.extract_tb(__import__('sys').exc_info()[2]) if f.filename.endswith('arena_smoke.py')))
        raise
