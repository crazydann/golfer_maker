"""One-time Cloud Shell migration for previous players. See docs/duel-handles.md."""

import http.client
import json
import re
import secrets
import subprocess
import sys
import time

if __package__:
    from .roster_report import GAME, ROOT, reader
else:
    from roster_report import GAME, ROOT, reader

PROJECT = "golfer-maker-mvp"


def seats(fields, short):
    # Neither the name map nor the addressee of an unanswered invitation
    # is evidence of participation. Firestore projects the players field only.
    players = fields["players"]
    if short:
        return players["mapValue"].get("fields", {}).keys()
    return [seat["stringValue"] for seat in players["arrayValue"].get("values", [])]


def candidates(documents):
    """Take a consistent snapshot, retaining only IDs and one proof per player."""
    members = {uid for uid, _ in documents("members", "__name__")}
    members.difference_update(uid for uid, _ in documents("golfers", "__name__"))
    members.difference_update(uid for uid, _ in documents("duelKeys", "__name__"))
    reserved = set()
    for handle, fields in documents("duelOwners", "uid"):
        members.discard(fields["uid"]["stringValue"])
        reserved.add(handle[-6:])
    reserved.update(handle[-6:] for handle, _ in documents("duelHandles", "__name__"))

    evidence = {}
    for uid, _ in documents("saves", "__name__"):
        if uid in members:
            evidence[uid] = f"{GAME}/saves/{uid}"
    for collection, root in [("arena", GAME), ("golfRooms", ROOT)]:
        for room, fields in documents(collection, "players"):
            for uid in seats(fields, collection == "golfRooms"):
                if uid in members:
                    evidence.setdefault(uid, f"{root}/{collection}/{room}")
    if any(not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", uid) for uid in evidence):
        raise ValueError()
    return evidence, reserved


class Conflict(Exception):
    pass


def post(token, method, body):
    # Fixed project, database and HTTPS host. No service-account key, command
    # line token, redirects, response logging or exported member file.
    conn = http.client.HTTPSConnection("firestore.googleapis.com", timeout=45)
    try:
        conn.request("POST", f"/v1/{ROOT}:{method}", json.dumps(body),
                     {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status == 409:
            raise Conflict()
        if response.status != 200:
            raise ValueError()
        return json.load(response)
    finally:
        conn.close()


def create(name, fields):
    return {"update": {"name": name, "fields": fields}, "currentDocument": {"exists": False}}


def read_batch(rows, paths):
    # batchGet returns documents out of order. Never treat a missing response
    # (including a truncated stream) as a missing Firestore document.
    documents = {}
    for row in rows:
        if "found" in row:
            name = row["found"]["name"]
            data = row["found"].get("fields", {})
        else:
            name = row["missing"]
            data = None
        if name in documents or name not in paths:
            raise ValueError()
        documents[name] = data
    if documents.keys() != set(paths):
        raise ValueError()
    return documents


def enroll(call, uid, proof, handle):
    nickname = "버디" + handle[-6:]
    member = f"{GAME}/members/{uid}"
    public = f"{GAME}/golfers/{uid}"
    key = f"{GAME}/duelKeys/{uid}"
    owner = f"{GAME}/duelOwners/{handle}"
    card = f"{GAME}/duelHandles/{handle}"
    taken = f"{GAME}/takenNames/{nickname}"
    paths = [member, public, proof, key, owner, card, taken]
    transaction = call("beginTransaction", {"options": {"readWrite": {}}})["transaction"]
    if not transaction:
        raise ValueError()
    committed = False
    try:
        fields = ["accepts"]
        if proof != f"{GAME}/saves/{uid}":
            fields.append("players")
        docs = read_batch(call("batchGet", {
            "transaction": transaction, "documents": paths, "mask": {"fieldPaths": fields},
        }), paths)
        if docs[member] is None or docs[proof] is None or docs[public] is not None or docs[key] is not None:
            return False
        if "players" in fields and uid not in seats(docs[proof], proof.startswith(ROOT + "/golfRooms/")):
            return False
        if any(docs[path] is not None for path in [owner, card, taken]):
            raise Conflict()
        accepts = docs[member]["accepts"]["booleanValue"]
        if type(accepts) is not bool:
            raise ValueError()
        writes = [
            create(key, {"handle": {"stringValue": handle}}),
            create(owner, {"uid": {"stringValue": uid}}),
            create(card, {"nickname": {"stringValue": nickname}, "accepts": {"booleanValue": accepts}}),
        ]
        result = call("commit", {"transaction": transaction, "writes": writes})
        committed = True
        if not result.get("commitTime") or len(result["writeResults"]) != len(writes):
            raise ValueError()
        return True
    finally:
        if not committed:
            # A concurrent owner registration may already have aborted it.
            try:
                call("rollback", {"transaction": transaction})
            except (OSError, ValueError, Conflict, http.client.HTTPException):
                pass


def seed(evidence, reserved, call):
    created = 0
    for uid, proof in evidence.items():
        for attempt in range(6):
            handle = secrets.token_hex(16)
            if handle[-6:] in reserved:
                continue
            try:
                if enroll(call, uid, proof, handle):
                    created += 1
                    reserved.add(handle[-6:])
                break
            except Conflict:
                time.sleep(0.1 * 2 ** attempt)
        else:
            raise ValueError()
    return created


def gcloud(*args):
    return subprocess.check_output(["gcloud", *args], text=True, stderr=subprocess.DEVNULL,
                                   timeout=90).strip()


def main(args=None):
    args = sys.argv[1:] if args is None else args
    if args not in ([], ["--apply"]):
        print("사용법  python3 tools/seed_duel_handles.py [--apply]")
        return 0 if args in (["--help"], ["-h"]) else 2
    try:
        if gcloud("config", "get-value", "project") != PROJECT or ROOT != (
                f"projects/{PROJECT}/databases/(default)/documents") or GAME != f"{ROOT}/services/golfer-maker":
            print("Cloud Shell에서 golfer-maker-mvp 프로젝트를 선택한 뒤 다시 실행하세요.", file=sys.stderr)
            return 1
        token = gcloud("auth", "print-access-token")
        if not token:
            raise ValueError()
        evidence, reserved = candidates(reader(token))
        if not args:
            print(f"미리 보기 · 대결용 별명 등록 대상 {len(evidence)}명 · 변경 없음")
            return 0
        count = seed(evidence, reserved, lambda method, data: post(token, method, data))
        print(f"처리 완료 · 대결용 별명 {count}명 등록 · 상태 변경으로 {len(evidence) - count}명 건너뜀")
        return 0
    except (OSError, subprocess.SubprocessError, http.client.HTTPException, ValueError, KeyError,
            TypeError, AttributeError, KeyboardInterrupt):
        print("처리를 중단했습니다. Cloud Shell 로그인과 Firestore 권한, 연결을 확인하세요. "
              "이미 등록된 계정은 재실행 시 건너뜁니다.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
