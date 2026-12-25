"""Opt-in live check. A fresh mobile browser generates the observations.
Only this test's verified increments go to the server-side QA sender.
"""
import argparse
import json
import shutil
from collections import Counter
from datetime import datetime
from urllib.parse import urlsplit

from . import wave_export as wave

ENDPOINT = 'https://firestore.googleapis.com/v1/projects/golfer-maker-mvp/databases/(default)/documents:commit'
KST = wave.source.KST


def decode(app, day, raw):
    payload = json.loads(raw)
    if set(payload) != {'writes'} or not 1 <= len(payload['writes']) <= 90:
        raise ValueError('unexpected payload')
    kinds, rows = set(), {}
    allowed = wave.source.permitted(app)
    base = f"{wave.source.ROOT}/{app}/days/{day}/"
    for w in payload['writes']:
        path = w['update']['name']
        bucket, key = path.removeprefix(base).split('/')
        if not path.startswith(base) or bucket not in {'guestCounters','counters'} or not allowed.fullmatch(key) or key in rows:
            raise ValueError('unexpected path')
        n = w['updateTransforms'][0]['increment']['integerValue']
        if not 1 <= int(n) <= 500 or w != {
            'update': {'name':path}, 'updateMask':{'fieldPaths':[]},
            'updateTransforms':[{'fieldPath':'count','increment':{'integerValue':str(int(n))}}]
        }:
            raise ValueError('unexpected fields')
        rows[key] = int(n)
        kinds.add(bucket)
    if len(kinds) != 1:
        raise ValueError('mixed buckets')
    kind = kinds.pop()
    if any(key.startswith("guest_") for key in rows):
        if kind != "guestCounters" or rows != {"guest_new_browser": 1}:
            raise ValueError("unexpected retention dimensions on first use")
        return "retention", rows
    return kind, rows


def verify(browser, app, day):
    golf = app == 'golf'
    base = 'https://crazydann.github.io/' + ('golfer_maker/' if golf else 'baro-align/')
    day_id = (day - wave.date(1970,1,1)).days
    ctx = browser.new_context(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True,
                              reduced_motion='reduce', timezone_id='Asia/Seoul')
    page = ctx.new_page()
    pending, errors = {}, []
    committed = {'counters':Counter(), 'guestCounters':Counter(), 'retention':Counter()}
    sent = {k:Counter() for k in committed}
    rejected = Counter()

    def request(req):
        if req.url == ENDPOINT and req.method == 'POST':
            try:
                if any(req.headers.get(h) for h in ('authorization','cookie','referer')):
                    raise ValueError('credentials')
                kind, rows = decode(app, day_id, req.post_data)
                pending[req] = kind, rows
                sent[kind].update(rows)
            except Exception:
                errors.append('invalid counter shape')
        elif req.method != 'OPTIONS':
            host = urlsplit(req.url).hostname or ''
            if (host.endswith('amplitude.com') and not (host == 'cdn.amplitude.com' and req.method == 'GET')
                    or host in {'identitytoolkit.googleapis.com','securetoken.googleapis.com','firestore.googleapis.com'}):
                errors.append('unexpected destination')

    def receipt(resp):
        if resp.request not in pending:
            return
        kind, rows = pending[resp.request]
        if resp.status != 200:
            rejected[kind,resp.status] += 1
            pending.pop(resp.request)
            return
        try:
            obj = resp.json()
            results = obj['writeResults']
            assert obj.get('commitTime') and len(results) == len(rows)
            for result, n in zip(results, rows.values(), strict=True):
                assert result.get('updateTime') and int(result['transformResults'][0]['integerValue']) >= n
            committed[kind].update(rows)
        except Exception:
            errors.append('incomplete commit receipt')
        finally:
            pending.pop(resp.request)

    ctx.route(ENDPOINT, lambda route: route.continue_())
    ctx.on('request',request)
    ctx.on('response',receipt)
    page.set_default_timeout(25000)

    def settle(key, expected):
        for _ in range(80):
            if not pending and committed['counters'][key] >= expected and sent['guestCounters'][key] >= expected:
                return
            page.wait_for_timeout(250)
        raise RuntimeError(f'Unconfirmed {key}: outstanding={len(pending)}, errors={len(errors)}, rejected={len(rejected)}')

    def ready(opens):
        page.locator('[data-do=trialShot]' if golf else '#trialQuick').first.wait_for()
        assert not page.locator('#consent-center[open],#signup-guide').count()
        assert not page.evaluate('window.ProductReplay || localStorage.getItem("portfolio.guest.v5")')
        page.wait_for_timeout(8200)
        settle('event_page_open', opens)

    page.goto(base,wait_until='domcontentloaded')
    ready(1)
    entry = committed['counters'].copy()
    for key in ['event_first_open','event_page_open','event_service_opened','event_screen_viewed',
                'event_control_viewed','event_content_viewed']:
        assert entry[key] > 0, key
    assert entry['event_ui_clicked'] == 0
    steps = (['[data-do=trialShot]','#near-hit','#popup [data-do=customizePlayer]'] if golf else
             ['#trialQuick','#trialPause','#trialPause','#trialReturn'])
    for selector in steps:
        if selector == '#trialReturn':
            page.locator('.trial-kicker').filter(has_text='완료').wait_for(timeout=40000)
        page.tap(selector)
        page.wait_for_timeout(650)
    # Controlled lifecycle signal, without killing the CDP listener for its receipt.
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    page.wait_for_timeout(3200)
    settle('event_page_exited', 1)
    page.reload(wait_until='domcontentloaded')
    ready(2)
    ctx.close()
    total = committed['counters']
    if errors:
        raise RuntimeError(errors[0])
    if total != sent['counters'] or sent['guestCounters'] != total:
        raise RuntimeError('Counter stream mismatch')
    assert total['event_first_open'] == 1 and total['event_page_open'] == total['event_service_opened'] == 2
    assert total['event_ui_clicked'] == len(steps) and total['event_page_exited'] == 1
    outcome = 'event_shot_played' if golf else 'event_trial_completed'
    assert total[outcome] == 1
    for group, key in [('screen_', 'event_screen_viewed'),('action_', 'event_ui_clicked'),
                       ('view_', 'event_control_viewed'),('content_', 'event_content_viewed')]:
        assert sum(n for k,n in total.items() if k.startswith(group)) == total[key]
    # A pure test visitor can verify the transport even if the operator has
    # not yet enabled guestCounters. Never infer guest counts for real visits.
    if sent["retention"] != {"guest_new_browser": 1}:
        raise RuntimeError("Missing or duplicate first guest day")
    retained = committed["retention"]
    if rejected.pop(("retention", 403), 0) == 1 and not retained:
        print("::warning::Retention-only guest_new_browser rejected (403). Publish updated rules. Excluded from QA exports.")
    elif retained != sent["retention"]:
        raise RuntimeError("Incomplete guest day receipt")
    else:
        print(f"::notice::{app} guest_new_browser=1, same-day reload did not increment it again")
    if rejected and (set(rejected) != {('guestCounters',403)} or committed['guestCounters']):
        raise RuntimeError('Firestore rejected all or part of a counter batch')
    if not rejected and committed['guestCounters'] != total:
        raise RuntimeError('Guest counter commits are incomplete')
    print(f"::notice::{app} first open before any tap: controls={entry['event_control_viewed']}, content={entry['event_content_viewed']}")
    print(f"::notice::{app} incl reload: first_open=1 page_open=2 service_opened=2 taps={len(steps)} screens={total['event_screen_viewed']} "
          f"controls={total['event_control_viewed']} content={total['event_content_viewed']} {outcome}=1 exit=1")
    if rejected:
        print('::warning::guestCounters HTTP 403. QA uses only this guest probe’s verified counter increments. Publish rules.')
    return (total if rejected else committed['guestCounters']) + retained, bool(rejected)


def send_verified(app, day, values, now):
    # Use a fixed reporting slot for this isolated probe, never the browser's
    # visit time. A midnight crossing requires a fresh probe on the new day.
    local = now.astimezone(KST)
    if local.date() != day or not values:
        raise wave.DeliveryError('Missing or stale QA increments. Repeat the probe.')
    slot = local.replace(minute=local.minute // 5 * 5, second=0, microsecond=0)
    daily = wave.deliver(app, day, values, qa=True)
    live = wave.deliver(app, day, values, qa=True, as_of=slot)
    if daily != len(values) or live != len(values):
        raise wave.DeliveryError('Incomplete QA receipt')
    print(f"::notice::{app} {day} KST traffic_class=qa Firestore confirmed {len(values)} metrics. "
          f"Daily Amplitude HTTP 200 events_ingested={daily} expected={len(values)} increments={sum(values.values())}")
    print(f"::notice::{app} {slot:%Y-%m-%d %H:%M} KST traffic_class=qa live snapshot "
          f"Amplitude HTTP 200 events_ingested={live} expected={len(values)}")


def main():
    from playwright.sync_api import sync_playwright
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('app', choices=wave.PROJECTS)
    p.add_argument('--live', action='store_true', required=True)
    args = p.parse_args()
    day = datetime.now(KST).date()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
        values, blocked = verify(browser, args.app, day)
        browser.close()
    send_verified(args.app, day, values, datetime.now(KST))
    if blocked:
        raise SystemExit('Production guestCounters unavailable. Publish Firestore rules and verify again.')


if __name__ == '__main__':
    main()
