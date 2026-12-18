"""Private, read-only Cloud Shell report. See docs/roster-report.md."""

import http.client
import json
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone


ROOT = "projects/golfer-maker-mvp/databases/(default)/documents"
GAME = ROOT + "/services/golfer-maker"
PAGE_SIZE = 100


def reader(token):
    # A common snapshot keeps membership, saves and participation consistent.
    instant = datetime.now(timezone.utc) - timedelta(seconds=3)
    snapshot = instant.isoformat(timespec="microseconds").replace("+00:00", "Z")

    def documents(collection, field):
        parent = ROOT if collection == "golfRooms" else GAME
        query = {
            "from": [{"collectionId": collection}],
            "select": {"fields": [{"fieldPath": field}]},
            "orderBy": [{"field": {"fieldPath": "__name__"}, "direction": "ASCENDING"}],
            "limit": PAGE_SIZE,
        }
        while True:
            # runQuery is a read operation. Keep the bearer off the command
            # line, and never redirect it to another host or print responses.
            conn = http.client.HTTPSConnection("firestore.googleapis.com", timeout=45)
            try:
                conn.request("POST", "/v1/" + parent + ":runQuery",
                             json.dumps({"structuredQuery": query, "readTime": snapshot}),
                             {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
                response = conn.getresponse()
                if response.status != 200:
                    raise ValueError()
                rows = json.load(response)
            finally:
                conn.close()
            if not isinstance(rows, list) or not rows:
                raise ValueError()
            count = 0
            for row in rows:
                if "error" in row or "readTime" not in row:
                    raise ValueError()
                if "document" in row:
                    doc = row.pop("document")
                    last = doc["name"]
                    directory, _, uid = last.rpartition("/")
                    if directory != f"{parent}/{collection}" or not uid:
                        raise ValueError()
                    count += 1
                    yield uid, doc.get("fields", {})
            if count < PAGE_SIZE:
                return
            query["startAt"] = {"values": [{"referenceValue": last}], "before": False}

    return documents


def report(documents):
    members = {}
    for uid, fields in documents("members", "nickname"):
        name = fields.get("nickname", {}).get("stringValue", "")
        valid = name != uid and re.fullmatch(r"[가-힣A-Za-z0-9]{2,8}", name)
        members[uid] = name if valid else "닉네임 미확인"

    players = {uid for uid, _ in documents("saves", "__name__")}
    published = {uid for uid, _ in documents("golfers", "__name__")}
    for _, fields in documents("arena", "players"):
        # The invited opponent is already in names, even before accepting.
        players.update(p["stringValue"] for p in fields["players"]["arrayValue"]["values"])
    for _, fields in documents("golfRooms", "players"):
        # Firestore cannot project only a map's keys. Ignore seat attributes.
        players.update(fields.pop("players")["mapValue"]["fields"].keys())

    lines = ["골퍼 메이커 · 운영자 전용", f"전체 회원 {len(members)}개 계정 · 닉네임 공개 {len(published & members.keys())}개"]
    for active, label in [(True, "게임 저장 또는 참가 기록 있음"), (False, "게임 저장·참가 기록 없음")]:
        group = sorted((name, uid in published) for uid, name in members.items() if (uid in players) == active)
        lines.append(f"\n{label} · {len(group)}개 계정")
        for name, public in group:
            lines.append("  " + ("공개   " if public else "비공개 ") + name)
    lines.append(f"\n회원과 연결되지 않은 기록 · {len(players - members.keys())}개 계정 (게스트 등)")
    return "\n".join(lines)


def main():
    try:
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"],
                                        text=True, stderr=subprocess.DEVNULL, timeout=90).strip()
        if not token:
            raise ValueError()
        output = report(reader(token))
    except (OSError, subprocess.SubprocessError, http.client.HTTPException, ValueError,
            TypeError, KeyError, AttributeError):
        # An incomplete response must never look like an empty roster.
        print("명단을 확인하지 못했습니다. Cloud Shell 로그인과 Firestore 읽기 권한, 연결을 확인하세요.",
              file=sys.stderr)
        return 1
    print(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
