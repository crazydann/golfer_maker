"""Run with python3 -m unittest tools.roster_report_test. No live requests."""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from tools import roster_report as roster


def page(*docs, status=200):
    rows = [{"readTime": "now", "document": {"name": name, "fields": fields}}
            for name, fields in docs] or [{"readTime": "now"}]
    response = io.BytesIO(json.dumps(rows).encode())
    response.status = status
    return response


class RosterTest(unittest.TestCase):
    @patch.object(roster, "PAGE_SIZE", 2)
    @patch.object(roster.http.client, "HTTPSConnection")
    def test_roster(self, connection):
        prefix = roster.GAME + "/members/"
        conn = connection.return_value
        conn.getresponse.side_effect = [
            page((prefix + "u01", {"nickname": {"stringValue": "한강"}}),
                 (prefix + "u02", {"nickname": {"stringValue": "바다"}})),
            page((prefix + "u03", {"nickname": {"stringValue": "아침"}})),
            page((roster.GAME + "/saves/u01", {})), page((roster.GAME + "/golfers/u02", {})),
            page((roster.GAME + "/arena/round", {
                "players": {"arrayValue": {"values": [{"stringValue": "u02"}]}},
                "to": {"stringValue": "u03"}})),
            page((roster.ROOT + "/golfRooms/room", {"players": {"mapValue": {"fields": {
                "u01": {}, "guest01": {"name": "private", "scores": [99]}
            }}}})),
        ]
        result = roster.report(roster.reader("token"))
        self.assertIn("전체 회원 3개 계정 · 닉네임 공개 1개", result)
        active, inactive = result.split("게임 저장·참가 기록 없음")
        self.assertIn("공개   바다", active)
        self.assertIn("비공개 한강", active)
        self.assertIn("비공개 아침", inactive)
        self.assertIn("연결되지 않은 기록 · 1개", result)
        for value in ("u01", "u02", "u03", "guest01", "token", "private", "99"):
            self.assertNotIn(value, result)
        calls = conn.request.call_args_list
        queries = []
        times = set()
        for call in calls:
            method, path, body, _ = call.args
            self.assertEqual(method, "POST")
            self.assertIn(path, ["/v1/" + p + ":runQuery" for p in (roster.GAME, roster.ROOT)])
            queries.append(json.loads(body)["structuredQuery"])
            times.add(json.loads(body)["readTime"])
        self.assertEqual(len(times), 1)
        self.assertEqual(queries[1]["startAt"], {"before": False, "values": [{"referenceValue": prefix + "u02"}]})
        self.assertEqual([q["select"]["fields"][0]["fieldPath"] for q in queries],
                         ["nickname", "nickname", "__name__", "__name__", "players", "players"])

    @patch.object(roster.http.client, "HTTPSConnection")
    @patch.object(roster.subprocess, "check_output", return_value="token")
    def test_partial_read_is_not_printed(self, auth, connection):
        connection.return_value.getresponse.side_effect = [
            page((roster.GAME + "/members/u01", {"nickname": {"stringValue": "한강"}})), page(status=403),
        ]
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            self.assertEqual(roster.main(), 1)
        self.assertFalse(out.getvalue())
        self.assertIn("읽기 권한", err.getvalue())
        self.assertNotIn("token", err.getvalue())

    def test_empty_and_invalid_name(self):
        self.assertIn("전체 회원 0개", roster.report(lambda *_: []))
        result = roster.report(lambda coll, _: [("id", {"nickname": {"stringValue": "a@test.invalid"}})]
                               if coll == "members" else [])
        self.assertIn("닉네임 미확인", result)
        self.assertNotIn("@", result)
