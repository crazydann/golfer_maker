"""Operator-only, offline report from an authorized Golfer Maker Amplitude export.

Run python3 tools/visitor_report.py [--before57] EXPORT.zip [MORE.json.gz ...]
Keep exports outside the repository. No files are extracted or uploaded.
For --before57 export only the pre-v57 date range, since older rows can
legitimately lack a version field.
"""

import gzip
import json
import re
import sys
import zipfile
import zlib
from contextlib import nullcontext
from pathlib import Path


PROJECT = 934186
SERVICE = "golfer-maker"
CATEGORIES = {"guest": "비회원", "member": "회원", "unknown": "유형 미확인"}


class WrongProject(ValueError):
    pass


def unique_object(pairs):
    # Reject ambiguous project and service keys instead of accepting the last.
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


def events(stream):
    compressed = stream.peek(2)[:2] == b"\x1f\x8b"
    with gzip.GzipFile(fileobj=stream, mode="rb") if compressed else nullcontext(stream) as data:
        max_line = 4 * 1024 * 1024
        while line := data.readline(max_line + 1):
            if len(line) > max_line:
                raise ValueError()
            if line.strip():
                yield json.loads(line, object_pairs_hook=unique_object)


def read_exports(paths):
    for path in paths:
        if not Path(path).is_file():
            raise ValueError()
        with open(path, "rb") as stream:
            seen = False
            if stream.peek(2)[:2] != b"PK":
                for row in events(stream):
                    seen = True
                    yield row
            else:
                # Export API archives typically contain one .json.gz file per hour.
                with zipfile.ZipFile(stream) as archive:
                    for entry in archive.infolist():
                        if entry.is_dir():
                            continue
                        if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                            raise ValueError()
                        with archive.open(entry) as data:
                            for row in events(data):
                                seen = True
                                yield row
            if not seen:
                raise ValueError()


def classify(row):
    if not isinstance(row, dict):
        raise ValueError()
    app = row.get("app")
    if not ((type(app) is int and app == PROJECT) or app == str(PROJECT)):
        raise WrongProject()
    props = row.get("event_properties", {})
    if not isinstance(props, dict):
        raise ValueError()
    if any(obj.get("service", SERVICE) != SERVICE for obj in (row, props)):
        raise WrongProject()
    if not isinstance(row.get("event_type"), str) or not row["event_type"].strip():
        raise ValueError()
    kind = props.get("visitor_type")
    return kind if kind in ("guest", "member") else "unknown"


def major_version(row):
    version = row.get("app_version")
    if version is None:
        version = row.get("version_name")
    if version is None:
        return None
    # Same format as the browser sender. Never treat unrecognized versions
    # as legacy events or infer a version from a user's first app version.
    if not isinstance(version, str):
        raise ValueError()
    match = re.fullmatch(r"v?([0-9]{1,6})(?:\.[0-9]{1,6}){0,3}", version)
    if not match:
        raise ValueError()
    return int(match[1])


def report(rows, *, before57=False):
    # No account lookup, email matching or guest-to-member merging. An
    # Amplitude ID can occur in more than one historical visitor category.
    groups = {kind: {} for kind in CATEGORIES}
    guest_devices = {}
    fallback = {}
    skipped = 0
    unversioned = 0
    seen = False
    for row in rows:
        kind = classify(row)
        if before57:
            major = major_version(row)
            if major is None:
                unversioned += 1
            elif major >= 57:
                continue
        seen = True
        opened = row["event_type"] == "service_opened"
        raw = row.get("amplitude_id")
        visitor = int(raw) if re.fullmatch(r"[1-9][0-9]{0,31}", str(raw)) else None
        device = row.get("device_id")
        if kind == "guest" and isinstance(device, str) and device.strip() and len(device) <= 256:
            if visitor is None:
                count, previous = fallback.get(device, (0, False))
                fallback[device] = (count + 1, previous or opened)
                continue
            if guest_devices.setdefault(device, visitor) != visitor:
                guest_devices[device] = None  # Ambiguous. Never join distinct IDs.
        if visitor is None:
            skipped += 1
            continue
        group = groups[kind]
        group[visitor] = group.get(visitor, False) or opened
    if not seen:
        raise ValueError()

    guests = groups["guest"]
    for device, (count, opened) in fallback.items():
        # Only use a temporary guest device when no better guest key exists.
        visitor = guest_devices.get(device, device)
        if visitor is None:
            skipped += count
        else:
            guests[visitor] = guests.get(visitor, False) or opened

    # Produce serials by evidence category only, never in source or ID order.
    lines = ["골퍼 메이커 · 운영자 전용 접속 기록",
             "유형별 분석 프로필 수입니다. 기기나 접속에 따라 같은 사람이 여러 번 포함될 수 있습니다.",
             "비회원과 회원은 따로 집계하며 번호는 이 보고서에서만 사용합니다."]
    for kind, label in CATEGORIES.items():
        group = groups[kind]
        opened = sum(group.values())
        lines.append(f"\n{label} {len(group)}개 · 접속 이벤트 확인 {opened}개 · 다른 이벤트만 {len(group) - opened}개")
        for n in range(1, len(group) + 1):
            evidence = "접속 이벤트 확인" if n <= opened else "다른 이벤트만"
            lines.append(f"  {label} {n:04d} · {evidence}")
    lines.append(f"\n방문자를 구분할 수 없어 제외한 이벤트 {skipped}건")
    if before57:
        if not any(groups.values()):
            raise ValueError()
        lines.extend([
            f"v57 이전 집계 · 버전 정보가 없는 이벤트 {unversioned}건 포함",
            "v57 배포 이전 기간만 내보낸 파일인지 확인하세요.",
            "\nFirestore 과거 집계",
            *(f"{kind}Count {len(groups[kind])}" for kind in CATEGORIES),
        ])
    return "\n".join(lines)


def main(paths=None):
    paths = sys.argv[1:] if paths is None else paths
    before57 = "--before57" in paths
    if before57:
        paths = [path for path in paths if path != "--before57"]
    if not paths or paths[0] in ("-h", "--help"):
        print("사용법  python3 tools/visitor_report.py [--before57] 내보내기.zip [추가.json.gz 추가.jsonl ...]")
        print("--before57 사용 시 버전 누락 기록도 포함하므로 v57 배포 이전 기간만 내보내세요.")
        return 0 if paths else 2
    try:
        output = report(read_exports(paths), before57=before57)
    except WrongProject:
        print("골퍼 메이커 프로젝트 934186의 기록만 포함한 파일을 선택하세요.", file=sys.stderr)
        return 1
    except (OSError, ValueError, EOFError, RuntimeError, zipfile.BadZipFile, zlib.error):
        print("보고서를 만들지 못했습니다. 로컬 내보내기 파일의 형식과 내용을 확인하세요.", file=sys.stderr)
        return 1
    print(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
