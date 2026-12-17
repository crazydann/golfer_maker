"""Run every independent friend scenario, reporting the failing step in CI."""
from pathlib import Path
import subprocess
import sys

cases = [
    "friendly_smoke.py", "field_duel_smoke.py", "tour_smoke.py", "tour_review_smoke.py",
    "relay_smoke.py", "clubhouse_smoke.py", "social_smoke.py",
]

def main():
    failed = []
    for file in cases:
        print(f"::group::{file}", flush=True)
        run = subprocess.run([sys.executable, file], cwd=Path(__file__).resolve().parents[1],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        print(run.stdout, flush=True)
        print("::endgroup::", flush=True)
        if run.returncode:
            failed.append(file)
            problem = run.stdout.strip().replace("%", "%25").replace("\n", " ").replace("\r", " ")
            print(f"::error file={file}::{problem[-1000:]}", flush=True)
        else:
            print(f"::notice file={file}::{file} passed", flush=True)
    return int(bool(failed))

if __name__ == "__main__":
    sys.exit(main())
