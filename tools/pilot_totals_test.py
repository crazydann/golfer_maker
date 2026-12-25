"""Read-only counter tests. python3 -m unittest tools.pilot_totals_test"""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from tools import pilot_totals as pilot


def page(app, key, amount="4", more=False):
    name = f"{pilot.ROOT}/{app}/days/20000/counters/{key}"
    body = {"documents": [{"name": name, "fields": {"count": {"integerValue": amount}}}]}
    if more:
        body["nextPageToken"] = "page+"
    response = io.BytesIO(json.dumps(body).encode())
    response.status = 200
    return response


@patch.object(pilot.subprocess, "check_output", return_value="private")
@patch.object(pilot.http.client, "HTTPSConnection")
class PilotTotalsTest(unittest.TestCase):
    def test_summary_uses_window_counts_and_ux_targets(self, connection, auth):
        totals = {
            "golf": {"reach_screen_viewed": 63, "reach_shot_played": 27, "event_shot_played": 97,
                     "visit_creator": 7, "reach_started_after_creator": 5, "reach_age_over_three": 1,
                     "reach_practice_started": 29, "reach_first_shot_after_practice": 27},
            "baro": {"reach_screen_viewed": 12, "reach_workout_started": 2,
                     "reach_workout_completed": 1, "reach_trial_started": 8,
                     "reach_trial_completed": 5, "reach_trial_to_workout": 3},
        }
        with patch.object(pilot, "read", side_effect=totals.values()), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(pilot.main(["2024-10-04", "--summary"]), 0)
        text = out.getvalue()
        for phrase in ("2024-10-04", "한 사람이 여러 번", "골퍼 메이커", "바로얼라인", "데이터 없음",
                       "27 / 63 (42.9%) · 목표 60%", "27 / 29 (93.1%)", "5 / 7 (71.4%)", "목표 90%",
                       "1 / 7 (14.3%)", "목표 3회 이내", "2 / 12 (16.7%) · 목표 35%",
                       "1 / 12 (8.3%) · 목표 20%", "체험 완료 후 정규 운동 시작  3 / 5 (60.0%)"):
            self.assertIn(phrase, text)
        self.assertNotIn("97", text)
        self.assertNotIn("private", text)
        self.assertNotIn("date_kst,", text)

    def test_summary_handles_inconsistent_counts(self, connection, auth):
        totals = {"golf": {"reach_screen_viewed": 1, "reach_shot_played": 2}, "baro": {}}
        text = pilot.summary("2024-10-04", totals)
        self.assertIn("2 / 1 (집계 불일치)", text)
        self.assertIn("0 / 1 (0.0%)", text)
        self.assertIn("데이터 없음", text)

    def test_projection_and_pagination(self, connection, auth):
        conn = connection.return_value
        conn.getresponse.side_effect = [
            page("golf", "event_page_open", more=True), page("golf", "action_other"),
            page("baro", "reach_trial_to_workout"),
        ]
        with redirect_stdout(io.StringIO()) as output:
            self.assertEqual(pilot.main(["2024-10-04"]), 0)
        self.assertEqual(output.getvalue().splitlines(), [
            "date_kst,app,metric,count", "2024-10-04,golf,action_other,4",
            "2024-10-04,golf,event_page_open,4", "2024-10-04,baro,reach_trial_to_workout,4",
        ])
        snapshots = set()
        for call, app in zip(conn.request.call_args_list, ("golf", "golf", "baro"), strict=True):
            method, path = call.args
            self.assertEqual(method, "GET")
            self.assertEqual(urlsplit(path).path, f"/v1/{pilot.ROOT}/{app}/days/20000/counters")
            query = parse_qs(urlsplit(path).query)
            snapshots.add(query["readTime"][0])
            self.assertEqual(query["mask.fieldPaths"], ["count"])
            self.assertNotIn("private", path)
        self.assertEqual(len(snapshots), 1)
        self.assertIn("pageToken=page%2B", conn.request.call_args_list[1].args[1])

    def test_reject_unknown_and_partial_results(self, connection, auth):
        for bad in (page("baro", "event_private"), page("golf", "screen_home"),
                    page("baro", "event_first_open", "1.23")):
            connection.return_value.getresponse.side_effect = [page("golf", "event_first_open"), bad]
            with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
                self.assertEqual(pilot.main(["2024-10-04"]), 1)
            self.assertEqual(out.getvalue(), "")
            self.assertNotIn("private", err.getvalue())

    def test_weekly_summary_weights_actual_counts_and_flags_missing_days(self, connection, auth):
        def days(token, app, day, instant):
            if app == "baro" or day.day not in (1, 4):
                return {}
            return {"reach_screen_viewed": day.day, "reach_shot_played": 1}

        with patch.object(pilot, "read", side_effect=days) as reads, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(pilot.main(["2024-10-04", "--summary", "--days", "7"]), 0)
        self.assertEqual(reads.call_count, 14)
        self.assertIn("2024-09-28 ~ 2024-10-04", out.getvalue())
        self.assertIn("2 / 5 (40.0%)", out.getvalue())
        self.assertIn("바로얼라인 · 수신 기록이 없는 날 2024-09-28", out.getvalue())
