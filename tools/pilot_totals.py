"""Read-only daily counter CSV. Run in Cloud Shell from a current checkout.

python3 tools/pilot_totals.py [YYYY-MM-DD] > totals.csv
python3 tools/pilot_totals.py [YYYY-MM-DD] --summary [--days 7]
Korean calendar dates. Counts are requests received, never unique visitors.
"""

import argparse
from collections import Counter
import http.client
import json
import re
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

ROOT = "projects/golfer-maker-mvp/databases/(default)/documents/pilotTotals"
KST = timezone(timedelta(hours=9))
RULES = Path(__file__).resolve().parents[1] / "firestore.rules"
CSV_HEADER = "date_kst,app,metric,count"
# Before this KST day, counters included guests. From the next day onward,
# members and guests use disjoint buckets. The transition day cannot be split.
CUTOVER_KST = date(2026, 12, 26)

COMMON = (
    ("페이지를 열었을 때 첫 실행 표식 생성", "event_first_open", "event_page_open", ""),
    ("화면 진입 중 버튼 조작", "reach_control_activated", "reach_screen_viewed", ""),
)
GOALS = {
    "golf": (
        ("화면 진입 중 샷 실행", "reach_shot_played", "reach_screen_viewed", "목표 60% 이상"),
        ("연습 시작 후 첫 샷 실행", "reach_first_shot_after_practice", "reach_practice_started", ""),
        ("생성 화면 진입 후 선수 생성 완료", "reach_started_after_creator", "visit_creator",
         "시작 선택 목표 90% 이상을 저장 성공으로 대조"),
        ("생성 화면에서 나이 증감 버튼 4회 이상", "reach_age_over_three", "visit_creator",
         "목표 3회 이내로 유도"),
    ),
    "baro": (
        ("화면 진입 중 정규 운동 시작", "reach_workout_started", "reach_screen_viewed", "목표 35% 이상"),
        ("화면 진입 중 정규 운동 완료", "reach_workout_completed", "reach_screen_viewed", "목표 20% 이상"),
        ("홈 진입 후 정규 운동 시작", "reach_started_after_home", "visit_home", ""),
        ("홈 진입 후 정규 운동 시작·완료", "reach_completed_after_home", "visit_home", ""),
        ("체험 완료 구간 / 체험 시작 구간", "reach_trial_completed", "reach_trial_started", ""),
        ("체험 완료 후 정규 운동 시작", "reach_trial_to_workout", "reach_trial_completed", ""),
    ),
}


def summary(day, results):
    rows = [f"{day} · 한국 시간 기준 이용 요약",
            "비율은 해당 행동이 기록된 탭의 이용 구간을 기준으로 하며 한 사람이 여러 번 포함될 수 있습니다.",
            "새로고침, 30분 이상 미사용 또는 한국 자정에 구간을 새로 셉니다. 첫 실행 표식은 페이지 열기 횟수 기준입니다.",
            "목표는 UX 보고서의 실험 제안입니다. 분모가 있을 때 미수신 항목은 0건으로 표시하며 전송 누락과 반복 요청이 영향을 줄 수 있습니다."]
    for app, title in (("golf", "골퍼 메이커"), ("baro", "바로얼라인")):
        rows.append(f"\n{title}")
        totals = results[app]
        for label, numerator, denominator, goal in COMMON + GOALS[app]:
            n, d = totals.get(numerator, 0), totals.get(denominator, 0)
            value = "데이터 없음"
            if d:
                rate = f"{n / d:.1%}" if n <= d else "집계 불일치"
                value = f"{n:,} / {d:,} ({rate})"
            rows.append(f"  {label}  {value}" + (f" · {goal}" if goal else ""))
    return "\n".join(rows)


def permitted(app):
    # Only print keys defined in this checkout, even if an admin wrote a
    # malformed document via IAM. Do not include Firestore metadata or IDs.
    text = RULES.read_text(encoding="utf-8").split(f"function {app}Metric() {{", 1)[1]
    expressions = re.findall(r"metric\.matches\('([^']+)'\)", text.split("}", 1)[0])
    if not expressions:
        raise ValueError()
    return re.compile("|".join(expressions))


def read(token, app, day, instant, *, guest=False):
    if app not in ("golf", "baro"):
        raise ValueError()
    bucket = "guestCounters" if guest else "counters"
    folder = f"{ROOT}/{app}/days/{(day - date(1970, 1, 1)).days}/{bucket}/"
    options = {"mask.fieldPaths": "count", "pageSize": 500}
    if instant is not None:
        options["readTime"] = instant
    accepted = permitted(app)
    totals = {}
    while True:
        conn = http.client.HTTPSConnection("firestore.googleapis.com", timeout=45)
        try:
            conn.request("GET", "/v1/" + folder[:-1] + "?" + urlencode(options),
                         headers={"Authorization": "Bearer " + token})
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError()
            page = json.load(response)
        finally:
            conn.close()
        if not isinstance(page, dict) or "error" in page:
            raise ValueError()
        for doc in page.get("documents", []):
            key = doc["name"].removeprefix(folder)
            count = doc["fields"]["count"]["integerValue"]
            if (not doc["name"].startswith(folder) or key in totals or not accepted.fullmatch(key)
                    or not re.fullmatch("[1-9][0-9]{0,18}", count)):
                raise ValueError()
            totals[key] = int(count)
        if not page.get("nextPageToken"):
            return totals
        options["pageToken"] = page["nextPageToken"]


def overall(token, app, day, instant):
    if day == CUTOVER_KST:
        raise ValueError("Overlapping counter formats on cutover day")
    counts = read(token, app, day, instant)
    if day < CUTOVER_KST:
        return counts
    guests = read(token, app, day, instant, guest=True)
    combined = Counter(counts)
    combined.update({key: value for key, value in guests.items() if not key.startswith("guest_")})
    return combined


def main(argv=None):
    parser = argparse.ArgumentParser(description="두 앱의 한국 시간 기준 일별 이용 횟수를 CSV로 출력합니다.")
    parser.add_argument("day", nargs="?", type=date.fromisoformat,
                        default=datetime.now(KST).date(), metavar="YYYY-MM-DD")
    parser.add_argument("--summary", action="store_true", help="CSV 대신 UX 목표와 전환율을 요약합니다.")
    parser.add_argument("--days", type=int, default=1, choices=(1, 7, 28),
                        help="지정한 날짜까지 포함할 기간입니다. 기간에 따라 읽기 횟수가 증가합니다.")
    args = parser.parse_args(argv)
    day = args.day
    try:
        dates = [day - timedelta(days=offset) for offset in range(args.days - 1, -1, -1)]
        first = dates[0]
        if CUTOVER_KST in dates:
            dates.remove(CUTOVER_KST)
            print(f"{CUTOVER_KST} · 집계 방식 전환일은 비회원 기록이 중복될 수 있어 전체 집계에서 제외합니다.",
                  file=sys.stdout if args.summary else sys.stderr)
            if not dates:
                if not args.summary:
                    print(CSV_HEADER)
                return 0
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"],
                                        text=True, stderr=subprocess.DEVNULL, timeout=90).strip()
        if not token:
            raise ValueError()
        now = datetime.now(timezone.utc) - timedelta(seconds=3)
        instant = now.isoformat(timespec="microseconds").replace("+00:00", "Z")
        period = {}
        for current in dates:
            period[current] = {app: overall(token, app, current, instant) for app in ("golf", "baro")}
    except (OSError, OverflowError, subprocess.SubprocessError, http.client.HTTPException, ValueError,
            KeyError, TypeError, IndexError, AttributeError):
        print("집계를 확인하지 못했습니다. 최신 통합 규칙과 Cloud Shell 읽기 권한을 확인하세요.",
              file=sys.stderr)
        return 1
    if args.summary:
        combined = {"golf": Counter(), "baro": Counter()}
        for results in period.values():
            for app, totals in results.items():
                combined[app].update(totals)
        label = str(day) if args.days == 1 else f"{first} ~ {day}"
        print(summary(label, combined))
        if args.days > 1:
            for app, title in (("golf", "골퍼 메이커"), ("baro", "바로얼라인")):
                missing = [str(d) for d, values in period.items() if not values[app]]
                if missing:
                    print(f"{title} · 수신 기록이 없는 날 {', '.join(missing)}")
        return 0
    print(CSV_HEADER)
    for current, results in period.items():
        for app, totals in results.items():
            if not totals:
                print(f"{current} · {app} · 수신된 항목이 없습니다.", file=sys.stderr)
            for metric, count in sorted(totals.items()):
                print(f"{current},{app},{metric},{count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
