"""Check guest access on Pages and member-to-member play in isolated Firebase emulators."""

from collections import Counter
from contextlib import contextmanager, suppress
import json
from os import getenv
import re
from secrets import token_hex
from shutil import which
from time import monotonic
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

from tools.guest_fixture import capture_events, event_counts, guest_page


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


def expect_events(page, **counts):
    seen = event_counts(page)
    assert all(seen[name] == n for name, n in counts.items()), (counts, dict(seen))


def wait_events(page, **counts):
    """Wait for asynchronous results to be reported, then check the exact counts."""
    with suppress(PlaywrightTimeoutError):
        page.wait_for_function("""counts => Object.entries(counts).every(([name, n]) =>
            signals.filter(([event]) => event === name).length >= n)""", arg=counts)
    expect_events(page, **counts)


def keep_events(page):
    # restore_finished is reported just before location.reload(), which
    # discards the captured list. Session storage survives the reload.
    page.evaluate("""() => {
        const record = usage.record
        usage.record = (...args) => {
            const kept = JSON.parse(sessionStorage.getItem('qa-events') || '[]')
            sessionStorage.setItem('qa-events', JSON.stringify([...kept, args[0]]))
            return record(...args)
        }
    }""")


def kept_events(page):
    return Counter(page.evaluate("JSON.parse(sessionStorage.getItem('qa-events') || '[]')"))


def firestore_commit(url):
    dest = urlsplit(url)
    return dest.netloc == "127.0.0.1:8080" and dest.path.endswith("/documents:commit")


@contextmanager
def rejected_commit(page, collection):
    """Reject the next emulator commit that writes to the collection, as security rules would.

    Firestore does not retry a permission error, so exactly one attempt fails.
    """
    pending = [True]

    def reject(route):
        writes = json.loads(route.request.post_data or "{}").get("writes", [])
        paths = [w.get("update", {}).get("name") or w.get("delete") or "" for w in writes]
        if not pending or not any(f"/{collection}/" in path for path in paths):
            return route.fallback()
        pending.clear()
        route.fulfill(status=403, json={"error": {
            "code": 403, "status": "PERMISSION_DENIED", "message": "Rejected by the smoke test"}})

    page.route(firestore_commit, reject)
    try:
        yield
    finally:
        page.unroute(firestore_commit, reject)
    assert not pending, ("No commit was rejected", collection)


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
    capture_events(page)
    before = create(page, "해오름")
    settings(page)
    tap(page, "memberLogin")
    expect_events(page, auth_screen_viewed=1, auth_started=1)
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
    status = page.locator("#sync-state")
    assert "저장하는 중" in status.inner_text()
    # The local save is not a finished account save.
    expect_events(page, member_card_viewed=1, cloud_save_started=1, cloud_save_finished=0)
    page.evaluate("failBackup()")
    status.filter(has_text="다시 시도").wait_for()
    expect_events(page, cloud_save_failed=1, cloud_save_finished=0)
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game") == before
    tap(page, "memberBackup")
    status.filter(has_text="계정에 저장됨").wait_for()
    # The retry is a new upload. Redrawing the open card is not another view.
    expect_events(page, member_card_viewed=1, cloud_save_started=2, cloud_save_failed=1, cloud_save_finished=1)
    assert not errors, errors
    page.close()
    print("PASS registration without waiting for hint, card after confirmation, backup failure and retry", flush=True)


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
    capture_events(page)
    golf = create(page, "아침산책")
    # A player who has already connected to an online room has a guest UID.
    guest_uid = page.evaluate("import('./assets/firebase-transport.js').then(async m => (await m.connect()).uid)")
    settings(page)
    begin_email_signup(page, email)
    tap(page, "emailVerify")
    page.locator("#auth-notice").filter(has_text="인증 링크").wait_for()
    assert not page.locator("#member-name").count()
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    expect_events(page, auth_screen_viewed=1, auth_started=1)
    page.reload()
    capture_events(page)
    settings(page)
    page.locator("#email-verification").wait_for()
    confirm_demo_mail(page, email)
    tap(page, "emailVerify")
    page.fill("#member-name", "아침" + suffix)
    tap(page, "memberRegister")
    page.locator("#sync-state").filter(has_text="계정에 저장됨").wait_for()
    # Confirming the mail continues the same sign-up attempt.
    expect_events(page, auth_started=0, member_card_viewed=1, cloud_save_started=1,
                  cloud_save_finished=1, cloud_save_failed=0)
    profile = page.evaluate("MemberView.profile()")
    assert profile["uid"] == guest_uid
    assert email not in page.evaluate("MemberView.api().readSave().then(save => save.data)")
    page.close()

    restore = phone(browser, errors, identity)
    capture_events(restore)
    restore.tap("#creator [data-do=member]")
    tap(restore, "memberEmail")
    tap(restore, "emailReset")
    restore.fill("#auth-email", email)
    tap(restore, "emailSubmit")
    restore.locator("#reset-sent").wait_for()
    # Requesting a reset mail is not a sign-in attempt.
    expect_events(restore, auth_screen_viewed=1, auth_started=0)
    password = "New!" + token_hex(8)
    confirm_demo_mail(restore, email, password)
    restore.reload()
    capture_events(restore)
    keep_events(restore)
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
    kept = kept_events(restore)
    assert (kept["auth_started"], kept["restore_finished"]) == (1, 1), kept
    restore.close()

    # Logging in replaces a guest who holds a seat. The guest decides first,
    # and the open room stays with the guest instead of joining the account.
    other = phone(browser, errors, "other" + suffix)
    capture_events(other)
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
    # The warning stops the first press before any sign-in attempt.
    expect_events(other, match_created=1, guest_match_warning_viewed=1, auth_started=0)
    tap(other, "emailSubmit")
    other.locator("dialog [data-do=memberRestore]").wait_for()
    assert other.evaluate("MemberView.profile()") == profile
    assert other.evaluate(GUEST_BOOK) == [seat]
    expect_events(other, guest_match_warning_viewed=1, auth_started=1)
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
    capture_events(page)
    create(page, "새벽연습")
    seat = guest_match(page)
    settings(page)
    tap(page, "memberLogin")
    warning = page.locator("#guest-seats")
    warning.filter(has_text="온라인 경기 1개").wait_for()
    warning.scroll_into_view_if_needed()
    wait_events(page, guest_match_warning_viewed=1, auth_started=1)
    tap(page, "memberKeepGuest")
    page.wait_for_function("!popup.open")
    assert page.evaluate("MemberView.api().guest()") == seat
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    assert page.evaluate("uid => OnlineSync.seats(uid)", seat) == 1
    settings(page)
    tap(page, "memberLogin")
    warning.wait_for()
    warning.scroll_into_view_if_needed()
    # Each login attempt shows its own warning.
    wait_events(page, guest_match_warning_viewed=2, auth_started=2)
    tap(page, "memberLeaveGuest")
    page.locator("dialog [data-do=memberRestore]").wait_for()
    assert page.evaluate("MemberView.profile().number") == number
    assert page.evaluate(GUEST_BOOK) == [seat]
    expect_events(page, match_created=1, guest_match_warning_viewed=2, auth_started=2)
    page.close()
    print("PASS Google login asks a guest with an open online match, keeps or leaves it", flush=True)


def check_members(browser):
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Member emulator tests must use a local checkout")
    errors = []
    suffix = token_hex(2)
    check_email_member(browser, suffix)
    host_id = "alice" + suffix
    name, friend = "마스터A" + suffix, "마스터B" + suffix
    host = phone(browser, errors, host_id)
    capture_events(host)
    golf = create(host, "해오름")
    shared_uid = companion_login(host)
    number = register(host, name, shared_uid=shared_uid)
    # Switching accounts shows the sign-in choices again. Each login is one attempt.
    expect_events(host, auth_screen_viewed=2, auth_started=2, member_card_viewed=1)
    check_guest_seats(browser, errors, host_id, number)
    guest = phone(browser, errors, "bob" + suffix, large=True)
    capture_events(guest)
    create(guest, "한강주말골퍼")
    assert register(guest, friend, duplicate=name, email="bob" + suffix + "@example.test") != number
    print("PASS Google and verified email registration, nickname conflict and distinct member numbers", flush=True)

    # A request is not a friendship. The recipient must see the notification and opt in.
    guest.tap(CLOSE)
    tap(host, "social")
    tap(host, "socialShare")
    expect_events(host, friend_link_prepared=1)
    tap(host, "socialBack")
    tap(host, "socialAdd")
    host.fill("#social-term", friend)
    tap(host, "socialFind")
    tap(host, "socialRequest")
    guest.locator(HOME + " i.bang").wait_for()
    guest.tap(HOME)
    guest.locator("dialog [data-do=social] i.bang").wait_for()
    tap(guest, "social")
    accept = guest.locator("dialog [data-do=socialAccept]")
    accept.locator("i.bang").wait_for()
    accept.scroll_into_view_if_needed()
    wait_events(guest, friend_request_seen=1)
    tap(guest, "socialAccept")
    for page, opponent in ((host, friend), (guest, name)):
        page.locator(".social-row[data-do=socialPlayer]").filter(has_text=opponent).wait_for()
    # Only the requester's screen turns a pending request into a new friendship.
    wait_events(host, friend_search_finished=1, friend_request_sent=1, friendship_confirmed=1)
    expect_events(guest, friend_request_seen=1, friendship_confirmed=0)
    print("PASS friend search, incoming red dots and mutual acceptance", flush=True)

    tap(host, "socialPlayer")
    with rejected_commit(host, "challenges"):
        tap(host, "socialSend")
        host.locator("#social [role=alert]").filter(has_text="초대를 보내지 못했어요").wait_for()
    expect_events(host, match_created=1, match_invitation_failed=1)
    # Sending again reuses the room made for the failed invitation.
    tap(host, "socialSend")
    host.locator("#online-room").wait_for()
    expect_events(host, match_created=1, match_invitation_failed=1)
    guest.locator("dialog [data-do=socialJoin] i.bang").wait_for()
    tap(guest, "socialJoin")
    guest.locator("dialog [data-do=onlineJoin]").wait_for()
    assert host.locator("#online-room .online-seat").count() == 1
    tap(guest, "onlineJoin")
    host.locator("#online-room .online-seat[data-id='2']").wait_for()
    wait_events(guest, match_joined=1, match_entry_failed=0)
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
    assert not errors, errors
    restore.close()
    print("PASS recovery of the same member and golfer in a fresh browser", flush=True)

    host.tap(CLOSE)
    host.tap(HOME)
    tap(host, "social")
    tap(host, "socialPlayer")
    host.tap("dialog #social summary")
    tap(host, "socialDelete")
    with rejected_commit(host, "relations"):
        tap(host, "socialConfirm")
        wait_events(host, friend_relation_failed=1, friend_relation_changed=0)
    tap(host, "socialConfirm")
    host.locator("#social .social-note").filter(has_text="친구 목록을 업데이트했어요").wait_for()
    expect_events(host, friend_relation_failed=1, friend_relation_changed=1, friend_request_sent=1,
                  friendship_confirmed=1)
    assert not errors, errors
    for page in (guest, host):
        page.close()
    print("PASS a failed friend removal, its retry and one report for each outcome", flush=True)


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
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + (trace[:640] + " " + trace[-480:]).replace("\n", " "))
            raise
        finally:
            browser.close()
