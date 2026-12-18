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
  now:Date.now(), calls:++fixture.historyReads, mine:structuredClone(fixture.games), open:[], weekly:null, weeks:[],
})
export async function directory() {
  if (fixture.offline) throw Error('unavailable')
  return structuredClone(fixture.profiles)
}
export async function directoryPage(uid, after, size) {
  const cards = (await directory()).sort((a,b) => b.updatedAt - a.updatedAt)
  const start = after ?? 0
  const profiles = cards.slice(start, start + size)
  fixture.pageReads.push(profiles.length)
  const cursor = profiles.length === size ? start + size : null
  const self = cards.find(c => c.uid === uid)
  if (!start && self && !profiles.includes(self)) profiles.push(self)
  return {profiles, cursor}
}
export const touchDirectory = async uid => fixture.profiles.some(p => p.uid === uid)
export async function offerListing(uid) {
  if (await touchDirectory(uid)) return false
  return publishGolfer(uid, {basic:true, ghost:null})
}
export async function publishGolfer(uid, value) {
  if (fixture.offline) throw Error('unavailable')
  fixture.profiles = fixture.profiles.filter(p => p.uid !== uid)
  const {nickname, accepts} = MemberView.profile()
  if (value) fixture.profiles.push({...value, uid, nickname, accepts, updatedAt: Date.now()})
  return true
}
export async function create(uid, id, to) {
  const target = fixture.profiles.find(p => p.uid === to)
  if (!target?.accepts || uid === to) throw Error('unavailable')
  fixture.games.push({id, week:0, createdAt:Date.now(), status:'invited', host:uid, to,
    players:[uid], done:[], cards:{}, names:{[uid]:MemberView.profile().nickname, [to]:target.nickname}})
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
  window.fixture = {profiles, games:[], historyReads:0, pageReads:[]}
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


def own_card(page):
    return page.evaluate("fixture.profiles.find(p => p.uid === 'account_qa')")


def check_publication(page):
    page.tap(HOME)
    page.evaluate("fixture.offline = true")
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_failed=1, golfer_directory_empty=0)
    assert not page.locator("#golf-results .gd-empty").count()
    assert not page.locator("#golf-directory [data-do=golfPublish]").count()
    page.evaluate("fixture.offline = false")
    tap(page, "golfRetry")
    tap(page, "golfPublish")
    stats = page.locator("#golf-share-stats")
    ghost = page.locator("#golf-share-ghost")
    ghost.wait_for()
    assert not stats.is_checked() and not ghost.is_checked()
    assert stats.evaluate("el => !!el.closest('[data-amp-block]')")
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=1)
    assert not page.locator("#golfer-offer").count()
    basic = own_card(page)
    assert basic["basic"] and not basic["ghost"]
    assert set(basic) == {"uid", "nickname", "accepts", "updatedAt", "basic", "ghost"}
    tap(page, "golfPublish")
    assert not stats.is_checked() and not ghost.is_checked()
    stats.check()
    assert not ghost.is_checked()
    ghost.check()
    page.evaluate("fixture.offline = true")
    tap(page, "golfSave")
    wait_events(page, golfer_publish_failed=1, golfer_profile_published=1)
    assert own_card(page) == basic
    page.evaluate("fixture.offline = false")
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=2)
    own = own_card(page)
    assert own["form"] == "D" and len(own["ghost"]["scores"]) == 18
    assert "basic" not in own  # Existing v51 snapshots lack this field.
    # Freshly fetched lists may contain our own card. Neither it nor a
    # blocked account (in either direction) should appear as an opponent.
    page.evaluate("""() => {
      fixture.social(['far_qa', 'account_qa'].map((from, i) => ({
        pair:['account_qa', i ? 'other_qa0' : 'far_qa'], status:'blocked', from,
      })))
    }""")
    page.tap(CLOSE)

    def pending_history():
        page.tap(HOME)
        page.evaluate("() => { fixture.sync = new Promise(resolve => { fixture.release = resolve }) }")
        tap(page, "golfBrowse")
        page.locator("#golf-count").filter(has_text="명 이상").wait_for()
        assert "새벽아침" not in page.inner_text("#golf-results")
        tap(page, "golfPublish")
        assert stats.is_disabled() and ghost.is_disabled()

    # A stale local record must not erase an existing detailed v51 card.
    # Keep both selected options, and allow removal even before sync.
    pending_history()
    save = page.locator("[data-do=golfSave]")
    assert save.is_disabled() and page.locator("[data-do=golfHide]").is_enabled()
    assert stats.is_checked() and ghost.is_checked()
    assert own_card(page) == own
    page.evaluate("() => fixture.release(null)")
    page.locator("#golf-share-stats:enabled").wait_for()
    assert save.is_enabled() and ghost.is_enabled()
    assert stats.is_checked() and ghost.is_checked()
    assert own_card(page) == own
    expect_events(page, golfer_profile_published=2, golfer_profile_hidden=0)
    stats.uncheck()
    assert ghost.is_checked()
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=3)
    shared = own_card(page)
    assert set(shared) == set(basic) and shared["basic"] and shared["ghost"] == own["ghost"]
    tap(page, "golfPublish")
    assert not stats.is_checked() and ghost.is_checked()
    ghost.uncheck()
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=4)
    saved = own_card(page)
    assert saved == {**basic, "updatedAt": saved["updatedAt"]}
    tap(page, "golfPublish")
    tap(page, "golfHide")
    wait_events(page, golfer_profile_hidden=1)
    assert not own_card(page)
    page.tap(CLOSE)

    # Browsing can finish while the match history is still unavailable. A late
    # reply must never publish the partial record or reload the roster.
    pending_history()
    assert save.is_enabled()
    before = page.evaluate("signals.filter(([e]) => e === 'golfer_directory_loaded').length")
    page.evaluate("() => fixture.release(null)")
    page.locator("#golf-share-stats:enabled").wait_for()
    assert not stats.is_checked() and not ghost.is_checked()
    assert page.evaluate("signals.filter(([e]) => e === 'golfer_directory_loaded').length") == before
    assert not own_card(page)
    page.tap(CLOSE)

    # Nickname-only publication can finish before the round history arrives.
    pending_history()
    tap(page, "golfSave")
    wait_events(page, golfer_profile_published=5)
    assert own_card(page)["basic"]
    page.evaluate("() => fixture.release(null)")
    page.tap(CLOSE)


def check_basic_directory(page):
    # A completed match is not a publication. No other member should be
    # listed when the only snapshots belong to me or a blocked player.
    capture_events(page)
    page.evaluate("""async () => {
      const self = fixture.profiles.find(p => p.uid === 'account_qa')
      fixture.profiles = fixture.profiles.filter(p => p.uid === 'far_qa')
      localStorage.removeItem('gm-listing-choice-account_qa')
      await GolferDirectory.activate('account_qa', false, false)
      // Another device published after we were offered a private card.
      fixture.profiles.push(self)
    }""")
    assert page.locator("#golfer-offer").is_visible()
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1, golfer_directory_empty=1, golfer_directory_failed=0)
    assert not page.locator("#golfer-offer").count()
    assert page.locator("#golf-count").inner_text().endswith("0명")
    assert page.locator("#golf-results .gd-empty").is_visible()
    assert not page.locator("#golf-directory [data-do=golfPlayer], #golf-directory [data-do=golfRetry]").count()
    tap(page, "golfPublish")
    assert not page.locator("#golf-share-stats").is_checked()
    assert page.locator("[data-do=golfHide]").is_visible()
    tap(page, "golfBack")
    expect_events(page, golfer_directory_empty=1, golfer_profile_published=0)
    page.tap(CLOSE)

    # Neither a nickname nor an independently shared scorecard implies
    # consent to display stats, or to receive direct match requests.
    page.evaluate("""() => {
      const basic = fixture.profiles.find(p => p.uid === 'account_qa')
      fixture.profiles.push(
        {...basic, uid:'open_qa', nickname:'솔바람', updatedAt:Date.now()},
        {...basic, uid:'ghost_qa', nickname:'안개숲', accepts:false,
         updatedAt:Date.now()-60000, ghost:Arena.personal().ghost})
    }""")
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=2, golfer_directory_empty=1)
    rows = page.locator("#golf-results [data-do=golfPlayer]")
    assert rows.count() == 2 and "솔바람" in rows.first.inner_text()
    assert "기록 대결" in rows.last.inner_text()
    assert not page.input_value("#golf-query")
    profile = page.locator("#golf-profile")
    for i, name in enumerate(("솔바람", "안개숲")):
        text = rows.nth(i).inner_text()
        rows.nth(i).tap()
        assert name in profile.inner_text()
        assert not profile.locator("table").count()
        assert profile.locator("h3").evaluate("el => !!el.closest('[data-amp-block]')")
        assert profile.locator("[data-do=golfInvite]").is_enabled() == (i == 0)
        assert profile.locator("[data-do=golfPlayGhost]").is_visible() == (i == 1)
        for fragment in ("Lv.", "0m", "0타", "첫 라운드 전", "전적 없음", "undefined", "NaN"):
            assert fragment not in text + profile.inner_text(), fragment
        if not i:
            tap(page, "golfBack")
    tap(page, "golfPlayGhost")
    assert page.inner_text("#ghost-opponent[data-amp-block]") == "안개숲"
    page.tap(CLOSE)

    page.tap(HOME)
    tap(page, "golfQuick")
    wait_events(page, golfer_quick_suggested=1)
    assert "솔바람" in profile.inner_text() and not profile.locator("table").count()
    assert "실력이 비슷한" not in profile.inner_text()
    tap(page, "golfAdd")
    page.locator("#social [data-do=socialRequest]").wait_for()
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "golfBrowse")
    rows.first.tap()
    tap(page, "golfInvite")
    page.locator("#arena-setup").filter(has_text="솔바람").wait_for()
    expect_events(page, golfer_invited=0, arena_reserved=0)
    tap(page, "arenaConfirm")
    page.locator("#arena-detail").filter(has_text="수락 대기").wait_for()
    assert page.evaluate("fixture.games.at(-1).to") == "open_qa"
    expect_events(page, golfer_invited=1, arena_reserved=1, arena_invited=1,
                  golfer_directory_empty=1, golfer_comparison_viewed=0)
    assert page.evaluate("""() => signals.every(args =>
      !/_qa|솔바람|안개숲|새벽아침|12345678/.test(JSON.stringify(args)))""")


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
    # A stale signup form may carry an opt-in even though a different device
    # already created the membership. Ask again for the actual nickname.
    page.evaluate("GolferDirectory.activate('account_qa', false, true)")
    assert page.locator("#golfer-offer").is_visible() and not own_card(page)
    friends.tap()
    page.locator("#social-list .social-empty").filter(has_text="친구 0명").wait_for()
    for action in ("socialAdd", "socialShare", "golfBrowse"):
        assert page.locator(f"#social [data-do={action}]").is_visible()
    history = page.evaluate("fixture.historyReads")
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1, golfer_search_applied=0)
    rows = page.locator("#golf-directory [data-do=golfPlayer]")
    query = page.locator("#golf-query")
    assert not query.input_value() and "여름골퍼" in rows.first.inner_text()
    assert page.evaluate("fixture.pageReads") == [12]
    assert page.evaluate("fixture.historyReads") == history
    assert "_qa" not in page.inner_text("#golf-directory")
    assert query.evaluate("el => !!el.closest('[data-amp-block]')")
    assert rows.evaluate_all("rows => rows.every(el => el.closest('[data-amp-block]'))")
    count = rows.count()
    assert count == 10
    tap(page, "golfMore")
    rows.nth(19).wait_for()
    assert page.evaluate("fixture.pageReads") == [12, 12]
    assert page.evaluate("fixture.historyReads") == history
    assert "여름골퍼" in rows.first.inner_text() and "한강골퍼" in rows.nth(1).inner_text()
    # The first real search includes the unrequested tail, exactly once.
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
    page.tap("#golf-directory [data-do=golfSort][data-field=skill]")
    assert "한강골퍼" in rows.first.inner_text()
    page.tap("#golf-directory [data-do=golfSort][data-field=recent]")
    assert "여름골퍼" in rows.first.inner_text()
    wait_events(page, golfer_sort_changed=2)
    assert page.evaluate("fixture.pageReads") == [12, 12, 2]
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
    page.tap(CLOSE)
    check_basic_directory(page)
    assert not errors, errors
    page.close()
    print("PASS private history, nickname-only and detailed listings, sort, search, ghost and 18-hole invitations")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        finally:
            browser.close()
