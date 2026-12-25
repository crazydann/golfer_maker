import io
import json
import unittest
from contextlib import redirect_stdout, redirect_stderr
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from tools import wave_live as live

wave = live.wave
AT = datetime(2026, 12, 26, 1, 5, tzinfo=live.source.KST)
ROWS = {"event_first_open": 1, "view_other": 2}


class IntradayTest(unittest.TestCase):
    def test_visitor_free_idempotent_snapshots(self):
        ids = set()
        for app, (service, _) in wave.PROJECTS.items():
            def sample(at=AT, **kwargs):
                return wave.build(app, AT.date(), ROWS, as_of=at, **kwargs)[0]
            row = sample()
            self.assertEqual(row["event_type"], "guest_live_metric")
            self.assertEqual(row["device_id"], "reporting-only-" + service)
            self.assertEqual(row["session_id"], -1)
            self.assertEqual(row["time"], int(AT.timestamp() * 1000))
            self.assertEqual(set(row), {"event_type","device_id","session_id","insert_id","time","event_properties"})
            self.assertEqual(row["event_properties"], {
                "service": service, "day_kst": "2026-12-26", "as_of_kst": "2026-12-26T01:05+09:00",
                "metric_group": "event", "metric_name": "first_open", "metric_count": 1,
                "metric_key": "event_first_open", "traffic_class": "production",
            })
            self.assertEqual(sample(AT.astimezone(timezone.utc)), row)
            self.assertEqual(sample(AT+timedelta(minutes=5))["insert_id"], row["insert_id"])
            ids.update(v["insert_id"] for v in [
                row, sample(qa=True), sample(None),
                wave.build(app, AT.date(), {"event_first_open": 2}, as_of=AT)[0],
            ])
            for invalid in (AT.replace(second=1), AT.replace(minute=4), AT.replace(tzinfo=None), AT+timedelta(days=1)):
                with self.assertRaises(ValueError):
                    sample(invalid)
        self.assertEqual(len(ids), 8)
        self.assertEqual(live.boundary(AT.astimezone(timezone.utc)+timedelta(minutes=4, seconds=59)), AT)

    def test_cohorts_have_no_browser_key_or_original_date(self):
        totals = {f"guest_{k}": 3 for k in ("retained_d1", "retained_d7", "retained_d28", "new_browser", "returning_browser")}
        for app in wave.PROJECTS:
            for instant in (AT, None):
                rows = wave.build(app, AT.date(), totals, as_of=instant)
                self.assertEqual({r["event_properties"]["metric_key"] for r in rows}, set(totals))
                self.assertEqual({r["event_properties"]["metric_group"] for r in rows}, {"guest"})
                self.assertEqual(len({r["device_id"] for r in rows}), 1)
                self.assertNotIn("2026-12-25", json.dumps(rows))
                with self.assertRaises(ValueError):
                    wave.build(app, AT.date(), {"guest_retained_user123": 1}, as_of=instant)

    def test_only_guest_aggregate_and_fixed_read_time(self):
        response = io.BytesIO(json.dumps([{"result":{"aggregateFields":{
            "rows":{"integerValue":"2"},"total":{"integerValue":"3"}}}}, {"readTime":"end"}]).encode())
        response.status = 200
        with patch.object(live.http.client,"HTTPSConnection") as connect:
            conn = connect.return_value
            conn.getresponse.return_value = response
            self.assertEqual(live.summary("credential", "baro", AT), (2, 3))
            method, path, body, headers = conn.request.call_args.args
            self.assertEqual(method, "POST")
            self.assertIn("/pilotTotals/baro/days/", path)
            self.assertTrue(path.endswith(":runAggregationQuery"))
            self.assertNotIn("credential", path+body.decode())
            self.assertIn("Authorization", headers)
            query = json.loads(body)
            self.assertEqual(query["readTime"], "2026-12-25T16:05:00Z")
            self.assertEqual(query["structuredAggregationQuery"]["structuredQuery"],
                             {"from":[{"collectionId":"guestCounters"}]})
            response.status = 403
            with self.assertRaises(wave.DeliveryError):
                live.summary("credential","baro",AT)

    def test_skip_idle_or_throttled_reads_and_reconcile(self):
        with patch.object(live, "summary", return_value=(2,3)) as summary, \
             patch.object(live.source, "read", return_value=ROWS) as read, \
             patch.object(wave, "deliver", return_value=2) as send:
            self.assertFalse(live.collect("x", "golf", AT, False))
            summary.return_value = (0,0)
            self.assertFalse(live.collect("x", "golf", AT, True))
            summary.return_value = (90,90)
            self.assertFalse(live.collect("x", "golf", AT, False))
            read.assert_not_called()
            summary.return_value = (2,3)
            self.assertTrue(live.collect("x", "golf", AT, True))
            read.assert_called_once_with("x","golf",AT.date(),live.timestamp(AT),guest=True)
            send.assert_called_once_with("golf",AT.date(),ROWS,as_of=AT)
            self.assertTrue(live.collect("x", "golf", AT.replace(minute=0), False))
            summary.side_effect = [(2,3), (2,2)]
            self.assertTrue(live.collect("x", "golf", AT, False))
            summary.side_effect = [(2,3)]
            self.assertTrue(live.collect("x", "golf", AT.replace(hour=0), False))

    def test_transport_isolated_and_checked(self):
        with patch.object(live,"published",return_value=True), patch.object(live,"summary",return_value=(2,3)), \
             patch.object(live.source,"read",side_effect=[{"event_first_open":1},ROWS]), \
             patch.object(wave,"post",return_value=(200,{"code":200,"events_ingested":2})) as post, \
             redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            self.assertEqual(live.run("credential", AT, True),1)
            self.assertIn("golf",err.getvalue())
            self.assertIn("baro guest_live_metric",out.getvalue())
            self.assertNotIn("first_open",out.getvalue()+err.getvalue())
            self.assertEqual(post.call_count,1)
            host, path, body = post.call_args.args
            self.assertEqual((host,path),("api2.amplitude.com","/2/httpapi"))
            self.assertEqual(body["api_key"],wave.PROJECTS["baro"][1])
            self.assertNotIn("credential",json.dumps(body))
        with patch.object(live,"published",return_value=False), patch.object(live,"summary") as call, \
             redirect_stderr(io.StringIO()):
            self.assertEqual(live.run("credential", AT, True),1)
            call.assert_not_called()

    def test_never_publish_unapproved_dimensions_or_partial_receipts(self):
        with patch.object(wave,"post", return_value=(200,{"code":200,"events_ingested":1})) as post:
            with self.assertRaises(ValueError):
                wave.deliver("golf", AT.date(), {"view_someone@example.org":1}, as_of=AT)
            post.assert_not_called()
            with self.assertRaises(wave.DeliveryError):
                wave.deliver("golf", AT.date(), ROWS, as_of=AT)
