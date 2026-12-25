"""Tap both PWAs with a synthetic member. Never forward a request to a real service."""
import base64
import gzip
import json
import re
import uuid
from collections import Counter
from hashlib import sha256
from pathlib import Path
from shutil import which
from time import monotonic
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SERVICE = json.loads((ROOT / "analytics/events.json").read_text())["service"]
APP_VERSION = json.loads((ROOT / "analytics/properties.json").read_text())["protocol"]["app_version"]
GOLF = SERVICE == "golfer-maker"
ORIGIN = "https://crazydann.github.io"
SCOPE = "/golfer_maker/" if GOLF else "/baro-align/"
APP, PEER = ("golf", "baro") if GOLF else ("baro", "golf")
KEY_DIGEST = {
    "golfer-maker": "04d54b62ca8afb931fedc51d279153190b327c0361378e930abbe062c15c4f15",
    "baro-align": "235ef2d8549c0e275d8750226e0e5fa2815990f5ba4c5357d6a446aa41dcb9f1",
}[SERVICE]
PEER_PROJECT = re.search(r"\b" + PEER + r": '(US:[a-f0-9]{32})'", (ROOT / "vendor/amplitude/client.js").read_text())[1]
MEMBER = "demoSharedMember01"
EMAIL = "verified+profile@example.test"
REPLAY_ID = "[Amplitude] Session Replay ID"
DEFINED = {e["name"] for e in json.loads((ROOT / "analytics/events.json").read_text())["events"]
           if e["status"] == "defined"}
# v65: official SDK standard events and the anonymous first-visit notice.
AUTOMATIC = json.loads((ROOT / "analytics/events.json").read_text())["automatic"]
STANDARD = {e["name"]: set(e["fields"]) for e in AUTOMATIC["standard"]}
NOTICE = {e["name"]: set(e["properties"]) for e in AUTOMATIC["notice"]}
NOTICE_VALUES = json.loads((ROOT / "analytics/properties.json").read_text())["automatic"]["notice"]
COMMON = {"service", "schema_version", "display_mode", "screen_id", "entry_type", "visitor_type", "identity_scope",
          "[Amplitude] Session Replay ID"}
LIBRARY = re.compile(r"amplitude-ts/\d{1,4}\.\d{1,4}\.\d{1,4}")
BATCHED = {"control_viewed", "content_viewed", "club_job_control_viewed", "[Amplitude] Viewport Content Updated"}
FLAG_HOSTS = {"api.lab.amplitude.com", "flag.lab.amplitude.com"}
NOTICE_SEEN = {"pilot_notice_viewed", "[Amplitude] Page Viewed"}
# A home screen launch, as installed apps and iOS report it.
STANDALONE = """
    Object.defineProperty(navigator, 'standalone', {get: () => true})
    const media = window.matchMedia.bind(window)
    window.matchMedia = query => /display-mode:\\s*standalone/.test(query) ? media('all') : media(query)
"""
# Switch to another app and back without ending the session.
RETURN = """() => {
    for (const hidden of [true, false]) {
        Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden})
        Object.defineProperty(document, 'visibilityState', {configurable: true,
            get: () => hidden ? 'hidden' : 'visible'})
        document.dispatchEvent(new Event('visibilitychange'))
    }
    delete document.hidden
    delete document.visibilityState
}"""
ENDPOINT = "https://api2.amplitude.com/2/httpapi"
CONFIG = "https://sr-client-cfg.amplitude.com/config/"
UPLOAD = "https://api-sr.amplitude.com/sessions/v2/track?"
# Use the real production settings, browser client, network stack and SDK.
# Only replace the Firebase identity provider, in memory in this page.
PROBE = """
;(() => {
  const golf = typeof GolfPortfolio !== 'undefined'
  const mod = golf ? GolfPortfolio : window.BaroPortfolio
  const create = mod.create
  mod[golf ? 'start' : 'create'] = () => {
    const config = golf ? mod.config : window.BaroConfig.amplitude
    const client = create(config, () => window.__member, window, undefined,
      uid => uid === window.__member ? 'verified+profile@example.test' : null)
    let receipt = null
    const api = {
      async readConsent() { return receipt },
      async saveConsent(head, value, since) {
        if (head !== (receipt?.revision || 0)) throw Error('Unexpected receipt revision')
        return receipt = { ...value, since, revision: head + 1, time: Date.now() }
      },
    }
    const bind = client.bindConsentCloud
    client.bindConsentCloud = () => bind(() => api)
    return window.__client = client
  }
})()
"""
PRIVATE = "SensitiveMarker391"
# Use only synthetic, non-customer values, including a standard test card number.
CARD = "4242424242424242"
WORKOUT_TIME = "18:49:52.173"
PUBLIC_LABEL, CHANGED_LABEL = ("연습 샷 치기", "결판 샷 치기") if GOLF else ("정지", "재생")
INSERT = """
([golf, label, marker, card, time, extra]) => {
  const box = document.createElement('aside')
  box.hidden = true
  box.innerHTML = `
    <button ${golf ? 'data-do="fieldStrike"' : 'data-freeze'}><b>${label}</b></button>
    <input type="range" value="37">
    <input type="password" value="${marker}">
    <input type="email" value="${marker}@example.test">
    <input type="tel" value="${marker}">
    <input autocomplete="cc-number" value="${card}">
    <input autocomplete="one-time-code" value="${marker}">
    <div class="amp-private"><button data-do="fieldCourse">${marker}</button></div>
    <div data-private="${marker}" title="${marker}" aria-label="${marker}">
      <span>${marker}</span><input value="${marker}">
    </div>
    <a href="#match=${marker}">${golf ? '친구 초대하기' : '운동 도감'}</a>
    <span>https://example.test/#match=${marker}</span>`
  // Insert screen-specific boundaries only after the last navigation.
  if (extra) box.insertAdjacentHTML('beforeend', golf ? `
    <section id="membership">${marker}</section>
    <input id="friend-url" readonly value="https://example.test/#match=${marker}">
    <section id="friendly">
      <button data-do="friendSetup">작전 대결</button>
      <div class="friend-player"><button data-do="fieldConfirm">${marker}</button></div>
      <div class="friend-room">${marker}</div>
      <div class="friend-cover"><h3>친구와 한 라운드</h3><h3 data-amp-block>${marker}</h3></div>
      <div class="friend-table">${marker}</div>
    </section>
    <div id="online-live">${marker}</div>
    <div class="player-label">${marker}</div>
    <div class="shot-link"><b>${marker}</b></div>
    <div class="gate-title">${marker}</div>
    <section id="friendly" data-replay-game data-match="${marker}">
      <button data-do="friendPlay" data-n="1"><b><span>과감</span></b></button>
      <div data-private><button data-do="fieldRetry">${marker}</button></div>
    </section>
    <section id="tour-play">
      <button data-do="tourPutt" data-n="1">이대로 퍼트하기</button>
      <div data-private><button data-do="tourDNA">${marker}</button></div>
    </section>
    <section id="club-group"><button data-do="clubMission">이번 주 협동 · 공략 바꾸기</button></section>` : `
    <section id="accountPanel">${marker}</section>
    <form id="baroForm"><button>${marker}</button></form>
    <section id="play">${marker}</section>
    <section id="play" class="play">
      <div class="in">
        <div class="pbar"><button id="quit">나가기</button><span id="pCount">${marker}</span></div>
        <div id="pMain"><div class="fold">
          <div id="pStage">${marker}</div>
          <div class="ctrl"><button id="pause"><span>일시정지</span></button></div>
        </div></div>
        <div id="pRate">${marker}</div>
      </div>
      <div class="in res">${marker}</div>
    </section>
    <div class="home-records">${marker}</div>
    <input id="exerciseQuery" type="search" value="${marker}">
    <input type="time" step="0.001" value="${time}">`)
  document.body.append(box)
  return box
}
"""


def add_probe(page, *, extra=False):
    return page.evaluate_handle(INSERT, [GOLF, PUBLIC_LABEL, PRIVATE, CARD, WORKOUT_TIME, extra])


def b64json(value):
    value = value.replace("-", "+").replace("_", "/")
    return json.loads(base64.b64decode(value + "=" * (-len(value) % 4)))


def check_key(value):
    assert sha256(value.encode()).hexdigest() == KEY_DIGEST, "Wrong Amplitude project"


class Receiver:
    def __init__(self, *, guest=False, linked=False, capture_guest=False, remote_light=False, heatmaps=False, min_ms=0,
                 production=False, remote_mask=False):
        self.guest = guest
        self.capture = not guest or capture_guest
        self.remote_light = remote_light
        # The project adds its own mask and block selectors to the local ones.
        self.remote_mask = remote_mask
        # The projects' current public settings, as live-config.mjs reads them.
        self.production = production
        heatmaps = heatmaps or production
        self.scope = ("guest" if guest else "member") + ("_linked" if linked else "_app")
        self.events = []
        self.totals = {"counters": Counter(), "guestCounters": Counter()}
        self.heatmaps = heatmaps
        self.min_ms = min_ms
        self.interactions = []
        self.pages = []
        self.page_markers = []
        self.frames = []
        self.snapshot = set()
        self.additions = set()
        self.changes = set()
        self.calls = []
        self.experiment_loads = 0
        self.errors = []
        # Anonymous notice requests and flag evaluations are kept apart from
        # participation traffic, so "no calls" still means no participation data.
        self.notice_calls = []
        self.notices = []
        self.held = []
        self.flag_users = []
        # v66 resends a page's failed rows from the next page. Count each
        # insert_id once, as Amplitude does, and note which page a session
        # was first seen on.
        self.page_loads = 0
        self.first_seen = {}
        self.by_insert = {}
        self.resent = 0

    @staticmethod
    def inspect_node(node, seen):
        if node["type"] == 3:
            seen.add(node["textContent"])
        if node.get("tagName") == "input" and node["attributes"].get("type") == "range":
            seen.add(("range", node["attributes"].get("value")))
        for child in node.get("childNodes", ()):
            Receiver.inspect_node(child, seen)

    def intercept(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.scheme + "://" + url.netloc == ORIGIN and url.path.startswith(SCOPE):
            path = (ROOT / (unquote(url.path[len(SCOPE):]) or "index.html")).resolve()
            if request.resource_type == "document" and request.frame.parent_frame is None:
                self.page_loads += 1
            if not path.is_relative_to(ROOT) or ".git" in path.parts or not path.is_file():
                route.abort()
            elif GOLF and path.name == "guest-entry-api.js":
                route.fulfill(content_type="text/javascript", body="""
                    export async function recordVisit(key, valid) {
                        if (!valid() || !/^[a-f0-9]{32}$/.test(key)) throw Error('invalid receipt')
                        window.guestRegistrations = (window.guestRegistrations || 0) + 1
                        return true
                    }
                """)
            elif not self.guest and path.name == "portfolio.js":
                route.fulfill(body=path.read_text() + PROBE, content_type="text/javascript")
            else:
                route.fulfill(path=path)
            return

        # Fail closed. Nothing in this test ever calls route.continue_() or route.fetch().
        headers = {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, GET",
                   "Access-Control-Allow-Headers": request.headers.get("access-control-request-headers", "*")}
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        data = request.post_data_buffer or b""
        if request.headers.get("content-encoding") == "gzip":
            data = gzip.decompress(data)
        payload = json.loads(data) if data else None
        anonymous = request.url == ENDPOINT and all(
            e["event_properties"].get("identity_scope") == "anonymous" for e in payload["events"])
        wire = unquote(request.url) + json.dumps(request.headers) + json.dumps(payload)
        assert not any(value in wire for value in (PRIVATE, MEMBER, CARD, WORKOUT_TIME, "SyntheticGolfer391")), \
            "Sensitive fixture data or source UID in request"
        if request.url == "https://firestore.googleapis.com/v1/projects/golfer-maker-mvp/databases/(default)/documents:commit":
            assert request.method == "POST" and "referer" not in request.headers
            assert not {"authorization","cookie"} & set(request.headers)
            assert set(payload) == {"writes"} and payload["writes"]
            assert len({write["update"]["name"].rsplit("/", 1)[0] for write in payload["writes"]}) == 1, \
                "Keep guest writes independent of the existing daily total"
            for write in payload["writes"]:
                assert set(write) == {"update", "updateMask", "updateTransforms"}
                assert set(write["update"]) == {"name"} and write["updateMask"] == {"fieldPaths": []}
                match = re.fullmatch(
                    r"projects/golfer-maker-mvp/databases/\(default\)/documents/pilotTotals/" +
                    APP + r"/days/\d+/(counters|guestCounters)/((?:event|action|screen|view|content|reach|visit|jobtap|jobview|jobarea)_[A-Za-z0-9_]+|guest_(?:new_browser|returning_browser|retained_d1|retained_d7|retained_d28))",
                    write["update"]["name"])
                assert match, "Unexpected metric or destination"
                if match[2].startswith("guest_"):
                    assert match[1] == "guestCounters"
                assert GOLF or not match[2].startswith(("jobtap_", "jobview_", "jobarea_"))
                delta = int(write["updateTransforms"][0]["increment"]["integerValue"])
                assert 1 <= delta <= 500
                assert write["updateTransforms"] == [{"fieldPath":"count", "increment":{"integerValue":str(delta)}}]
                self.totals[match[1]][match[2]] += delta
            return route.fulfill(json={}, headers=headers)
        # The only reviewed occurrence is the top-level member HTTP V2 user_id.
        expected = len(payload["events"]) if request.url == ENDPOINT and not self.guest and not anonymous else 0
        assert unquote(wire).count(EMAIL) == expected, "Unexpected member email outside Analytics user_id"
        # The denied head bundle can be fetched before participation. Only
        # this exact static script is separate from participation requests.
        tag = re.fullmatch(r"https://cdn\.amplitude\.com/script/([a-f0-9]{32})\.experiment\.js", request.url)
        if tag:
            check_key(tag.group(1))
            assert request.resource_type == "script" and request.method == "GET" and not data
            assert "referer" not in request.headers
            self.experiment_loads += 1
            return route.fulfill(content_type="text/javascript", headers=headers, body="""
                window.webExperiment = {
                    isStub: true, trackEvent() {},
                    setConsentStatus(status) { this.isStub = status !== 'granted' }
                }
            """)
        (self.notice_calls if anonymous else self.calls).append(url.hostname)
        result = {}
        if request.url == "https://cdn.amplitude.com/engagement-browser/prod/index.min.js.gz":
            # engagement.py exercises the complete SDK lifecycle.
            assert request.resource_type == "script" and request.method == "GET"
            return route.fulfill(body="/* isolated */", content_type="text/javascript", headers=headers)
        if request.url.startswith(CONFIG):
            assert request.method == "GET"
            check_key(url.path.split("/")[-1])
            # Leave sample rate at the app default to test the local 100% setting.
            result = {"configs": {"sessionReplay": {"sr_sampling_config": {"capture_enabled": self.capture}}}}
            if self.production:
                return route.fulfill(json={"configs": {"sessionReplay": {
                    "sr_interaction_config": {"batch": False, "enabled": True},
                    "sr_privacy_config": {"maskAttributes": [], "maskSelector": [], "blockSelector": [], "unmaskSelector": [],
                                          "defaultMaskLevel": "light", "urlMaskLevels": []},
                    "sr_sampling_config": {"sample_rate": 1, "capture_enabled": True},
                }}}, headers=headers)
            if self.min_ms:
                result["configs"]["sessionReplay"]["sr_sampling_config"]["min_session_duration_ms"] = self.min_ms
            if self.heatmaps or not self.capture:
                result["configs"]["sessionReplay"]["sr_interaction_config"] = {"enabled": True, "batch": True}
            if self.heatmaps:
                result["configs"]["sessionReplay"]["sr_privacy_config"] = {"maskSelector": [".remote-mask"]}
            if self.remote_light:
                result["configs"]["sessionReplay"]["sr_privacy_config"] = {"defaultMaskLevel": "light"}
            if self.remote_mask:
                result["configs"]["sessionReplay"]["sr_privacy_config"] = {
                    "maskSelector": [".remote-mask"], "blockSelector": [".remote-block"]}
        elif request.url == ENDPOINT:
            assert request.method == "POST"
            check_key(payload["api_key"])
            assert "referer" not in request.headers
            assert set(payload) == {"api_key", "events"} and 1 <= len(payload["events"]) <= 16, \
                (sorted(payload), [e["event_type"] for e in payload.get("events", [])])
            if len(payload["events"]) > 1:
                # Batched exposures, or the notice steps a joining member or declined browser held.
                held = all(e["event_type"] in NOTICE and e["event_properties"].get("screen_id") == "pilot_notice"
                           and e["event_properties"].get("identity_scope") != "anonymous" for e in payload["events"])
                # Or a previous page's failed rows, resent when the next page's session starts.
                resent = not anonymous and all(
                    self.first_seen.get(e["session_id"], self.page_loads) < self.page_loads for e in payload["events"])
                assert held or resent or all(e["event_type"] in BATCHED for e in payload["events"]), \
                    [(e["event_type"], e["session_id"], e["event_id"]) for e in payload["events"]]
                if not resent:
                    assert len({(e["session_id"], e["device_id"]) for e in payload["events"]}) == 1
            fields = {"device_id", "session_id", "time", "insert_id", "event_id", "app_version", "event_type", "event_properties"}
            for event in payload["events"]:
                if anonymous:
                    self.check_notice(event, fields)
                    continue
                name = event["event_type"]
                sdk = {"library"} if name in STANDARD and "library" in event else set()
                # Reject IPs and requests to infer location, including retries and held rows.
                assert set(event) - {"user_agent", "language"} == \
                    (fields if self.guest else fields | {"user_id"}) | sdk | {"platform"}
                assert event["platform"] == "Web" and "ip" not in event["event_properties"]
                assert event.get("user_agent", "Mozilla/5.0").startswith("Mozilla/5.0") and len(event.get("user_agent", "")) <= 512
                assert re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}", event.get("language", "en"))
                if event["event_properties"].get("screen_id") == "pilot_notice":
                    self.check_held(event)
                if sdk:
                    assert LIBRARY.fullmatch(event["library"]) and name != "[Amplitude] Page Viewed"
                if name in STANDARD:
                    extra = set(event["event_properties"]) - COMMON
                    assert extra <= STANDARD[name], (name, extra - STANDARD[name])
                elif name not in DEFINED and name not in NOTICE:
                    # Native experiment and guide signals. engagement.py checks their fields.
                    assert name in {"$exposure", "$impression"} or name.startswith("[Guides-Surveys] "), name
                assert event["app_version"] == APP_VERSION and "app_version" not in event["event_properties"]
                if self.guest:
                    assert "user_id" not in event, "Guest linked to an account"
                else:
                    assert event["user_id"] == EMAIL
                assert event["event_properties"]["service"] == SERVICE
                assert event["event_properties"]["identity_scope"] == self.scope
                if "entry_context" in event["event_properties"]:
                    assert event["event_type"] == "service_opened"
                    assert event["event_properties"]["entry_context"] == "pilot_start"
                assert event["session_id"] > 0 and event["device_id"]
                assert type(event["event_id"]) is int and event["event_id"] > 0
                prior = self.by_insert.get(event["insert_id"])
                if prior is not None:
                    assert prior == event, ("A resent event changed", prior, event)
                    self.resent += 1
                    continue
                self.by_insert[event["insert_id"]] = event
                self.first_seen.setdefault(event["session_id"], self.page_loads)
                self.events.append(event)
            result = {"code": 200, "events_ingested": len(payload["events"])}
        elif request.url.startswith(UPLOAD):
            assert self.capture, "Replay uploaded despite a remote kill switch"
            assert "referer" not in request.headers
            root = ORIGIN + SCOPE
            paths = ("daily weekly tasks training tour_hub tour_setup tour_play online_list arena_hub arena_setup golf_directory friends clubhouse shot putt near trip_near lesson play_styles swing_studio shop guide activity story" if GOLF else
                     "exercises tour closet round routine exercise_demo workout_controls")
            public = {root, *(root + view for view in paths.split())}
            header = request.headers.get("x-client-url")
            assert header is None or (self.heatmaps and header in public)
            assert request.method == "POST"
            check_key(request.headers["authorization"].removeprefix("Bearer "))
            params = parse_qs(url.query)
            link = params["device_id"][0] + "/" + params["session_id"][0]
            if params["type"] == ["interaction"]:
                assert self.heatmaps and payload["version"] == 1
                assert link in {e[REPLAY_ID] for e in self.properties("replay_started")}
                for event in payload["events"]:
                    assert event["type"] in {"click", "scroll"} and event["pageUrl"] in public
                    assert event["viewportWidth"] and event["viewportHeight"]
                    self.interactions.append(event)
                return route.fulfill(json={}, headers=headers)
            assert params["type"] == ["replay"]
            if payload["version"] == 1:
                assert float(request.headers["x-client-sample-rate"]) == 1
                assert request.headers["x-client-version"] == "1.55.6"
            else:
                assert payload["version"] == 2  # pagehide beacon
            for raw in payload["events"]:
                frame = json.loads(raw) if isinstance(raw, str) else raw
                self.frames.append((link, frame["type"]))
                if frame["type"] in {4, 6}:
                    data = frame["data"]
                    if frame["type"] == 6:
                        assert self.heatmaps and data["plugin"] == "amplitude/url-tracking@1"
                        data = data["payload"]
                        assert data["title"] == "" and data["type"] == "url-change-event"
                    assert data["href"] == "about:blank" or (self.heatmaps and data["href"] in public)
                    self.pages.append(data["href"])
                    self.page_markers.append((frame["timestamp"], data["href"]))
                if frame["type"] == 2:
                    self.inspect_node(frame["data"]["node"], self.snapshot)
                elif frame["type"] == 3 and frame["data"]["source"] == 0:
                    for add in frame["data"]["adds"]:
                        self.inspect_node(add["node"], self.additions)
                    self.changes.update(text["value"] for text in frame["data"]["texts"])
                elif frame["type"] == 3 and frame["data"]["source"] == 5:
                    self.changes.add(("input", frame["data"]["text"]))
        elif url.hostname in FLAG_HOSTS:
            # Flags evaluate in memory for an assignment ID. No cookie, page URL or email.
            assert request.method == "GET" and "cookie" not in request.headers and "referer" not in request.headers
            check_key(request.headers["authorization"].removeprefix("Api-Key "))
            if url.hostname == "flag.lab.amplitude.com":
                assert url.path == "/sdk/v2/flags"
                return route.fulfill(json=[], headers=headers)
            assert url.path == "/sdk/v2/vardata" and request.headers["x-amp-exp-track"] == "no-track"
            assert "pilot-autocapture-stop" in b64json(request.headers["x-amp-exp-flag-keys"])
            user = b64json(request.headers["x-amp-exp-user"])
            assert set(user) <= {"device_id", "user_id", "library", "user_properties"} and user["device_id"], user
            assert user.get("user_properties", {}) == {} and user["library"].startswith("experiment-js-client/")
            if self.guest:
                assert "user_id" not in user
            else:
                assert re.fullmatch(r"[a-f0-9]{64}", user["user_id"]), "Flags need the assignment ID"
            self.flag_users.append(user)
            return route.fulfill(json={}, headers=headers)
        else:
            self.errors.append("unexpected host or path " + str(url.hostname))
            route.abort()
            return
        route.fulfill(json=result, headers=headers)

    def check_notice(self, event, fields):
        """A first-visit notice step uses a random page ID and no user ID."""
        assert self.guest, "Notice counted for a member"
        assert set(event) == fields and event["app_version"] == APP_VERSION
        assert event["session_id"] > 0 and type(event["event_id"]) is int and event["event_id"] > 0
        name, props = event["event_type"], event["event_properties"]
        assert name in NOTICE, name
        base = {"service": SERVICE, "schema_version": 1, "screen_id": "pilot_notice",
                "visitor_type": "anonymous", "identity_scope": "anonymous"}
        assert all(props.get(key) == value for key, value in base.items()), props
        assert props["display_mode"] in ("browser", "standalone") and props["entry_type"] in ("sms_link", "unmarked")
        rest = {k: v for k, v in props.items() if k not in base and k not in ("display_mode", "entry_type")}
        assert set(rest) == NOTICE[name], (name, rest)
        if name == "[Amplitude] Page Viewed":
            assert rest["[Amplitude] Page URL"] == ORIGIN + SCOPE + "pilot_notice"
        else:
            assert all(value in NOTICE_VALUES[key] for key, value in rest.items()), rest
        # v66: a participation that follows continues this device and session.
        self.notices.append(event)

    def check_held(self, event):
        """A member's or declined browser's notice step, sent once it joined, under its session."""
        name, props = event["event_type"], event["event_properties"]
        assert name in NOTICE, name
        assert props["service"] == SERVICE and props["schema_version"] == 1
        assert props["visitor_type"] == ("guest" if self.guest else "member")
        rest = {k: v for k, v in props.items() if k not in COMMON}
        assert set(rest) == NOTICE[name], (name, rest)
        if name == "[Amplitude] Page Viewed":
            assert rest["[Amplitude] Page URL"] == ORIGIN + SCOPE + "pilot_notice"
        else:
            assert all(value in NOTICE_VALUES[key] for key, value in rest.items()), rest
        assert REPLAY_ID not in props, "No replay exists for a held notice"
        assert not any(e["device_id"] == event["device_id"] and e["event_type"] == "service_opened" and
                       e["event_id"] < event["event_id"] for e in self.events), "Notice step after the launch"
        self.held.append(event)

    def notice_types(self):
        return {e["event_type"] for e in self.notices}

    def properties(self, event_type):
        return [e["event_properties"] for e in self.events if e["event_type"] == event_type]


def until(page, condition, reason):
    deadline = monotonic() + 30
    while not condition():
        if monotonic() > deadline:
            raise AssertionError(reason)
        page.wait_for_timeout(50)


def dismiss_signup_guide(page):
    """Explicitly continue as a guest after participation, leaving the grant untouched."""
    if not GOLF:
        return
    guide = page.locator('#popup[open] #signup-guide')
    guide.get_by_role('button', name="게스트로 계속하기").tap(timeout=7000)
    guide.wait_for(state="hidden")


class ConsentForm:
    """Drive the real guest or member form without granting permission from a test hook."""

    def __init__(self, page):
        self.page = page
        self.dialog = page.locator('#consent-center[open]')
        self.settings = page.locator('[data-do="settings"]' if GOLF else '#settingsLink')
        self.launcher = page.locator('#popup [data-do="usageInfo"]' if GOLF else '#baroUsage')
        self.all = self.dialog.locator('[data-choice="all"]')
        self.stats, self.replay, self.engage, self.marketing, self.link = (
            self.dialog.locator(f'[data-choice="{purpose}"]')
            for purpose in ("stats", "replay", "engage", "marketing", "link")
        )
        self.required = [self.step("terms"), self.stats, self.replay, self.engage, self.marketing, self.link]

    def step(self, name):
        return self.dialog.locator(f'[data-consent="{name}"]')

    def open_settings(self):
        self.settings.tap()
        if not GOLF:
            self.page.locator('#accountOpen').tap()
            self.page.locator('#baroEmail').fill(PRIVATE + '@example.test')
        self.open()

    def open(self):
        self.launcher.tap()
        self.check_dialog()

    def review(self):
        # Detailed analytics is optional for guests. Exercise the real settings
        # dialog and its controls without generating unrelated navigation taps.
        if not self.dialog.is_visible():
            self.page.evaluate("window.ConsentCenter.open()")

    def check_dialog(self):
        self.review()
        self.dialog.wait_for()
        assert self.dialog.evaluate("el => !!el.closest('.amp-private')")
        self.check_width()

    def check_unselected(self):
        self.check_dialog()
        assert all(item.is_visible() for item in self.required)
        assert self.all.is_visible() and not self.dialog.locator('input:checked').count()
        assert not self.dialog.locator('[data-choice="both"],[data-choice*=":"]').count()
        assert self.step("accept").is_disabled() and self.step("decline").is_enabled()
        assert self.step("age").is_visible() and self.step("overseas").is_visible()
        text = self.dialog.inner_text()
        assert all(item in text for item in ["시범 서비스", "미국", "Amplitude", "14세", "1년", "30일", "가상 광고", "팝업"])
        # Third notice: public button text, device, browser, language and network disclosure; never typed text.
        assert all(item in text for item in ["공개 버튼의 글자", "직접 입력한 글은 보내지 않아요", "분석 이벤트에 접속 IP는 넣지 않아요"])
        details = self.dialog.locator(".cc-transfer details").text_content()
        assert all(item in details for item in ["기기 종류·운영체제·브라우저·언어", "통신 과정에서 수신 서버가 접속 IP", "최대 7일"])
        # A guest's consent lasts up to 30 days in this browser. A member's follows the account.
        assert ("최대 30일" in details) == ("로그인 이메일" not in text)
        anonymous, deferred = self.step("anonymous"), self.step("deferred")
        assert anonymous.count() + deferred.count() == 1
        assert "누른 곳의 종류" in (anonymous if anonymous.count() else deferred).inner_text()
        if anonymous.count():
            assert "저장하지 않는 임시 번호로 보내요" in anonymous.inner_text()
            assert "같은 번호로 이 화면부터 이어서 기록" in anonymous.inner_text()
        else:
            assert "참여할 때만 함께 보내요" in deferred.inner_text()
        self.check_blocked()

    def check_blocked(self):
        assert not self.step("close").is_visible()
        self.page.keyboard.press("Escape")
        assert self.dialog.is_visible() and self.dialog.evaluate("el => el.matches(':modal')")

    def decline(self):
        self.step("decline").tap()
        self.step("back").wait_for()
        assert not self.step("accept").is_visible() and not self.dialog.locator('[role="alert"]:visible').count()
        self.check_deletion_request()
        self.check_blocked()

    def check_deletion_request(self):
        self.check_width()
        link = self.dialog.locator('a.cc-delete')
        assert link.is_visible() and "자동으로 삭제되지 않아요" in self.dialog.inner_text()
        service = "골퍼 메이커" if GOLF else "바로얼라인"
        url = urlsplit(link.get_attribute("href"))
        assert url.scheme == "mailto" and url.path == "dannyhos@naver.com" and not url.netloc and not url.fragment
        # The literal service name is the only variable. No participant, device or receipt data.
        assert parse_qs(url.query, strict_parsing=True, keep_blank_values=True) == {
            "subject": [service + " 분석 기록 삭제 요청"],
            "body": [service + "의 기존 이용 통계와 세션 리플레이 삭제를 요청합니다. 본인 확인 방법과 처리 결과를 알려 주세요."],
        }
        # Exercise the tap without handing the draft off to a mail application.
        link.evaluate("el => el.addEventListener('click', e => e.preventDefault(), {once: true})")
        link.tap()
        assert self.dialog.is_visible()

    def back(self):
        self.step("back").tap()
        self.check_unselected()

    def check_settings(self):
        self.check_dialog()
        self.check_deletion_request()
        for item in self.required + [self.step("age"), self.step("overseas")]:
            assert item.is_checked() and item.is_disabled()
        assert self.step("close").is_visible() and self.step("decline").is_enabled()

    def check_width(self):
        assert self.dialog.evaluate("""el => el.scrollWidth <= el.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth""")

    def prepare(self):
        self.review()
        self.all.tap()
        assert all(item.is_checked() for item in self.required)
        assert not self.step("overseas").is_checked() and not self.step("age").is_checked()
        assert self.step("accept").is_disabled()
        self.step("age").tap()
        assert self.step("accept").is_disabled()
        self.step("overseas").tap()
        assert self.step("accept").is_enabled()

    def save(self):
        self.prepare()
        self.finish("accept")

    def finish(self, action):
        self.step(action).tap()
        self.dialog.wait_for(state="hidden")

    def leave_settings(self):
        self.page.locator('#popup .dialog-head [data-do="close"]' if GOLF else '#sheetBody > .close').tap()
        if not GOLF:
            self.settings.tap()


def exercise(browser):
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(heatmaps=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(ORIGIN + SCOPE)
    page.evaluate("document.fonts.ready")
    # Restore a member who had allowed all previously available purposes.
    # Returning members must also see the pilot terms without any auto-grant.
    page.evaluate("""([uid, peer, project]) => {
        window.__member = uid
        localStorage.setItem('portfolio.joined.v3.' + peer + '.' + uid, project)
        const golf = typeof GolfPortfolio !== 'undefined'
        if (golf) localStorage.setItem('gm-session', uid)
        const app = golf ? 'golf' : 'baro'
        const config = golf ? GolfPortfolio.config : window.BaroConfig.amplitude
        localStorage.setItem('portfolio.choice.v3.' + uid, JSON.stringify({
            golf: 0, baro: 0, link: false, [app]: 7, projects: {[app]: 'US:' + config.projectKey},
            time: Date.now(), version: '20261216', revision: 0, dirty: false, age: true, overseas: true
        }))
        __client.activate()
    }""", [MEMBER, PEER, PEER_PROJECT])
    ui = ConsentForm(page)
    ui.check_unselected()
    assert page.evaluate("__client.choice().pending && __client.choice().paired && !__client.choice().guest")
    assert "이메일" in ui.dialog.inner_text() and "사용자 ID" in ui.dialog.inner_text()
    ui.decline()
    assert page.evaluate("__client.choice().pending && !__client.consent()")
    ui.back()
    button = page.locator('[data-do="induction"]' if GOLF else '#settingsLink')
    close = page.locator('.induction-tools [data-do="close"]' if GOLF else '#settingsLink')
    action = "do:induction" if GOLF else "id:settingsLink"
    screen = "creator" if GOLF else "home"
    panel = "induction" if GOLF else "settings"

    def check_path(*views):
        def screen_ids(name):
            return [p["screen_id"] for p in receiver.properties(name)]
        until(page, lambda: len(screen_ids("screen_viewed")) >= len(views)
              and len(screen_ids("screen_exited")) >= len(views) - 1, "Missing screen transition")
        assert screen_ids("screen_viewed") == list(views)
        assert screen_ids("screen_exited") == list(views[:-1]), "Expected the screen that was left"

    def open_panel():
        button.tap()
        page.locator('.induction-tools' if GOLF else '#settingsPanel').wait_for()

    def close_panel():
        close.tap()
        page.locator('.induction-tools' if GOLF else '#settingsPanel').wait_for(state="hidden")

    add_probe(page)
    assert receiver.experiment_loads == 1
    assert page.evaluate("""experimentConfig.consentOptions.consentRequired === true &&
        experimentConfig.consentOptions.consentStatus === 'denied' && webExperiment.isStub === true""")
    assert not receiver.calls, "Network traffic before consent"
    ui.save()
    assert page.evaluate("app => __client.choice()[app] === 15 && !__client.choice().link", APP)
    assert page.evaluate("peer => __client.choice()[peer] === 0", PEER)
    check_path(screen)
    # The first settings transition can hide a protected screen before the
    # local Replay SDK has initialized. Wait for actual capture on the home view.
    until(page, lambda: any(t == 2 for _, t in receiver.frames), "SDK did not upload a full snapshot")
    assert {PUBLIC_LABEL, ("range", "37")} <= receiver.snapshot, "Missing readable controls in member snapshot"
    open_panel()
    check_path(screen, panel)
    until(page, lambda: receiver.properties("control_activated"), "Missing tap event")
    assert len(receiver.properties("service_opened")) == 1
    assert receiver.properties("service_opened")[0]["entry_context"] == "pilot_start"
    taps = receiver.properties("control_activated")
    assert len(taps) == 1 and taps[0]["action_id"] == action and taps[0]["screen_id"] == screen
    close_panel()
    check_path(screen, panel, screen)
    add_probe(page)
    open_panel()
    check_path(screen, panel, screen, panel)
    until(page, lambda: any(REPLAY_ID in p for p in receiver.properties("control_activated")),
          "No event linked to replay")
    # Simulate switching away. The SDK flushes pending mutations on blur.
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    until(page, lambda: any(t == 3 for _, t in receiver.frames), "SDK did not upload incremental events")
    links = {key for key, _ in receiver.frames}
    assert len(links) == 1 and len(receiver.properties("replay_started")) == 1
    assert len(receiver.properties("service_opened")) == 1, "Duplicate page launch"
    for event in receiver.events:
        props = event["event_properties"]
        if REPLAY_ID in props:
            assert props[REPLAY_ID] in links
            assert props[REPLAY_ID] == f'{event["device_id"]}/{event["session_id"]}'
    assert len({e["insert_id"] for e in receiver.events}) == len(receiver.events)
    assert page.evaluate("email => !JSON.stringify([localStorage, sessionStorage]).includes(email)", EMAIL)

    close_panel()
    assert page.evaluate("__client.choice().save({golf: 0, baro: 0, link: false})")
    ui.check_unselected()
    count = len(receiver.calls)
    assert not page.evaluate("__client.record('service_opened')")
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    page.wait_for_timeout(350)
    assert len(receiver.calls) == count, "Traffic after withdrawal"
    assert page.evaluate("typeof ProductReplay === 'object' && !Object.keys(ProductReplay.properties()).length")

    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    page.evaluate("marker => history.replaceState(null, '', '?invite=' + marker + '#match=' + marker)", PRIVATE)
    ui.save()
    open_panel()
    until(page, lambda: len(receiver.calls) > count, "Expected a sanitized event at a private URL")
    page.wait_for_timeout(350)
    assert set(receiver.calls[count:]) - FLAG_HOSTS == {"api2.amplitude.com"}, "Replay started on a private URL"
    assert REPLAY_ID not in receiver.events[-1]["event_properties"]
    assert receiver.events[-1]["device_id"] != receiver.events[0]["device_id"], "Consent reused an old session"
    page.evaluate("window.__member = null; __client.reset()")
    count = len(receiver.calls)
    close_panel()
    assert not page.evaluate("__client.record('service_opened')")
    page.wait_for_timeout(200)
    assert len(receiver.calls) == count, "Traffic after logout"
    assert receiver.experiment_loads == 1, "Unexpected second Web Experiment script"
    assert not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified consent, isolated HTTP V2, screen transitions, taps, masked replay, private URL and logout")


def competition_replay(page, receiver):
    """Inspect real UI mutations. Inject only the transport and synthetic match data."""
    stage = (ROOT / "analytics/stages/duels.js").read_text(encoding="utf-8")
    page.route("**/assets/arena-api.js", lambda route: route.fulfill(path=ROOT / "analytics/stages/arena-api.js"))
    page.locator('.induction-tools [data-do="close"]').tap()
    # v66: your own stats, record, balance and sharing choices are readable game
    # state. Other players, their records and account areas stay hidden.
    readable = {
        "stats": "#player-stats .ps-condition strong",
        "ghost:hub": ".ghost-record b",
        "arena:lobby": ".ar-balance",
        "directory:published": "#golf-publication .gd-check small",
    }
    shown = set()
    for scenario, protected in [
        ("stats", None),
        ("social", ".rival-compare td b"),
        ("arena:rivals", ".lounge-rival h3"),
        ("directory:browse", "#golf-results .gd-row"),
        ("directory:contact", "#golf-results [data-do=golfContact]"),
        ("directory:operator", "#golf-operator li"),
        ("directory:visits", "#golf-visit-list li"),
        ("directory:basic", "#golf-profile .gd-person"),
        ("directory:quick", "#golf-profile tbody td"),
        ("directory:published", None),
        ("ghost:hub", None),
        ("ghost:setup", "#ghost-opponent"),
        ("ghost:result", "#ghost-board .tv-table strong"),
        ("arena:lobby", None),
        ("arena:invited", "#arena-detail .ar-cover small"),
        ("arena:setup", "#arena-setup .ar-cover h3 span"),
        ("arena:ranks", ".ar-board td"),
    ]:
        page.evaluate(stage, scenario)
        if scenario == "social":
            page.locator("[data-do=socialPlayer]").tap()
        if scenario == "directory:basic":
            page.locator("#golf-results [data-do=golfPlayer]").tap()
        if scenario == "directory:operator":
            page.locator("#golf-operator summary").tap()
            assert page.locator("#golf-operator li").is_visible()
        if scenario == "directory:published":
            for selector in ("#golf-share-stats", "#golf-share-ghost"):
                target = page.locator(selector)
                assert not target.evaluate("el => !!el.closest('[data-amp-block],[data-private],.amp-private')")
                target.tap()
        if scenario in readable:
            marker = "GameState" + str(len(shown))
            page.locator(readable[scenario]).first.evaluate("(node, marker) => node.textContent = marker", marker)
            shown.add(marker)
        # The receiver rejects the marker anywhere in an HTTP or Replay payload.
        if protected:
            page.locator(protected).first.evaluate("(node, marker) => node.textContent = marker", PRIVATE)
        if scenario == "directory:browse":
            page.locator("#golf-query").fill(PRIVATE)
            page.locator("#golf-query").press("Enter")
        page.wait_for_timeout(100)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    public = {"전체 스탯", "공개 대결 열기", "초대 거절", "결과별 코인 변화", "최종 순위", "실력 비슷한 순"}
    until(page, lambda: public <= {s.strip() for s in receiver.additions if isinstance(s, str)},
          "Missing public labels in arena replay")
    until(page, lambda: shown <= {s.strip() for s in receiver.additions | receiver.changes if isinstance(s, str)},
          "Own game state is hidden in the replay")
    print(SERVICE, "verified personal stats, rivals, discovery, ghost and arena masking with readable controls")


def golf_participation_recovery(browser):
    """Exercise the production entry point with real consent UI and only local routes."""
    saved = None
    for fault in ("controls", "storage", "returning", "network"):
        context = browser.new_context(service_workers="block", viewport={"width": 360, "height": 740},
                                      has_touch=True, is_mobile=True, storage_state=saved if fault == "returning" else None)
        receiver = Receiver(guest=True, capture_guest=True)
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        if fault in ("controls", "returning"):
            page.route("**/vendor/amplitude/consent.js", lambda route: route.abort(), times=1)
        elif fault == "storage":
            page.add_init_script("""if (window === top && !sessionStorage.retry) {
                sessionStorage.retry = 'yes'
                Object.defineProperty(window, 'localStorage', {
                    get() { throw new DOMException('Storage unavailable', 'SecurityError') }
                })
            }""")
        else:
            page.route("**/*.amplitude.com/**", lambda route: route.abort())
        page.goto(ORIGIN + SCOPE)
        ui = ConsentForm(page)
        if fault != "network":
            paused = page.locator("#participation-recovery[open]")
            paused.wait_for()
            page.evaluate("document.documentElement.style.fontSize = '140%'")
            page.keyboard.press("Escape")
            assert paused.evaluate("el => el.matches(':modal.amp-private') && el.scrollWidth <= el.clientWidth")
            assert not page.locator("[data-do=begin], #schedule [data-do=training]").count()
            assert not page.evaluate("usage.consent() || usage.deliveryReady() || usage.replayEnabled() || usage.engagementEnabled()")
            assert paused.locator("#participation-exit").get_attribute("href") == "vendor/amplitude/privacy.html#rights"
            page.evaluate(RETURN)
            page.wait_for_timeout(300)
            assert not receiver.calls and not receiver.errors, (fault, receiver.calls, receiver.errors)
            with page.expect_navigation():
                page.tap("#participation-retry")
        if fault != "returning":
            ui.check_unselected()
            assert not receiver.calls
            assert not receiver.notices and not receiver.notice_calls
            ui.save()
        if fault == "controls":
            page.locator("#popup[open] #signup-guide").wait_for()
            saved = context.storage_state()
        assert page.evaluate("usage.consent()")
        if fault != "network":
            until(page, lambda: receiver.properties("replay_started"), "Missing Replay after recovery")
            assert len(receiver.properties("service_opened")) == 1 and not receiver.properties("control_activated")
            assert receiver.properties("service_opened")[0].get("entry_context") == (
                None if fault == "returning" else "pilot_start")
        if fault == "returning":
            assert not page.locator("#popup[open] #signup-guide").count()
        else:
            dismiss_signup_guide(page)
        page.tap("[data-do=begin]")
        page.locator("#schedule [data-do=training]").wait_for()
        if fault == "returning":
            ui.open_settings()
            ui.check_settings()
            ui.decline()
            assert not page.evaluate("usage.consent() || usage.deliveryReady()")
        assert not receiver.errors, (fault, receiver.errors)
        context.close()
    print(SERVICE, "verified participation recovery, returning guest withdrawal and analytics outage")


def golf_member_welcome(browser):
    """A separate guest season reloads into a new account before member consent."""
    context = browser.new_context(service_workers="block", viewport={"width": 360, "height": 740},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver()
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    # Keep production identity and consent binding. Replace only Firebase.
    page.route("**/assets/portfolio.js", lambda route: route.fulfill(path=ROOT / "assets/portfolio.js"))
    page.route("**/assets/arena-api.js", lambda route: route.fulfill(
        content_type="text/javascript", body="export const touchDirectory = async () => true"))
    page.route("**/assets/members-api.js", lambda route: route.fulfill(content_type="text/javascript", body="""
        export const ready = async () => localStorage.getItem('gm-session'), localAccount = ready
        export const sameAccount = uid => uid === localStorage.getItem('gm-session'), verifiedMember = sameAccount
        export const verifiedEmail = uid => sameAccount(uid) ? 'verified+profile@example.test' : null
        export const getProfile = async uid => ({uid, nickname:'테스트', number:'12345678', changes:0, accepts:true})
        export const readSave = async () => null, watchSocial = () => () => {}
        export const readConsent = async () => JSON.parse(sessionStorage.receipt || 'null')
        export async function saveConsent(head, value, since) {
            await new Promise(resolve => { window.confirmReceipt = resolve })
            const receipt = { ...value, since, revision: head + 1, time: Date.now() }
            sessionStorage.receipt = JSON.stringify(receipt)
            return receipt
        }
    """))
    page.add_init_script("""if (window === top && !localStorage.getItem('gm-session')) {
        const uid = %s
        localStorage.setItem('gm-session', uid)
        sessionStorage.setItem('gm-welcome', JSON.stringify({uid, at: Date.now()}))
    }""" % json.dumps(MEMBER))
    page.goto(ORIGIN + SCOPE)
    ui = ConsentForm(page)
    until(page, lambda: page.evaluate("!!MemberView.profile() && !MemberView.updating()"),
          "Member profile did not finish loading")
    assert not page.locator("#popup[open]").count(), "Welcome card obscured required member consent"
    ui.check_unselected()
    assert not receiver.calls
    ui.save()
    until(page, lambda: page.evaluate("typeof window.confirmReceipt === 'function'"),
          "Member receipt callback missing")
    page.locator("#popup[open] .member-welcome").wait_for()
    assert not page.evaluate("usage.deliveryReady()") and not receiver.calls
    page.evaluate("window.confirmReceipt()")
    until(page, lambda: receiver.properties("signup_completed") and receiver.properties("membership_activated")
          and receiver.properties("member_card_viewed"),
          "Missing verified welcome")
    page.reload()
    until(page, lambda: len(receiver.properties("service_opened")) >= 2, "Member did not resume")
    assert [p.get("entry_context") for p in receiver.properties("service_opened")] == ["pilot_start", None]
    until(page, lambda: page.evaluate("!!MemberView.profile() && !MemberView.updating()"),
          "Member profile did not finish loading")
    assert not page.locator("#popup[open] .member-welcome").count()
    assert len(receiver.properties("signup_completed")) == 1
    assert len(receiver.properties("membership_activated")) == len(receiver.properties("member_card_viewed")) == 1
    assert not receiver.properties("membership_created") and not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified member consent before welcome, delayed receipt and one activation across reload")


def daily_guest_totals(browser):
    """Validate the secondary guest breakdown without enabling personal analytics."""
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(ORIGIN + SCOPE)
    trial = "[data-do=trialShot]" if GOLF else "#trialQuick"
    page.locator(trial).first.wait_for()
    assert not page.locator("#consent-center[open]").count()
    assert not page.evaluate("localStorage.getItem('portfolio.guest.v5')")
    offer = ".guest-participation" if GOLF else "#guestAnalysis"
    page.locator(offer).wait_for()
    all_counts, guest = receiver.totals["counters"], receiver.totals["guestCounters"]

    def finish(visit):
        page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        until(page, lambda: guest["event_page_exited"] == visit and
              guest["guest_new_browser"] == 1,
              "Guest counter stream incomplete")
        assert not all_counts, "Guest totals were also written into member counters"
        assert guest["event_page_open"] == visit and guest["event_first_open"] == 1

    page.wait_for_timeout(400)
    page.tap(trial)
    page.locator("#near-hit" if GOLF else "#trialPause").wait_for()
    page.wait_for_timeout(400)
    finish(1)
    assert guest["event_ui_clicked"] == guest["action_do_trialShot" if GOLF else "action_id_trialQuick"] == 1
    assert guest["event_practice_started" if GOLF else "event_trial_started"] == 1
    for prefix, event in (("view_", "control_viewed"), ("content_", "content_viewed"), ("screen_", "screen_viewed")):
        assert sum(v for k, v in guest.items() if k.startswith(prefix)) == guest["event_" + event] > 0

    page.reload()
    page.locator(trial).first.wait_for()
    finish(2)
    before = guest.copy()
    page.reload()
    page.tap("[data-do=settings]" if GOLF else "#settingsLink")
    preference = page.locator("[data-product-totals]")
    assert preference.is_checked()
    preference.uncheck()
    # The settings screen changes the URL on Baro Align. Reopen the public entry.
    page.goto(ORIGIN + SCOPE)
    page.locator(trial).first.wait_for()
    assert not page.locator(offer).is_visible()
    page.tap(trial)
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    page.wait_for_timeout(450)
    assert guest == before and not all_counts, "Totals sent with aggregation turned off"
    assert not receiver.calls and not receiver.notice_calls and not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified guest-only counts, first open, impressions, local opt-out and no direct analytics")


def guest_entry(browser, query="", standalone=False):
    # Follow a real first visit from the public route. No patched identity or SDK
    # hooks, and the receiver terminates every request locally.
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    sms = query == "?via=sms"
    private = bool(query and not sms)
    # Check the projects' current settings (plain visit), the app defaults (home
    # screen) and an explicit remote light policy without heatmaps (SMS).
    continued = not query and not standalone
    receiver = Receiver(guest=True, capture_guest=True, remote_light=sms, production=continued)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    base = ORIGIN + SCOPE
    if standalone:
        page.add_init_script(STANDALONE)
    if private:
        page.add_init_script(f"localStorage.setItem('{SERVICE}.analytics.v3.declined', '20261216')")
    elif sms:
        config = ROOT / ("assets/portfolio.js" if GOLF else "vendor/account/config.js")
        key = re.search(r"projectKey: '([a-f0-9]{32})', region: 'US'", config.read_text())[1]
        check_key(key)
        app = "golf" if GOLF else "baro"
        # rrweb creates helper iframes after consent. Seed only the main page,
        # or Playwright would overwrite the fresh decision with this old one.
        page.add_init_script(f"""if (window === top) localStorage.setItem('portfolio.guest.v4', JSON.stringify({{
            golf: 0, baro: 0, link: false, ['{app}']: 15, projects: {{'{app}': 'US:{key}'}},
            time: Date.now(), version: 'guest-20261216-v5', age: true, overseas: true,
            until: {{'{app}': Date.now() + 7200000}}
        }}))""")
    page.goto(base + query)
    page.evaluate("document.fonts.ready")
    ui = ConsentForm(page)
    if continued:
        page.locator(".guest-participation" if GOLF else "#guestAnalysis").first.tap()
        ui.dialog.wait_for()
    ui.check_unselected()
    assert not receiver.calls and page.url == base + query
    assert not receiver.notices and not receiver.notice_calls
    assert ui.all.evaluate("""input => {
        const target = input.closest('label') || input
        const b = target.getBoundingClientRect()
        return b.top >= 0 && b.bottom <= innerHeight &&
            target.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2))
    }"""), "First opt-in is hidden or covered"
    ui.prepare()
    if private:
        # A local prompt still runs on a private address. Preserve the link and
        # never start Replay or engagement on that URL, even with full consent.
        for item in ui.required + [ui.step("age"), ui.step("overseas")]:
            item.tap()
            assert ui.step("accept").is_disabled()
            if item in ui.required:
                assert not ui.all.is_checked()
            item.tap()
            assert ui.step("accept").is_enabled()
    if not private:
        add_probe(page)
    if GOLF:
        assert not page.evaluate("window.guestRegistrations || localStorage.getItem('gm.guest-entry.v1')")
        assert "익명 방문" in ui.dialog.inner_text()
    assert not receiver.calls, "Traffic while only drafting consent"
    assert not receiver.notices and not receiver.calls
    ui.finish("accept")
    until(page, lambda: any(e["event_type"] == "pilot_notice_decided" for e in receiver.held), "Deferred choice missing")
    assert [e["event_properties"]["decision"] for e in receiver.held if e["event_type"] == "pilot_notice_decided"] == ["accepted"]
    assert {"all","age","overseas"} <= {e["event_properties"]["choice_id"] for e in receiver.held
                                      if e["event_type"] == "pilot_notice_choice_changed"}
    choice = page.evaluate("JSON.parse(localStorage.getItem('portfolio.guest.v5'))")
    if GOLF:
        # Playwright's wait_for_function may evaluate a string inside the page,
        # which Chrome can reject under the production script-src policy.
        until(page, lambda: page.evaluate("window.guestRegistrations === 1"),
              "Expected exactly one guest registration after accepting")
        assert page.evaluate("Object.keys(JSON.parse(localStorage.getItem('gm.guest-entry.v1')))") == ["end"]
    assert choice["version"] == "guest-20261219-v6" and choice[APP] == 15
    assert choice[PEER] == 0 and not choice["link"] and "device" not in choice
    assert PEER not in choice["projects"] and PEER not in choice["until"] and list(choice["devices"]) == [APP]
    assert choice["until"][APP] - choice["time"] == 30 * 86400000
    until(page, lambda: receiver.properties("service_opened"), "Missing guest launch")
    opened = next(e for e in receiver.events if e["event_type"] == "service_opened")
    assert opened["device_id"] == choice["devices"][APP]
    if private:
        # A declined browser held its notice steps and sends them with this session.
        expected = ["all", "age", "overseas"]
        for target in ["terms", "stats", "replay", "engage", "marketing", "link", "age", "overseas"]:
            expected.extend([target, target])
        expected.append("accept")
        until(page, lambda: len(notice_clicks(receiver.held)) >= len(expected) and
              {"pilot_notice_viewed", "pilot_notice_decided"} <= {e["event_type"] for e in receiver.held},
              "Missing held notice steps")
        assert notice_clicks(receiver.held) == expected
        assert {(e["device_id"], e["session_id"]) for e in receiver.held} == {(opened["device_id"], opened["session_id"])}
    else:
        assert not receiver.notices and receiver.held
        assert {(e["device_id"], e["session_id"]) for e in receiver.held} == {(opened["device_id"], opened["session_id"])}
        assert opened["event_id"] > max(e["event_id"] for e in receiver.held)
    assert receiver.properties("service_opened")[0]["entry_context"] == "pilot_start"
    assert page.evaluate("!JSON.stringify([localStorage, sessionStorage]).includes('pilot_start')")
    if private:
        until(page, lambda: receiver.properties("screen_viewed"), "Missing sanitized event")
        page.wait_for_timeout(350)
        assert page.url == base + query
        # Flag evaluation sends no address, so the stop switch also covers this page.
        assert set(receiver.calls) - FLAG_HOSTS == {"api2.amplitude.com"} and not receiver.errors
        assert all(event["event_properties"]["entry_type"] == "unmarked" for event in receiver.events)
        context.close()
        return
    until(page, lambda: receiver.properties("screen_viewed"), "Missing first guest screen")
    assert page.url == base
    assert receiver.properties("screen_viewed")[0]["screen_id"] == ("signup_guide" if GOLF else "home")
    assert not receiver.properties("control_activated"), "Consent controls must remain private"
    until(page, lambda: any(t == 2 for _, t in receiver.frames) and receiver.properties("replay_started"),
          "Missing guest capture with remote recording enabled")
    link = opened["device_id"] + "/" + str(opened["session_id"])
    assert {key for key, _ in receiver.frames} == {link}
    # Recording starts after joining. Neither the notice nor its pre-grant
    # snapshots are part of the product replay.
    assert "시범 서비스 테스트 참여" not in {t.strip() for t in receiver.snapshot if isinstance(t, str)}
    shown = lambda: receiver.snapshot | receiver.additions
    until(page, lambda: {PUBLIC_LABEL, ("range", "37")} <= shown(), "Missing readable controls in guest snapshot")
    if GOLF:
        assert len(receiver.properties("signup_guide_viewed")) == 1
        dismiss_signup_guide(page)
        until(page, lambda: receiver.properties("signup_guide_dismissed") and
              receiver.properties("screen_viewed")[-1]["screen_id"] == "creator", "Missing creator after guide")
    first_control = page.locator('[data-do=induction]' if GOLF else 'a[href="#exercises"]')
    label = first_control.inner_text().strip()
    assert label
    until(page, lambda: label in shown(), "The actual first control is unreadable in Replay")
    first_control.tap()
    until(page, lambda: len(receiver.properties("screen_viewed")) == (3 if GOLF else 2), "Missing first navigation")
    assert len(receiver.properties("service_opened")) == len(receiver.properties("session_started")) == 1
    if GOLF:
        assert [s["screen_id"] for s in receiver.properties("screen_viewed")] == ["signup_guide", "creator", "induction"]
        later, action = receiver.properties("control_activated")
        assert later["action_id"] == "do:memberGuideLater" and later["screen_id"] == "signup_guide"
        assert later[REPLAY_ID] == action[REPLAY_ID]
    else:
        action, = receiver.properties("control_activated")
    assert action["action_id"] == ("do:induction" if GOLF else "route:exercises")
    assert len({e["device_id"] for e in receiver.events}) == 1
    for event in receiver.events:
        props = event["event_properties"]
        assert props["visitor_type"] == "guest" and props["entry_type"] == ("sms_link" if sms else "unmarked")
        assert "user_id" not in event and "via=" not in json.dumps(event)
    assert action[REPLAY_ID] in {key for key, _ in receiver.frames}
    probe = add_probe(page, extra=True)
    # Exercise rrweb's characterData mutation path, independently of added nodes.
    # Changing a private sibling in the same batch must not expose its contents.
    probe.evaluate("""(box, [label, marker]) => {
        box.querySelector('button b').firstChild.data = label
        box.querySelector('[data-private] span').firstChild.data = marker + 'Updated'
        for (const input of box.querySelectorAll('input')) {
            if (input.type === 'range') input.value = '64'
            else if (input.type !== 'time') input.value += '1'
            input.dispatchEvent(new Event('input', {bubbles: true}))
        }
    }""", [CHANGED_LABEL, PRIVATE])
    page.wait_for_timeout(150)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    until(page, lambda: {CHANGED_LABEL, ("input", "64")} <= receiver.changes,
          "Missing public text mutation or slider adjustment")
    next_control = page.locator('.induction-tools [data-do="close"]' if GOLF else '#savedOnly')
    expected = {next_control.inner_text().strip(), PUBLIC_LABEL, ("range", "37")}
    if GOLF:
        expected.update({"친구와 한 라운드", "작전 대결", "과감", "이대로 퍼트하기", "이번 주 협동 · 공략 바꾸기"})
        assert not {"결과 확정", "다시 치기", "코스 변경", "골프 DNA"} & receiver.additions
    else:
        expected.update({"나가기", "일시정지"})
    assert expected <= receiver.additions, "Replay lost public controls added after navigation"
    if GOLF and sms:
        competition_replay(page, receiver)
    launched = int(standalone and "standalone_opened" in DEFINED)
    assert len(receiver.properties("standalone_opened")) == launched, "Wrong display mode"
    if "session_resumed" in DEFINED:
        page.evaluate(RETURN)
        until(page, lambda: receiver.properties("session_resumed"), "Missing return to the session")
        page.wait_for_timeout(250)
        assert len(receiver.properties("session_resumed")) == 1
        assert len(receiver.properties("session_started")) == 1, "A short break started a new session"
        assert len({(e["device_id"], e["session_id"]) for e in receiver.events}) == 1
    if not query and not standalone:
        page.reload()
        until(page, lambda: len(receiver.properties("service_opened")) >= 2, "Guest did not resume")
        assert [p.get("entry_context") for p in receiver.properties("service_opened")] == ["pilot_start", None]
    assert not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified pilot guest entry, first action and return",
          "SMS" if sms else "home screen" if standalone else "plain")


def guest_controls(browser, legacy):
    # Keep both the production identity provider and the app's actual preferences
    # controls. The mock project disables Replay despite opting in on this device.
    context = browser.new_context(service_workers="block", viewport={"width": 320, "height": 568},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True, linked=legacy == 3)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    if GOLF:
        page.add_init_script("localStorage.setItem('golfer-maker-large-text', 'on')")
    # Both old formats represent a valid local grant, for the previous terms only.
    config = ROOT / ("assets/portfolio.js" if GOLF else "vendor/account/config.js")
    key = re.search(r"projectKey: '([a-f0-9]{32})', region: 'US'", config.read_text())[1]
    check_key(key)
    if legacy == 2:
        old = f"'US:{key}:replay'"
    else:
        app = 'golf' if GOLF else 'baro'
        old = f"""JSON.stringify({{
            golf: 0, baro: 0, link: false, ['{app}']: 7, projects: {{'{app}': 'US:{key}'}},
            time: Date.now(), version: '20261216', revision: 0, dirty: false, age: true, overseas: true
        }})"""
        # A valid, independent grant exists already on the other app.
        # The real UI in this app must not expand, renew or remove it.
        page.add_init_script(f"""if (window === top) localStorage.setItem('portfolio.guest.v5', JSON.stringify({{
            golf: 0, baro: 0, link: false, ['{PEER}']: 15, projects: {{'{PEER}': '{PEER_PROJECT}'}},
            time: Date.now(), version: 'guest-20261219-v6', age: true, overseas: true,
            until: {{'{PEER}': Date.now() + 7200000}}, devices: {{'{PEER}': '{uuid.uuid4()}'}}
        }}))""")
    page.add_init_script(f"sessionStorage.setItem('{SERVICE}.analytics.v{legacy}.visit', {old})")
    page.goto(ORIGIN + SCOPE)
    ui = ConsentForm(page)
    ui.check_unselected()
    assert not receiver.calls, "Legacy consent was reused"
    if legacy == 2:
        ui.decline()
        page.reload()
        ui.check_unselected()
        assert not receiver.calls and not receiver.errors
        context.close()
        return
    def choice():
        return page.evaluate("JSON.parse(localStorage.getItem('portfolio.guest.v5'))")

    expires = choice()["until"][PEER]
    ui.decline()
    assert not receiver.notices and not receiver.held, "Refusal sent"
    assert not receiver.calls, "Traffic after refusing or opening a deletion draft"
    assert choice()[PEER] == 15 and not choice()["link"]
    ui.back()
    ui.save()
    shared = choice()
    assert shared["link"] and shared[APP] == shared[PEER] == 15
    assert shared["until"][PEER] == expires
    until(page, lambda: receiver.properties("service_opened"), "Guest could not enable analytics")
    until(page, lambda: "sr-client-cfg.amplitude.com" in receiver.calls, "Guest could not enable replay")
    page.wait_for_timeout(450)
    assert not receiver.properties("replay_started") and not receiver.frames
    assert len(receiver.properties("service_opened")) == 1
    assert receiver.properties("service_opened")[0]["entry_context"] == "pilot_start"
    assert {e["device_id"] for e in receiver.events} == {shared["device"]}
    assert len({(e["device_id"], e["session_id"]) for e in receiver.events}) == 1
    assert not receiver.properties("control_activated"), "Changes in consent controls were tracked"
    assert all(REPLAY_ID not in e["event_properties"] for e in receiver.events)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if GOLF:
        dismiss_signup_guide(page)
        page.locator('[data-do="begin"]').tap()
    ui.open_settings()
    ui.check_settings()
    ui.finish("close")
    ui.open()
    ui.check_settings()
    ui.decline()
    count = len(receiver.calls)
    ui.back()
    after = choice()
    assert after[APP] == 0 and after[PEER] == 15 and not after["link"] and "device" not in after
    assert after["until"] == {PEER: expires} and after["projects"] == {PEER: PEER_PROJECT}
    page.wait_for_timeout(250)
    assert len(receiver.calls) == count and not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified guest opt-in, remote disable and withdrawal at 320px")


def transport_burst(browser, guest):
    """Hold more than one Fetch keepalive budget during real foreground taps."""
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = Receiver(guest=guest, capture_guest=True, remote_light=True, heatmaps=True)
        held = []
        holding = False

        def handle(route):
            if holding and route.request.url == ENDPOINT and route.request.method == "POST":
                held.append(route)
            else:
                receiver.intercept(route)

        context.route("**/*", handle)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        # Compare attempts to the actual HTTP receiver. A rejected fetch may
        # never reach Playwright's router. Keep only synthetic insertion IDs.
        page.add_init_script("""(() => {
          const original = window.fetch
          window.attempts = new Set()
          window.fetch = (url, options) => {
            if (url === 'https://api2.amplitude.com/2/httpapi' && options?.body) {
              for (const e of JSON.parse(options.body).events) window.attempts.add(e.insert_id)
            }
            return original.call(window, url, options)
          }
        })()""")
        page.goto(ORIGIN + SCOPE)
        if not guest:
            page.evaluate("""([uid,golf])=>{
                window.__member = uid
                if (golf) localStorage.setItem('gm-session', uid)
                __client.activate()
            }""", [MEMBER, GOLF])
        ui = ConsentForm(page)
        ui.check_unselected()
        assert not receiver.calls
        ui.save()
        until(page, lambda: receiver.properties("replay_snapshot_sent"), "No full snapshot before burst")
        if GOLF:
            if guest:
                dismiss_signup_guide(page)
            page.tap("[data-do=begin]")
            page.tap("[data-do=schedule]")
            tabs = ["[data-do=weekTab]", "[data-do=dayTab]"]
        else:
            tabs = ["#tabs [data-r=exercises]", "#tabs [data-r=home]"]
        page.wait_for_timeout(500)
        holding = True
        for step in range(8):
            page.tap(tabs[step % 2])
            page.wait_for_timeout(225)
        page.wait_for_timeout(1300)
        holding = False
        attempted = set(page.evaluate("Array.from(window.attempts)"))
        size = sum(len(route.request.post_data_buffer) for route in held)
        for route in held:
            receiver.intercept(route)
        until(page, lambda: attempted <= {e["insert_id"] for e in receiver.events + receiver.notices},
              "Missing burst events")
        assert size > 65536, "Pressure test no longer crosses the browser limit"
        delivered = [e["insert_id"] for e in receiver.events]
        assert len(set(delivered)) == len(delivered) and not receiver.errors
        assert len(receiver.properties("control_activated")) >= 8
        print("PASS burst", "guest" if guest else "member", len(attempted), "unique events,", size, "bytes")


def notice_clicks(steps):
    return [e["event_properties"]["notice_target"] for e in sorted(steps, key=lambda e: e["event_id"])
            if e["event_type"] == "pilot_notice_clicked"]


def check_notice_clicks(ui, receiver):
    """Both paths must preserve one classified click per user gesture, before its outcome."""
    page, dialog = ui.page, ui.dialog
    # Exercise native link clicks without opening a separate browser tab.
    dialog.evaluate("""el => {
        for (const type of ['click', 'auxclick'])
            el.addEventListener(type, e => { if (e.target.closest('a')) e.preventDefault() })
    }""")
    title = dialog.locator("#cc-title")
    title.evaluate("el => { el.click(); el.setAttribute('data-private', '') }")
    title.tap()  # Neither the programmatic click nor this private tap may count.
    title.evaluate("el => el.removeAttribute('data-private')")
    title.tap()
    page.touchscreen.tap(2, 2)
    ui.step("accept").tap(force=True)  # A disabled native button has no click event.
    dialog.locator('a[href$="#terms"]').first.click(button="middle")
    dialog.locator('a[href$="#privacy"]').first.tap()
    dialog.locator('a[href$="#marketing"]').tap()
    dialog.locator("summary").tap()
    dialog.locator('a[href$="#transfer"]').tap()
    dialog.locator("summary").press("Enter")
    dialog.locator(".cc-all small").tap()  # The label forwards a second trusted click.
    assert ui.all.is_checked()
    for item in ui.required:
        item.tap()
    ui.prepare()
    expected = ["other", "background", "accept", "policy", "policy", "policy", "details", "transfer", "details",
                "all", "terms", "stats", "replay", "engage", "marketing", "link", "all", "age", "overseas"]
    assert not receiver.notices and not receiver.notice_calls and not receiver.held
    assert not receiver.calls, "Premature participation traffic"
    ui.finish("accept")
    steps = receiver.held
    until(page, lambda: len(notice_clicks(steps)) > len(expected) and
          any(e["event_type"] == "pilot_notice_decided" for e in steps), "Missing notice click or decision")
    assert notice_clicks(steps) == expected + ["accept"], notice_clicks(steps)
    assert [e["event_properties"]["missing_count"] for e in steps if e["event_type"] == "pilot_notice_blocked_tap"] == [8]
    ordered = sorted(steps, key=lambda e: e["event_id"])
    assert [e["event_type"] for e in ordered[-2:]] == ["pilot_notice_clicked", "pilot_notice_decided"]
    assert not receiver.properties("ui_clicked"), "Notice clicks leaked into ordinary app analytics"


def sdk_autocapture(browser, guest):
    """Official SDK plugins run in memory and reach HTTP V2 only through the reviewed sender."""
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = Receiver(guest=guest, capture_guest=True, remote_mask=True)
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.set_default_timeout(30000)
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(ORIGIN + SCOPE)
        if not guest:
            page.evaluate("""([uid,golf])=>{
                window.__member = uid
                if (golf) localStorage.setItem('gm-session', uid)
                __client.activate()
            }""", [MEMBER, GOLF])
        ui = ConsentForm(page)
        ui.check_unselected()
        assert not receiver.notices and not receiver.notice_calls
        check_notice_clicks(ui, receiver)

        def standard(name):
            return [e for e in receiver.events if e["event_type"] == "[Amplitude] " + name]

        until(page, lambda: standard("Page Viewed"), "Missing SDK page view")
        until(page, lambda: receiver.flag_users, "Flags were not evaluated")
        if not guest:
            # A member's notice steps wait for the decision, then join its first session.
            until(page, lambda: {"pilot_notice_viewed", "pilot_notice_decided"} <= {e["event_type"] for e in receiver.held},
                  "Missing a member's held notice steps")
            opened = next(e for e in receiver.events if e["event_type"] == "service_opened")
            assert {(e["device_id"], e["session_id"]) for e in receiver.held} == {(opened["device_id"], opened["session_id"])}
            assert all(e["user_id"] == EMAIL for e in receiver.held)
        else:
            opened = next(e for e in receiver.events if e["event_type"] == "service_opened")
            assert {(e["device_id"], e["session_id"]) for e in receiver.held} == {(opened["device_id"], opened["session_id"])}
        if GOLF:
            if guest:
                dismiss_signup_guide(page)
            page.tap("[data-do=begin]")
            page.tap("[data-do=schedule]")
        else:
            page.tap("#tabs [data-r=exercises]")
        until(page, lambda: standard("Element Clicked") and receiver.properties("control_activated"),
              "Missing SDK click next to the app tap")
        # v66: a public control's own copy rides on its click, without the parts a replay
        # hides (the project's own selectors included) or the page does not draw.
        until(page, lambda: receiver.properties("replay_started"), "Replay did not start under the project's policy")
        # A replay records undrawn copy as it is, so that copy is not the private marker.
        page.evaluate("""marker => {
            const span = (attrs, text) => ' <span ' + attrs + '>' + text + '</span>'
            const b = document.createElement('button')
            b.id = 'text-probe'
            b.innerHTML = '공개 <span style="display:contents">문구</span>' +
                ['data-amp-block', 'class="remote-mask"', 'class="remote-block"'].map(attrs => span(attrs, marker)).join('') +
                ['style="display:none"', 'style="visibility:hidden"', 'hidden'].map(attrs => span(attrs, 'UndrawnCopy')).join('')
            b.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647'
            ;(document.querySelector('dialog[open]') || document.body).append(b)
        }""", PRIVATE)
        page.tap("#text-probe")
        until(page, lambda: any(e["event_properties"].get("[Amplitude] Element Text") == "공개 문구"
                                for e in standard("Element Clicked")), "Missing public button text")
        page.evaluate("document.getElementById('text-probe').remove()")
        for click in standard("Element Clicked"):
            text = click["event_properties"].get("[Amplitude] Element Text")
            assert text is None or (0 < len(text) <= 255 and not re.search(r"@|https?://|\d{6,}", text)), text
        # Rapid taps on one public spot.
        spot = page.evaluate("""() => {
            const el = [...document.querySelectorAll('h1,h2,h3')].find(h => {
                const b = h.getBoundingClientRect()
                return b.width && b.height && b.top >= 0 && b.bottom <= innerHeight &&
                    !h.closest('[data-private],.amp-private,form,dialog') &&
                    document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === h
            })
            if (!el) return null
            const b = el.getBoundingClientRect()
            return [b.x + b.width / 2, b.y + b.height / 2]
        }""")
        assert spot, "No public heading to tap"
        for _ in range(6):
            page.mouse.click(*spot)
            page.wait_for_timeout(40)
        # A failed same-app request keeps only its path.
        page.evaluate("u => fetch(u).catch(() => 0)", ORIGIN + SCOPE + "missing.json?token=" + PRIVATE + "#t=" + PRIVATE)
        # Block the main thread from a page task, well past the 100 ms threshold.
        page.evaluate("""() => setTimeout(() => {
            const end = performance.now() + 600
            while (performance.now() < end) {}
        })""")
        until(page, lambda: standard("Rage Click"), "Missing rage click")
        until(page, lambda: standard("Network Request"), "Missing failed request")
        until(page, lambda: standard("Main Thread Block"), "Missing main thread block")
        page.evaluate(RETURN)
        until(page, lambda: standard("Web Vitals"), "Missing web vitals on hide")

        # Zoning never reports a private area. Keep the participation settings
        # in view past the exposure time, close them, then end the zoning page
        # with a same-document address change.
        if GOLF and page.locator('#popup[open] .dialog-head [data-do="close"]').count():
            page.locator('#popup[open] .dialog-head [data-do="close"]').tap()
        ui.open_settings()
        page.wait_for_timeout(700)
        before = len(receiver.properties("ui_clicked")), len(receiver.notices), len(receiver.held)
        ui.dialog.locator("summary").tap()
        ui.finish("close")
        page.wait_for_timeout(150)
        assert before == (len(receiver.properties("ui_clicked")), len(receiver.notices), len(receiver.held)), \
            "Participation settings must stay private"
        ui.leave_settings()
        page.wait_for_timeout(400)
        zones = len(standard("Viewport Content Updated"))
        page.evaluate("""() => {
            const here = location.href
            history.replaceState(history.state, '', '#zoning-check')
            history.replaceState(history.state, '', here)
        }""")
        until(page, lambda: len(standard("Viewport Content Updated")) > zones, "No zoning flush after the settings")
        exposed = [p for e in standard("Viewport Content Updated") for p in e["event_properties"].get("[Amplitude] Element Exposed", [])]
        assert exposed and not [p for p in exposed if re.search(r"consent-center|accountPanel|membership|member-intro|golf-operator|participation-recovery|baro[A-Z]", p)], exposed

        for event in standard("Page Viewed"):
            props = event["event_properties"]
            assert props["[Amplitude] Page URL"] == ORIGIN + SCOPE + ("" if props["screen_id"] == "home" else props["screen_id"])
        # A tap that opens the next screen keeps the screen and time of the tap.
        taps = [(e["event_properties"]["screen_id"], e["time"]) for e in receiver.events if e["event_type"] == "control_activated"]
        for click in standard("Element Clicked"):
            props = click["event_properties"]
            if props.get("[Amplitude] Element Text") == "공개 문구":
                continue  # The unregistered probe button above has no app tap.
            assert any(screen == props["screen_id"] and abs(time - click["time"]) <= 50 for screen, time in taps), \
                ("SDK click moved to another screen", props["screen_id"], taps)
            assert props["[Amplitude] Page URL"] == ORIGIN + SCOPE + ("" if props["screen_id"] == "home" else props["screen_id"])
        failed = standard("Network Request")[0]["event_properties"]
        assert failed["[Amplitude] URL"] == ORIGIN + SCOPE + "missing.json" and failed["[Amplitude] Status Code"] == 0
        for event in receiver.events:
            if event["event_type"] in STANDARD and event["event_type"] != "[Amplitude] Page Viewed":
                assert LIBRARY.fullmatch(event.get("library", "")), event["event_type"]
            assert "user_id" not in event if guest else event["user_id"] == EMAIL
        # Nothing of the analytics or flag SDK survives in this browser. The
        # existing Replay build keeps only its start time and remote settings.
        left = page.evaluate("""async () => ({
            storage: [...Object.keys(localStorage), ...Object.keys(sessionStorage)]
                .filter(k => /^(AMP|EXP|amp-exp|amp_)|amplitude/i.test(k) && !/^AMP_(SR_START|remote_config)_/.test(k)),
            cookie: document.cookie.split(';').map(c => c.trim()).filter(c => /^(AMP|amp_)/i.test(c)),
            // Firebase keeps its own sign-in state once the account panel opens.
            databases: ((await indexedDB.databases?.()) || []).map(d => d.name)
                .filter(n => !['firebaseLocalStorageDb', 'firebase-heartbeat-database'].includes(n)),
        })""")
        assert left == {"storage": [], "cookie": [], "databases": []}, left
        assert not [e for e in receiver.events if e["event_type"] == "$exposure"], "Exposure without an assignment"
        assert len({e["insert_id"] for e in receiver.events}) == len(receiver.events) and not receiver.errors, receiver.errors
        print(SERVICE, "verified official SDK autocapture", "guest" if guest else "member",
              sorted({e["event_type"] for e in receiver.events if e["event_type"] in STANDARD}))


def heatmap_layouts(browser):
    """Check the actual mobile coordinates sent after changing scroll roots."""
    base = ORIGIN + SCOPE
    with browser.new_context(service_workers="block", viewport={"width": 390, "height": 680},
                             has_touch=True, is_mobile=True, reduced_motion="reduce") as context:
        receiver = Receiver(guest=True, capture_guest=True, heatmaps=True)
        context.route("**/*", receiver.intercept)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda error: receiver.errors.append(str(error)))
        page.goto(base)
        ConsentForm(page).save()
        until(page, lambda: receiver.properties("replay_started"), "No mobile recorder")
        page.evaluate("document.fonts.ready")

        def settled():
            page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")

        def clicks(view):
            return [e for e in receiver.interactions if e["type"] == "click" and e["pageUrl"] == base + view]

        def check_tap(selector, view, scroller=None):
            target = page.locator(selector).first
            target.scroll_into_view_if_needed()
            settled()
            box = target.bounding_box()
            x, y = round(box["x"] + box["width"] / 2), round(box["y"] + box["height"] / 2)
            offset = page.locator(scroller).evaluate("el => el.scrollTop") if scroller else 0
            page.touchscreen.tap(x, y)
            until(page, lambda: clicks(view), "No tap on " + selector)
            event, = clicks(view)
            assert abs(event["x"] - x) <= 1 and abs(event["y"] - y - offset) <= 1, selector

        if GOLF:
            dismiss_signup_guide(page)
            page.tap("[data-do=begin]")
            page.locator("[data-do=lesson]").first.evaluate("el => el.scrollIntoView({block:'center'})")
            check_tap("[data-do=lesson]", "", "#game-scroll")
            check_tap("#popup .lesson-option", "lesson", "#popup")
            page.tap("#popup .dialog-head [data-do=close]")
            page.tap("[data-do=near]")
            check_tap("#near-more", "near")
            page.tap("#popup .dialog-head [data-do=close]")
            page.tap(".story-pin")
            page.tap("#popup [data-do=pickDream][data-field=trip]")
            page.tap("#popup [data-do=storyPlay]")
            page.tap("#popup [data-do=tripShot]")
            check_tap("#near-more", "trip_near", "#popup")
        else:
            # Reproduce the alternative golf layouts without requiring earned
            # balls, a completed round or a live tournament in this test.
            page.evaluate("""() => {
                const el = document.createElement('section')
                el.id = el.className = 'golf'
                el.innerHTML = '<div class="gin ghome" style="height:1100px"></div>' +
                    '<div class="gdlg"><button>Confirm</button></div>'
                document.body.append(el)
                el.scrollTop = 180
            }""")
            check_tap("#golf .gdlg button", "tour")
            tour = page.locator("#golf")
            tour.evaluate("""el => el.innerHTML = '<div class="gin play-g noball"><button>Return</button></div>'""")
            check_tap("#golf button", "round")
            for result in ("gfin", "gholeres", "gcres", "gpick"):
                tour.evaluate("""(el, result) => el.innerHTML = '<div class="gin ' + result + '"><button>Exit</button></div>'""", result)
                settled()
                page.tap("#golf button")
            tour.evaluate("el => el.remove()")
            # Since 8.28 the routine title and gear note are public in Replay.
            # The reasons, which can quote body-check results, stay hidden.
            until(page, lambda: any("가지 동작" in text for text in receiver.snapshot | receiver.additions
                                    if isinstance(text, str)), "Public routine title missing from Replay")
            check_tap("#view [data-routine]", "")
            sheet = page.locator("#sheetBody")
            sheet.locator("ul.why").evaluate(
                "(list, marker) => list.append(Object.assign(document.createElement('li'), {textContent: marker}))",
                PRIVATE)
            sheet.evaluate("""el => {
                el.querySelector('[data-sh=opt]').open = true
                el.scrollTop = 210
            }""")
            assert sheet.evaluate("el => el.scrollTop") > 0
            check_tap("#sheetBody .stick [data-start]", "routine")
            settled()
            assert not page.locator("#pRate").is_visible()
            for _ in range(30):
                if page.locator("#pRate").is_visible():
                    break
                last_step = page.evaluate("Date.now()")
                page.tap("#next")
            assert page.locator("#pRate").is_visible()
            # Without the real pause button the rating auto-advances after 8 s.
            # A slow flush would then legitimately report the next workout.
            page.tap("#rateHold")
            page.locator("#rateHold").wait_for(state="detached")
            settled()
            # A final flush may repeat or arrive before an earlier batch.
            # Check the recorded transition, not the last two HTTP arrivals.
            def entered_rating():
                markers = receiver.page_markers
                return (any(t <= last_step and url == base + "workout_controls" for t, url in markers)
                        and any(t >= last_step and url == "about:blank" for t, url in markers))

            page.tap("#voiceBtn")
            assert page.locator("#pRate").is_visible()
        page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        until(page, lambda: receiver.properties("page_exited"), "No exit after heatmap test")
        if GOLF:
            assert len(clicks("lesson")) == 1, "Review included in quiz map"
        else:
            until(page, entered_rating, "Missing workout to rating transition")
            rating = min(t for t, url in receiver.page_markers if t >= last_step and url == "about:blank")
            assert all(url == "about:blank" for t, url in receiver.page_markers if t >= rating), \
                "Rating behind workout URL"
            assert len(clicks("tour")) == 1, "Result or avatar tap included in tour map"
            assert len(clicks("workout_controls")) == len(
                [e for e in receiver.properties("control_activated") if e["action_id"] == "id:next"]
            ) > 0, "Rating tap included in workout map"
        assert not receiver.errors, receiver.errors
        print(SERVICE, "verified mobile heatmap coordinates, screen transitions and protected surfaces")


def heatmaps(browser, *, short=False):
    base = ORIGIN + SCOPE
    context = browser.new_context(service_workers="block", viewport={"width": 390, "height": 700},
                                  has_touch=True, is_mobile=True, reduced_motion="reduce")
    receiver = Receiver(guest=True, capture_guest=True, heatmaps=True, min_ms=60000 if short else 0)
    context.route("**/*", receiver.intercept)
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    page.on("pageerror", lambda error: receiver.errors.append(str(error)))
    page.goto(base)
    ui = ConsentForm(page)
    ui.check_unselected()
    assert not receiver.calls
    ui.save()
    until(page, lambda: receiver.properties("replay_started"), "Recording missing before heatmap test")
    if GOLF:
        dismiss_signup_guide(page)
        page.tap("[data-do=begin]")
        page.locator("[data-do=schedule]").wait_for()
    def showing(view):
        screens = receiver.properties("screen_viewed")
        return screens and screens[-1]["screen_id"] == view

    until(page, lambda: showing("home"), "No home")
    # Private subtrees, remote masks and unreviewed selectors are excluded.
    page.evaluate("""marker => {
        document.title = marker
        const box = document.createElement('div')
        box.innerHTML = '<button data-private>skip</button><button class="remote-mask">remote</button><button data-amp-block>blocked</button><button>public</button>'
        box.lastChild.id = marker
        box.style = 'position:fixed;top:90px;left:40px;z-index:9999'
        box.id = 'heatmap-fixture'
        document.body.append(box)
    }""", PRIVATE)
    page.tap("#heatmap-fixture [data-private]")
    page.tap("#heatmap-fixture .remote-mask")
    page.tap("#heatmap-fixture [data-amp-block]")
    page.tap("#heatmap-fixture button:last-child")
    page.evaluate("document.querySelector('#heatmap-fixture').remove()")
    page.evaluate("""golf => {
        const box = document.createElement('div')
        box.style.height = '1300px'
        const root = golf ? document.getElementById('game-scroll') : document.body
        root.append(box)
        ;(golf ? root : window).scrollTo(0, 120)
    }""", GOLF)
    page.wait_for_timeout(200)
    initial_scroll = page.evaluate("document.getElementById('game-scroll').scrollTop" if GOLF else "scrollY")
    assert initial_scroll > 0
    routes = [("[data-do=schedule]", "daily"), ("[data-do=weekTab]", "weekly"),
              ("[data-do=dayTab]", "daily")] if GOLF else [
                  ('a[href="#exercises"]', "exercises"), ('a[href="#home"]', "home")]
    for selector, screen in routes:
        page.tap(selector)
        until(page, lambda: showing(screen), "Missing route " + screen)
    page.wait_for_timeout(200)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.wait_for_timeout(450)
    # Exercise a pending render even when the browser would normally freeze
    # the page immediately. It must not reopen the final heatmap or re-count
    # all visible controls before an actual pageshow.
    views = len(receiver.properties("control_viewed"))
    page.evaluate("""() => {
        document.body.append(document.createElement('span'))
        window.dispatchEvent(new Event('pagehide'))
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }""")
    until(page, lambda: receiver.properties("page_exited"), "Missing exit at the end of the heatmap")
    assert len(receiver.properties("control_viewed")) == views, "Exit repeated impressions"
    if short:
        page.wait_for_timeout(500)
        assert not receiver.interactions and not receiver.frames and not receiver.errors, "Minimum duration bypassed"
        context.close()
        print(SERVICE, "verified minimum recording duration also gates clicks and scroll beacons")
        return
    until(page, lambda: len(receiver.interactions) >= 2 * (len(routes) + 1), "Missing heatmap click or scroll")
    page.wait_for_timeout(120)
    clicks = [e for e in receiver.interactions if e["type"] == "click"]
    scrolls = [e for e in receiver.interactions if e["type"] == "scroll"]
    expected = [base] + [base + ("" if view == "home" else view) for _, view in routes]
    assert clicks[1]["y"] < clicks[1]["viewportHeight"], "Scroll offset added to the fixed navigation"
    assert "selector" not in clicks[0], "Unapproved element ID in heatmap"
    assert any("selector" in e for e in clicks[1:]), "Missing public control selectors"
    assert [e["pageUrl"] for e in clicks] == [base] + expected[:-1]
    assert [e["pageUrl"] for e in scrolls] == expected
    assert scrolls[0]["maxScrollY"] >= initial_scroll
    assert scrolls[-1]["maxScrollY"] < initial_scroll, "Scroll depth leaked into the next screen"
    assert [url for url in receiver.pages if url != "about:blank"] == (expected if GOLF else [base] + expected)
    assert not receiver.errors, receiver.errors
    context.close()
    print(SERVICE, "verified opt-in heatmaps, mobile taps, public URLs, per-view scroll and private exclusions")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=which("google-chrome") or which("chromium"),
                                      args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            if GOLF:
                golf_participation_recovery(chromium)
                golf_member_welcome(chromium)
            sdk_autocapture(chromium, True)
            sdk_autocapture(chromium, False)
            heatmaps(chromium)
            heatmaps(chromium, short=True)
            heatmap_layouts(chromium)
            transport_burst(chromium, True)
            transport_burst(chromium, False)
            daily_guest_totals(chromium)
            guest_entry(chromium)
            guest_entry(chromium, standalone=True)
            guest_entry(chromium, "?via=sms")
            guest_entry(chromium, "?via=sms&extra=" + PRIVATE)
            guest_controls(chromium, 2)
            guest_controls(chromium, 3)
            exercise(chromium)
        finally:
            chromium.close()
