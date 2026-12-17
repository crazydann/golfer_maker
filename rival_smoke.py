"""Friend pins, private stat comparison and 18-hole navigation on synthetic accounts."""

from os import getenv
from shutil import which

from playwright.sync_api import sync_playwright

from member_smoke import create, phone, tap


STAGE = """
() => {
  let member = {uid:'qa',nickname:'한강',number:'12345678'}
  const profiles = {
    current: {nickname:'주말골퍼',number:'22221111'},
    pinned: {nickname:'일요일오전티오프',number:'33331111'},
    request: {nickname:'가을',number:'44441111'},
  }
  window.lookups = []
  const api = {
    watchSocial(show) {
      window.roster = (accepted=true) => show({relations:Object.keys(profiles)
        .filter(key=>accepted || key!=='pinned')
        .map(uid=>({from:uid,pair:[uid,member.uid],status:uid==='request' ? 'pending':'accepted'}))
        .concat({from:'hidden',pair:['hidden',member.uid],status:'blocked'}),challenges:[]})
      roster()
      return () => {}
    },
    getProfile:async uid => {
      lookups.push(uid)
      return {uid, accepts:true, ...(profiles[uid] || {nickname:'새닉네임',number:'56667777'})}
    },
  }
  window.logs = []
  Object.assign(usage, {consent:()=>true,record:(name,...args)=>logs.push([name,...args])})
  Object.assign(MemberView, {profile:()=>member,api:()=>api})
  window.switchAccount = uid => {
    SocialView.stop()
    member = {...member,uid}
    SocialView.open()
  }
  window.share = true
  const mine = {power:69,accuracy:58,putting:70,stamina:100,rounds:7,average:82,gir:67,putts:1.87}
  const other = {power:63,accuracy:77,putting:72,stamina:98,rounds:10,average:78,gir:72,putts:1.96}
  window.defer = false
  Object.assign(Arena, {
    refresh:async uid=>uid && defer ? new Promise(done=>{window.finishRead=done}) : true,
    pending:()=>true, sharing:()=>share,
    recent:()=>['current','request','hidden','recent'].map(uid=>({uid,name:'어제골퍼'})),
    rival:uid=>uid==='current'
      ? {wins:0,ties:0,losses:0,mine,other:null,pending:'waiting'}
      : {wins:2,ties:1,losses:2,mine,other:share ? other : null,rounds:5},
  })
  actions.arenaFriend = (_,__,uid)=>window.opened=uid
  SocialView.open()
}
"""


def verify(browser, large):
    errors = []
    page = phone(browser, errors, large=large)
    create(page, '주말골퍼')
    page.evaluate(STAGE)
    rows = page.locator('.social-row[data-do=socialPlayer]')
    pinned = page.locator('button[data-field=pinned]')
    assert '수락 대기' in rows.first.inner_text()
    assert '2승 1무 2패' in pinned.inner_text()
    assert '공유 중지' in page.locator('[data-do=arenaShareStats]').inner_text()
    page.locator('.social-recent summary').tap()
    assert page.locator('.social-recent button').count() == 1
    assert not page.evaluate("lookups.includes('recent') || lookups.includes('hidden')")
    page.locator('.social-recent button').tap()
    assert '새닉네임' in page.locator('.social-cover').inner_text()
    assert page.locator('[data-do=socialRequest]').is_visible()
    assert not page.locator('[data-do=arenaFriend]').count()
    tap(page, 'socialBack')
    pinned.tap()
    assert '40%' in page.locator('.rival-record[data-private]').inner_text()
    stats = page.locator('.rival-compare table[data-private]')
    stats.scroll_into_view_if_needed()
    assert stats.locator('tbody').last.locator('td').all_text_contents() == [
        '82', '78', '67%', '72%', '1.87', '1.96',
    ]
    assert '정확도' in page.locator('.rival-tip[data-private]').inner_text()
    page.wait_for_function("() => logs.some(([name]) => name === 'friend_comparison_viewed')")
    tap(page, 'socialPin')
    assert page.locator('[data-do=socialPin]').get_attribute('aria-pressed') == 'true'
    tap(page, 'arenaFriend')
    assert page.evaluate('opened') == 'pinned'
    tap(page, 'socialBack')
    assert rows.first.get_attribute('data-field') == 'pinned'
    tap(page, 'socialFilter')
    assert rows.count() == 1
    assert page.locator('[data-do=socialAccept]').is_visible(), 'filter hid incoming friend request'
    page.evaluate("switchAccount('other')")
    assert rows.first.get_attribute('data-field') == 'current'
    page.evaluate("switchAccount('qa')")
    assert rows.first.get_attribute('data-field') == 'pinned'
    page.evaluate('share=false')
    pinned.tap()
    page.locator('.rival-compare').filter(has_text='친구가 기록을 공유').wait_for()
    assert not stats.count(), 'stale private card'
    tap(page, 'socialBack')
    page.evaluate('share=true; defer=true')
    pinned.tap()
    tap(page, 'socialBack')
    page.evaluate('finishRead(true); roster(false); roster(true)')
    assert rows.first.get_attribute('data-field') == 'current'
    assert not stats.count(), 'late response replaced roster'
    assert page.evaluate("logs.filter(([name])=>name.startsWith('friend_') && name !== 'friend_request_seen')") == [
        ['friend_comparison_viewed'], ['friend_pin_changed'], ['friend_filter_selected'],
    ]
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        for large in (False, True):
            verify(browser, large)
        browser.close()
    print('PASS account-scoped friend pins, private comparison, late responses and 18-hole entry')
