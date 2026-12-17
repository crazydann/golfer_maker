"""Member rival cards and invitation retries on small screens, without Firebase."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from member_smoke import create, phone, tap


# Stand in only for membership and network calls. Include a four-player
# match, unconfirmed local shots and a different account's finished entry.
STAGE = """
pair => {
  const member = {uid:'mine',nickname:'제주해변',number:'12345678'}
  const friend = {uid:'friend',nickname:'토요일아침라운드',number:'22345678',accepts:true}
  const seat = scores => ({scores, picks:[0,1,0].slice(0,scores.length)})
  const first = {
    token:'a'.repeat(32), course:21, uid:'mine', me:seat([0,0,0]),
    players:{mine:seat([0,0,0]),friend:seat([-1,0,0]), third:seat([]), fourth:seat([])},
  }
  const rooms = [
    {...first, uid:'third', token:'b'.repeat(32)},
    {...first, token:'c'.repeat(32), players:{mine:seat([0]),friend:seat([-1,0,0])}},
    first,
    {...first, token:'d'.repeat(32)},
  ]
  if (pair === true) {
    rooms[2] = {...first, me:seat([0,0,-1]),
      players:{mine:seat([0,0,-1]),friend:seat([-1,0,1])}}
  }
  window.sentRoom = () => rooms.find(room=>room.token === 'e'.repeat(32))
  window.counts = () => SocialView.outgoing(sentRoom())
  window.listeners = 0
  window.statusUpdates = 0
  window.renameFriend = name => {friend.nickname = name}
  const api = {
    watchSocial(cb) {
      window.setFriend = visible => cb({relations:visible ?
        [{status:'accepted',pair:['mine','friend'],from:'mine'}] : [], challenges:[]})
      setFriend(true)
      return () => {}
    },
    watchChallenge(to, room, changed, failed) {
      if (room !== sentRoom().token || to !== friend.uid) throw Error('unexpected challenge')
      listeners++
      window.reply = changed
      window.replyError = failed
      return () => listeners--
    },
    getProfile:async () => friend,
    errorText:() => '다시 시도해 주세요.',
    async challenge(uid, token) {
      calls.push([uid,token])
      if (calls.length === 1) throw Error('offline')
    },
  }
  window.calls = []
  window.signals = []
  Object.assign(usage, {consent:()=>true,record:(name,...data)=>signals.push([name,...data])})
  Object.assign(MemberView, {profile:()=>member,api:()=>api})
  Object.assign(OnlineSync, {
    rooms:()=>rooms,
    byToken:key=>rooms.find(room=>room.token===key),
    enter:async ()=>{
      const key = 'e'.repeat(32)
      const entry = OnlineBook.begin([], state, key, 'mine', OnlineBook.courseFor(key), Date.now())
      if (pair === 'invite') rooms.length = 0
      rooms.unshift(entry)
      return entry
    },
  })
  if (pair === 'invite') {
    OnlineSync.watch = () => {}
    OnlineSync.configured = () => true
  } else {
    OnlineView.room = token => { window.openedRoom = token }
    OnlineView.invitesChanged = () => statusUpdates++
  }
  SocialView.open()
}
"""


def verify(browser, large):
    errors = []
    page = phone(browser, errors, large=large)
    create(page, "주말오전")
    page.evaluate(STAGE)
    tap(page, "socialPlayer")
    assert "0승 0무 2패" in page.locator(".social-cover").inner_text()
    assert not page.locator(".friend-turn").count(), "A four-player card cannot be a duel"
    assert page.locator(".social-recap table tbody tr td:last-child").all_text_contents() == ["12", "11"]
    assert "한 팀" in page.locator("[data-do=socialRelay]").inner_text()
    page.locator(".social-form").scroll_into_view_if_needed()
    page.wait_for_function("() => signals.some(([name])=>name==='rivalry_viewed')")
    tap(page, "socialResume")
    assert page.evaluate("openedRoom") == "c" * 32
    tap(page, "socialSend")
    page.locator("#social [role=alert]").filter(has_text="다시 시도").wait_for()
    assert page.evaluate("counts().pending === 0 && listeners === 0")
    assert not page.evaluate("signals.some(([name])=>name==='rematch_started')")
    tap(page, "socialSend")
    page.wait_for_function("() => signals.some(([name])=>name==='rematch_started')")
    assert page.evaluate("calls") == [["friend", "e" * 32]] * 2
    assert page.evaluate("signals.filter(([name])=>name==='rematch_started')") == [["rematch_started"]]
    assert not page.evaluate("signals.some(([name])=>name==='match_turn_rematch_sent')")
    assert page.evaluate("counts().pending === 1 && listeners === 1 && statusUpdates === 1")
    assert page.evaluate("counts().nickname") == "토요일아침라운드"
    page.evaluate("renameFriend('<골퍼&>')")
    assert page.evaluate("counts().nickname") == "&lt;골퍼&amp;&gt;"
    page.evaluate("renameFriend('토요일아침라운드')")
    for token, expected in (("e", "수락 대기"), ("a", "참가 중")):
        page.evaluate("key=>SocialView.inviteToRoom(key)", token * 32)
        page.locator(".social-row").filter(has_text=expected).wait_for()
        tap(page, "socialPlayer")
        assert not page.locator("[data-do=socialSend]").count()
    # Restart the social session. Only the reference survives, not a stale
    # pending badge. The previous account's listener can no longer reply.
    page.evaluate("""() => {
      window.staleReply = reply
      SocialView.stop()
      SocialView.open()
      staleReply('declined')
    }""")
    assert page.evaluate("listeners === 1 && counts().checking === 1 && !counts().pending")
    page.evaluate("reply('pending')")
    page.locator(".social-row").filter(has_text="수락 대기").wait_for()
    if large:
        tap(page, "socialPlayer")
        page.locator(".social-reply[data-amp-block]").filter(has_text="수락 대기").wait_for()
        page.evaluate("reply('declined')")
        assert page.evaluate("counts().declined === 1 && !counts().pending && listeners === 0")
        page.locator(".social-reply[data-amp-block]").filter(has_text="초대 거절").wait_for()
        tap(page, "socialBack")
        page.locator(".social-row").filter(has_text="초대 거절").wait_for()
        page.evaluate("setFriend(false)")
    else:
        page.evaluate("replyError()")
        assert page.evaluate("listeners === 0 && !counts().pending && !counts().declined")
        page.locator(".social-row").filter(has_text="확인 필요").wait_for()
        tap(page, "socialRefresh")
        assert page.evaluate("listeners === 1")
        page.evaluate("replyError()")
        assert page.evaluate("listeners === 0 && counts().error === 1")
        tap(page, "socialRefresh")
        assert page.evaluate("listeners === 1")
        page.evaluate("reply('accepted')")
        assert page.evaluate("counts().accepted === 1 && !counts().pending && listeners === 0")
        page.evaluate("sentRoom().players.friend = {scores:[]}; SocialView.roomsChanged()")
    assert page.evaluate("!localStorage.getItem('golfer-maker-sent-1-mine')")
    assert page.evaluate("counts()") == {"pending": 0, "declined": 0, "accepted": 0, "checking": 0, "error": 0}
    assert not errors, errors
    page.close()


def verify_turn(browser, next_day):
    errors = []
    page = phone(browser, errors, large=True)
    create(page, "주말오전")
    page.evaluate("Date.now = () => Date.parse('2026-12-31T23:59:00+09:00')")
    page.evaluate(STAGE, True)
    tap(page, "socialPlayer")
    summary = page.locator(".friend-turn[data-private] .turn-verdict")
    summary.scroll_into_view_if_needed()
    assert "마지막 홀에서 내가 역전" in summary.inner_text()
    assert page.locator(".turn-chart b").all_text_contents() == ["1타 뒤짐", "1타 뒤짐", "1타 앞섬"]
    page.wait_for_function("() => signals.some(([name])=>name==='rivalry_turn_viewed')")
    assert page.evaluate("calls.length") == 0
    tap(page, "socialSend")
    page.locator("#social [role=alert]").filter(has_text="다시 시도").wait_for()
    assert not page.evaluate("signals.some(([name])=>name==='match_turn_rematch_sent')")
    if next_day:
        page.evaluate("Date.now = () => Date.parse('2027-01-01T00:00:00+09:00')")
    tap(page, "socialSend")
    page.wait_for_function("() => signals.some(([name])=>name==='rematch_started')")
    events = page.evaluate("signals.filter(([name])=>name.includes('turn_'))")
    assert events == [["rivalry_turn_viewed"]] + ([] if next_day else [["match_turn_rematch_sent"]])
    assert not errors, errors
    page.close()


def verify_invite(browser):
    errors = []
    page = phone(browser, errors, large=True)
    create(page, "주말오전")
    page.evaluate(STAGE, "invite")
    tap(page, "socialPlayer")
    tap(page, "socialSend")
    page.locator("#social [role=alert]").filter(has_text="다시 시도").wait_for()
    tap(page, "socialSend")
    page.locator("#online-room").filter(has_text="수락 대기").wait_for()
    tap(page, "online")
    row = page.locator(".online-room-link")
    row.filter(has_text="수락 대기").wait_for()
    page.evaluate("reply('declined')")
    row.filter(has_text="거절").wait_for()
    assert "수락 대기" not in row.inner_text()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        for large in (False, True):
            verify(browser, large)
        for next_day in (False, True):
            verify_turn(browser, next_day)
        verify_invite(browser)
        browser.close()
    print("PASS rival recap, invitation retry and replies, restart, same-day rematch and duplicate suppression")
