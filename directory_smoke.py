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
export async function directoryHistory(uid, week) {
  if (fixture.historyError) throw Error('unavailable')
  return structuredClone(fixture.history || [])
}
export async function ensureDuelHandle(uid) {
  return structuredClone(fixture.duels?.self || null)
}
export async function duelRoster(uid, filterRelations = true) {
  if (fixture.duelError) throw Object.assign(Error('unavailable'), {code:'permission-denied'})
  const roster = structuredClone(fixture.duels || {self:null, profiles:[]})
  if (filterRelations) roster.profiles = roster.profiles.filter(p => p.uid !== fixture.hiddenDuel)
  return roster
}
export async function operatorNames(uid) {
  if (fixture.operatorError) throw Error('unavailable')
  return structuredClone(await fixture.operatorNames || null)
}
export async function visitorPage(uid, after, size) {
  if (fixture.visitsFailed) throw Error('unavailable')
  const visits = fixture.visits || []
  const start = after ?? 0
  const entries = visits.slice(start, start + size).map(createdAt => ({createdAt}))
  const cursor = start + entries.length < visits.length ? start + entries.length : null
  return {entries, cursor, legacy: start ? null : fixture.legacy || null}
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
export async function create(uid, id, to, expectedName) {
  const target = fixture.profiles.find(p => p.uid === to) || fixture.duels?.profiles.find(p => p.uid === to)
  if (!target?.accepts || uid === to || (expectedName !== undefined && expectedName !== target.nickname))
    throw Error('unavailable')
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
    getProfile: async uid => {
      const card = fixture.profiles.find(p => p.uid === uid)
      if (card) return card
      const nickname = uid === 'friend_qa' ? '아침친구' : fixture.history?.find(p => p.uid === uid)?.nickname
      return nickname ? {uid, nickname, number:'87654321', accepts:true} : null
    },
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
    # Since v66 the player's own publication choices are readable in a replay.
    assert not stats.evaluate("el => !!el.closest('[data-amp-block], .amp-private, [data-private]')")
    assert not ghost.evaluate("el => !!el.closest('[data-amp-block], .amp-private, [data-private]')")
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
    # No contacts were returned and the only cards belong to me or a blocked player.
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
    assert "0명" not in page.inner_text("#golf-count")
    assert page.locator("#golf-results .gd-empty").is_visible()
    for action in ("golfRefresh", "golfFind"):
        assert page.locator(f"#golf-directory [data-do={action}]").is_visible()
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


def check_history_directory(page):
    page.tap(CLOSE)
    capture_events(page)
    page.evaluate("""() => {
      fixture.publicLater = fixture.profiles.find(p => p.uid === 'open_qa')
      fixture.profiles = fixture.profiles.filter(p => ['account_qa', 'far_qa'].includes(p.uid))
      fixture.historyError = true
    }""")
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1, golfer_history_failed=1, golfer_directory_empty=0,
                golfer_history_listed=0, golfer_directory_failed=0)
    assert page.locator("#golf-partial").is_visible()
    assert not page.locator("#golf-results .gd-empty, #golf-results .gd-row").count()
    # A refresh can recover the roster without another player publishing a card.
    page.evaluate("""() => {
      fixture.historyError = false
      fixture.history = [
        ['account_qa','새벽아침','weekly'], ['far_qa','여름골퍼','round'],
        ['other_qa0','연습중0','open'], ['round_qa','재대결','round'],
        ['week_qa','주간도전','weekly'], ['host_qa','모집중','open'],
        ['open_qa','예전별명','round'],
      ].map(([uid, nickname, origin], i) => ({
        uid, nickname, origin, updatedAt:Date.now() - i * 60000, room:String(i).repeat(32),
      }))
    }""")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=2, golfer_history_listed=1, golfer_directory_empty=0)
    assert not page.locator("#golf-partial").is_visible()
    contacts = page.locator("#golf-results [data-do=golfContact]")
    assert contacts.evaluate_all("rows => rows.map(el => el.dataset.field).sort()") == [
        "host_qa", "open_qa", "round_qa", "week_qa"]
    assert contacts.evaluate_all("rows => rows.every(el => el.closest('[data-amp-block]'))")
    assert not page.locator("#golf-results [data-do=golfPlayer]").count()
    assert "공개 18홀" in contacts.filter(has_text="모집중").first.inner_text()
    # A new public card supersedes an old match nickname without duplicating the person.
    page.evaluate("""() => {
      fixture.profiles.push(fixture.publicLater)
      fixture.relations = status => fixture.social([
        {pair:['account_qa','far_qa'], from:'far_qa', status:'blocked'},
        {pair:['account_qa','other_qa0'], from:'account_qa', status:'blocked'},
        {pair:['account_qa','friend_qa'], from:'account_qa', status},
      ])
      fixture.relations('accepted')
    }""")
    friend = contacts.filter(has_text="아침친구")
    friend.wait_for()
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=3, golfer_history_listed=2)
    assert "내 친구" in friend.inner_text()
    assert "솔바람" in page.inner_text("#golf-results [data-do=golfPlayer][data-field=open_qa]")
    assert "예전별명" not in page.inner_text("#golf-results")
    assert contacts.count() == 4
    page.evaluate("fixture.relations('blocked')")
    friend.wait_for(state="detached")
    assert contacts.count() == 3
    page.fill("#golf-query", "주간")
    wait_events(page, golfer_search_applied=1)
    assert contacts.count() == 1 and "주간도전" in contacts.first.inner_text()
    tap(page, "golfClear")
    assert contacts.count() == 3
    expect_events(page, golfer_history_listed=2, golfer_history_failed=1, golfer_directory_empty=0)
    for uid, nickname in (("round_qa", "재대결"), ("week_qa", "주간도전")):
        page.tap(f"#golf-results [data-do=golfContact][data-field={uid}]")
        page.locator("#social [data-do=socialRequest]").wait_for()
        assert nickname in page.inner_text("#social")
        page.tap(CLOSE)
        page.tap(HOME)
        tap(page, "golfBrowse")
    tap(page, "golfFind")
    page.locator("#social-term").wait_for()
    expect_events(page, golfer_history_listed=4, golfer_directory_empty=0, friend_request_sent=0,
                  arena_reserved=0, golfer_profile_published=0)
    assert page.evaluate("""() => signals.every(args =>
      !/_qa|새벽아침|주간|재대결|아침친구|예전별명|87654321/.test(JSON.stringify(args)))""")


def check_operator_directory(page):
    page.tap(CLOSE)
    capture_events(page)
    page.evaluate("""() => {
      fixture.profiles = [fixture.publicLater]
      fixture.history = []
    }""")
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1)
    assert not page.locator("#golf-operator").count()
    count = page.inner_text("#golf-count")
    assert "1명" in count and not own_card(page)

    # This separate read-only list is never a source of playable opponents.
    page.evaluate("fixture.operatorNames = ['새벽아침', '비공개ab', '등록활동']")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=2)
    panel = page.locator("details#golf-operator[data-amp-block]")
    summary = panel.locator(":scope > summary")
    summary.wait_for()
    assert not panel.evaluate("el => el.open")
    before = page.evaluate("signals.length")
    summary.tap()
    page.locator("#golf-operator[open]").wait_for()
    names = panel.inner_text()
    for name in ("새벽아침", "비공개ab", "등록활동"):
        assert names.count(name) == 1 and name not in page.inner_text("#golf-results")
    assert "_qa" not in panel.inner_html()
    assert not panel.locator("a, button, [data-field], [role=button]").count()
    assert page.inner_text("#golf-count") == count
    assert page.locator("#golf-results .gd-row").count() == 1
    assert panel.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert page.evaluate("signals.length") == before
    expect_events(page, golfer_directory_loaded=2, golfer_history_listed=0, golfer_profile_published=0)

    # Refresh after revocation or a failed permission check must discard the names.
    page.evaluate("fixture.operatorNames = null")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=3)
    assert not page.locator("#golf-operator").count()
    assert "비공개ab" not in page.locator("dialog").text_content()
    page.evaluate("fixture.operatorError = true")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=4, golfer_directory_failed=0, golfer_history_failed=0)
    assert not page.locator("#golf-operator").count()
    assert "솔바람" in page.inner_text("#golf-results")

    # A verified role can still fail to load the operator list independently.
    page.evaluate("() => { fixture.operatorError = false; fixture.operatorNames = [] }")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=5, golfer_directory_failed=0, golfer_history_failed=0,
                golfer_profile_published=0, golfer_history_listed=0)
    summary.tap()
    assert "불러오지 못했어요" in panel.inner_text() and not panel.locator("li").count()
    assert page.inner_text("#golf-count") == count

    # An older operator request must not delay the playable list or reinsert
    # restricted names if it resolves after the next permission check.
    page.evaluate("""() => {
      fixture.operatorNames = new Promise(resolve => { fixture.finishOperator = resolve })
    }""")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=6)
    assert "솔바람" in page.inner_text("#golf-results")
    page.evaluate("fixture.operatorNames = null")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=7, golfer_profile_published=0)
    page.evaluate("fixture.finishOperator(['비공개ab'])")
    assert not page.locator("#golf-operator").count() and not own_card(page)
    assert page.evaluate("""() => signals.every(args =>
      !/_qa|새벽아침|비공개ab|등록활동|12345678/.test(JSON.stringify(args)))""")


def check_visitors(page):
    page.tap(CLOSE)
    capture_events(page)
    # No playable cards. Several anonymous visits on the same day are still
    # separate records. Pre-v57 aggregates never create individual rows.
    page.evaluate("""() => {
      fixture.profiles = []
      fixture.visits = Array(13).fill(Date.now() - 3600000)
      fixture.legacy = {guestCount: 157, memberCount: 249, unknownCount: 381}
    }""")
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, visitor_page_loaded=1, visitor_page_failed=0)
    panel = page.locator("#golf-visitors[data-amp-block]")
    toggle = panel.locator("[data-do=golfVisits]")
    rows = panel.locator("#golf-visit-list li")
    assert rows.first.is_visible() and rows.count() == 12
    assert "게스트 방문" in toggle.inner_text() and toggle.get_attribute("aria-expanded") == "true"
    assert not page.locator("#golf-operator, #golf-results .gd-row").count()
    assert all(n in panel.locator("#golf-past").inner_text() for n in ("157", "249", "381"))
    # A failure on the next page must keep the previous 12 and allow retry.
    page.evaluate("fixture.visitsFailed = true")
    tap(page, "golfVisitsMore")
    wait_events(page, visitor_page_failed=1, visitor_page_loaded=1)
    assert rows.count() == 12 and "불러오지" in panel.locator("[role=status]").inner_text()
    page.evaluate("fixture.visitsFailed = false")
    tap(page, "golfVisitsMore")
    wait_events(page, visitor_page_loaded=2, visitor_page_failed=1)
    assert rows.count() == 13 and len(set(rows.all_text_contents())) == 13
    assert "불러오지" not in panel.inner_text() and "157" in panel.locator("#golf-past").inner_text()
    assert not panel.locator("[data-do=golfVisitsMore]").is_visible()
    assert not rows.locator("button, a, [data-do], [data-field], [role=button]").count()
    assert panel.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert page.evaluate("""() => {
      const html = document.getElementById('golf-visitors').innerHTML
      return !/_qa|새벽아침|비공개ab|12345678/.test(html) && !html.includes(fixture.visits[0])
    }""")

    # No invitations from the visit panel. The existing opponent and the
    # count of playable golfers stay separate from visits and old totals.
    page.evaluate("""() => {
      fixture.profiles = [fixture.publicLater]
      fixture.visits.length = 1
      fixture.legacy = null
    }""")
    tap(page, "golfRefresh")
    wait_events(page, visitor_page_loaded=3)
    assert "1명" in page.inner_text("#golf-count")
    assert "솔바람" in page.inner_text("#golf-results")
    assert not rows.first.is_visible() and "157" not in panel.inner_text()
    tap(page, "golfVisits")
    assert rows.count() == 1 and rows.first.is_visible()
    tap(page, "golfVisits")
    assert not rows.first.is_visible() and toggle.get_attribute("aria-expanded") == "false"
    expect_events(page, visitor_page_loaded=3, visitor_page_failed=1)

    # A failed read must not display a false zero or a stale visitor.
    page.evaluate("fixture.visitsFailed = true")
    tap(page, "golfRefresh")
    wait_events(page, visitor_page_failed=2, visitor_page_loaded=3)
    assert "불러오지" in panel.locator("[role=status]").inner_text()
    assert not rows.count() and "0" not in panel.inner_text()
    assert "솔바람" in page.inner_text("#golf-results")
    page.evaluate("() => { fixture.visitsFailed = false; fixture.visits = []; fixture.profiles = [] }")
    tap(page, "golfRefresh")
    wait_events(page, visitor_page_loaded=4, visitor_page_failed=2, golfer_directory_failed=0,
                friend_request_sent=0, arena_reserved=0, golfer_profile_published=0)
    assert not rows.count() and "불러오지" not in panel.inner_text()
    assert toggle.is_visible() and toggle.is_disabled() and "0건" in toggle.inner_text()
    assert "이전 버전의 방문은 아직 집계되지 않았어요" in panel.locator("#golf-past").inner_text()
    assert page.locator("#golf-results .gd-empty").is_visible()
    assert page.evaluate("""() => signals
      .filter(([event]) => event.startsWith('visitor_page_')).every(args => args.length === 1)""")


def check_duel_handles(page):
    # A normal member can discover and challenge an offline player even when
    # neither has published a profile and they have never met.
    page.tap(CLOSE)
    capture_events(page)
    page.evaluate("""() => {
      const handle = (suffix, accepts = true) => ({
        uid:'@' + 'a'.repeat(26) + suffix, nickname:'버디' + suffix,
        basic:true, duel:true, updatedAt:0, accepts,
      })
      fixture.social([])
      fixture.operatorNames = null
      fixture.profiles = []
      fixture.history = []
      fixture.duels = {self:handle('b51ef0'), profiles:[handle('ce021d'), handle('a69c48', false)]}
      fixture.duelError = true
    }""")
    page.tap(HOME)
    tap(page, "golfBrowse")
    wait_events(page, golfer_directory_loaded=1, golfer_directory_empty=0,
                duel_roster_failed=1, duel_roster_listed=0)
    assert page.locator("#golf-partial").is_visible()
    assert not page.locator("#golf-results .gd-empty, #golf-results .gd-row").count()
    page.evaluate("fixture.duelError = false")
    tap(page, "golfRefresh")
    wait_events(page, golfer_directory_loaded=2, golfer_directory_empty=0,
                duel_roster_failed=1, duel_roster_listed=1)
    assert not page.locator("#golf-partial").is_visible()
    assert not page.locator("#golf-operator, #golf-results [data-do=golfContact]").count()
    assert "버디b51ef0" in page.inner_text("#golf-directory .gd-head > div[data-amp-block]")
    assert "버디b51ef0" not in page.inner_text("#golf-results")
    assert "2명" in page.inner_text("#golf-count") and not page.input_value("#golf-query")
    rows = page.locator("#golf-results [data-do=golfPlayer]")
    assert rows.count() == 2 and "버디ce021d" in rows.first.inner_text()
    assert rows.evaluate_all("items => items.every(el => el.closest('[data-amp-block]'))")
    assert "@" not in page.inner_text("#golf-directory")
    rows.filter(has_text="버디a69c48").tap()
    profile = page.locator("#golf-profile")
    assert profile.locator("[data-do=golfInvite]").is_disabled()
    assert not profile.locator("[data-do=golfAdd]").count()
    tap(page, "golfBack")
    page.fill("#golf-query", "CE021D")
    wait_events(page, golfer_search_applied=1)
    assert rows.count() == 1 and "버디ce021d" in rows.first.inner_text()
    rows.first.tap()
    assert "버디ce021d" in profile.inner_text() and "대결명" in profile.inner_text()
    assert profile.locator("h3").evaluate("el => !!el.closest('[data-amp-block]')")
    assert not profile.locator("table, [data-do=golfAdd], [data-do=golfPlayGhost]").count()
    balance = page.evaluate("state.money")
    tap(page, "golfInvite")
    page.locator("#arena-setup").filter(has_text="버디ce021d").wait_for()
    assert page.evaluate("state.money") == balance
    expect_events(page, arena_reserved=0, arena_invited=0, golfer_invited=0)
    tap(page, "arenaConfirm")
    page.locator("#arena-detail").filter(has_text="수락 대기").wait_for()
    assert page.evaluate("state.money") == balance - 3
    assert page.evaluate("fixture.games.at(-1).to") == "@" + "a" * 26 + "ce021d"
    # Opening the same player without searching must resume the pending
    # invitation instead of charging for a second match.
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "golfBrowse")
    rows.filter(has_text="버디ce021d").tap()
    tap(page, "golfInvite")
    page.locator("#arena-detail").filter(has_text="수락 대기").wait_for()
    assert page.evaluate("state.money") == balance - 3
    assert page.evaluate("fixture.games.filter(room => room.to.startsWith('@')).length") == 1

    # A block arriving while the profile is open revokes the alias action.
    # Only the server knows which account is behind the anonymous nickname.
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "golfBrowse")
    rows.filter(has_text="버디ce021d").tap()
    profile.wait_for()
    page.evaluate("""() => {
      fixture.hiddenDuel = fixture.duels.profiles[0].uid
      fixture.social([{pair:['account_qa','private_qa'], from:'private_qa', status:'blocked'}])
    }""")
    rows.filter(has_text="버디a69c48").wait_for()
    assert not profile.count() and rows.count() == 1
    assert "버디ce021d" not in page.inner_text("#golf-results")
    expect_events(page, arena_reserved=1, arena_invited=1, golfer_invited=1,
                  duel_roster_failed=1, duel_roster_listed=3,
                  golfer_directory_empty=0, golfer_comparison_viewed=0, friend_request_sent=0,
                  golfer_profile_published=0)
    assert page.evaluate("""() => signals.every(args =>
      !/_qa|새벽아침|버디|ce021d|a69c48|b51ef0|@[a-f0-9]{32}|12345678/i.test(JSON.stringify(args)))""")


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
    assert not page.locator("#golf-operator, #golf-visitors").count()
    expect_events(page, golfer_directory_loaded=0, golfer_directory_failed=0,
                  visitor_page_loaded=0, visitor_page_failed=0)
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
    # An undated alias roster must not push page 2 of the public cards
    # behind every alias when the player asks for the next ten golfers.
    page.evaluate("""() => {
      fixture.duels = {profiles:Array.from({length:12}, (_, i) => {
        const handle = String(i).padStart(32, '0')
        return {uid:'@' + handle, nickname:'버디' + handle.slice(-6), duel:true,
          updatedAt:0, accepts:true, basic:true}
      })}
    }""")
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
    assert "대결명" not in rows.nth(19).inner_text()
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
    page.evaluate("fixture.duels = null")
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
    check_history_directory(page)
    check_operator_directory(page)
    check_visitors(page)
    check_duel_handles(page)
    assert not errors, errors
    page.close()
    print("PASS guest visits, history, friends, operator access, public listings, search, ghost and 18-hole invitations by nickname and alias")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            check(browser)
        finally:
            browser.close()
