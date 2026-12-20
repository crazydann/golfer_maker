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

from tools.guest_fixture import capture_events, emulator_document, event_counts, guest_page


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
let profile
export const setInvites = async accepts => ({...profile, accepts})
export const nicknameAvailable = () => new Promise(() => {})
export async function register(nickname) {
    if (nickname === '중복이름') throw Error('taken')
    await new Promise(resolve => {window.confirmMember = resolve})
    profile = {uid:'demo', nickname, number:'12345678', changes:0, accepts:true}
    return {created:true, profile}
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
    assert "가입 없이" in page.locator("#member-intro").inner_text()
    capture_events(page)
    before = create(page, "해오름")
    settings(page)
    page.locator(".member-cover").filter(has_text="배지").wait_for()
    tap(page, "memberLogin")
    expect_events(page, auth_screen_viewed=1, auth_started=1)
    field = page.locator("#member-name")
    assert not page.is_checked("#member-season")
    assert not field.input_value()
    page.check("#member-season")
    listing = page.locator("#membership #member-listing")
    listing.wait_for()
    assert not listing.is_checked()
    assert listing.evaluate("el => !!el.closest('[data-amp-block]')")
    submit = page.locator("[data-do=memberRegister]")
    field.fill("관리자")
    assert submit.is_disabled()
    field.fill("중복이름")
    assert submit.is_enabled()
    tap(page, "memberRegister")
    page.locator("#member-suggestions button").first.wait_for()
    assert submit.is_disabled() and listing.is_enabled() and not listing.is_checked()
    field.fill("바다골퍼")
    field.press("Enter")
    assert listing.is_disabled()
    assert submit.is_disabled() and submit.get_attribute("aria-busy") == "true"
    assert not page.locator("#member-card").count()
    page.evaluate("confirmMember()")
    page.locator("#member-card").filter(has_text="바다골퍼").wait_for()
    assert "가입 완료" in page.locator(".member-welcome").inner_text()
    assert "첫 티오프" in page.locator("#member-card .member-honor").inner_text()
    status = page.locator("#sync-state")
    assert "저장하는 중" in status.inner_text()
    # The local save is not a finished account save.
    expect_events(page, member_card_viewed=1, cloud_save_started=1, cloud_save_finished=0,
                  golfer_profile_published=0, golfer_publish_failed=0)
    page.evaluate("failBackup()")
    status.filter(has_text="다시 시도").wait_for()
    expect_events(page, cloud_save_failed=1, cloud_save_finished=0)
    assert page.evaluate("JSON.parse(localStorage.getItem(saveKey)).game") == before
    tap(page, "memberBackup")
    status.filter(has_text="계정에 저장됨").wait_for()
    # The retry is a new upload. Redrawing the open card is not another view.
    expect_events(page, membership_created=1, member_card_viewed=1, cloud_save_started=2, cloud_save_failed=1, cloud_save_finished=1)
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
        export const writeSave = async () => {
            sessionStorage.attempted = sessionStorage.identity
            throw Error('unavailable')
        }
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
    # An existing account with no save must never inherit a different
    # person's golfer, even after an automatic restart and reconciliation.
    choice = page.locator("#member-season")
    choice.wait_for()
    assert not choice.is_checked()
    assert "햇살골퍼" in choice.evaluate("e => e.closest('label').textContent")
    page.evaluate("sessionStorage.next = 'empty'")
    page.tap("dialog [data-do=memberLogin]")
    page.locator("#golfer-name").wait_for()
    page.wait_for_function("() => MemberView.profile()?.uid === 'empty'")
    page.tap("#creator [data-do=member]")
    page.locator("#member-card").wait_for()
    assert not page.evaluate("sessionStorage.attempted || localStorage.getItem(saveKey)")
    assert page.evaluate("JSON.parse(localStorage.getItem(guestSeason)).game") == other
    logout()
    page.locator(HOME).wait_for()
    assert page.evaluate("state") == other
    settings(page)
    capture_events(page)
    choice.check()
    page.evaluate("sessionStorage.next = 'two'")
    tap(page, "memberLogin")
    page.locator("#sync-state").filter(has_text="연결 안 됨").wait_for()
    expect_events(page, guest_season_link_requested=1, auth_started=1, auth_finished=0)
    assert page.evaluate("sessionStorage.attempted") == 'two'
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
    # Owner cleanup can immediately navigate again before this reload's load event.
    page.reload(wait_until="commit")
    page.locator("#golfer-name").wait_for()
    assert page.evaluate("localStorage.getItem(saveKey) || localStorage.getItem('gm-session')") is None
    login("two")
    page.locator(HOME).wait_for()
    assert page.evaluate("state") == other
    assert not errors, errors
    page.close()
    print("PASS separate seasons and link matches, locked logout during conflict or sync failure", flush=True)


def check_account_transfer(browser):
    """Cold starts after failed local writes must not expose records to the next guest."""
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    errors = []
    for mode in ('legacy', 'interrupted', 'separate'):
        legacy = mode == 'legacy'
        page = phone(browser, errors, large=True, staged=True)
        page.route("**/assets/members-api.js", lambda route: route.fulfill(content_type="text/javascript", body="""
            export const ready = async () => sessionStorage.identity || null
            export const localAccount = ready
            export const sameAccount = uid => uid === sessionStorage.identity
            export const verifiedMember = () => false
            export const login = async () => sessionStorage.identity = 'test'
            export const logout = async () => { delete sessionStorage.identity }
            export const getProfile = async uid => {
                // An interrupted registration is a returning session after
                // recovery. Never backfill an earlier pre-consent signup.
                usage.consent = () => true
                usage.record = name => {
                    if (name === 'membership_created') sessionStorage.reportedSignup = 'yes'
                }
                return sessionStorage.joined ?
                    {uid, nickname:'테스트', number:'12345678', changes:0, accepts:true} : null
            }
            export const validName = () => true
            export const nicknameAvailable = async () => true
            export async function register() {
                sessionStorage.joined = 'yes'
                return {profile:await getProfile('test'), created:true}
            }
            export const readSave = async () => JSON.parse(sessionStorage.remote || 'null')
            export const writeSave = async (data, rev) => {
                sessionStorage.remote = JSON.stringify({rev:rev+1, data})
                return rev+1
            }
            export const errorText = () => '다시 시도'
            export const watchSocial = () => () => {}
        """))
        page.route("**/assets/firebase-transport.js", lambda route: route.fulfill(
            content_type="text/javascript", body="export async function connect() { throw Error('offline') }"))
        page.route("**/assets/arena-api.js", lambda route: route.fulfill(
            content_type="text/javascript", body="""
                export async function touchDirectory() { return true }
                export async function offerListing() {
                    sessionStorage.listings = String(Number(sessionStorage.listings || 0) + 1)
                    return true
                }
            """))
        original = create(page, "하늘")
        if mode == 'separate':
            settings(page)
            tap(page, "memberLogin")
            page.fill("#member-name", "테스트")
            assert not page.is_checked("#member-season")
            page.check("#member-listing")
            page.tap("dialog [data-do=memberRegister]")
            page.locator("#member-card").filter(has_text="첫 시즌 준비 중").wait_for()
            assert page.evaluate("""() => !sessionStorage.remote && !localStorage.getItem(saveKey) &&
                sessionStorage.listings === '1' && !sessionStorage.reportedSignup &&
                !sessionStorage.getItem('gm-welcome')""")
            tap(page, "memberLogout")
            page.tap("dialog [data-do=confirmLogout]")
            page.locator(HOME).wait_for()
            assert page.evaluate("state") == original
            assert not errors, errors
            page.close()
            continue
        if legacy:
            # v53 had already set the scoped revision when deleting the old season failed.
            page.evaluate("""() => {
                const snapshot = localStorage.getItem(saveKey)
                const base = JSON.stringify({uid:'test', rev:1})
                sessionStorage.identity = 'test'
                sessionStorage.joined = 'yes'
                sessionStorage.remote = JSON.stringify({rev:1, data:CloudSeason.pack(snapshot, [], 'test')})
                localStorage.setItem('gm-session', 'test')
                localStorage.setItem(saveKey + '-test', snapshot)
                localStorage.setItem('gm-season-sync', base)
                localStorage.setItem('gm-season-sync-test', base)
            }""")
            page.add_init_script("""if (!sessionStorage.interrupted) {
                const remove = Storage.prototype.removeItem
                Storage.prototype.removeItem = function(key) {
                    if (key === 'golfer-maker-season-1') {
                        sessionStorage.interrupted = 'yes'
                        throw Error('interrupted')
                    }
                    return remove.call(this, key)
                }
            }""")
            page.reload()
            page.locator("dialog [data-do=memberRetry]").wait_for()
            assert not page.locator("#career").is_visible()
            page.tap("dialog [data-do=memberRetry]")
        else:
            page.evaluate("""() => {
                const id = '11223344556677889900112233445566'
                const seat = OnlineBook.begin([], state, id, 'test', OnlineBook.courseFor(id), Date.now())
                localStorage.setItem('golfer-maker-online-1', JSON.stringify([seat]))
            }""")
            page.reload()
            page.locator(HOME).wait_for()
            settings(page)
            tap(page, "memberLogin")
            page.check("#member-season")
            page.fill("#member-name", "테스트")
            page.evaluate("""() => {
                const write = Storage.prototype.setItem
                Storage.prototype.setItem = function(key, value) {
                    if (key === 'golfer-maker-online-1-test') {
                        sessionStorage.interrupted = 'yes'
                        throw new DOMException('Quota', 'QuotaExceededError')
                    }
                    return write.call(this, key, value)
                }
            }""")
            page.tap("dialog [data-do=memberRegister]")
            page.wait_for_function("() => !!sessionStorage.remote")
            assert page.evaluate("JSON.parse(JSON.parse(sessionStorage.remote).data).rooms.length") == 1
        page.locator(HOME).wait_for()
        page.wait_for_function("() => MemberView.profile()?.uid === 'test'")
        assert page.evaluate("""() => !sessionStorage.reportedSignup &&
            sessionStorage.interrupted === 'yes' && playerName() === '하늘' &&
            OnlineSync.owner() === 'test' && localStorage.getItem('gm-session') === 'test' &&
            !localStorage.getItem(guestSeason) && !localStorage.getItem('gm-season-sync') &&
            !localStorage.getItem('golfer-maker-online-1')""")
        assert page.evaluate("OnlineSync.rooms().length") == (0 if legacy else 1)
        settings(page)
        tap(page, "memberLogout")
        page.tap("dialog [data-do=confirmLogout]")
        page.locator("#golfer-name").wait_for()
        create(page, "손님")
        assert page.evaluate("MemberView.isGuest() && !OnlineSync.rooms().length && playerName() === '손님'")
        assert not errors, errors
        page.close()
    print("PASS interrupted legacy migration and guest seat transfer through upload, logout and guest restart", flush=True)


def check_cloud_recovery(browser):
    """Use a disposable local account and delay one server commit until after a purchase."""
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    errors = []
    page = phone(browser, errors, staged=True)
    page.route("**/assets/firebase-transport.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        export async function connect() { throw Error('offline') }
    """))
    page.route("**/assets/members-api.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        export const ready = async () => sessionStorage.identity || null, localAccount = ready
        export const login = async () => sessionStorage.identity = 'ash'
        export const sameAccount = uid => sessionStorage.identity === uid
        export const verifiedMember = () => false, watchSocial = () => () => {}
        export const getProfile = async uid => ({uid, nickname:'테스트', number:'12345678', changes:0, accepts:true})
        export const readSave = async () => JSON.parse(sessionStorage.remote)
        export const writeSave = async (data, rev) => {
            if (rev === 2) await new Promise(resolve => { window.resumeWrite = resolve })
            if ((await readSave()).rev !== rev) throw Error('conflict')
            sessionStorage.remote = JSON.stringify({rev:rev+1, data})
            return rev+1
        }
        export const errorText = () => '다시 시도'
    """))
    create(page, "하늘")
    page.evaluate("""() => {
        const remote = JSON.parse(CloudSeason.pack(localStorage.getItem(saveKey), [], 'ash'))
        remote.game.week = 2
        sessionStorage.remote = JSON.stringify({rev:2, data:JSON.stringify(remote)})
        const id = '0123456789abcdef0123456789abcdef'
        const seat = OnlineBook.begin([], state, id, 'ash', OnlineBook.courseFor(id), Date.now())
        localStorage.setItem('golfer-maker-online-1-ash', JSON.stringify([seat]))
    }""")
    settings(page)
    page.check("#member-season")
    tap(page, "memberLogin")
    page.locator("[data-do=memberRestore]").wait_for()
    capture_events(page)
    page.evaluate("""() => {
        const put = Storage.prototype.setItem
        Storage.prototype.setItem = function(key, value) {
            if (key === 'gm-season-sync-ash') {
                Storage.prototype.setItem = put
                // This is the exact on-disk image a crash at the same step would leave.
                const keys = [saveKey, 'golfer-maker-online-1-ash', 'gm-restore-ash']
                sessionStorage.crash = JSON.stringify(keys.map(k => [k, localStorage.getItem(k)]))
                throw new DOMException('Quota', 'QuotaExceededError')
            }
            put.call(this, key, value)
        }
    }""")
    tap(page, "memberRestore")
    page.locator("#membership [role=alert]").filter(has_text="저장 공간").wait_for()
    expect_events(page, season_save_failed=1, restore_finished=0)
    prior = """[state.week, JSON.parse(localStorage.getItem(saveKey)).game.week, OnlineSync.seats('ash'),
        JSON.parse(localStorage.getItem('golfer-maker-online-1-ash')).length,
        JSON.parse(localStorage.getItem('gm-season-sync-ash')).rev, localStorage.getItem('gm-restore-ash')]"""
    assert page.evaluate(prior) == [1, 1, 1, 1, 0, None]
    page.evaluate("JSON.parse(sessionStorage.crash).forEach(([k,v]) => localStorage.setItem(k,v))")
    page.reload()
    page.locator(HOME).wait_for()
    page.wait_for_function("() => MemberView.profile()?.uid === 'ash'")
    assert page.evaluate(prior) == [1, 1, 1, 1, 0, None]

    # The first explicit keep uses the original save. The second write should
    # be automatic, even though the conflict dialog has already been closed.
    capture_events(page)
    settings(page)
    tap(page, "memberKeep")
    page.wait_for_function("() => !!window.resumeWrite")
    page.tap(CLOSE)
    page.tap("button.balance")
    page.locator("[data-do=buy]:enabled").first.tap()
    tap(page, "confirm")
    page.tap(CLOSE)
    assert page.evaluate("[state.money, state.owned.length]") == [300, 1]
    page.evaluate("resumeWrite()")
    page.wait_for_function("() => JSON.parse(sessionStorage.remote).rev === 4")
    remote = "JSON.parse(JSON.parse(sessionStorage.remote).data)"
    assert page.evaluate(remote + ".game.money") == 300
    assert page.evaluate(remote + ".game.owned.length") == 1
    assert page.evaluate(remote + ".rooms.length") == 1
    expect_events(page, cloud_save_started=2, cloud_save_finished=2, cloud_save_failed=0)

    # Recover an in-memory change after a failed autosave. A second failure
    # must not upload the old snapshot or report a successful manual backup.
    page.evaluate("""() => {
        const put = Storage.prototype.setItem
        Storage.prototype.setItem = function(key, value) {
            if (key === saveKey) throw new DOMException('Quota', 'QuotaExceededError')
            put.call(this, key, value)
        }
        window.allowSave = () => { Storage.prototype.setItem = put }
        state.money -= 10
        save()
    }""")
    settings(page)
    tap(page, "memberBackup")
    page.locator("#sync-state").filter(has_text="저장 공간").wait_for()
    assert page.evaluate(remote + ".game.money") == 300
    expect_events(page, cloud_save_started=2, cloud_save_finished=2, season_save_failed=2)
    page.evaluate("allowSave()")
    tap(page, "memberBackup")
    page.locator("#sync-state").filter(has_text="계정에 저장됨").wait_for()
    assert page.evaluate(remote + ".game.money") == 290
    tap(page, "memberBackup")
    expect_events(page, cloud_save_started=3, cloud_save_finished=3)
    page.reload()
    page.locator(HOME).wait_for()
    assert page.evaluate("[state.money, state.owned.length, OnlineSync.seats('ash')]") == [290, 1, 1]
    assert not errors, errors
    page.close()
    print("PASS restore rollback, interrupted restart, conflict catch-up, manual retry and unchanged backup", flush=True)


def check_pending_account_switch(browser):
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    page.route("**/assets/firebase-transport.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        export async function connect() { throw Error('offline') }
    """))
    page.route("**/assets/members-api.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        export const ready = async () => sessionStorage.signed || null
        export const guest = () => sessionStorage.signed ? null : 'oldAnon'
        export const emailLogin = async () => sessionStorage.signed = 'mailUser'
        export const sameAccount = uid => uid === sessionStorage.signed
        let verified = false
        export const pendingEmail = () => !verified && sessionStorage.signed && 'pending@example.test'
        export const sendVerification = async () => {}
        export const checkVerification = async () => { verified = true; return sessionStorage.signed }
        export const getProfile = async () => null, validName = () => true, nicknameAvailable = async () => true
        export const logout = async () => {
            if (sessionStorage.failLogout) throw Error('unavailable')
            verified = false
            delete sessionStorage.signed
        }
        export const errorText = () => '다시 시도'
    """))
    create(page, "아침연습")
    settings(page)
    for link in (True, False):
        capture_events(page)
        begin_email_signup(page, "pending@example.test", link=link)
        expect_events(page, guest_season_link_requested=int(link))
        tap(page, "emailResend")
        page.locator("#auth-notice").filter(has_text="다시 보냈어요").wait_for()
        tap(page, "emailVerify")
        page.locator("#member-name").wait_for()
        assert page.is_checked("#member-season") == link
        expect_events(page, guest_season_link_requested=int(link))
        tap(page, "memberSwitch")
        page.locator("[data-do=memberLogin]").wait_for()
        assert not page.is_checked("#member-season")
    page.evaluate("""() => {
        const id = '0123456789abcdef0123456789abcdef'
        const seat = OnlineBook.begin([], state, id, 'oldAnon', OnlineBook.courseFor(id), Date.now())
        localStorage.setItem('golfer-maker-online-1', JSON.stringify([seat]))
    }""")
    page.reload()
    settings(page)
    tap(page, "memberEmail")
    page.fill("#auth-email", "pending@example.test")
    page.fill("#auth-password", token_hex(8))
    tap(page, "emailSubmit")
    page.locator("#auth-notice").filter(has_text="온라인 경기 1개").wait_for()
    tap(page, "emailSubmit")
    page.locator("#email-verification[data-amp-block]").wait_for()
    assert page.inner_text("#verify-address") == "p•••@e•••"
    assert "pending@example.test" not in page.inner_html("#membership")
    page.locator("[data-do=memberSwitch]").wait_for()
    page.reload()
    settings(page)
    tap(page, "memberSwitch")
    page.locator("[data-do=memberLogin]").wait_for()
    assert page.evaluate("sessionStorage.signed || null") is None
    assert page.evaluate(GUEST_BOOK) == ["oldAnon"]
    page.evaluate("""() => {
        const id = '1123456789abcdef0123456789abcdef'
        const seat = OnlineBook.begin([], state, id, 'mailUser', OnlineBook.courseFor(id), Date.now())
        const rooms = [...OnlineSync.rooms(), seat]
        const token = '2123456789abcdef0123456789abcdef'
        const joining = OnlineBook.draft(rooms, state, token, 'mailUser', OnlineBook.courseFor(token), Date.now(), 1)
        localStorage.setItem('golfer-maker-online-1', JSON.stringify({rooms, joining}))
        sessionStorage.signed = 'mailUser'
    }""")
    page.reload()
    settings(page)
    page.locator("#email-verification").wait_for()
    assert page.inner_text("#verify-address") == "p•••@e•••"
    assert "로그아웃" in page.inner_text("[data-do=memberSwitch]")
    season = page.evaluate("localStorage.getItem(saveKey)")
    notices = []

    def cancel(dialog):
        notices.append(dialog.message)
        dialog.dismiss()

    page.once("dialog", cancel)
    tap(page, "memberSwitch")
    assert len(notices) == 1 and "온라인 경기 2개" in notices[0] and "같은 계정" in notices[0]
    assert page.evaluate("sessionStorage.signed") == "mailUser"
    assert page.evaluate(GUEST_BOOK) == ["oldAnon", "mailUser"]
    assert page.evaluate("OnlineSync.seats('mailUser')") == 2

    # A blocked private write must not end authentication or lose the draft.
    page.evaluate("""() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key === OnlineSync.memberKey('mailUser')) {
                Storage.prototype.setItem = write
                throw Error('storage')
            }
            return write.call(this, key, value)
        }
    }""")
    page.once("dialog", lambda dialog: dialog.accept())
    tap(page, "memberSwitch")
    page.locator("#auth-notice").filter(has_text="저장 공간").wait_for()
    assert page.evaluate("sessionStorage.signed") == "mailUser"
    assert page.evaluate("OnlineSync.seats('mailUser')") == 2
    assert page.evaluate(GUEST_BOOK) == ["oldAnon", "mailUser"]

    # A rejected logout must leave a masked, retryable screen. Only this
    # identity's confirmed and interrupted games move to its private book.
    page.evaluate("sessionStorage.failLogout = '1'")
    page.once("dialog", lambda dialog: dialog.accept())
    tap(page, "memberSwitch")
    page.locator("#auth-notice").filter(has_text="로그아웃하지 못했어요").wait_for()
    assert "pending@example.test" not in page.inner_html("#membership")
    assert page.evaluate("sessionStorage.signed") == "mailUser"
    page.evaluate("delete sessionStorage.failLogout")
    tap(page, "memberSwitch")
    page.locator("[data-do=memberLogin]").wait_for()
    assert page.evaluate("sessionStorage.signed || null") is None
    assert not page.evaluate("OnlineSync.seats('mailUser')")
    page.reload()
    settings(page)
    page.locator("[data-do=memberLogin]").wait_for()
    assert not page.locator("#verify-address").count()
    assert page.evaluate("localStorage.getItem(saveKey)") == season
    assert page.evaluate(GUEST_BOOK) == ["oldAnon"]
    assert page.evaluate("OnlineSync.rooms().map(room => room.uid)") == ["oldAnon"]
    assert page.evaluate("""() => {
      const saved = JSON.parse(localStorage.getItem(OnlineSync.memberKey('mailUser')))
      return saved.rooms.length === 1 && saved.rooms[0].uid === 'mailUser' && saved.joining.uid === 'mailUser'
    }""")
    assert not errors, errors
    page.close()
    print("PASS masked verification, cancel, retry and private game storage on pending logout", flush=True)


def check_member_activation(browser):
    # Real consent controls with an in-memory receipt and sender. Keep these
    # synthetic opt-ins entirely local, including on the public QA route.
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    for returning, leave, refresh in (
        (False, False, None), (False, True, None), (True, False, None), (True, True, None),
        (False, False, "memberBackup"), (False, False, "memberToggle"),
    ):
        errors = []
        page = phone(browser, errors, large=True, staged=True)
        if returning:
            page.route("**/assets/members-api.js", lambda r: r.fulfill(content_type="text/javascript", body="""
                export const ready = async () => null, login = async () => 'demo'
                export const sameAccount = uid => uid === 'demo'
                export const watchSocial = () => () => {}
                export const readSave = async () => null, writeSave = async () => 1
                export async function getProfile(uid) {
                    await new Promise(resolve => {window.confirmMember = resolve})
                    return {uid, nickname:'테스트', number:'12345678', changes:0, accepts:true}
                }
            """))
        create(page, "한마루")
        settings(page)
        page.check("#member-season")
        tap(page, "memberLogin")
        if not returning:
            page.locator("#member-name").wait_for()
            assert page.is_checked("#member-season")
            page.fill("#member-name", "친구골퍼")
            tap(page, "memberRegister")
        page.wait_for_function("() => !!window.confirmMember")
        page.evaluate("""() => {
          // Use the real delivery checks with an isolated network sink.
          window.signals = []
          const env = {
            localStorage, sessionStorage, navigator, Event,
            location: {origin:'https://crazydann.github.io', pathname:'/golfer_maker/'},
            dispatchEvent: event => window.dispatchEvent(event),
            fetch: async (_, request) => {
              signals.push(...JSON.parse(request.body).events)
              return {ok:true}
            },
          }
          const client = GolfPortfolio.create({projectKey:'test-golf', region:'US'},
            () => MemberView.profile()?.uid, env, undefined,
            uid => uid === 'demo' ? 'demo@example.test' : null)
          client.bindConsentCloud(() => ({
            readConsent: async () => null,
            saveConsent: (head, choice, since) => new Promise(resolve => {
              window.confirmReceipt = () => resolve({...choice, since, revision:head + 1})
            }),
          }))
          Object.assign(usage, client)
          confirmMember()
        }""")
        page.locator("#consent-center[open]").wait_for()
        assert not page.evaluate("signals.length")
        for selector in ("data-choice=all", "data-consent=age", "data-consent=overseas", "data-consent=accept"):
            page.tap("#consent-center [" + selector + "]")
        page.locator("#consent-center").wait_for(state="detached")
        page.wait_for_function("() => !!window.confirmReceipt")
        page.locator("#member-card").wait_for()
        if refresh:
            # While the receipt is still pending, redraw the same card. A
            # preference update replaces the profile object as well.
            if refresh == "memberBackup":
                page.evaluate("failBackup()")
                page.locator("#sync-state").filter(has_text="다시 시도").wait_for()
            tap(page, refresh)
            page.locator(".member-welcome").wait_for(state="detached")
            page.locator("#member-card").scroll_into_view_if_needed()
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))")
        assert not page.evaluate("signals.length"), "No member events before server verification"
        if leave:
            page.tap(CLOSE)
        page.evaluate("confirmReceipt()")
        page.wait_for_function("() => usage.deliveryReady()")
        if not leave:
            page.wait_for_function("() => signals.some(e=>e.event_type==='member_card_viewed')")
            page.evaluate("dispatchEvent(new Event('consentchange'))")
            page.tap(CLOSE)
        page.evaluate("MemberView.open()")
        page.locator("#member-card").wait_for()
        page.wait_for_function("() => signals.filter(e=>e.event_type==='member_card_viewed').length===" + str(1 if leave else 2))
        assert page.evaluate("signals.filter(e=>e.event_type.startsWith('membership_')).map(e=>e.event_type)") == (
            [] if leave or returning else ["membership_activated"])
        assert page.evaluate("signals.filter(e=>e.event_type==='signup_completed').length") == (0 if returning else 1)
        assert page.evaluate("signals.every(e=>e.user_id==='demo@example.test')")
        assert not page.evaluate("signals.some(e=>e.event_type==='auth_finished')"), 'No backfill after new consent'
        assert not errors, errors
        page.close()
    print("PASS verified signup once even after card dismissal, activation only on the visible card", flush=True)


def check_member_outcomes(browser):
    """Exercise real HTTP payload validation without contacting an external service."""
    if urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        return
    errors = []
    page = phone(browser, errors, large=True, staged=True)
    page.route("**/assets/members-api.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        const profile = {uid:'demo', nickname:'골프테스트', number:'12345678', changes:0, accepts:true}
        export const guest = () => null
        export async function ready() {
            if (!window.reconnected) { window.reconnected = true; throw Error('private-connect') }
            return null
        }
        export const sameAccount = uid => uid === 'demo', getProfile = async () => profile
        export const watchSocial = () => () => {}, readSave = async () => null, writeSave = async () => 1
        export const validName = () => true, errorText = () => '실패'
        export const nicknameAvailable = async value => value !== '이미사용'
        export async function rename(nickname) {
            if (!window.renamed) { window.renamed = true; throw Error('private-rename') }
            return {...profile, nickname, changes:1}
        }
        export async function setInvites(accepts) {
            if (!window.changed) { window.changed = true; throw Error('private-setting') }
            return {...profile, accepts}
        }
        export async function resetPassword() {
            if (!window.retried) { window.retried = true; throw Error('private-reset') }
        }
        export async function emailLogin(email, password, create) {
            if (create) throw Error('private-auth')
            return profile.uid
        }
    """))
    create(page, "한마루")
    page.evaluate("""() => {
        window.signals = []
        const env = {
            localStorage, sessionStorage, navigator, Event,
            location: {origin:'https://crazydann.github.io', pathname:'/golfer_maker/'},
            dispatchEvent: event => window.dispatchEvent(event),
            fetch: async (_, request) => { signals.push(...JSON.parse(request.body).events); return {ok:true} },
        }
        const client = GolfPortfolio.create(GolfPortfolio.config, () => MemberView.profile()?.uid, env,
            () => MemberView.isGuest(), uid => uid === 'demo' ? 'verified@example.test' : null)
        const time = Date.now()
        const receipt = {golf:15, baro:0, link:false, revision:1, time, since:{golf:time, baro:0}}
        localStorage.setItem('portfolio.choice.v3.demo', JSON.stringify({...receipt,
            projects:{golf:'US:' + GolfPortfolio.config.projectKey}, version:'20261219-pilot-v3', age:true, overseas:true}))
        client.bindConsentCloud(() => ({
            readConsent: () => new Promise(resolve => {window.confirmReceipt = () => resolve(receipt)}),
        }))
        Object.assign(usage, client)
        if (!client.choice().save({golf:15, baro:0, link:false}, true)) throw Error('guest setup failed')
    }""")
    settings(page)
    tap(page, "memberRetry")
    tap(page, "memberEmail")
    tap(page, "emailReset")
    page.fill("#auth-email", "input@example.test")
    tap(page, "emailSubmit")
    page.locator("#auth-notice").filter(has_text="실패").wait_for()
    tap(page, "emailSubmit")
    page.locator("#reset-sent").wait_for()
    tap(page, "memberEmail")
    tap(page, "emailJoin")
    page.fill("#auth-email", "input@example.test")
    page.fill("#auth-password", "private-password")
    tap(page, "emailSubmit")
    page.locator("#auth-notice").filter(has_text="실패").wait_for()
    tap(page, "memberEmail")
    page.fill("#auth-password", "private-password")
    page.check("#member-season")
    tap(page, "emailSubmit")
    page.locator("#member-card").wait_for()
    assert not page.evaluate("signals.some(e=>e.user_id)")
    page.evaluate("confirmReceipt()")
    page.wait_for_function("() => usage.deliveryReady()")
    page.evaluate("dispatchEvent(new Event('consentchange'))")
    tap(page, "memberToggle")
    tap(page, "memberRetry")
    tap(page, "memberToggle")
    tap(page, "memberRename")
    page.fill("#member-name", "이미사용")
    page.locator("#member-error").wait_for()
    page.fill("#member-name", "변경가능")
    page.locator("#member-check").filter(has_text="사용할 수").wait_for()
    tap(page, "memberRegister")
    tap(page, "memberRetry")
    tap(page, "memberRename")
    page.fill("#member-name", "변경가능")
    page.locator("#member-check").filter(has_text="사용할 수").wait_for()
    tap(page, "memberRegister")
    page.locator("#member-card").filter(has_text="변경가능").wait_for()
    tap(page, "memberLogout")
    events = page.evaluate("signals")
    assert not any(secret in json.dumps(events, ensure_ascii=False) for secret in
                   ["input@example.test", "private-", "이미사용", "변경가능", "12345678"])
    def fields(name, key):
        return [event["event_properties"].get(key) for event in events if event["event_type"] == name]
    assert fields("password_reset_requested", "outcome") == ["failed", "succeeded"]
    assert fields("auth_started", "intent") == ["email_signup", "email_login"]
    assert fields("auth_finished", "outcome") == ["failed", "succeeded"]
    assert fields("auth_finished", "visitor_type") == ["guest", "member"]
    assert fields("operation_failed", "visitor_type") == ["guest"]
    assert fields("nickname_checked", "outcome") == ["failed", "succeeded", "succeeded"]
    for event in ("nickname_changed", "nickname_change_failed", "invitation_preference_saved",
                  "invitation_preference_failed", "logout_requested"):
        assert fields(event, "visitor_type") == ["member"], event
    assert not errors, errors
    page.close()
    print("PASS guest reset, sign-in, verified membership, rename and logout request payloads", flush=True)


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


def public_card(page, uid):
    """Read the directory through a signed-in member's SDK, without a UI cache."""
    return page.evaluate("""async other => {
        const api = await import('./assets/arena-api.js')
        return (await api.directory(MemberView.profile().uid)).find(p => p.uid === other) || null
    }""", uid)


def check_basic(page, profile):
    card = public_card(page, profile["uid"])
    assert card and set(card) == {"uid", "nickname", "accepts", "updatedAt", "basic", "ghost"}
    assert card["basic"] is True and card["ghost"] is None and card["updatedAt"] > 0
    assert card["nickname"] == profile["nickname"] and card["accepts"] is profile["accepts"]
    # v51 rules still require numeric fields. Verify the raw server document
    # contains placeholders, not actual stats hidden only by the UI or API.
    assert page.evaluate("""async other => {
        const { doc, getDocFromServer } = await import('./assets/firebase-sdk.js')
        const { db } = MemberView.api().member()
        const card = (await getDocFromServer(doc(db, 'services/golfer-maker/golfers', other))).data()
        return card.level === 1 && card.distance === 0 && card.form === '' && card.ghost === null &&
            ['rounds', 'average', 'wins', 'ties', 'losses'].every(k => card[k] === 0)
    }""", profile["uid"])


def register(page, nickname, duplicate=None, shared_uid=None, email=None, *, listed=False):
    settings(page)
    if email:
        begin_email_signup(page, email, link=True)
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
    if email:
        assert page.is_checked("#member-season")
        expect_events(page, guest_season_link_requested=1)
    else:
        page.check("#member-season")
    submit = page.locator("[data-do=memberRegister]")
    if duplicate:
        field.fill(duplicate.swapcase())
        page.locator("#member-error").wait_for()
        page.locator("#member-suggestions button").first.wait_for()
        assert "이미 사용 중" in page.locator("#member-error").inner_text()
        assert submit.is_disabled(), "A taken nickname must be rejected even when its case differs"
    field.fill(nickname)
    listing = page.locator("#membership #member-listing")
    assert listing.is_visible() and not listing.is_checked()
    if listed:
        listing.check()
    tap(page, "memberRegister")
    page.locator("#member-card").filter(has_text=nickname).wait_for()
    profile = page.evaluate("MemberView.profile()")
    assert re.fullmatch("[0-9]{8}", profile["number"])
    assert profile["nickname"] == nickname
    assert not page.locator("dialog [data-do=usageInfo]").count()
    assert not page.evaluate("usage.available()")
    if listed:
        wait_events(page, golfer_profile_published=1, golfer_publish_failed=0)
        check_basic(page, profile)
    else:
        assert public_card(page, profile["uid"]) is None
        expect_events(page, golfer_profile_published=0, golfer_publish_failed=0)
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


def begin_email_signup(page, email, *, link=None):
    if link is not None:
        page.check("#member-season")
    tap(page, "memberEmail")
    if link is not None:
        assert page.is_checked("#member-season")
    tap(page, "emailJoin")
    if link is not None:
        assert page.is_checked("#member-season")
        if not link:
            page.uncheck("#member-season")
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
    begin_email_signup(page, email, link=True)
    tap(page, "emailVerify")
    page.locator("#auth-notice").filter(has_text="인증 링크").wait_for()
    assert not page.locator("#member-name").count()
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    expect_events(page, auth_screen_viewed=1, auth_started=1, guest_season_link_requested=1)
    page.reload()
    capture_events(page)
    settings(page)
    page.locator("#email-verification").wait_for()
    confirm_demo_mail(page, email)
    tap(page, "emailVerify")
    assert not page.is_checked("#member-season")
    expect_events(page, guest_season_link_requested=0)
    page.check("#member-season")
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
    # This existing account never listed a profile in its original browser.
    # Restoring it on another device offers a choice without publishing it.
    restore.locator("#golfer-offer").wait_for()
    assert public_card(restore, guest_uid) is None
    capture_events(restore)
    restore.tap("#golfer-offer [data-do=golfListMe]")
    wait_events(restore, golfer_profile_published=1, golfer_publish_failed=0)
    restore.locator("#golfer-offer").wait_for(state="hidden")
    check_basic(restore, profile)
    restore.close()

    # Logging in replaces a guest who holds a seat. The guest decides first,
    # and the open room stays with the guest instead of joining the account.
    other = phone(browser, errors, "other" + suffix)
    capture_events(other)
    create(other, "저녁산책")
    seat = guest_match(other)
    settings(other)
    tap(other, "memberEmail")
    assert not other.is_checked("#member-season")
    other.check("#member-season")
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
    # An optional publication is a separate commit. A denied listing must
    # leave the new member logged in, able to create a golfer, and unlisted.
    capture_events(fresh)
    fresh.fill("#member-name", "새벽" + suffix)
    fresh.check("#member-listing")
    with rejected_commit(fresh, "golfers"):
        tap(fresh, "memberRegister")
        fresh.locator("#member-card").wait_for()
        wait_events(fresh, golfer_publish_failed=1, golfer_profile_published=0)
    uid = fresh.evaluate("MemberView.profile().uid")
    assert public_card(fresh, uid) is None
    fresh.tap(CLOSE)
    fresh.locator("#golfer-name").wait_for()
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
    page.wait_for_function("() => !popup.open")
    assert page.evaluate("MemberView.api().guest()") == seat
    assert page.evaluate("localStorage.getItem('gm-session')") is None
    assert page.evaluate("uid => OnlineSync.seats(uid)", seat) == 1
    settings(page)
    page.check("#member-season")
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


def check_guest_entry(host):
    """Only the local emulator exercises the independent guest sign-in."""
    if not EMULATOR or urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Guest entry integration tests require local Firebase emulators")
    assert host.evaluate("""async key => {
        const { emulator, firebaseConfig } = await import('./assets/firebase-config.js')
        if (!emulator || firebaseConfig.projectId !== 'demo-golfer-maker') throw Error('local-only')
        const { recordVisit } = await import('./assets/guest-entry-api.js')
        const { service } = await import('./assets/firebase-transport.js')
        const { auth } = service()
        const { api, uid } = fixture18
        const signedIn = () => auth.currentUser?.uid === uid && !auth.currentUser.isAnonymous &&
            MemberView.api().sameAccount(uid) && MemberView.profile()?.uid === uid
        async function visitors() {
            let cursor = null, total = 0
            do {
                const page = await api.visitorPage(uid, cursor, 12)
                if (page.entries.some(row => !row.createdAt || Object.keys(row).length !== 1))
                    throw Error('guest list must contain only creation times')
                total += page.entries.length
                cursor = page.cursor
            } while (cursor)
            return total
        }
        if (!signedIn()) return false
        const before = await visitors()
        for (let i = 0; i < 2; i++) {
            if (!await recordVisit(key, () => true) || !signedIn()) return false
        }
        return (await visitors()) === before + 1 && signedIn()
    }""", token_hex(16))
    print("PASS duplicate guest visit adds one anonymous row without replacing member login", flush=True)


def check_directory(host, guest, nickname):
    """The two members from check_arena have now removed their friendship."""
    a, b = (page.evaluate("fixture18.uid") for page in (host, guest))
    for page, other in ((host, b), (guest, a)):
        page.tap(CLOSE)
        page.wait_for_function("uid => SocialView.connection(uid) === ''", arg=other)

    # Playing a round, signing up and friend-only stats sharing are not consent
    # to list a golfer. Only the guest opted in, for a nickname-only card.
    assert public_card(guest, a) is None
    check_basic(host, guest.evaluate("MemberView.profile()"))
    check_guest_entry(host)
    # Even without a public card or a friendship, the other player in a
    # finished round remains visible to that opponent. Browsing is read-only.
    guest.tap(HOME)
    tap(guest, "golfBrowse")
    peer = guest.locator("#golf-directory [data-do=golfContact]").filter(
        has_text=host.evaluate("MemberView.profile().nickname"))
    peer.wait_for()
    assert peer.get_attribute("data-field") == a and "함께 친 18홀" in peer.inner_text()
    assert not guest.locator("#golf-partial").is_visible()
    assert public_card(guest, a) is None
    guest.tap(CLOSE)
    print("PASS former 18-hole opponent visible without publishing a profile", flush=True)
    for accepts in (False, True):
        guest.evaluate("value => MemberView.api().setInvites(value)", accepts)
        assert public_card(host, b)["accepts"] is accepts

    host.tap(HOME)
    tap(host, "golfBrowse")
    row = host.locator("#golf-directory [data-do=golfPlayer]").filter(has_text=nickname)
    row.wait_for()
    assert host.input_value("#golf-query") == "" and row.get_attribute("data-field") == b
    row.tap()
    host.locator("#golf-profile").filter(has_text=nickname).wait_for()
    before = host.evaluate("state.money")
    tap(host, "golfInvite")
    host.locator("#arena-setup").filter(has_text=nickname).wait_for()
    assert host.evaluate("state.money") == before
    tap(host, "arenaConfirm")
    host.locator("#arena-detail [data-do=arenaCancel]").wait_for()
    wait_events(host, arena_invited=1, golfer_invited=1, arena_reserved=1)
    assert host.evaluate("state.money") == before - 3

    guest.tap(HOME)
    tap(guest, "arenaInbox")
    guest.locator("[data-do=arenaDetail]").filter(has_text="받은 초대").tap()
    tap(guest, "arenaDecline")
    wait_events(guest, arena_declined=1, arena_reserved=0)
    tap(host, "arenaHub")
    wait_events(host, arena_refunded=1)
    assert host.evaluate("state.money") == before
    # A decline refunds the fee but does not reset the invitation cooldown.
    assert host.evaluate("""([id, other]) =>
        fixture18.api.create(fixture18.uid, id, other).catch(e => e.message)""",
        [token_hex(16), b]) == "cooldown"

    guest.tap(CLOSE)
    guest.tap(HOME)
    tap(guest, "golfBrowse")
    tap(guest, "golfPublish")
    stats = guest.locator("#golf-share-stats")
    assert not stats.is_checked() and not guest.locator("#golf-share-ghost").is_checked()
    stats.check()
    tap(guest, "golfSave")
    wait_events(guest, golfer_profile_published=2, golfer_publish_failed=0)
    card = public_card(host, b)
    assert card and card["nickname"] == nickname and card["ghost"] is None
    assert card["rounds"] == 1 and card["average"] >= 18 and card["distance"] > 0
    # A stale signup or home offer must never replace a detailed v51 card.
    assert guest.evaluate("fixture18.api.offerListing(fixture18.uid)") is False
    assert public_card(host, b) == card
    tap(guest, "golfPublish")
    assert stats.is_checked()
    tap(guest, "golfHide")
    wait_events(guest, golfer_profile_hidden=1, golfer_publish_failed=0)
    assert guest.evaluate("fixture18.api.touchDirectory(fixture18.uid)") is False
    assert public_card(host, b) is None
    guest.tap(CLOSE)
    assert not guest.locator("#golfer-offer").is_visible()
    print("PASS nickname-only browsing and invite, decline, refund, optional stats and unlisting", flush=True)


def check_duel_handles(browser, suffix):
    """An offline nonfriend can receive a challenge without publishing a member card."""
    if not EMULATOR or urlsplit(SITE).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Duel handles require local Firebase emulators")
    errors = []
    host = phone(browser, errors, "sender" + suffix)
    guest = phone(browser, errors, "recipient" + suffix, large=True)
    sender, recipient = "보낸이" + suffix, "받은이" + suffix
    for page, nickname in ((guest, recipient), (host, sender)):
        capture_events(page)
        create(page, "솔바람")
        register(page, nickname)
        page.tap(CLOSE)
        page.wait_for_function("() => SocialView.relationsReady()")
    a, b = (page.evaluate("MemberView.profile().uid") for page in (host, guest))
    assert a != b and host.evaluate("uid => SocialView.connection(uid)", b) == ""
    assert public_card(host, b) is None

    # The card appears before the optional directory work finishes. Only read
    # the resulting roster here so a broken automatic registration fails QA.
    deadline = monotonic() + 20
    while True:
        target = guest.evaluate("""async () => {
            const api = await import('./assets/arena-api.js')
            return (await api.duelRoster(MemberView.profile().uid, false)).self
        }""")
        if target:
            break
        if monotonic() > deadline:
            raise AssertionError("Missing automatic member duel handle")
        guest.wait_for_timeout(250)
    handle, alias = target["uid"], target["nickname"]
    assert re.fullmatch(r"@[0-9a-f]{32}", handle) and alias == "버디" + handle[-6:]
    # Unload the recipient's app entirely. Their later inbox must come from
    # Firestore rather than a live notification or a previously rendered row.
    idle = SITE + "offline-fixture.html"
    guest.route(idle, lambda route: route.fulfill(content_type="text/html", body="<title>Offline</title>"))
    guest.goto(idle)
    host.tap(HOME)
    tap(host, "golfBrowse")
    wait_events(host, golfer_directory_loaded=1, golfer_directory_failed=0)
    row = host.locator(f'#golf-results [data-do=golfPlayer][data-field="{handle}"]')
    while not row.count() and host.locator("#golf-results [data-do=golfMore]").count():
        previous = host.locator("#golf-results .gd-row").count()
        tap(host, "golfMore")
        host.wait_for_function("""n => document.querySelectorAll('#golf-results .gd-row').length > n ||
            !document.querySelector('#golf-results [data-do=golfMore]')""", arg=previous)
    assert host.input_value("#golf-query") == "" and alias in row.inner_text()
    assert recipient not in host.inner_text("#golf-results")
    row.tap()
    assert "대결명" in host.inner_text("#golf-profile")
    tap(host, "golfInvite")
    host.locator("#arena-setup").filter(has_text=alias).wait_for()
    before = host.evaluate("state.money")
    tap(host, "arenaConfirm")
    room = host.locator("#arena-detail [data-do=arenaCancel]").get_attribute("data-field")
    wait_events(host, arena_invited=1, golfer_invited=1, arena_reserved=1, arena_sync_failed=0)
    assert host.evaluate("state.money") == before - 3

    def snapshot(page):
        return page.evaluate("""async id => {
            const api = await import('./assets/arena-api.js')
            const rooms = await api.list(MemberView.profile().uid, ArenaBook.monday(Date.now()))
            return rooms.mine.filter(room => room.id === id)
        }""", room)

    pending, = snapshot(host)
    assert pending["status"] == "invited" and pending["to"] == handle
    assert pending["names"] == {a: sender, handle: alias}
    assert recipient not in json.dumps(pending, ensure_ascii=False) and b not in json.dumps(pending)

    guest.goto(SITE)
    guest.wait_for_function("uid => MemberView.profile()?.uid === uid && SocialView.relationsReady()", arg=b)
    capture_events(guest)
    received, = snapshot(guest)
    assert received["aliasInvite"] and received["to"] == b
    guest.tap(HOME)
    tap(guest, "arenaInbox")
    invite = guest.locator(f'#arena-inbox [data-do=arenaDetail][data-field="{room}"]')
    assert "받은 초대" in invite.inner_text()
    invite.tap()
    tap(guest, "arenaJoin")
    notice = guest.inner_text("#arena-setup")
    assert "수락하면" in notice and "회원 닉네임" in notice
    before = guest.evaluate("state.money")
    tap(guest, "arenaConfirm")
    guest.locator("#arena-detail [data-do=arenaPlay]").wait_for()
    wait_events(guest, arena_matched=1, arena_reserved=1, arena_invited=0, arena_sync_failed=0)
    assert guest.evaluate("state.money") == before - 3
    for page in (host, guest):
        joined, = snapshot(page)
        assert joined["status"] == "playing" and joined["players"] == [a, b] and joined["to"] == b
        assert joined["names"] == {a: sender, b: recipient}
        assert page.evaluate("""secrets => {
            const events = JSON.stringify(signals)
            return secrets.every(word => !events.includes(word))
        }""", [a, b, sender, recipient, alias, handle[1:], room])
    assert public_card(host, b) is None
    assert not errors, errors
    for page in (guest, host):
        page.close()
    print("PASS private golfer discovery and offline nonfriend invitation accepted on a later visit", flush=True)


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
    assert register(guest, friend, duplicate=name, email="bob" + suffix + "@example.test", listed=True) != number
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
    # The directory refresh can replace the row between animation frames.
    # Find and scroll the current button in a single browser task.
    guest.wait_for_function("""() => {
        const button = document.querySelector('dialog [data-do=socialAccept]')
        if (!button) return false
        button.scrollIntoView({block:'center'})
        return true
    }""")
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
    waiting = host.locator(".online-summary[data-status=waiting]").filter(has_text="수락 대기")
    waiting.wait_for()
    expect_events(host, match_created=1, match_invitation_failed=1)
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
    restore.tap("#golfer-offer [data-do=golfNotNow]")
    restore.locator("#golfer-offer").wait_for(state="hidden")
    assert public_card(restore, shared_uid) is None
    settings(restore)
    tap(restore, "memberLogout")
    restore.tap("dialog [data-do=confirmLogout]")
    restore.locator("#golfer-name").wait_for()
    assert restore.evaluate("localStorage.getItem('gm-session')") is None
    assert restore.evaluate("import('./assets/members-api.js').then(api => api.ready())") is None
    assert restore.evaluate("OnlineSync.rooms().length === 0")
    check_arena(host, guest)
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
    print("PASS a failed friend removal, its retry and one report for each outcome", flush=True)
    check_directory(host, guest, friend)
    assert not errors, errors
    for page in (guest, host):
        page.close()
    check_duel_handles(browser, suffix)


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
                check_member_outcomes(browser)
            check_shared_device(browser)
            check_account_transfer(browser)
            check_cloud_recovery(browser)
            check_pending_account_switch(browser)
            if EMULATOR:
                from tools.seed_duel_handles_test import check_emulator
                check_emulator()
        except Exception:
            trace = traceback.format_exc()
            print("::error::" + (trace[:640] + " " + trace[-480:]).replace("\n", " "))
            raise
        finally:
            browser.close()
