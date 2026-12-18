"""Run python3 -m unittest tools.visitor_report_test. Synthetic, local-only files."""

import gzip
import io
import json
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from tools import visitor_report as visitors


def event(kind="guest", identity=987654321, name="service_opened", device="secret-device"):
    return {
        "app": 934186, "event_type": name, "device_id": device, "amplitude_id": identity,
        "event_properties": {"service": "golfer-maker", "visitor_type": kind, "token": "secret-token"},
        "user_id": "private@example.test" if kind == "member" else None,
        "event_time": "2026-12-17T04:18:59", "ip_address": "192.0.2.10",
    }


def encode(*rows):
    return b"".join(json.dumps(row).encode() + b"\n" for row in rows)


class VisitorTest(unittest.TestCase):
    def invoke(self, *paths):
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err, \
                patch("socket.socket", side_effect=AssertionError("Network forbidden")):
            code = visitors.main(list(paths))
        return code, out.getvalue(), err.getvalue()

    def test_guest_and_member_never_merge_across_overlapping_exports(self):
        guest = event()
        member = event("member", name="screen_viewed")
        other = event(identity="987654322", name="session_started", device="guest2")
        other["app"] = "934186"
        unknown = event(name="old_event")
        del unknown["event_properties"]
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            raw, gz, archive = folder / "export.jsonl", folder / "a.gz", folder / "data.zip"
            raw.write_bytes(encode(guest, member, unknown))
            gz.write_bytes(gzip.compress(encode(other, guest)))
            with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("934186/", b"")
                z.writestr("934186/hour.json.gz", gzip.compress(encode(member, guest)))
                z.writestr("934186/hour2.jsonl", encode({**other, "amplitude_id": 987654322}))
            code, output, err = self.invoke(raw, gz, archive)
            self.assertEqual(set(folder.iterdir()), {raw, gz, archive})
        self.assertEqual((code, err), (0, ""))
        self.assertIn("비회원 2개 · 접속 이벤트 확인 1개 · 다른 이벤트만 1개", output)
        self.assertIn("비회원 0001 · 접속 이벤트 확인", output)
        self.assertIn("비회원 0002 · 다른 이벤트만", output)
        self.assertIn("\n회원 1개 · 접속 이벤트 확인 0개", output)
        self.assertIn("유형 미확인 1개", output)
        self.assertEqual(output, visitors.report([unknown, other, member, guest]) + "\n")
        for forbidden in ("secret", "98765432", "guest2", "old_event", "screen_viewed",
                          "session_started", "2026", "04:18", "@", "192.0.2.10", "example"):
            self.assertNotIn(forbidden, output)

    def test_guest_device_fallback_only_when_unambiguous(self):
        fallback = event(identity=None)
        stable = event(name="session_started")
        anonymous = event(identity=None, device="another")
        rows = [fallback, stable, anonymous, anonymous, event("member", None), event("?", None)]
        first = visitors.report(rows)
        self.assertEqual(first, visitors.report(reversed(rows)))
        self.assertIn("비회원 2개 · 접속 이벤트 확인 2개", first)
        self.assertIn("제외한 이벤트 2건", first)
        second = visitors.report([fallback, stable, event(identity=123456789, name="anything")])
        self.assertIn("비회원 2개 · 접속 이벤트 확인 0개", second)
        self.assertIn("제외한 이벤트 1건", second)
        self.assertIn("제외한 이벤트 1건", visitors.report([event(identity=None, device=None)]))

    def test_foreign_service_missing_app_or_spoofed_app_abort_without_report(self):
        wrong = [{**event(), "app": app} for app in [934187, "934187", None, 934186.0, True, " 934186"]]
        wrong += [{**event(), "service": "baro-align"},
                  {**event(), "event_properties": {"service": "baro-align"}},
                  {**event(), "event_properties": {"service": None}}]
        no_app = event()
        del no_app["app"]
        with TemporaryDirectory() as tmp:
            bad = Path(tmp) / "private.jsonl"
            for row in [*wrong, no_app]:
                with self.subTest(app=row.get("app")):
                    bad.write_bytes(encode(event(), row))
                    code, output, err = self.invoke(bad)
                    self.assertEqual((code, output), (1, ""))
                    self.assertIn("934186", err)
                    self.assertNotIn("private", err)

    def test_invalid_or_partial_input_fails_without_leaks(self):
        with TemporaryDirectory() as tmp:
            raw, bad = Path(tmp) / "ok.jsonl", Path(tmp) / "private.data"
            raw.write_bytes(encode(event()))
            for payload in [b'[{"secret": 1}]', b'{"app":934187,"app":934186}', b"PK\x03\x04",
                            gzip.compress(encode(event()))[:-4], b"{secret", encode(event(name=""))]:
                bad.write_bytes(payload)
                code, output, err = self.invoke(raw, bad)
                self.assertEqual((code, output), (1, ""))
                self.assertNotIn("private", err)
                self.assertNotIn("secret", err)
            bad.write_bytes(b"")
            self.assertEqual(self.invoke(bad)[:2], (1, ""))
            self.assertEqual(self.invoke("--before57", raw, bad)[:2], (1, ""))
            self.assertEqual(self.invoke(Path(tmp) / "missing")[:2], (1, ""))

    def test_before57_consoles_only_eligible_counts_and_flags_missing_versions(self):
        historical = [
            {**event(), "app_version": "v56"},
            {**event(), "app_version": "56.0"},
            {**event("member"), "app_version": "v56.1.2.3"},
            {**event(None), "app_version": None},
            event("guest", None, name="session_started", device="guest2"),
        ]
        newer = [
            {**event("member", 4321), "app_version": "57.0", "start_version": "48.0"},
            {**event("member", 2222), "app_version": "v58"},
            {**event("guest", 1111), "version_name": "100.0"},
        ]
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "private.json.gz"
            path.write_bytes(gzip.compress(encode(*historical, *newer)))
            code, output, err = self.invoke("--before57", path)
            self.assertEqual((code, err), (0, ""))
            self.assertIn("버전 정보가 없는 이벤트 2건 포함", output)
            self.assertTrue(output.endswith("Firestore 과거 집계\nguestCount 2\nmemberCount 1\nunknownCount 1\n"))
            self.assertNotIn("secret", output)
            self.assertNotIn("987654321", output)
            self.assertNotIn("Firestore", self.invoke(path)[1])

    def test_before57_rejects_unusable_input_without_even_zero_counts(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "private.jsonl"
            for payload in (b"", encode({**event(), "app_version": "v57"}),
                            encode(event("member", None)),
                            encode(event(), {**event(), "app_version": "v57-beta"}),
                            encode(event(), {**event(), "app": 934187, "app_version": "v57"})):
                path.write_bytes(payload)
                code, output, err = self.invoke("--before57", path)
                self.assertEqual((code, output), (1, ""))
                self.assertNotIn("private", err)


if __name__ == "__main__":
    unittest.main()
