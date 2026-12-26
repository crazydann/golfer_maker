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

    def test_receipt_gap_catches_up_after_delayed_runs_even_on_odd_slots(self):
        # 06:15 and 10:15 KST fall on odd slots. A 90-key snapshot used to
        # get skipped on both. No change in the last 15 minutes is required.
        interest = {str(i):1 for i in range(90)}
        with patch.object(live, 'summary', return_value=(90,90)) as summary, \
             patch.object(live.source, 'read', return_value=interest) as read, \
             patch.object(wave, 'deliver', return_value=90) as send:
            early = AT.replace(hour=6,minute=15)
            late = early + timedelta(hours=4)
            self.assertEqual(live.collect('x','golf',early,False),('sent',early))
            self.assertEqual(live.collect('x','golf',late,False,'20261225T2115Z'),('sent',late))
            self.assertEqual(summary.call_count,2)
            self.assertEqual(send.call_count,2)
            read.assert_called_with('x','golf',late.date(),live.timestamp(late),guest=True)

    def test_idle_and_throttle_only_advance_proven_boundaries(self):
        previous = AT - timedelta(minutes=5)
        since = '20261225T1600Z'
        with patch.object(live, 'summary',return_value=(90,90)) as summary, \
             patch.object(live.source, 'read',return_value=ROWS) as read, \
             patch.object(wave, 'deliver',return_value=2):
            self.assertEqual(live.collect('x','golf',AT,False,since),('deferred',previous))
            self.assertEqual(live.collect('x','golf',AT,False,'unavailable'),('deferred',None))
            summary.return_value=(0,0)
            self.assertEqual(live.collect('x','golf',AT,True),('empty',AT))
            summary.return_value=(2,3)
            self.assertEqual(live.collect('x','golf',AT,False,since),('unchanged',AT))
            summary.assert_called_with('x','golf',previous)
            read.assert_not_called()
            self.assertEqual(live.collect('x','golf',AT,True,since),('sent',AT))
            self.assertEqual(live.collect('x','golf',AT,False,'unavailable'),('sent',AT))
            summary.side_effect=[(2,3),(2,2)]
            self.assertEqual(live.collect('x','golf',AT,False,since),('sent',AT))
            summary.side_effect=[(2,3)]
            midnight=AT.replace(hour=0)
            self.assertEqual(live.collect('x','golf',midnight,False,'20261225T1455Z'),('sent',midnight))

    def test_checkpoint_from_verified_main_only(self):
        checkpoint=live.checkpoint
        info={'workflow_runs':[{'id':23,'head_branch':'main','event':'schedule','conclusion':'success'}]}
        jobs={'jobs':[{'name':'snapshot','id':32,'conclusion':'success'}]}
        marker={'message':'wave-confirmed-v1 golf 20261225T1605Z','annotation_level':'notice'}
        with patch.object(checkpoint,'api',side_effect=[info,jobs,[marker,{'message':'other'}]]) as api:
            self.assertEqual(checkpoint.previous(),{'golf':AT})
            self.assertEqual(api.call_args.args[0],'check-runs/32/annotations')
        for notes in [[marker,marker],[dict(marker,message='wave-confirmed-v1 golf 20261225T1607Z')]]:
            with patch.object(checkpoint,'api',side_effect=[info,jobs,notes]),self.assertRaises(ValueError):
                checkpoint.previous()
        info['workflow_runs'][0]['head_branch']='qa'
        with patch.object(checkpoint,'api',return_value=info), self.assertRaises(ValueError):
            checkpoint.previous()

    def test_deferred_preserves_receipt_in_next_run(self):
        with patch.dict(live.os.environ,SINCE_GOLF='20261225T1600Z',SINCE_BARO='20261225T1600Z'), \
             patch.object(live,'published',return_value=True), \
             patch.object(live,'summary',side_effect=[(90,90),(0,0)]),redirect_stdout(io.StringIO()) as out:
            self.assertEqual(live.run('token',AT),0)
            self.assertIn('wave-confirmed-v1 golf 20261225T1600Z',out.getvalue())
            self.assertIn('wave-confirmed-v1 baro 20261225T1605Z',out.getvalue())
            self.assertNotIn('HTTP 200',out.getvalue())

    def test_new_browser_must_be_present_for_both_production_projects(self):
        for app in wave.PROJECTS:
            values = dict.fromkeys(('guest_new_browser','event_first_open','event_page_open',
                                    'event_control_viewed','event_content_viewed','event_ui_clicked',
                                    'event_page_exited','event_shot_played' if app == 'golf' else 'event_trial_completed'),1)
            with patch.object(live,'summary',side_effect=[(8,8),(7,7),(0,0)]), \
                 patch.object(live.source,'read',return_value=values), \
                 patch.object(wave,'deliver',return_value=8) as send:
                self.assertEqual(live.collect('token',app,AT,False,verify=True),('sent',AT))
                del values['guest_new_browser']
                for _ in range(2):
                    with self.assertRaises(wave.DeliveryError):
                        live.collect('token',app,AT,False,verify=True)
                self.assertEqual(send.call_count,1)

    def test_no_credential_in_checkpoint_fallback(self):
        import tempfile
        with tempfile.NamedTemporaryFile() as out,patch.dict(live.os.environ,GITHUB_OUTPUT=out.name), \
                patch.object(live.checkpoint,'previous',side_effect=ValueError('not public')), \
                redirect_stdout(io.StringIO()) as warnings:
            live.checkpoint.main()
            self.assertNotIn('not public',warnings.getvalue())
            self.assertEqual(out.read().decode(),'golf=unavailable\nbaro=unavailable\n')

    def test_transport_isolated_and_checked(self):
        with patch.object(live,"published",return_value=True), patch.object(live,"summary",return_value=(2,3)), \
             patch.object(live.source,"read",side_effect=[{"event_first_open":1},ROWS]), \
             patch.object(wave,"post",return_value=(200,{"code":200,"events_ingested":2})) as post, \
             redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            self.assertEqual(live.run("credential", AT, True),1)
            self.assertIn("golf",err.getvalue())
            self.assertNotIn("wave-confirmed-v1 golf",out.getvalue())
            self.assertIn("wave-confirmed-v1 baro 20261225T1605Z",out.getvalue())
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
