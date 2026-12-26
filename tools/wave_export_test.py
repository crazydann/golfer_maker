import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import date, datetime
from unittest.mock import patch
from tools import wave_export as wave
from tools.pilot_totals_test import page

DAY = date(2024, 10, 4)


class ExportTest(unittest.TestCase):
    def test_exact_transport_and_identity(self):
        keys = set()
        for app, (service, key) in wave.PROJECTS.items():
            keys.add(key)
            totals = {"event_first_open":1, "view_other":17}
            rows = wave.build(app, DAY, totals)
            self.assertEqual(rows, wave.build(app, DAY, totals))
            self.assertEqual(len(rows), 2)
            self.assertEqual(len({row['device_id'] for row in rows}), 1)
            test_row = wave.build(app, DAY, totals, qa=True)[0]
            self.assertNotEqual(rows[0]['insert_id'], test_row['insert_id'])
            self.assertEqual(test_row['event_properties']['traffic_class'],'qa')
            self.assertEqual(datetime.fromtimestamp(test_row['time']/1000, wave.source.KST),
                             datetime(2024,10,4,tzinfo=wave.source.KST))
            for row in rows:
                self.assertEqual(set(row), {'device_id','insert_id','event_type','time','session_id','event_properties'})
                self.assertEqual(row['event_type'], 'guest_daily_metric')
                self.assertEqual(row['session_id'], -1)
                self.assertEqual(row['device_id'], 'reporting-only-'+service)
                self.assertEqual(datetime.fromtimestamp(row['time']/1000, wave.source.KST).hour, 12)
                props = row['event_properties']
                metric = props['metric_key']
                group, name = metric.split('_',1)
                self.assertEqual(props, dict(metric_key=metric, metric_group=group, metric_name=name,
                    day_kst='2024-10-04', traffic_class='production',service=service,metric_count=totals[metric]))
        self.assertEqual(len(keys), 2)

    def test_separate_qa_visits_and_stable_retries_leave_production_unchanged(self):
        def row(run_id, qa):
            with patch.dict(wave.os.environ, GITHUB_RUN_ID=run_id):
                return wave.build('golf',DAY,{'event_first_open':1},qa=qa)[0]
        self.assertNotEqual(row('101',True)['insert_id'],row('102',True)['insert_id'])
        self.assertEqual(row('101',True),row('101',True))
        self.assertEqual(row('101',False),row('102',False))
        self.assertEqual(row('private',True),row('',True))

    def test_failed_or_empty_export_never_claims_receipt(self):
        with patch.object(wave.source,'read',side_effect=[{'event_page_open':3},{}]), \
             patch.object(wave,'deliver',return_value=0),redirect_stdout(io.StringIO()) as out, \
             redirect_stderr(io.StringIO()) as err:
            self.assertEqual(wave.export('credential',DAY,1,True),1)
            self.assertNotIn('HTTP 200',out.getvalue())
            self.assertIn('empty',out.getvalue())
            self.assertIn('Incomplete daily receipt',err.getvalue())

    def test_allowlist_fails_before_send(self):
        with patch.object(wave,'post') as post:
            for name, value in [('event_first_open',v) for v in (0,-1,True,1.5,'3',2**53)]+[
                ('event_first_open\n', 1), ('event_user@example.test',1), ('screen_exercises',1)]:
                with self.assertRaises(ValueError):
                    wave.deliver('golf',DAY,{'event_first_open':1,name:value})
            self.assertFalse(post.called)
        self.assertEqual(len(wave.build('golf',DAY,{'jobtap_tap_work':1})),1)

    def test_ack_and_retry_idempotent(self):
        ok = (200,{'code':200, 'events_ingested':1})
        with patch.object(wave.time,'sleep') as wait, patch.object(wave,'post',side_effect=[(429,{}),OSError(), ok]) as post:
            self.assertEqual(wave.deliver('baro',DAY,{'action_id_trialQuick':2}),1)
            self.assertEqual(wait.call_args_list[0].args,(30,))
            self.assertEqual(len(post.call_args_list),3)
            self.assertEqual(post.call_args_list[0],post.call_args_list[2])
            host,path,body=post.call_args.args
            self.assertEqual((host,path),('api2.amplitude.com','/2/httpapi'))
            self.assertEqual(body['api_key'],wave.PROJECTS['baro'][1])
        for status,result in [(200,{'code':200,'events_ingested':0}),(200,{}),(400,{'error':'x'})]:
            with patch.object(wave,'post',return_value=(status,result)), self.assertRaises(wave.DeliveryError):
                wave.deliver('baro',DAY,{'event_page_open':1})

    def test_only_closed_guest_days_no_aggregation_from_mixed_data(self):
        with patch.object(wave.source,'read',return_value={'event_page_open':3}) as read, \
             patch.object(wave,'deliver',return_value=1) as send, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(wave.export('credential',DAY,5,True),0)
            self.assertEqual(send.call_count,10)
            for call in read.call_args_list:
                self.assertTrue(call.kwargs['guest'])
                self.assertTrue(1<=(DAY-call.args[2]).days<=5)
            self.assertNotIn('credential',out.getvalue())
            with self.assertRaises(ValueError):wave.export('credential',DAY,6,True)

    def test_projected_response(self):
        key='event_page_open'
        response=page('golf',key,'14')
        with patch.object(wave.source.http.client,'HTTPSConnection') as connect:
            conn=connect.return_value
            conn.getresponse.return_value=response
            with self.assertRaises(ValueError):wave.source.read('token','golf',DAY,None,guest=True)
            response.seek(0)
            good=io.BytesIO(response.read().replace(b'/counters/',b'/guestCounters/'))
            good.status=200
            conn.getresponse.return_value=good
            self.assertEqual(wave.source.read('token','golf',DAY,None,guest=True),{key:14})
            self.assertIn('/guestCounters?',conn.request.call_args.args[1])
            self.assertNotIn('readTime',conn.request.call_args.args[1])

    def test_refresh_and_separate_failures(self):
        with patch.object(wave,'post',return_value=(200,{'id_token':'test-token'})) as post:
            self.assertEqual(wave.login('test-refresh'),'test-token')
            self.assertEqual(post.call_args.args[0],'securetoken.googleapis.com')
        with patch.object(wave.source,'read',side_effect=[ValueError('private'),{'screen_home':1}]), \
             patch.object(wave,'deliver') as send,redirect_stderr(io.StringIO()) as err,redirect_stdout(io.StringIO()):
            self.assertEqual(wave.export('sensitive',DAY,1,True),1)
            self.assertNotIn('private',err.getvalue())
            self.assertEqual(send.call_args.args[0],'baro')


if __name__ == '__main__':
    unittest.main()
