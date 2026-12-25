"""Publish current KST guest totals for both products, never visitor-level data."""
import argparse
from datetime import date, datetime, timedelta, timezone
import http.client
import json
import os
import sys

from . import wave_export as wave

source = wave.source
# Bound full scans as the set of used controls grows. No paid quota extensions.
READ_TARGET = {"golf": 88, "baro": 64}
PAGES = {"golf": "golfer_maker", "baro": "baro-align"}


def boundary(now):
    here = now.astimezone(source.KST)
    return here.replace(minute=here.minute // 5 * 5, second=0, microsecond=0)


def timestamp(at):
    return at.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def published(app):
    # Only export once the release explaining intraday reporting is public.
    conn = http.client.HTTPSConnection("crazydann.github.io", timeout=15)
    try:
        conn.request("GET", f"/{PAGES[app]}/vendor/amplitude/privacy.html")
        response = conn.getresponse()
        return response.status == 200 and "집계 기준 시각".encode() in response.read(128 * 1024)
    finally:
        conn.close()


def summary(token, app, at):
    """Cheap change detector, evaluated at exactly the subsequent list's readTime."""
    day = (at.date() - date(1970, 1, 1)).days
    path = f"/v1/{source.ROOT}/{app}/days/{day}:runAggregationQuery"
    query = {
        "readTime": timestamp(at),
        "structuredAggregationQuery": {
            "structuredQuery": {"from": [{"collectionId": "guestCounters"}]},
            "aggregations": [
                {"alias": "rows", "count": {}},
                {"alias": "total", "sum": {"field": {"fieldPath": "count"}}},
            ],
        },
    }
    conn = http.client.HTTPSConnection("firestore.googleapis.com", timeout=30)
    try:
        conn.request("POST", path, json.dumps(query).encode(),
                     {"Content-Type": "application/json", "Authorization": "Bearer " + token})
        response = conn.getresponse()
        if response.status != 200:
            raise wave.DeliveryError(f"Firestore guest check HTTP {response.status}")
        replies = json.load(response)
    finally:
        conn.close()
    if not isinstance(replies, list) or any("error" in r for r in replies):
        raise ValueError()
    fields, = [r["result"]["aggregateFields"] for r in replies if "result" in r]
    rows, total = (int(fields[k]["integerValue"]) for k in ("rows", "total"))
    if rows < 0 or rows > total or (not rows and total):
        raise ValueError()
    return rows, total


def collect(token, app, at, force):
    rows, total = summary(token, app, at)
    if not rows:
        return False
    # Use a regular grid, widening it under sustained activity. An overlapping
    # window tolerates late runs. Periodic full reconciliations repair long gaps.
    slot = (at.hour * 60 + at.minute) // 5
    stride = (rows + READ_TARGET[app] - 1) // READ_TARGET[app]
    if not force:
        if slot % stride:
            return False
        lookback = min(max(3, stride + 1), 10)
        previous = at - timedelta(minutes=5 * lookback)
        reconcile = (slot // stride) % max(1, 12 // stride) == 0
        if not reconcile and previous.date() == at.date() and summary(token, app, previous) == (rows, total):
            return False
    totals = source.read(token, app, at.date(), timestamp(at), guest=True)
    if (len(totals), sum(totals.values())) != (rows, total):
        raise wave.DeliveryError("Guest snapshot did not match the aggregate")
    if wave.deliver(app, at.date(), totals, as_of=at) != rows:
        raise wave.DeliveryError("Incomplete live receipt")
    return True


def run(token, at, force=False):
    failed = False
    for app in wave.PROJECTS:
        try:
            if not published(app):
                raise wave.DeliveryError("Published intraday notice not found")
            if collect(token, app, at, force):
                print(f"::notice::{app} guest_live_metric production · Firestore snapshot verified · "
                      "Amplitude HTTP 200 · events_ingested matched all batches")
            else:
                print(app, "guest check complete")
        except wave.DeliveryError as error:
            # Delivery errors can include batch sizes. Never print private totals.
            problem = str(error).split(",")[0]
            print(f"::error::{app} {problem}", file=sys.stderr)
            failed = True
        except (OSError, http.client.HTTPException, KeyError, ValueError, TypeError, AttributeError, IndexError):
            print(f"::error::{app} guest snapshot or transport failed", file=sys.stderr)
            failed = True
    return int(failed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Reconcile both apps now, including unchanged totals")
    args = parser.parse_args()
    try:
        token = wave.login(os.environ.pop("WAVE_READER_TOKEN", ""))
    except (wave.DeliveryError, OSError, http.client.HTTPException, KeyError, ValueError, TypeError, AttributeError):
        print("::error::Guest reader connection failed", file=sys.stderr)
        return 1
    return run(token, boundary(datetime.now(timezone.utc) - timedelta(seconds=4)), args.refresh)


if __name__ == "__main__":
    sys.exit(main())
