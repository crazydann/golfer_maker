"""Export closed Korean guest counter days to their respective Amplitude projects.

The Firebase login is a dedicated list-only principal. Its token never goes
to Amplitude. No client identity, browser headers or timestamps are copied.
"""
import argparse
import http.client
import json
import os
import re
import sys
import time
from urllib.parse import urlencode
from datetime import date, datetime, timedelta

if __package__:
    from . import pilot_totals as source
else:
    import pilot_totals as source

# Public project ingestion keys from the two release adapters, never read secrets.
PROJECTS = {
    "golf": ("golfer-maker", "da419d99c2ebd6c415ee694048de5b20"),
    "baro": ("baro-align", "efaa643dccf91b5196f35e380ebb9cf9"),
}
TYPE = "guest_daily_metric"
BATCH = 10
MAX_DAYS = 5  # inside Amplitude's 7-day device_id + insert_id dedup window
ROOT = source.RULES.parent


class DeliveryError(Exception):
    """Messages contain only constants/status codes suitable for public CI."""


def post(host, path, data):
    conn = http.client.HTTPSConnection(host, timeout=35)
    try:
        form = host == "securetoken.googleapis.com"
        body = urlencode(data) if form else json.dumps(data, separators=(",", ":"))
        kind = "application/x-www-form-urlencoded" if form else "application/json"
        conn.request("POST", path, body.encode(), {"Content-Type": kind})
        response = conn.getresponse()
        if response.status != 200:
            return response.status, {}
        return response.status, json.loads(response.read())
    finally:
        conn.close()


def login(refresh):
    # A machine-specific anonymous Firebase refresh token, stored only in Actions.
    if not refresh or len(refresh) > 4096 or any(c.isspace() for c in refresh):
        raise DeliveryError("WAVE_READER_TOKEN missing or invalid. See setup.html#wave")
    cfg = (ROOT / "assets/firebase-config.js").read_text()
    key = re.search(r"apiKey: '(AIza[\w-]+)'", cfg)[1]
    status, result = post("securetoken.googleapis.com", "/v1/token?key=" + key, {
        "grant_type": "refresh_token", "refresh_token": refresh,
    })
    if status != 200 or not result.get("id_token"):
        raise DeliveryError(f"Firebase reader sign-in failed (HTTP {status}). Check the reader binding.")
    return result["id_token"]


def build(app, day, totals, *, qa=False, as_of=None):
    service, _ = PROJECTS[app]
    if type(day) is not date:
        raise ValueError("Expected a calendar date")
    kind = "qa" if qa else "production"
    # A new QA visit must not be silently deduplicated against an earlier test
    # on the same KST day. Re-running a job in the same run stays idempotent.
    run = os.getenv("GITHUB_RUN_ID", "") if qa else ""
    tag = f"{kind}-{run}" if re.fullmatch(r"[0-9]{1,20}", run) else kind
    allowed = source.permitted(app)
    # Fixed day markers, never a visit timestamp. QA may run before noon.
    stamp = int(datetime(day.year, day.month, day.day, 0 if qa else 12, tzinfo=source.KST).timestamp() * 1000)
    if as_of is not None:
        if type(as_of) is not datetime or as_of.utcoffset() is None:
            raise ValueError("Expected an aware snapshot time")
        as_of = as_of.astimezone(source.KST)
        if as_of.date() != day or as_of.minute % 5 or as_of.second or as_of.microsecond:
            raise ValueError("Expected a five-minute KST boundary for this day")
        stamp = int(as_of.timestamp() * 1000)
    events = []
    for key, value in sorted(totals.items()):
        if not allowed.fullmatch(key) or type(value) is not int or not 1 <= value <= 2**53 - 1:
            raise ValueError("Invalid counter")
        group, metric = key.split("_", 1)
        events.append({
            "event_type": TYPE, "device_id": "reporting-only-" + service,
            "session_id": -1, "time": stamp,
            "insert_id": f"guest-v1-{app}-{tag}-{day.isoformat()}-{key}",
            "event_properties": {
                "service": service, "day_kst": day.isoformat(), "traffic_class": kind,
                "metric_key": key, "metric_group": group, "metric_name": metric,
                "metric_count": value,
            },
        })
        if as_of is not None:
            # Guest counters only increase. Changes get a new ID, retries and
            # overlapping windows reuse the same ID. Daily totals stay separate.
            event = events[-1]
            event["event_type"] = "guest_live_metric"
            event["insert_id"] = f"live-v1-{app}-{tag}-{day.isoformat()}-{key}-{value}"
            event["event_properties"]["as_of_kst"] = as_of.isoformat(timespec="minutes")
    return events


def deliver(app, day, totals, *, qa=False, as_of=None):
    events = build(app, day, totals, qa=qa, as_of=as_of)
    _, key = PROJECTS[app]
    ack = 0
    for start in range(0, len(events), BATCH):
        if start:
            time.sleep(1.1)
        batch = events[start:start + BATCH]
        for attempt in range(3):
            try:
                code, result = post("api2.amplitude.com", "/2/httpapi",
                                    {"api_key": key, "events": batch})
            except (OSError, http.client.HTTPException):
                code, result = 0, {}
            if code == 200:
                if result.get("code") != 200 or result.get("events_ingested") != len(batch):
                    raise DeliveryError("Amplitude did not confirm the whole batch")
                ack += len(batch)
                break
            if attempt == 2 or (code and code not in (408, 429) and code < 500):
                raise DeliveryError(f"Amplitude HTTP {code}, confirmed {ack}/{len(events)}")
            time.sleep(30 if code == 429 else 2**attempt)
    return ack


def export(token, today, days, send):
    if not 1 <= days <= MAX_DAYS:
        raise ValueError("Invalid lookback")
    failed = False
    for ago in range(days, 0, -1):
        day = today - timedelta(days=ago)
        for app in PROJECTS:
            # Do not log even daily totals or metric keys in a public repository.
            try:
                totals = source.read(token, app, day, None, guest=True)
                if send:
                    if deliver(app, day, totals) != len(totals):
                        raise DeliveryError("Incomplete daily receipt")
                else:
                    build(app, day, totals)
            except DeliveryError as error:
                print(day, app, str(error).split(",")[0], file=sys.stderr)
                failed = True
            except (ValueError, TypeError, KeyError, IndexError, AttributeError, OSError, http.client.HTTPException):
                print(day, app, "Check Firestore access, data schema or network", file=sys.stderr)
                failed = True
            else:
                status = "validated without uploading"
                if send:
                    status = "HTTP 200 · events_ingested matched all batches" if totals else "empty · no upload"
                print(f"::notice::{day} {app} guest_daily_metric production · {status}")
    return 1 if failed else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=1, choices=range(1, MAX_DAYS + 1))
    parser.add_argument("--send", action="store_true")
    args = parser.parse_args()
    try:
        token = login(os.environ.pop("WAVE_READER_TOKEN", ""))
        today = datetime.now(source.KST).date()
        return export(token, today, args.days, args.send)
    except DeliveryError as error:
        print(str(error), file=sys.stderr)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, OSError, http.client.HTTPException):
        print("Reader configuration or transport failed", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
