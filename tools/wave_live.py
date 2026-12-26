"""Publish current KST guest totals for both products, never visitor-level data."""
import argparse
from datetime import date, datetime, timedelta, timezone
import http.client
import json
import os
import sys

from . import wave_export as wave, wave_checkpoint as checkpoint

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


def collect(token, app, at, force, since='initial', *, verify=False):
    """Return status and the boundary through which delivery is verified."""
    rows, total = summary(token, app, at)
    if not rows and verify:
        raise wave.DeliveryError("No same-day aggregate to verify")
    if not rows:
        return 'empty', at
    stride = (rows + READ_TARGET[app] - 1) // READ_TARGET[app]
    if not force and not verify:
        if since == 'unavailable':
            # Preserve the read budget even during a GitHub API outage. A
            # recovery slot always reads the list, regardless of recent changes.
            if ((at.hour * 60 + at.minute) // 5) % stride:
                return 'deferred', None
        elif since != 'initial':
            previous = checkpoint.parse(since).astimezone(source.KST)
            if previous > at:
                raise wave.DeliveryError('Future checkpoint')
            if previous.date() == at.date():
                elapsed = at - previous
                if elapsed < timedelta(minutes=5 * stride):
                    return 'deferred', previous
                # The counters are monotonic for a KST day. Firestore point
                # reads older than an hour may be unavailable. After a long
                # delay always reconcile, even if the last 15 minutes were idle.
                if elapsed <= timedelta(minutes=45) and summary(token, app, previous) == (rows, total):
                    return 'unchanged', at
    totals = source.read(token, app, at.date(), timestamp(at), guest=True)
    if (len(totals), sum(totals.values())) != (rows, total):
        raise wave.DeliveryError("Guest snapshot did not match the aggregate")
    if verify and not all(totals.get(key, 0) > 0 for key in (
            'guest_new_browser', 'event_first_open', 'event_page_open', 'event_control_viewed',
            'event_content_viewed', 'event_ui_clicked', 'event_page_exited',
            'event_shot_played' if app == 'golf' else 'event_trial_completed')):
        raise wave.DeliveryError("Missing first-visit coverage after QA")
    if wave.deliver(app, at.date(), totals, as_of=at) != rows:
        raise wave.DeliveryError("Incomplete live receipt")
    return 'sent', at


def run(token, at, force=False, *, verify=False):
    failed = False
    for app in wave.PROJECTS:
        try:
            if not published(app):
                raise wave.DeliveryError("Published intraday notice not found")
            status, confirmed = collect(token, app, at, force, os.getenv('SINCE_' + app.upper(), 'initial'), verify=verify)
            if status == 'sent':
                print(f"::notice::{app} guest_live_metric production · Firestore snapshot verified · "
                      "Amplitude HTTP 200 · events_ingested matched all batches")
                if verify:
                    print(f"::notice::{app} production receipt includes guest_new_browser, first open, "
                          "impressions, clicks, outcome and exit")
            else:
                print(f"::notice::{app} guest_live_metric production · {status} · no upload")
            # Keep a separate machine-readable notice. Deferred work MUST NOT
            # advance the previous receipt. Failed runs are never checkpoints.
            if confirmed:
                stamp = confirmed.astimezone(timezone.utc).strftime(checkpoint.STAMP)
                print(f"::notice::wave-confirmed-v1 {app} {stamp}")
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
    parser.add_argument("--verify-first-visit", action="store_true", help="Require today's guest QA metrics in the delivered totals")
    args = parser.parse_args()
    try:
        token = wave.login(os.environ.pop("WAVE_READER_TOKEN", ""))
    except (wave.DeliveryError, OSError, http.client.HTTPException, KeyError, ValueError, TypeError, AttributeError):
        print("::error::Guest reader connection failed", file=sys.stderr)
        return 1
    return run(token, boundary(datetime.now(timezone.utc) - timedelta(seconds=4)), args.refresh, verify=args.verify_first_visit)


if __name__ == "__main__":
    sys.exit(main())
