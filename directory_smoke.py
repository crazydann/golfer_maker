"""Mobile golfer discovery and the 18-hole lounge with an isolated in-memory roster."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from member_smoke import CLOSE, HOME, create, expect_events, phone, tap, wait_events
from tools.guest_fixture import capture_events


# Replace only the member and match transport. Do not send test accounts or
# test analytics to a deployed project, even when exercising published Pages.
TRANSPORT = """
export const stats = async () => fixture.sync || null
export const list = async () => ({
  now:Date.now(), mine:structuredClone(fixture.games), open:[], weekly:null, weeks:[],
})
export async function directory() {
  if (fixture.offline) throw Error('unavailable')
  return structuredClone(fixture.profiles)
}
export async function publishGolfer(uid, value) {
  if (fixture.offline) throw Error('unavailable')
  fixture.profiles = fixture.profiles.filter(p => p.uid !== uid)
  const {nickname, accepts} = MemberView.profile()
  if (value) fixture.profiles.push({...value, uid, nickname, accepts, updatedAt: Date.now()})
}
export async function join(uid, id) {
  const r = fixture.games.find(r => r.id === id)
  if (r.to !== uid || r.status !== 'invited') throw Error('unavailable')
  r.players.push(uid)
  r.status = 'playing'
}
"""

STAGE = """() => {
  const me = {uid:'account_qa', nickname:'새벽아침', number:'12345678', accepts:true}
  const card = (uid, nickname, level, age) => ({
    uid, nickname, level, distance:190, average:78, rounds:7, accepts:true,
    wins:2, ties:1, losses:0, form:'WWD', updatedAt:Date.now() - age * 3600000, ghost:null,
  })
  const profiles = [
    card('near_qa','한강골퍼',1,2), card('far_qa','여름골퍼',80,1),
    ...Array.from({length:24}, (_, i) => card('other_qa' + i, '연습중' + i, 40, i+3)),
  ]
  const api = {
    member: () => me,
    getProfile: async uid => fixture.profiles.find(p => p.uid === uid),
    watchSocial: callback => {
      fixture.social = relations => callback({relations, challenges:[]})
      fixture.social([])
      return () => {}
    },
  }
  Object.assign(MemberView, {
    profile:()=>me, api:()=>api, isGuest:()=>false, syncArena:async()=>true,
  })
  window.fixture = {profiles, games:[]}
  SocialView.start()
  schedule()
}"""

# A completed match supplies the actual duel history. Use a valid scorecard
# on the same course for both sides so the test does not depend on a winner.
HISTORY = """() => {
  const room = {
    id:'a'.repeat(32), week:0, createdAt:Date.now()-3600000, status:'playing',
    host:'near_qa', to:'account_qa', players:['near_qa','account_qa'],
    done:['near_qa','account_qa'], names:{near_qa:'한강골퍼',account_qa:'새벽아침'},
  }
  const {seed, day} = ArenaBook.course(room)
  let round = TourMatch.create(state, seed, day, false, 1)
  for(let hole=0; hole<18; hole++) {
    const club = TourMatch.bag(round, hole, 0)[1]
    round = TourMatch.putt(TourMatch.hit(round, {club, route:0, shape:1, aim:0}), null)
  }
  const card = TourBook.encode(TourMatch.card(round))
  fixture.games.push({...room, cards:{near_qa:card, account_qa:card}})
  fixture.games.unshift({...room, id:'b'.repeat(32), players:['near_qa'],
    done:[], cards:{}, status:'invited', createdAt:Date.now()})
}"""


def check_publication(page):
    page.tap(HOME)
    page.evaluate("fixture.offline = true")
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_failed=1)
    page.evaluate("fixture.offline = false")
    tap(page, "golfRetry")
    tap(page, "golfPublish")
    ghost = page.locator("#golf-share-ghost")
    ghost.wait_for()
    assert not ghost.is_checked()
    ghost.check()
    page.evaluate("fixture.offline = true")
    tap(page, "golfSave")
    wait_events(page, golfer_publish_failed=1, golfer_profile_published=0)
    page.evaluate("fixture.offline = false")
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=1)
    own = page.evaluate("fixture.profiles.find(p => p.uid === 'account_qa')")
    assert own["form"] == "D" and len(own["ghost"]["scores"]) == 18
    # Freshly fetched lists may contain our own card. Neither it nor a
    # blocked account (in either direction) should appear as an opponent.
    page.evaluate("""() => {
      fixture.social(['far_qa', 'account_qa'].map((from, i) => ({
        pair:['account_qa', i ? 'other_qa0' : 'far_qa'], status:'blocked', from,
      })))
    }""")
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "golfBrowse")
    page.locator("#golf-count").filter(has_text="24명").wait_for()
    assert "새벽아침" not in page.inner_text("#golf-results")
    tap(page, "golfPublish")
    tap(page, "golfHide")
    wait_events(page, golfer_profile_hidden=1)
    assert not page.evaluate("fixture.profiles.some(p => p.uid === 'account_qa')")
    page.tap(CLOSE)

    # Browsing can finish while the match history is still unavailable. A late
    # reply must never publish the partial record or reload the roster.
    page.tap(HOME)
    page.evaluate("() => { fixture.sync = new Promise(resolve => { fixture.release = resolve }) }")
    tap(page, "golfBrowse")
    page.locator("#golf-count").filter(has_text="24명").wait_for()
    tap(page, "golfPublish")
    page.locator("#golf-publication [data-do=golfRetry]").wait_for()
    assert not page.locator("[data-do=golfSave]").count()
    before = page.evaluate("signals.filter(([e]) => e === 'golfer_directory_loaded').length")
    page.evaluate("() => fixture.release(null)")
    page.locator("#golf-publication [data-do=golfSave]").wait_for()
    assert page.evaluate("signals.filter(([e]) => e === 'golfer_directory_loaded').length") == before
    assert not page.evaluate("fixture.profiles.some(p => p.uid === 'account_qa')")
    page.tap(CLOSE)


def check(browser):
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    page.route("**/assets/arena-api.js", lambda route: route.fulfill(content_type="text/javascript", body=TRANSPORT))
    create(page, "초록마루")
    assert "대결 라운지" in page.inner_text(HOME)
    friends = page.locator("#schedule [data-do=social]")
    assert "내 친구" in friends.inner_text()
    capture_events(page)
    page.tap(HOME)
    tap(page, "golfBrowse")
    page.locator("#golf-directory [data-do=member]").wait_for()
    expect_events(page, golfer_directory_loaded=0, golfer_directory_failed=0)
    page.tap(CLOSE)
    page.evaluate(STAGE)
    friends.tap()
    page.locator("#social-list .social-empty").filter(has_text="친구 0명").wait_for()
    for action in ("socialAdd", "socialShare", "golfBrowse"):
        assert page.locator(f"#social [data-do={action}]").is_visible()
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1, golfer_search_applied=0)
    rows = page.locator("#golf-directory [data-do=golfPlayer]")
    query = page.locator("#golf-query")
    assert not query.input_value() and "한강골퍼" in rows.first.inner_text()
    assert "_qa" not in page.inner_text("#golf-directory")
    assert query.evaluate("el => !!el.closest('[data-amp-block]')")
    assert rows.evaluate_all("rows => rows.every(el => el.closest('[data-amp-block]'))")
    count = rows.count()
    assert count == 10
    tap(page, "golfMore")
    assert rows.count() > count
    page.tap("#golf-directory [data-do=golfSort][data-field=recent]")
    assert "여름골퍼" in rows.first.inner_text() and "한강골퍼" in rows.nth(1).inner_text()
    page.tap("#golf-directory [data-do=golfSort][data-field=skill]")
    assert "한강골퍼" in rows.first.inner_text()
    wait_events(page, golfer_sort_changed=2)
    query.fill("연습중23")
    wait_events(page, golfer_search_applied=1)
    assert rows.count() == 1 and "연습중23" in rows.first.inner_text()
    rows.first.tap()
    tap(page, "golfBack")
    assert query.input_value() == "연습중23" and rows.count() == 1
    query.fill("없는골퍼")
    wait_events(page, golfer_search_applied=2)
    assert not rows.count()
    tap(page, "golfClear")
    assert rows.count() == count and not query.input_value()
    seen = page.evaluate("signals.filter(([e]) => e === 'golfer_comparison_viewed').length")
    rows.filter(has_text="한강골퍼").tap()
    profile = page.locator("#golf-profile")
    profile.filter(has_text="한강골퍼").wait_for()
    assert "190" in profile.inner_text() and "78" in profile.inner_text()
    profile.locator("table[data-amp-block]").scroll_into_view_if_needed()
    wait_events(page, golfer_comparison_viewed=seen + 1)
    assert page.locator("#golf-profile [data-do=golfInvite]").is_enabled()
    tap(page, "golfAdd")
    page.locator("#social [data-do=socialRequest]").wait_for()
    expect_events(page, friend_request_sent=0, arena_reserved=0, golfer_profile_published=0)
    page.tap(CLOSE)

    page.tap(HOME)
    for action in ("loungeRivals", "arenaWeekly", "arenaInbox", "arenaHub",
                   "golfQuick", "golfBrowse", "social", "ghostHub"):
        assert page.locator(f"#friendly .lounge [data-do={action}]").is_visible(), action
    tap(page, "golfQuick")
    wait_events(page, golfer_quick_suggested=1)
    assert "한강골퍼" in page.inner_text("dialog")
    tap(page, "golfNext")
    wait_events(page, golfer_quick_suggested=2)
    assert "한강골퍼" not in profile.inner_text()
    page.tap(CLOSE)

    page.evaluate(HISTORY)
    check_publication(page)
    page.tap(HOME)
    tap(page, "loungeRivals")
    rival = page.locator("#lounge-rivals .lounge-rival").filter(has_text="한강골퍼")
    rival.wait_for()
    assert rival.locator("[data-do=arenaDetail]").is_visible()
    rival.locator("[data-do=golfPlayer]").tap()
    profile.filter(has_text="한강골퍼").wait_for()
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "arenaInbox")
    page.locator("[data-do=arenaDetail]").filter(has_text="받은 초대").tap()
    tap(page, "arenaJoin")
    balance = page.evaluate("state.money")
    tap(page, "arenaConfirm")
    page.locator("#arena-detail [data-do=arenaPlay]").wait_for()
    assert page.evaluate("state.money") == balance - 3
    wait_events(page, arena_reserved=1, arena_matched=1, arena_invited=0)
    assert page.evaluate("""() => signals.every(args =>
      !/_qa|한강골퍼|여름골퍼|연습중|없는골퍼|12345678/.test(JSON.stringify(args)))""")
    assert not errors, errors
    page.close()
    print("PASS zero friends, nickname list without typing, sort, search, nonfriend rivals and 18-hole acceptance")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        finally:
            browser.close()
