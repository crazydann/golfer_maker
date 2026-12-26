"""Pass only the previous verified UTC reporting times to the guest exporter.

The job can be hours late. A recent Firestore value or a successful workflow
alone is not a delivery receipt. Read public job metadata, not customer data.
"""
from datetime import datetime, timezone
import json
import os
import re
import subprocess

PROJECTS = ('golf', 'baro')
STAMP = '%Y%m%dT%H%MZ'
REPO = 'crazydann/golfer_maker'


def api(path):
    # Never forward the GitHub token to the Firestore or Amplitude step.
    result = subprocess.run(['gh', 'api', f'repos/{REPO}/{path}'], check=True,
                            capture_output=True, timeout=15)
    return json.loads(result.stdout)


def parse(value):
    if not re.fullmatch(r'[0-9]{8}T[0-9]{4}Z', value):
        raise ValueError()
    at = datetime.strptime(value, STAMP).replace(tzinfo=timezone.utc)
    if at.minute % 5:
        raise ValueError()
    return at


def previous():
    # Only accept notices on the serialized main workflow's successful snapshot
    # job. On the first deployment old jobs have no checkpoint, so read in full.
    runs = api('actions/workflows/guest-live.yml/runs?branch=main&status=success&per_page=1')['workflow_runs']
    if not runs:
        return {}
    run = runs[0]
    if (run['head_branch'] != 'main' or run['conclusion'] != 'success' or
            run['event'] not in ('schedule', 'workflow_dispatch')):
        raise ValueError()
    jobs = api(f"actions/runs/{int(run['id'])}/jobs")['jobs']
    job, = [j for j in jobs if j['name'] == 'snapshot' and j['conclusion'] == 'success']
    notes = api(f"check-runs/{int(job['id'])}/annotations")
    times = {}
    for note in notes:
        match = re.fullmatch(r'wave-confirmed-v1 (golf|baro) (\d{8}T\d{4}Z)', note['message'])
        if not match or note['annotation_level'] != 'notice':
            continue
        app, stamp = match.groups()
        if app in times:
            raise ValueError()
        times[app] = parse(stamp)
    return times


def main():
    try:
        times = previous()
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
        print('::warning::Previous guest receipt unavailable. Use the quota-limited recovery schedule.')
        times = None
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        for app in PROJECTS:
            value = 'unavailable' if times is None else times[app].strftime(STAMP) if app in times else 'initial'
            print(f'{app}={value}', file=out)


if __name__ == '__main__':
    main()
