"""Check guest access on Pages and member-to-member play in isolated Firebase emulators."""

import json
from os import getenv
import re
from secrets import token_hex
from shutil import which
from time import monotonic
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from tools.guest_fixture import emulator_document, guest_page


SITE = getenv("GOLFER_URL", "http://127.0.0.1:8000/").rstrip("/") + "/"
EMULATOR = getenv("GOLFER_EMULATOR") == "1"
DEMO = """
export const firebaseConfig = { apiKey: 'demo-key', projectId: 'demo-golfer-maker', appId: '1:123:web:demo' }
export const emulator = true
"""
DISABLED = """
export const firebaseConfig = { apiKey: '', projectId: 'demo-golfer-maker' }
export const emulator = false
"""
# Only the browser UI is under test here. Keep the three network responses
# independent so a slow name hint or backup cannot hide a regression.
STAGED_MEMBER = """
export {validName, errorText} from './members-api.js?validators'
export const ready = async () => null, login = async () => 'demo', getProfile = async () => null
export const sameAccount = uid => uid === 'demo'
export const watchSocial = () => () => {}
export const nicknameAvailable = () => new Promise(() => {})
export async function register(nickname) {
    if (nickname === '중복이름') throw Error('taken')
    await new Promise(resolve => {window.confirmMember = resolve})
    return {created:true, profile:{uid:'demo', nickname, number:'12345678', changes:0, accepts:true}}
}
export async function writeSave(data, rev) {
    if (rev !== 0 || !JSON.parse(data).game) throw Error('invalid')
    if (!window.failBackup) await new Promise((_, reject) => {
        window.failBackup = () => reject({code:'unavailable'})
    })
    return 1
}
"""
HOME = "#schedule [data-do=friends]"
CLOSE = "dialog .dialog-head [data-do=close]"


def phone(browser, errors, identity=None, *, large=False, site_config=False, staged=False):
    width, height = (320, 620) if large else (390, 844)
    page = guest_page(
        browser,
        viewport={"width": width, "height": height}, has_touch=True, is_mobile=True,
        timezone_id="Asia/Seoul", reduced_motion="reduce", service_workers="block",
    )
    page.set_default_timeout(20000)

    def guard(route):
        # Never authenticate or submit game data to the site's configured project.
        dest = urlsplit(route.request.url)
        if dest[:2] == urlsplit(SITE)[:2]:
            if identity and route.request.resource_type == "document":
                return emulator_document(route, page)
            if not site_config and dest.path.endswith("/assets/firebase-config.js"):
                return route.fulfill(content_type="text/javascript", body=DEMO if identity or staged else DISABLED)
            if staged and dest.path.endswith("/assets/members-api.js") and not dest.query:
                return route.fulfill(content_type="text/javascript", body=STAGED_MEMBER)
            return route.continue_()
        if identity and dest.scheme == "http" and dest.netloc in ("127.0.0.1:8080", "127.0.0.1:9099"):
            return route.continue_()
        # On mobile, Firebase Auth may try to pre-load its Google popup
        # resolver. Block even this read, and fail for any backend calls.
        if site_config and dest.hostname == "apis.google.com" and dest.path == "/js/api.js":
            return route.abort()
        errors.append(("Unexpected external destination", dest.hostname))
        route.abort()

    page.context.route("**/*", guard)
    page.on("pageerror", lambda err: errors.append((width, type(err).__name__ if site_config else str(err))))
    page.on("response", lambda r: errors.append((width, r.status, urlsplit(r.url).path))
            if r.status >= 400 and r.url.startswith(SITE) else None)
    if large:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    if identity:
        page.add_init_script(f"localStorage.setItem('gm-demo-user', {json.dumps(identity)})")
    page.goto(SITE)
    page.evaluate("document.fonts.ready")
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    assert page.evaluate("document.documentElement.classList.contains('large')") == large
    return page


def tap(page, action):
    button = page.locator(f"dialog [data-do={action}]:visible")
    button.tap()
    assert page.evaluate("""() => {
        const d = document.querySelector('dialog[open]')
        return document.documentElement.scrollWidth <= innerWidth && (!d || d.scrollWidth <= d.clientWidth)
    }"""), ("horizontal overflow", action, page.viewport_size)


def create(page, name):
    page.fill("#golfer-name", name)
    page.tap("[data-do=begin]")
    page.locator(HOME).wait_for()
    game = page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert game["player"]["name"] == name
    return game


def settings(page):
    page.tap("[data-do=settings]")
    tap(page, "member")


def check_guest(browser):
    errors = []
    page = phone(browser, errors, large=True)
    page.goto(SITE + "#firebase")
    page.locator("#member-pending").wait_for()
    assert page.locator("#web-key, [data-do=onlineConfig], [data-do=memberLogin]").count() == 0
    page.tap(CLOSE)
    before = create(page, "주말라운드")
    settings(page)
    page.locator("#member-pending").wait_for()
    assert not page.locator("#web-key, [data-do=memberLogin]").count()
    page.tap(CLOSE)
    page.tap(HOME)
    tap(page, "friendStart")
    page.tap("[data-do=friendPlay][data-n='0']")
    page.locator("#friend-tee[data-hole='2']").wait_for()
    page.reload()
    page.locator(HOME + " i.bang").wait_for()
    page.tap(HOME)
    tap(page, "friendRoom")
    page.locator("#friend-tee[data-hole='2']").wait_for()
    assert page.evaluate("state") == before
    assert not errors, errors
    page.close()
    print("PASS no player key prompt, guest season and local friend match resume", flush=True)


def check_site_login(browser):
    # A fresh context loads the actual published configuration. Never copy
    # the browser key into the test process, URLs, assertions or reports.
    errors = []
    page = phone(browser, errors, site_config=True)
    configured = page.evaluate("""async () => {
        const { firebaseConfig, emulator } = await import('./assets/firebase-config.js')
        if (emulator) throw Error('Unexpected emulator configuration')
        if (!firebaseConfig.apiKey) return false
        if (!firebaseConfig.authDomain || !firebaseConfig.projectId || !firebaseConfig.appId)
            throw Error('Incomplete common Firebase web app configuration')
        return true
    }""")
    assert page.evaluate("OnlineSync.setup.then(() => OnlineSync.configured())") == configured
    if not configured:
        assert not errors, errors
        page.close()
        print("SKIP Google login screen while shared app configuration is disabled", flush=True)
        return
    page.tap("#creator [data-do=member]")
    login = page.locator("dialog [data-do=memberLogin]").filter(has_text="Google")
    login.wait_for()
    assert login.is_enabled()
    assert page.locator(".member-methods button").count() == 2
    tap(page, "memberEmail")
    page.fill("#auth-email", "nobody@example.test")
    tap(page, "emailJoin")
    assert page.input_value("#auth-email") == "nobody@example.test"
    assert page.locator("#auth-password").get_attribute("autocomplete") == "new-password"
    assert page.locator("#auth-password").get_attribute("minlength") == "8"
    page.tap("#auth-reveal")
    assert page.locator("#auth-password").get_attribute("type") == "text"
    tap(page, "memberEmail")
    tap(page, "emailReset")
    assert not page.locator("#auth-password").count()
    tap(page, "memberEmail")
    tap(page, "member")
    login.wait_for()
    assert not page.locator("#web-key, [data-do=onlineConfig], #member-pending").count()
    page.get_by_role("button", name="가입 없이 계속하기").tap()
    before = create(page, "주말라운드")
    page.reload()
    page.locator(HOME).wait_for()
    settings(page)
    login.wait_for()
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    assert page.evaluate("state") == before
    page.tap(CLOSE)
    page.tap(HOME)
    page.locator("dialog [data-do=online]").wait_for()
    page.locator("dialog [data-do=friendStart]").wait_for()
    assert not errors, errors
    page.close()
    print("PASS Google and email choices, join/reset forms and unchanged guest save (no sign-in)", flush=True)


def check_registration_steps(browser):
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    assert "가입 없이" in page.locator("#member-intro").inner_text()
    before = create(page, "해오름")
    settings(page)
    page.locator(".member-cover").filter(has_text="배지").wait_for()
    tap(page, "memberLogin")
    field = page.locator("#member-name")
    submit = page.locator("[data-do=memberRegister]")
    field.fill("관리자")
    assert submit.is_disabled()
    field.fill("중복이름")
    assert submit.is_enabled()
    tap(page, "memberRegister")
    page.locator("#member-suggestions button").first.wait_for()
    assert submit.is_disabled()
    field.fill("바다골퍼")
    field.press("Enter")
    assert submit.is_disabled() and submit.get_attribute("aria-busy") == "true"
    assert not page.locator("#member-card").count()
    page.evaluate("confirmMember()")
    page.locator("#member-card").filter(has_text="바다골퍼").wait_for()
    assert "가입 완료" in page.locator(".member-welcome").inner_text()
    assert "첫 티오프" in page.locator("#member-card .member-honor").inner_text()
    status = page.locator("#sync-state")
    assert "저장하는 중" in status.inner_text()
    page.evaluate("failBackup()")
    status.filter(has_text="다시 시도").wait_for()
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game") == before
    tap(page, "memberBackup")
    status.filter(has_text="계정에 저장됨").wait_for()
    assert not page.locator(".member-welcome").count()
    # Honor tiers derive from this account's retained complete groups only.
    # No guest record, new save or change to actual gameplay is involved.
    badges = page.evaluate("""() => {
      const rooms = OnlineSync.rooms
      const round = {uid:'demo', updated:Date.now(), me:{scores:[0,0,0]}, players:{
        demo:{id:1, scores:[0,0,0]}, friend:{id:2, scores:[0,0,0]},
      }}
      const prior = {...round, updated:Date.now() - 35 * 86400000}
      const results = []
      try {
        for (const group of [
          [{...prior, uid:'friend'}],
          [{...round, players:{...round.players,friend:{id:2, scores:[0]}}}],
          [round], [round,round,round], [prior],
        ]) {
          OnlineSync.rooms = () => group
          MemberView.open()
          results.push(document.querySelector('.member-honor').dataset.tier)
        }
        if (MemberView.honor('friend')) throw Error('wrong owner')
      } finally { OnlineSync.rooms = rooms }
      return results
    }""")
    assert badges == ["flag", "flag", "pair", "medal", "trophy"]
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game") == before
    assert not errors, errors
    page.close()
    print("PASS registration without waiting for hint, card after confirmation, backup failure and retry", flush=True)


def check_shared_device(browser):
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    page.route("**/assets/members-api.js", lambda route: route.fulfill(content_type="text/javascript", body="""
        export const ready = async () => sessionStorage.identity
        export const localAccount = async () => {
            if (sessionStorage.hold) await new Promise(done => { window.resumeAuth = done })
            return ready()
        }
        export const sameAccount = uid => uid === sessionStorage.identity
        export const verifiedMember = () => false
        export const login = async () => sessionStorage.identity = sessionStorage.next
        export const logout = async () => {
            if (sessionStorage.failLogout) throw Error('unavailable')
            delete sessionStorage.identity
        }
        export const getProfile = async uid => ({
            uid, nickname:uid, number:'12345678', changes:0, accepts:true
        })
        export const readSave = async () => JSON.parse(sessionStorage.remote || 'null')
        export const writeSave = async () => { throw Error('unavailable') }
        export const errorText = () => '연결 안 됨'
        export const watchSocial = () => () => {}
    """))

    def logout():
        tap(page, "memberLogout")
        page.tap("dialog [data-do=confirmLogout]")

    def login(target):
        page.evaluate("uid => { sessionStorage.next = uid }", target)
        page.tap("#creator [data-do=member]")
        page.tap("dialog [data-do=memberLogin]")

    # Upgrade a v47 member with an unfinished link match and divergent remote save.
    original = create(page, "안개골퍼")
    page.tap(HOME)
    tap(page, "friendStart")
    page.locator("#friend-tee").wait_for()
    page.evaluate("""() => {
        const local = localStorage.getItem(saveKey)
        sessionStorage.identity = 'one'
        sessionStorage.hold = 'yes'
        const remote = JSON.parse(CloudSeason.pack(local, [], 'one'))
        remote.game.week++
        sessionStorage.remote = JSON.stringify({rev:2, data:JSON.stringify(remote)})
        localStorage.setItem('gm-session', 'one')
        localStorage.setItem('gm-season-sync', JSON.stringify({uid:'one', rev:1}))
    }""")
    page.reload()
    page.wait_for_function("() => !!window.resumeAuth")
    assert not page.locator("#career").is_visible()
    assert not page.evaluate("document.body.textContent.includes('안개골퍼')")
    page.evaluate("delete sessionStorage.hold; resumeAuth()")
    page.locator(HOME).wait_for()
    page.wait_for_function("() => !!MemberView.profile() && !document.querySelector('#membership')")
    assert page.evaluate("localStorage.getItem('golfer-maker-friends-1')") is None
    assert page.evaluate("state") == original
    settings(page)
    page.locator("dialog [data-do=memberRestore]").wait_for()
    page.evaluate("sessionStorage.failLogout = 'yes'")
    logout()
    page.locator("dialog [data-do=memberRetry]").wait_for()
    assert not page.locator("#career").is_visible()
    assert page.evaluate("localStorage.getItem('gm-session')") == "!one"
    page.evaluate("delete sessionStorage.failLogout; delete sessionStorage.remote")
    page.tap("dialog [data-do=memberRetry]")
    page.locator("#golfer-name").wait_for()
    assert page.evaluate("localStorage.getItem('gm-session') || sessionStorage.identity || null") is None
    assert page.evaluate("localStorage.getItem(saveKey)") is None
    assert not page.evaluate("FriendlyView.pending() && FriendlyView.teaser().includes('이어하기')")
    # A second member can leave despite a failed upload, then recover only their own local save.
    other = create(page, "햇살골퍼")
    settings(page)
    page.evaluate("sessionStorage.next = 'two'")
    tap(page, "memberLogin")
    page.locator("#sync-state").filter(has_text="연결 안 됨").wait_for()
    page.tap(CLOSE)
    page.tap(HOME)
    page.locator("dialog [data-do=friendStart]").wait_for()
    assert not page.locator(".friend-room").count()
    page.tap(CLOSE)
    settings(page)
    logout()
    page.locator("#golfer-name").wait_for()
    login("one")
    page.locator(HOME).wait_for()
    assert page.evaluate("state") == original
    page.tap(HOME)
    page.locator(".friend-room").filter(has_text="안개골퍼").wait_for()
    # Firebase no longer identifies the owner at startup. Never show the old season.
    page.evaluate("delete sessionStorage.identity")
    page.reload()
    page.locator("#golfer-name").wait_for()
    login("two")
    page.locator(HOME).wait_for()
    assert page.evaluate("state") == other
    assert not errors, errors
    page.close()
    print("PASS separate seasons and link matches, locked logout during conflict or sync failure", flush=True)


def check_member_activation(browser):
    # Real consent controls with an in-memory receipt and sender. Keep these
    # synthetic opt-ins entirely local, including on the public QA route.
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    for leave in (False, True):
        errors = []
        page = phone(browser, errors, large=True, staged=True)
        create(page, "한마루")
        settings(page)
        tap(page, "memberLogin")
        page.fill("#member-name", "친구골퍼")
        tap(page, "memberRegister")
        page.wait_for_function("() => !!window.confirmMember")
        page.evaluate("""() => {
          let granted = false
          window.signals = []
          Object.assign(usage, {
            consent:()=>granted, available:()=>true, isGuest:()=>false,
            choice:()=>({here:'golf', golf:granted ? 15 : 0, baro:0, guest:false,
              pending:!granted, save:(selection, explicit)=>{
                granted = explicit && selection.golf === 15
                return true
              }}),
            record:(...args)=>signals.push(args),
          })
          confirmMember()
        }""")
        page.locator("#consent-center[open]").wait_for()
        assert not page.evaluate("signals.some(([n])=>n.startsWith('member'))")
        if leave:
            page.evaluate("popup.close()")
        for selector in ("data-choice=all", "data-consent=age", "data-consent=overseas", "data-consent=accept"):
            page.tap("#consent-center [" + selector + "]")
        page.locator("#consent-center").wait_for(state="detached")
        if not leave:
            page.wait_for_function("() => signals.some(([n])=>n==='membership_activated')")
            page.locator("#member-card").wait_for()
            page.tap(CLOSE)
        page.evaluate("MemberView.open()")
        page.locator("#member-card").wait_for()
        page.wait_for_function("() => signals.filter(([n])=>n==='member_card_viewed').length===" + str(1 if leave else 2))
        assert page.evaluate("signals.filter(([n])=>n.startsWith('membership_'))") == (
            [] if leave else [["membership_activated"]])
        assert not errors, errors
        page.close()
    print("PASS initial member activation only on the same visible, permitted card", flush=True)


def companion_login(page):
    # Simulate another web app with its own session in the same Auth project.
    # This second app exists only inside an isolated emulator browser.
    return page.evaluate("""async () => {
        const { firebaseConfig, emulator } = await import('./assets/firebase-config.js')
        if (!emulator || firebaseConfig.projectId !== 'demo-golfer-maker' ||
            !['127.0.0.1', 'localhost'].includes(location.hostname)) throw Error('Local tests only')
        const sdk = await import('./assets/firebase-sdk.js')
        const app = sdk.initializeApp({...firebaseConfig, appId: '1:123:web:second'}, 'companion-demo')
        const auth = sdk.initializeAuth(app, { persistence: sdk.indexedDBLocalPersistence })
        sdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
        const sub = localStorage.getItem('gm-demo-user')
        const token = JSON.stringify({sub, email: sub + '@example.test', email_verified: true})
        const credential = sdk.GoogleAuthProvider.credential(token)
        const result = await sdk.signInWithCredential(auth, credential)
        window.signOutCompanion = () => sdk.signOut(auth)
        return result.user.uid
    }""")


def register(page, nickname, duplicate=None, shared_uid=None, email=None):
    settings(page)
    if email:
        begin_email_signup(page, email)
        confirm_demo_mail(page, email)
        tap(page, "emailVerify")
    else:
        tap(page, "memberLogin")
    field = page.locator("#member-name")
    field.wait_for()
    if shared_uid:
        assert page.evaluate("MemberView.api().ready()") == shared_uid
        assert page.evaluate("MemberView.profile()") is None
        assert page.evaluate("localStorage.getItem('gm-session')") is None
        before = page.evaluate("localStorage.getItem(saveKey)")
        page.get_by_role("button", name="나중에 가입하기").tap()
        assert page.evaluate("uid => MemberView.api().getProfile(uid)", shared_uid) is None
        assert page.evaluate("localStorage.getItem(saveKey)") == before
        settings(page)
        field.wait_for()
        tap(page, "memberSwitch")
        page.locator("dialog [data-do=memberLogin]").wait_for()
        assert page.evaluate("MemberView.api().ready()") is None
        assert page.evaluate("localStorage.getItem(saveKey)") == before
        tap(page, "memberLogin")
        field.wait_for()
        print("PASS same project UID, account switch, separate opt-in and unchanged local golfer", flush=True)
    submit = page.locator("[data-do=memberRegister]")
    if duplicate:
        field.fill(duplicate.swapcase())
        page.locator("#member-error").wait_for()
        page.locator("#member-suggestions button").first.wait_for()
        assert "이미 사용 중" in page.locator("#member-error").inner_text()
        assert submit.is_disabled(), "A taken nickname must be rejected even when its case differs"
    field.fill(nickname)
    tap(page, "memberRegister")
    page.locator("#member-card").filter(has_text=nickname).wait_for()
    profile = page.evaluate("MemberView.profile()")
    assert re.fullmatch("[0-9]{8}", profile["number"])
    assert profile["nickname"] == nickname
    assert not page.locator("dialog [data-do=usageInfo]").count()
    assert not page.evaluate("usage.available()")
    if shared_uid:
        assert profile["uid"] == shared_uid
        page.evaluate("signOutCompanion()")
        assert page.evaluate("MemberView.api().ready()") == shared_uid
    return profile["number"]


def shot(page, hole, pick):
    page.tap(f"#online-room[data-hole='{hole}'] [data-do=onlinePlay][data-n='{pick}']")
    page.locator(f"#online-room[data-hole='{hole + 1}']").wait_for()


GUEST_BOOK = """(() => {
    const data = JSON.parse(localStorage.getItem('golfer-maker-online-1'))
    return (Array.isArray(data) ? data : data.rooms).map(e => e.uid)
})()"""


def guest_match(page):
    # Opening an online room gives the guest's anonymous user a seat in it.
    page.tap(HOME)
    tap(page, "online")
    tap(page, "onlineCreate")
    page.locator("#online-room .online-seat[data-id='1'][data-holes='0']").wait_for()
    uid = page.evaluate("import('./assets/firebase-transport.js').then(async m => (await m.connect()).uid)")
    assert page.evaluate("uid => OnlineSync.seats(uid)", uid) == 1
    page.tap(CLOSE)
    return uid


def confirm_demo_mail(page, email, new_password=None):
    # Redeem the one-time code directly on loopback. Do not follow a link from
    # the message or send a test credential to any configured external domain.
    auth = "http://127.0.0.1:9099"
    inbox = page.request.get(auth + "/emulator/v1/projects/demo-golfer-maker/oobCodes", max_redirects=0)
    kind = "PASSWORD_RESET" if new_password else "VERIFY_EMAIL"
    code = next(item["oobCode"] for item in inbox.json()["oobCodes"]
                if item["email"] == email and item["requestType"] == kind)
    method = "resetPassword" if new_password else "update"
    data = {"oobCode": code}
    if new_password:
        data["newPassword"] = new_password
    reply = page.request.post(auth + "/identitytoolkit.googleapis.com/v1/accounts:" + method + "?key=demo-key",
                              data=data, max_redirects=0)
    assert reply.ok and reply.json()["email"] == email


def begin_email_signup(page, email):
    tap(page, "memberEmail")
    tap(page, "emailJoin")
    page.fill("#auth-email", email)
    page.fill("#auth-password", "Demo!" + token_hex(8))
    tap(page, "emailSubmit")
    page.locator("#email-verification").wait_for()


def check_email_member(browser, suffix):
    errors = []
    identity = "email" + suffix
    email = identity + "@example.test"
    page = phone(browser, errors, identity, large=True)
    golf = create(page, "아침산책")
    # A player who has already connected to an online room has a guest UID.
    guest_uid = page.evaluate("import('./assets/firebase-transport.js').then(async m => (await m.connect()).uid)")
    settings(page)
    begin_email_signup(page, email)
    tap(page, "emailVerify")
    page.locator("#auth-notice").filter(has_text="인증 링크").wait_for()
    assert not page.locator("#member-name").count()
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    page.reload()
    settings(page)
    page.locator("#email-verification").wait_for()
    confirm_demo_mail(page, email)
    tap(page, "emailVerify")
    page.fill("#member-name", "아침" + suffix)
    tap(page, "memberRegister")
    page.locator("#sync-state").filter(has_text="계정에 저장됨").wait_for()
    profile = page.evaluate("MemberView.profile()")
    assert profile["uid"] == guest_uid
    assert email not in page.evaluate("MemberView.api().readSave().then(save => save.data)")
    page.close()

    restore = phone(browser, errors, identity)
    restore.tap("#creator [data-do=member]")
    tap(restore, "memberEmail")
    tap(restore, "emailReset")
    restore.fill("#auth-email", email)
    tap(restore, "emailSubmit")
    restore.locator("#reset-sent").wait_for()
    password = "New!" + token_hex(8)
    confirm_demo_mail(restore, email, password)
    restore.reload()
    restore.tap("#creator [data-do=member]")
    tap(restore, "memberEmail")
    restore.fill("#auth-email", email)
    restore.fill("#auth-password", password)
    # Restoring the remote season triggers navigation immediately.
    restore.tap("dialog [data-do=emailSubmit]")
    restore.locator(HOME).wait_for()
    restore.wait_for_function("uid => MemberView.profile()?.uid === uid", arg=guest_uid)
    assert restore.evaluate("MemberView.profile()") == profile
    assert restore.evaluate("state.player") == golf["player"]
    restore.close()

    # Logging in replaces a guest who holds a seat. The guest decides first,
    # and the open room stays with the guest instead of joining the account.
    other = phone(browser, errors, "other" + suffix)
    create(other, "저녁산책")
    seat = guest_match(other)
    settings(other)
    tap(other, "memberEmail")
    other.fill("#auth-email", email)
    other.fill("#auth-password", password)
    tap(other, "emailSubmit")
    other.locator("#auth-notice").filter(has_text="온라인 경기 1개").wait_for()
    other.locator("dialog [data-do=memberKeepGuest]").wait_for()
    assert other.evaluate("MemberView.api().guest()") == seat
    assert other.evaluate("localStorage.getItem('gm-session')") is None
    tap(other, "emailSubmit")
    other.locator("dialog [data-do=memberRestore]").wait_for()
    assert other.evaluate("MemberView.profile()") == profile
    assert other.evaluate(GUEST_BOOK) == [seat]
    other.close()

    # If the game was closed while reading the mail, Auth can load the
    # verified profile with an old token. The first Firestore read must work.
    fresh = phone(browser, errors, "fresh" + suffix)
    fresh.tap("#creator [data-do=member]")
    begin_email_signup(fresh, "fresh" + email)
    confirm_demo_mail(fresh, "fresh" + email)
    fresh.reload()
    fresh.tap("#creator [data-do=member]")
    fresh.locator("#member-name").wait_for()
    assert fresh.evaluate("MemberView.profile()") is None
    assert not errors, errors
    fresh.close()
    print("PASS guest UID, verified email signup, password reset and fresh device restore", flush=True)
    print("PASS email login warns a guest with an open online match before replacing it", flush=True)


def check_guest_seats(browser, errors, identity, number):
    # The same Google account was registered in another browser.
    page = phone(browser, errors, identity, large=True)
    create(page, "새벽연습")
    seat = guest_match(page)
    settings(page)
    tap(page, "memberLogin")
    page.locator("#guest-seats").filter(has_text="온라인 경기 1개").wait_for()
    tap(page, "memberKeepGuest")
    page.wait_for_function("() => !popup.open")
    assert page.evaluate("MemberView.api().guest()") == seat
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    assert page.evaluate("uid => OnlineSync.seats(uid)", seat) == 1
    settings(page)
    tap(page, "memberLogin")
    page.locator("#guest-seats").wait_for()
    tap(page, "memberLeaveGuest")
    page.locator("dialog [data-do=memberRestore]").wait_for()
    assert page.evaluate("MemberView.profile().number") == number
    assert page.evaluate(GUEST_BOOK) == [seat]
    page.close()
    print("PASS Google login asks a guest with an open online match, keeps or leaves it", flush=True)


def check_arena(host, guest):
    """Run the real SDK against the demo project in two isolated browsers."""
    invitation = token_hex(16)
    listing = token_hex(16)
    for page in (host, guest):
        page.evaluate("""async () => {
            const api = await import('./assets/arena-api.js')
            const uid = MemberView.profile().uid
            const week = ArenaBook.monday(Date.now())
            const list = () => api.list(uid, week)
            const find = async id => (await list()).mine.find(r => r.id === id)
            async function finish(id) {
                const fixture = await find(id)
                const { seed, day } = ArenaBook.course(fixture)
                let r = TourMatch.create(state, seed, day, false, 1)
                for (let i = 0; i < 18; i++) {
                    const club = TourMatch.bag(r, i, 0)[1]
                    r = TourMatch.putt(TourMatch.hit(r, { club, route: 0, shape: 1, aim: 0 }), null)
                }
                const card = TourBook.encode(TourMatch.card(r))
                await api.submit(uid, id, card)
                await api.submit(uid, id, card)  // response lost after commit
            }
            window.fixture18 = { api, uid, week, list, find, finish }
        }""")
    a = host.evaluate("fixture18.uid")
    b = guest.evaluate("fixture18.uid")
    host.evaluate("""async ([id, other]) => {
        const { api, uid } = fixture18
        await api.shareStats(uid, ArenaBook.stats(state.stats, []))
        await api.create(uid, id, other)
    }""", [invitation, b])
    assert guest.evaluate("async id => (await fixture18.find(id)).status", invitation) == "invited"
    assert guest.evaluate("async id => (await fixture18.api.stats(fixture18.uid, id)).rounds", a) == 0
    guest.evaluate("id => fixture18.api.join(fixture18.uid, id)", invitation)
    host.evaluate("id => fixture18.finish(id)", invitation)
    assert guest.evaluate("async id => Object.keys((await fixture18.find(id)).cards).length", invitation) == 0
    guest.evaluate("id => fixture18.finish(id)", invitation)
    for page in (host, guest):
        assert page.evaluate("""async id => {
            const r = await fixture18.find(id)
            return r.done.length === 2 && r.players.every(p => !!ArenaBook.card(r, p))
        }""", invitation)
    host.evaluate("() => fixture18.api.shareStats(fixture18.uid, null)")
    assert guest.evaluate("id => fixture18.api.stats(fixture18.uid, id)", a) is None
    host.evaluate("id => fixture18.api.create(fixture18.uid, id)", listing)
    assert guest.evaluate("async id => (await fixture18.list()).open.some(r => r.id === id)", listing)
    host.evaluate("id => fixture18.api.cancel(fixture18.uid, id)", listing)
    assert not guest.evaluate("async id => (await fixture18.list()).open.some(r => r.id === id)", listing)
    assert host.evaluate("""async () => {
        const { api, uid, week, list } = fixture18
        await api.enterWeek(uid, week)
        await api.enterWeek(uid, week)
        return (await list()).weekly.players.filter(p => p === uid).length
    }""") == 1
    print("PASS 18-hole invitation, delayed reveal, public listing, weekly retry and friend stats", flush=True)


def check_members(browser):
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Member emulator tests must use a local checkout")
    errors = []
    suffix = token_hex(2)
    check_email_member(browser, suffix)
    host_id = "alice" + suffix
    name, friend = "마스터A" + suffix, "마스터B" + suffix
    host = phone(browser, errors, host_id)
    golf = create(host, "해오름")
    shared_uid = companion_login(host)
    number = register(host, name, shared_uid=shared_uid)
    check_guest_seats(browser, errors, host_id, number)
    guest = phone(browser, errors, "bob" + suffix, large=True)
    create(guest, "한강주말골퍼")
    assert register(guest, friend, duplicate=name, email="bob" + suffix + "@example.test") != number
    print("PASS Google and verified email registration, nickname conflict and distinct member numbers", flush=True)

    # A request is not a friendship. The recipient must see the notification and opt in.
    guest.tap(CLOSE)
    tap(host, "social")
    tap(host, "socialAdd")
    host.fill("#social-term", friend)
    tap(host, "socialFind")
    tap(host, "socialRequest")
    guest.locator(HOME + " i.bang").wait_for()
    guest.tap(HOME)
    guest.locator("dialog [data-do=social] i.bang").wait_for()
    tap(guest, "social")
    guest.locator("dialog [data-do=socialAccept] i.bang").wait_for()
    tap(guest, "socialAccept")
    for page, opponent in ((host, friend), (guest, name)):
        page.locator(".social-row[data-do=socialPlayer]").filter(has_text=opponent).wait_for()
    print("PASS friend search, incoming red dots and mutual acceptance", flush=True)

    tap(host, "socialPlayer")
    tap(host, "socialSend")
    waiting = host.locator(".online-summary[data-status=waiting]").filter(has_text="수락 대기")
    waiting.wait_for()
    guest.locator("dialog [data-do=socialJoin] i.bang").wait_for()
    # Viewing and closing an invitation must not send a decline.
    tap(guest, "socialJoin")
    guest.locator("dialog [data-do=onlineJoin]").wait_for()
    tap(guest, "onlineReject")
    guest.locator("#online-list").wait_for()
    tap(guest, "friends")
    tap(guest, "social")
    guest.locator("dialog [data-do=socialJoin] i.bang").wait_for()
    waiting.wait_for()
    tap(guest, "socialJoin")
    guest.locator("dialog [data-do=onlineJoin]").wait_for()
    assert host.locator("#online-room .online-seat").count() == 1
    tap(guest, "onlineJoin")
    host.locator("#online-room .online-seat[data-id='2']").wait_for()
    host.locator(".online-summary[data-status=playing]").wait_for()
    for i in range(1, 4):
        shot(host, i, i % 2)
        guest.locator(f"#online-room .online-seat[data-id='1'][data-holes='{i}']").wait_for()
        shot(guest, i, 1 - i % 2)
        if i < 3:
            host.locator(f"#online-room .online-seat[data-id='2'][data-holes='{i}']").wait_for()
    scores = []
    for page in (host, guest):
        board = page.locator("#online-room .friend-standing")
        board.nth(1).wait_for()
        page.locator(".online-summary[data-status=finished]").wait_for()
        scores.append(board.evaluate_all("rows => rows.map(r => [r.dataset.id, r.dataset.total])"))
    assert len(scores[0]) == 2 and scores[0] == scores[1]
    print("PASS private invitation and live three-hole standings on two phones", flush=True)

    # No season, anonymous account or local state is shared with this third browser.
    # Evaluate each async read to completion. A polling predicate returning
    # a Promise can be truthy even before the server has committed the shots.
    deadline = monotonic() + 20
    while not host.evaluate("""async () => {
        const save = await MemberView.api().readSave()
        if (!save) return false
        const { rooms } = JSON.parse(save.data)
        return rooms?.length === 1 && Object.values(rooms[0].players)
            .filter(p => p.scores.length === 3).length === 2
    }"""):
        if monotonic() > deadline:
            raise AssertionError("Completed round was not backed up")
        host.wait_for_timeout(300)
    restore = phone(browser, errors, host_id)
    restore.tap("#creator [data-do=member]")
    restore.tap("dialog [data-do=memberLogin]")
    restore.locator(HOME).wait_for()
    restored = restore.evaluate("JSON.parse(localStorage.getItem(saveKey)).game")
    assert restored["player"] == golf["player"] and restored["stats"] == golf["stats"]
    restore.wait_for_function("number => MemberView.profile()?.number === number", arg=number)
    assert restore.evaluate("OnlineSync.rooms().length === 1")
    settings(restore)
    tap(restore, "memberLogout")
    restore.tap("dialog [data-do=confirmLogout]")
    restore.locator("#golfer-name").wait_for()
    assert restore.evaluate("localStorage.getItem('gm-session')") is None
    assert restore.evaluate("import('./assets/members-api.js').then(api => api.ready())") is None
    assert restore.evaluate("OnlineSync.rooms().length === 0")
    check_arena(host, guest)
    assert not errors, errors
    for page in (restore, guest, host):
        page.close()
    print("PASS recovery of the same member and golfer in a fresh browser", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = (pw.webkit.launch() if getenv("GOLFER_BROWSER") == "webkit"
                   else pw.chromium.launch(executable_path=which("chromium")))
        try:
            if EMULATOR:
                check_members(browser)
            else:
                check_guest(browser)
                check_site_login(browser)
                check_registration_steps(browser)
                check_member_activation(browser)
            check_shared_device(browser)
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + (trace[:640] + " " + trace[-480:]).replace("\n", " "))
            raise
        finally:
            browser.close()
