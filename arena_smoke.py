"""Published 18-hole competition, using two isolated phones and an in-memory transport."""
from shutil import which
import traceback
from playwright.sync_api import sync_playwright
from member_smoke import phone, create, tap, HOME, CLOSE

# Stand in for the Firestore module only. Rules and the real SDK are exercised
# separately in the Firebase Emulator Suite. Both phones use the production engine.
TRANSPORT = """
export const stats = async () => null
export const list = (uid,w) => exchange('list',uid,w)
export const create = (uid,id,to='') => exchange('create',uid,id,to)
export const join = (uid,id) => exchange('join',uid,id)
export const enterWeek = (uid,w) => exchange('week',uid,w)
export const cancel = (uid,id) => exchange('cancel',uid,id)
export const decline = (uid,id) => exchange('decline',uid,id)
export const submit = (uid,id,card) => exchange('submit',uid,id,card)
"""
STAGE = """uid => {
    window.signals = []
    usage.record = (event, props) => signals.push([event, props])
    Object.assign(MemberView, {profile:()=>({uid}), api:()=>({member:()=>({uid})}), syncArena:async()=>true})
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
    a = phone(browser, errors, large=True)
    b = phone(browser, errors)
    for p, name in [(a, '하늘'), (b, '아침이슬')]:
        p.expose_function('exchange', exchange)
        p.route('**/assets/arena-api.js', lambda route: route.fulfill(content_type='text/javascript',body=TRANSPORT))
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
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    assert '모집' in detail(a) and balance(a) == 1197
    first(a)
    play(a, 2)
    saved = a.evaluate('TourView.current()')
    assert len(saved['holes']) == 2
    a.reload()
    attach(a, 'alice')
    tap(a, 'arenaDetail')
    tap(a, 'arenaPlay')
    assert a.evaluate('TourView.current()') == saved
    play(a, 16)
    assert '제출 완료' in detail(a) and balance(a) == 1197

    attach(b, 'bob')
    tap(b, 'arenaDetail')
    tap(b, 'arenaJoin')
    tap(b, 'arenaConfirm')
    assert '시작' in detail(b)
    first(b)
    assert b.evaluate('TourView.current().seed') == saved['seed']
    play(b, 18)
    assert '타' in detail(b)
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
    base = balance(a)
    a.evaluate("actions.arenaFriend(0,0,'bob')")
    tap(a, 'arenaConfirm')
    assert '수락' in detail(a)
    lobby(b)
    b.locator('[data-do=arenaDetail]').filter(has_text='받은 초대').tap()
    tap(b, 'arenaDecline')
    b.locator('[data-do=arenaPublic]').wait_for()
    lobby(a)
    assert balance(a) == base
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    tap(a, 'arenaCancel')
    a.locator('[data-do=arenaPublic]').wait_for()
    assert balance(a) == base
    tap(a, 'arenaWeekly')
    tap(a, 'arenaConfirm')
    assert '파72' in detail(a) and '클럽 오픈' in a.inner_text('#title') and balance(a) == base - 10
    first(a)
    play(a, 18)
    assert '대기' in detail(a)
    week = next(r['week'] for r in games.values() if r['week'])
    timestamp = (week + 7) * 86400000 - 32400000
    lobby(a)
    assert balance(a) == base + 40
    lobby(a)
    assert a.evaluate("signals.filter(([e])=>e==='weekly_reward_claimed').length") == 1
    assert balance(a) == base + 40
    # A backup failure must never enter a new room or leave any G missing.
    before = len(games)
    a.evaluate('MemberView.syncArena = async () => false')
    tap(a, 'arenaPublic')
    tap(a, 'arenaConfirm')
    a.locator('#arena-hub [role=status].ar-note').wait_for()
    assert balance(a) == base + 40 and len(games) == before
    assert not errors, errors


if __name__ == '__main__':
    try:
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=which('chromium') or which('google-chrome'),
                                             args=['--no-sandbox'])
            check(browser)
            browser.close()
        print('PASS two phones, guest, public, friend, 18-hole resume, payouts and tournament')
    except Exception:
        print('::error::Arena QA ' + ' > '.join(f'{f.name} line {f.lineno}' for f in traceback.extract_tb(__import__('sys').exc_info()[2]) if f.filename.endswith('arena_smoke.py')))
        raise
