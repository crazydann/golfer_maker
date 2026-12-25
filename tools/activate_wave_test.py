"""Offline tests. python3 -m unittest tools.activate_wave_test"""
import io
import json
import subprocess
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from tools import activate_wave as setup

ADMIN = "admin-token-not-to-be-exposed"
ID = "reader-id-token-not-to-be-exposed"
REFRESH = "anonymous-reader-refresh-not-to-be-exposed"
UID = "technicalUIDOnly"
PRIOR = "previousUIDOnly"
NEW = {"fields": {"uid": {"stringValue": UID}}, "updateTime": "2026-12-26T00:00:00Z"}
OLD = {"fields": {"uid": {"stringValue": PRIOR}}, "updateTime": "2026-12-25T00:00:00Z"}


def response(status=200, data=None):
    stream = io.BytesIO(json.dumps(data or {}).encode())
    stream.status = status
    return stream


def provision():
    return [response(data={"localId": UID, "idToken": ID, "refreshToken": REFRESH}),
            response(data=NEW)]


def checks():
    return [response(), response(403), response(), response(403)]


class ActivationTests(unittest.TestCase):
    def setUp(self):
        self.http = self.enterContext(patch.object(setup.http.client, "HTTPSConnection"))
        self.conn = self.http.return_value
        self.gcloud = self.enterContext(patch.object(setup.subprocess, "check_output",
                                                    side_effect=[setup.PROJECT, ADMIN]))
        self.gh = self.enterContext(patch.object(setup.subprocess, "run"))

    def invoke(self, argv, responses):
        self.conn.getresponse.side_effect = responses
        captured = io.StringIO()
        with redirect_stderr(captured), redirect_stdout(captured):
            code = setup.main(argv)
        for value in (ADMIN, ID, REFRESH, UID, PRIOR):
            self.assertNotIn(value, captured.getvalue())
        return code

    def test_default_only_reads_binding(self):
        self.assertEqual(self.invoke([], [response(data=OLD)]), 0)
        self.assertEqual(self.conn.request.call_count, 1)
        self.assertEqual(self.conn.request.call_args.args[:2], ("GET", setup.BINDING))
        self.gh.assert_not_called()

    def test_activate_uses_only_anonymous_token_for_both_apps_and_only_refresh_on_stdin(self):
        self.assertEqual(self.invoke(["--activate"], [response(404), *provision(), *checks()]), 0)
        calls = [c.args for c in self.conn.request.call_args_list]
        self.assertEqual(self.http.call_args_list[1].args[0], setup.AUTH)
        self.assertTrue(calls[1][1].startswith("/v1/accounts:signUp?key="))
        self.assertEqual(json.loads(calls[1][2]), {"returnSecureToken": True})
        self.assertNotIn("Authorization", calls[1][3])
        self.assertEqual(calls[2][1], setup.BINDING + "?currentDocument.exists=false")
        self.assertEqual(json.loads(calls[2][2]), {"fields": NEW["fields"]})
        for call in calls[3:]:
            self.assertEqual(call[3]["Authorization"], "Bearer " + ID)
        for app, index in (("golf", 3), ("baro", 5)):
            self.assertIn(f"/pilotTotals/{app}/", calls[index][1])
            self.assertIn("/guestCounters?", calls[index][1])
            self.assertIn("/counters?", calls[index + 1][1])
        self.assertEqual(self.gh.call_args.args[0], ["gh", "secret", "set", setup.SECRET, "--repo", setup.REPO])
        self.assertEqual(self.gh.call_args.kwargs["input"], REFRESH.encode())

    def test_existing_uid_requires_explicit_rotation(self):
        self.assertEqual(self.invoke(["--activate"], [response(data=OLD)]), 1)
        self.assertEqual(self.conn.request.call_count, 1)
        self.gh.assert_not_called()

    def test_revoke_only_conditionally_removes_binding(self):
        self.assertEqual(self.invoke(["--revoke"], [response(data=OLD), response()]), 0)
        self.assertEqual(self.conn.request.call_args.args[0], "DELETE")
        self.assertIn("currentDocument.updateTime=2026-12-25", self.conn.request.call_args.args[1])
        self.gh.assert_not_called()

    def test_old_rules_deny_read_and_new_binding_rolled_back(self):
        self.assertEqual(self.invoke(["--activate"], [response(404), *provision(), response(403), response()]), 1)
        self.assertEqual(self.conn.request.call_args.args[0], "DELETE")
        self.assertIn("currentDocument.updateTime=2026-12-26", self.conn.request.call_args.args[1])
        self.assertEqual(self.gh.call_count, 1)  # Preflight only

    def test_excessive_read_permission_prevents_delivery(self):
        self.assertEqual(self.invoke(["--activate"], [response(404), *provision(), response(), response(), response()]), 1)
        self.assertEqual(self.conn.request.call_args.args[0], "DELETE")
        self.assertEqual(self.gh.call_count, 1)

    def test_rotation_restores_previous_uid_on_failed_secret_setup(self):
        self.gh.side_effect = [None, subprocess.CalledProcessError(1, ["gh"], stderr=REFRESH)]
        result = self.invoke(["--activate", "--rotate"], [response(data=OLD), *provision(), *checks(), response()])
        self.assertEqual(result, 1)
        rollback = self.conn.request.call_args.args
        self.assertEqual(rollback[0], "PATCH")
        self.assertIn("currentDocument.updateTime=2026-12-26", rollback[1])
        self.assertEqual(json.loads(rollback[2]), {"fields": OLD["fields"]})

    def test_manual_rejects_redirection_before_creating_identity(self):
        self.assertEqual(self.invoke(["--activate", "--manual"], [response(404)]), 1)
        self.assertEqual(self.conn.request.call_count, 1)
        self.gh.assert_not_called()

    def test_wrong_project_never_sends_any_request(self):
        self.gcloud.side_effect = ["another-project"]
        self.assertEqual(self.invoke(["--activate"], []), 1)
        self.http.assert_not_called()
        self.gh.assert_not_called()
