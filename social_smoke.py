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
  if (pair) {
    rooms[2] = {...first, me:seat([0,0,-1]),
      players:{mine:seat([0,0,-1]),friend:seat([-1,0,1])}}
  }
  const api = {
    watchSocial(cb) {
      cb({relations:[{status:'accepted',pair:['mine','friend'],from:'mine'}], challenges:[]})
      return () => {}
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
      const entry = {token:'e'.repeat(32),uid:'mine',players:{mine:seat([])},me:seat([])}
      rooms.unshift(entry)
      return entry
    },
  })
  OnlineView.room = token => { window.openedRoom = token }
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
    page.wait_for_function("signals.some(([name])=>name==='rivalry_viewed')")
    tap(page, "socialResume")
    assert page.evaluate("openedRoom") == "c" * 32
    tap(page, "socialSend")
    page.locator("#social [role=alert]").filter(has_text="다시 시도").wait_for()
    assert not page.evaluate("signals.some(([name])=>name==='rematch_started')")
    tap(page, "socialSend")
    page.wait_for_function("signals.some(([name])=>name==='rematch_started')")
    assert page.evaluate("calls") == [["friend", "e" * 32]] * 2
    assert page.evaluate("signals.filter(([name])=>name==='rematch_started')") == [["rematch_started"]]
    assert not page.evaluate("signals.some(([name])=>name==='match_turn_rematch_sent')")
    for token, expected in (("e", "초대 보냄"), ("a", "참가 중")):
        page.evaluate("key=>SocialView.inviteToRoom(key)", token * 32)
        page.locator(".social-row").filter(has_text=expected).wait_for()
        tap(page, "socialPlayer")
        assert not page.locator("[data-do=socialSend]").count()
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
    page.wait_for_function("signals.some(([name])=>name==='rivalry_turn_viewed')")
    assert page.evaluate("calls.length") == 0
    tap(page, "socialSend")
    page.locator("#social [role=alert]").filter(has_text="다시 시도").wait_for()
    assert not page.evaluate("signals.some(([name])=>name==='match_turn_rematch_sent')")
    if next_day:
        page.evaluate("Date.now = () => Date.parse('2027-01-01T00:00:00+09:00')")
    tap(page, "socialSend")
    page.wait_for_function("signals.some(([name])=>name==='rematch_started')")
    events = page.evaluate("signals.filter(([name])=>name.includes('turn_'))")
    assert events == [["rivalry_turn_viewed"]] + ([] if next_day else [["match_turn_rematch_sent"]])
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
        browser.close()
    print("PASS rival recap, pending room, invitation retry, same-day rematch and duplicate suppression")
