"""Cloud Shell setup for the two apps' guest aggregate reader. Default is read-only."""
import argparse
import http.client
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

PROJECT = "golfer-maker-mvp"
REPO = "crazydann/golfer_maker"
SECRET = "WAVE_READER_TOKEN"
ROOT = f"/v1/projects/{PROJECT}/databases/(default)/documents"
BINDING = ROOT + "/pilotOperators/wave"
FIRESTORE = "firestore.googleapis.com"
AUTH = "identitytoolkit.googleapis.com"
CONFIG = Path(__file__).resolve().parents[1] / "assets/firebase-config.js"
KST = timezone(timedelta(hours=9))


class SetupError(Exception):
    """Only fixed messages belong here. Never log exceptions or response bodies."""


def call(host, path, method="GET", *, bearer=None, body=None, expected=200):
    conn = http.client.HTTPSConnection(host, timeout=35)
    try:
        headers = {"Content-Type": "application/json"}
        if bearer:
            headers["Authorization"] = "Bearer " + bearer
        conn.request(method, path, None if body is None else json.dumps(body), headers)
        response = conn.getresponse()
        if response.status == 404 and method == "GET" and path == BINDING:
            return None
        if response.status != expected:
            if host == AUTH:
                raise SetupError("Firebase Authentication에서 익명 로그인이 활성화되어 있는지 확인하세요.")
            if "guestCounters" in path:
                raise SetupError("두 앱의 최신 Firestore 규칙을 게시하고 전파를 기다린 뒤 다시 실행하세요.")
            raise SetupError("Firestore 접근 권한, 읽기 범위와 동시 설정 변경 여부를 점검하세요.")
        if expected == 403:
            return
        return json.load(response)
    finally:
        conn.close()


def admin_token():
    def gcloud(*args):
        return subprocess.check_output(["gcloud", *args], text=True, timeout=90,
                                       stderr=subprocess.DEVNULL).strip()

    if gcloud("config", "get-value", "project") != PROJECT:
        raise SetupError("먼저 gcloud config set project golfer-maker-mvp 를 실행하세요.")
    token = gcloud("auth", "print-access-token")
    if not token:
        raise SetupError("Cloud Shell의 Google Cloud 로그인을 확인하세요.")
    return token


def credential(value):
    if not isinstance(value, str) or not value.isascii() or not 20 <= len(value) <= 4096 or not re.fullmatch(r"[!-~]+", value):
        raise SetupError("기술 계정 응답을 확인할 수 없습니다.")
    return value


def new_reader():
    config = CONFIG.read_text(encoding="utf-8")
    match = re.search(r"apiKey:\s*'([A-Za-z0-9_-]+)'", config)
    if not match or f"projectId: '{PROJECT}'" not in config:
        raise SetupError("Firebase 프로젝트 설정을 확인하세요.")
    # Never use the operator's Google OAuth token for the anonymous Firebase login.
    data = call(AUTH, "/v1/accounts:signUp?key=" + match[1], "POST", body={"returnSecureToken": True})
    uid = data["localId"]
    if not isinstance(uid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", uid):
        raise SetupError("기술 계정 응답을 확인할 수 없습니다.")
    return uid, credential(data["idToken"]), credential(data["refreshToken"])


def change(admin, previous, uid):
    # Precondition every mutation, including rollback, against the exact document we read.
    clause = ({"currentDocument.updateTime": previous["updateTime"]}
              if previous is not None else {"currentDocument.exists": "false"})
    path = BINDING + "?" + urlencode(clause)
    if uid is None:
        return call(FIRESTORE, path, "DELETE", bearer=admin)
    return call(FIRESTORE, path, "PATCH", bearer=admin, body={"fields": {"uid": {"stringValue": uid}}})


def check_access(reader):
    day = (datetime.now(KST).date() - datetime(1970, 1, 1).date()).days
    for app in ("golf", "baro"):
        prefix = ROOT + f"/pilotTotals/{app}/days/{day}/"
        # Test the actual Firebase rules with the new ID token, not IAM.
        call(FIRESTORE, prefix + "guestCounters?pageSize=1&mask.fieldPaths=count", bearer=reader)
        call(FIRESTORE, prefix + "counters?pageSize=1&mask.fieldPaths=count", bearer=reader, expected=403)


def github(refresh=None):
    args = ["gh", "auth", "status", "--hostname", "github.com"] if refresh is None else [
        "gh", "secret", "set", SECRET, "--repo", REPO]
    env = dict(os.environ, GH_HOST="github.com", GH_PROMPT_DISABLED="1")
    env.pop("GH_DEBUG", None)
    try:
        subprocess.run(args, input=(refresh or "").encode("ascii"), stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, env=env, timeout=60, check=True)
    except (OSError, subprocess.SubprocessError):
        raise SetupError("GitHub CLI 로그인과 저장소 Secrets 쓰기 권한을 확인하거나 --manual 옵션을 사용하세요.") from None


def manual(refresh=None):
    if not (sys.stdin.isatty() and sys.stdout.isatty() and sys.stderr.isatty()):
        raise SetupError("수동 설정은 개인용 대화형 터미널에서만 가능합니다.")
    if refresh is None:
        print(f"https://github.com/{REPO}/settings/secrets/actions 에서 {SECRET} 항목을 준비하세요.")
        if input("녹화·공유를 중지하세요. 새 자격 한 개를 화면에 표시하려면 SHOW 입력 > ") != "SHOW":
            raise SetupError("설정을 취소했습니다.")
        return
    try:
        # Alternate screen, no file, clipboard API, shell argument or shell history.
        print("\033[?1049h\033[2J\033[H아래 값 한 줄만 GitHub Secret에 저장하세요. 채팅에 보내지 마세요.")
        print(refresh, flush=True)
        if input("GitHub 저장을 마쳤으면 SAVED 입력 > ") != "SAVED":
            raise SetupError("저장 확인을 취소했습니다.")
    finally:
        print("\033[2J\033[H\033[?1049l", end="", flush=True)


def setup(args):
    admin = admin_token()
    old = call(FIRESTORE, BINDING, bearer=admin)
    if old is not None:
        if set(old["fields"]) != {"uid"} or not old["updateTime"]:
            raise SetupError("기존 운영자 설정의 구조를 확인하세요.")
        old_uid = old["fields"]["uid"]["stringValue"]
        if not isinstance(old_uid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", old_uid):
            raise SetupError("기존 운영자 설정을 확인하세요.")
    if args.revoke:
        if old is not None:
            change(admin, old, None)
        print(f"읽기 권한을 해제했습니다. 남아 있는 GitHub Secret {SECRET}도 삭제하세요.")
        return
    if not args.activate:
        print("읽기 권한이 등록되어 있습니다. 전송 결과는 GitHub Actions에서 확인하세요." if old else "읽기 권한이 등록되지 않았습니다.")
        return
    if old is not None and not args.rotate:
        raise SetupError("이미 등록되어 있습니다. 교체하려면 --activate --rotate 를 사용하세요.")
    if old is None and args.rotate:
        raise SetupError("기존 등록이 없습니다. --rotate 를 빼고 실행하세요.")
    deliver = manual if args.manual else github
    deliver()
    uid, reader, refresh = new_reader()
    bound = change(admin, old, uid)
    complete = False
    try:
        check_access(reader)
        deliver(refresh)
        complete = True
    finally:
        if not complete:
            change(admin, bound, old_uid if old else None)
    print("두 앱의 비회원 집계 읽기 권한을 확인하고 등록했습니다. 전송 결과는 GitHub Actions에서 확인하세요.")


def main(argv=None):
    parser = argparse.ArgumentParser(allow_abbrev=False, description="두 앱의 비회원 일별 집계 전용 읽기 권한을 설정합니다.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--status", action="store_true", help="등록 여부 확인 (기본)")
    mode.add_argument("--activate", action="store_true", help="전용 기술 계정 생성, 읽기 검사 및 GitHub 등록")
    mode.add_argument("--revoke", action="store_true", help="등록 해제")
    parser.add_argument("--rotate", action="store_true", help="이미 등록된 계정 교체")
    parser.add_argument("--manual", action="store_true", help="개인 터미널에서 GitHub Secret 직접 복사")
    args = parser.parse_args(argv)
    if (args.rotate or args.manual) and not args.activate:
        parser.error("--manual 과 --rotate 는 --activate 와 함께 사용하세요.")
    try:
        setup(args)
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except (Exception, KeyboardInterrupt):
        print("설정을 완료하지 못했습니다. --status 로 등록 상태를 확인하세요.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
