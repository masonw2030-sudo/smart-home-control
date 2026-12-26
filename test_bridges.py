"""Protocol tests: all device I/O terminates at the test double."""
import json
import unittest
from unittest.mock import patch

from bridges import DeviceError, Source
from server import sweep_sessions
import test_server


def connect(kind, **kw):
    kw.setdefault("monitor",False)
    return Source.from_form(dict(address='192.168.1.42',provider=kind,**kw))


class DeviceTests(unittest.TestCase):
    def exercise(self, src, payload, action, expected, action_args=None):
        with patch.object(Source,'request',return_value=payload) as call:
            rows=src.snapshot()['items']
            self.assertEqual(call.call_count,1)
            self.assertNotIn("write",call.call_args.kwargs)
            src.send({"entity":rows[0]["entity_id"],"service":action,"args":action_args or {}})
            self.assertEqual(call.call_args.args,expected)
            self.assertTrue(call.call_args.kwargs['write'])
            return rows

    def test_wled(self):
        src=connect('wled')
        payload={"on":True,"bri":199,"seg":[{"id":0,"col":[[12,22,33]]}]}
        self.exercise(src,payload,'turn_on',('/json/state',{'on':True,'bri':204}),{'brightness_pct':80})
        self.exercise(src,payload,'turn_on',('/json/state',{'on':True,'seg':[{'id':0,'col':[[220,10,90]]}]}),{'rgb_color':[220,10,90]})
        self.exercise(src,payload,'turn_off',('/json/state',{'on':False}))

    def test_shelly(self):
        payload={"switch:0":{"output":False,"apower":0},"temperature:2":{"tC":24}}
        rows=self.exercise(connect('shelly'),payload,'turn_on',('/rpc/Switch.Set',{'id':0,'on':True}))
        self.assertEqual([r['state'] for r in rows],['off','0','24'])
        self.exercise(connect('shelly'),{"light:3":{"output":True,"brightness":38}},'turn_on',
                      ('/rpc/Light.Set',{'id':3,'on':True,'brightness':76}),{'brightness_pct':76})

    def test_esp(self):
        self.exercise(connect('esp',component='switch',entity='Desk fan'),{"state":"ON","value":True},
                      'turn_off',('/switch/Desk%20fan/turn_off',''))
        self.exercise(connect('esp',component='light',entity='Cafe'),{"state":"ON","brightness":75},
                      'turn_on',('/light/Cafe/turn_on?brightness=51',''),{'brightness_pct':20})
        with self.assertRaises(DeviceError):
            connect('esp',component='switch',entity='../something')

    def test_gen1_relay_and_meter(self):
        payload = {"relays":[{"ison":False}], "meters":[{"power":12.4}], "hum":{"value":71}}
        rows=self.exercise(connect('shelly1'),payload,'turn_on',('/relay/0?turn=on',))
        self.assertEqual([r['state'] for r in rows],['off','12.4','71'])
        src=connect('shelly1')
        with patch.object(Source,'request',return_value=dict(payload,rollers=[{"state":"stop"}])):
            self.assertEqual(len(src.snapshot()['items']),2)
            self.assertEqual(src.controls,{})

    def test_openhab(self):
        src=connect('openhab',tls=True,access='test-token')
        self.assertNotIn('test-token',repr(src))
        self.assertEqual(src.port,8443)
        self.exercise(src,[{'name':'Desk','state':'78','type':'Dimmer'}],
                      'turn_on',('/rest/items/Desk','87'),{'brightness_pct':87})
        with self.assertRaises(DeviceError):
            connect('openhab',access='test-token')

    def test_monitor_only(self):
        src=Source.from_form(dict(provider="wled",address="192.168.1.42"))
        self.assertTrue(src.monitor)
        with patch.object(Source,'request',return_value={"on":True,"bri":34}) as call:
            item=src.snapshot()['items'][0]
            with self.assertRaises(DeviceError):
                src.send({"entity":item["entity_id"],"service":"turn_off"})
            self.assertEqual(call.call_count,1)

    def test_tasmota(self):
        self.exercise(connect('tasmota'),{'StatusSTS':{'POWER2':'ON'}},
                      'turn_off',('/cm?cmnd=POWER2+OFF',))

    def test_invalid_addresses(self):
        for value in ('localhost','127.0.0.1','192.168.1.6/extra','10.0.0.1:22','8.8.8.8','169.254.1.1','::1','10.1.2.255'):
            with self.subTest(value=value),self.assertRaises(DeviceError):
                Source.from_form(dict(provider='wled',address=value))

    def test_no_commands_for_unknown_channels(self):
        src=connect('shelly')
        with patch.object(Source,'request',return_value={'switch:2':{'output':True}}) as call:
            item=src.snapshot()['items'][0]
            for body in (dict(entity='unknown',service='turn_on'),dict(entity=item['entity_id'],service='other'),
                         dict(entity=item['entity_id'],service='turn_on',args={'brightness_pct':42})):
                with self.assertRaises(DeviceError):
                    src.send(body)
            self.assertEqual(call.call_count,1)


class DeviceSessions(unittest.TestCase):
    setUp=test_server.ProfileTests.setUp
    call=test_server.ProfileTests.call

    def test_authorisation_and_revocation(self):
        form=dict(action='connect',address='192.168.1.80',provider='wled')
        with patch.object(Source,'request',return_value={'on':True,'bri':42}) as call:
            self.call('/api/device',form,401)
            self.assertEqual(call.call_count,0)
            self.call('/api/register',self.user)
            tag=self.call('/api/session')['session']
            response=self.call('/api/device',dict(form,session=tag))
            self.assertEqual(call.call_count,1)
            self.assertNotIn('192.168.1.80',json.dumps(self.call('/api/home')))
            self.call('/api/logout',dict(session=tag))
            self.assertEqual(self.server.bridges,{})
            self.call('/api/login',self.user)
            self.call('/api/device',dict(action='read',id=response['id'],session=self.call('/api/session')['session']),410)
            self.assertEqual(call.call_count,1)

    def test_pending_failure_drops_credentials_after_sweep(self):
        tag=self.call('/api/register',self.user)['session']
        def timeout(*args,**kwargs):
            with self.server.lock:
                sweep_sessions(self.server)
            raise DeviceError("Device timed out.")
        with patch.object(Source,'request',side_effect=timeout):
            self.call('/api/device', dict(action='connect',provider='openhab',address='192.168.1.42',
                                        tls=True,access='temporary',session=tag),400)
        self.assertFalse(any(self.server.bridges.values()))

    def test_session_monitor_and_disconnect(self):
        tag=self.call('/api/register',self.user)['session']
        with patch.object(Source,'request',return_value={'on':False,'bri':42}) as call:
            state=self.call('/api/device',dict(action='connect',provider='wled',address='192.168.1.42',session=tag))
            link=dict(id=state['id'],session=tag)
            self.call('/api/device', dict(link,action='send',service='turn_on',
                       entity=state['items'][0]['entity_id'],monitor=False),400)
            self.assertEqual(call.call_count,1)
            for _ in range(2):
                self.call('/api/device',dict(link,action='disconnect'))
            self.assertFalse(any(self.server.bridges.values()))


if __name__=='__main__':
    unittest.main()
