"""Offline protocol and permission checks. No request leaves this process."""
import json
import struct
import unittest
from unittest.mock import patch

import mac_audio
import nearby
from bridges import Source, DeviceError, identify
from speaker import Player, SpeakerError, xml
from vendor import Vendor, VendorError
import test_server


def samsung_fixture():
    """Protocol fixtures are only imported by tests, never bundled with the app."""
    def device(uid,label,features,parent=None):
        caps=[dict(id=k,status={attr:dict(value=v) for attr,v in status.items()}) for k,status in features.items()]
        for c in caps:
            if c['id']=='temperatureMeasurement':
                c['status']['temperature']['unit']='°C'
        return dict(deviceId=uid,label=label,components=[dict(id='main',capabilities=caps)],
                    parentDeviceId=parent,health={"state":"ONLINE"})
    return {"items":[
        device('tv','Living room TV',{'switch':{'switch':'on'},'tvChannel':{'tvChannel':12},
                'mediaInputSource':{'inputSource':'HDMI1','supportedInputSources':['HDMI1','HDMI2','digitalTv']},
                'audioVolume':{'volume':23},'audioMute':{'mute':'unmuted'}}),
        device('desk','Reading lamp',{'switch':{'switch':'on'},'switchLevel':{'level':58}},'tv'),
        device('wash','Washing machine',{'washerOperatingState':{'machineState':'run','washerJobState':'rinse',
               'supportedMachineStates':['pause','stop'],'completionTime':'2026-12-26T07:30:00Z'}}),
        device('bake','Oven',{'ovenOperatingState':{'machineState':'run','ovenJobState':'cooking'},
               'temperatureMeasurement':{'temperature':180},'switch':{'switch':'on'}}),
        device('clean','Dishwasher',{'dishwasherOperatingState':{'machineState':'stop','dishwasherJobState':'finish'}}),
        device('dry','Dryer',{'dryerOperatingState':{'machineState':'pause','dryerJobState':'drying'}}),
        device('audio','Kitchen speaker',{'audioVolume':{'volume':27},'mediaPlayback':{'playbackStatus':'paused',
                'supportedPlaybackCommands':['play','pause']}}),
        device('cold','Fridge',{'contactSensor':{'contact':'closed'}})]}


def account(provider,**kwargs):
    return Vendor(dict(provider=provider,access="example-only",monitor=False,**kwargs))


class AccountTests(unittest.TestCase):
    def test_tv_keypad_sound_light_and_hub(self):
        src=account('smartthings')
        data=samsung_fixture()
        tv=data['items'][0]
        tv['status']={'components':{'main':{
            'keypadInput':{'supportedKeyCodes':{'value':['UP','DOWN','LEFT','RIGHT','SELECT']}},
            'soundDetection':{'soundDetected':{'value':'dogBarking'}},
            'soundSensor':{'sound':{'value':'detected'}},
            'soundPressureLevel':{'soundPressureLevel':{'value':38,'unit':'dB'}},
            'illuminanceMeasurement':{'illuminance':{'value':0,'unit':'lux'}}}}}
        data['items'].append(dict(deviceId='hub',label='TV Hub',type='HUB'))
        data['items'][1].update(parentDeviceId=None,matter={'hubDeviceId':'hub'})
        with patch.object(src,'request',return_value=data) as req:
            rows=src.snapshot()['items']
            self.assertEqual(rows[-1]['attributes']['symbol'],'hub')
            self.assertEqual(rows[1]['attributes']['hub_id'],'hub')
            readings=dict(rows[0]['attributes']['readings'])
            self.assertEqual([readings[k] for k in ('Sound','Sound detected','Sound level','Light')],
                             ['detected','dogBarking','38 dB','0 lux'])
            req.return_value={'results':[{'status':'ACCEPTED'}]}
            for key,code in zip(['up','down','left','right','ok'],['UP','DOWN','LEFT','RIGHT','SELECT']):
                src.send(dict(entity=rows[0]['entity_id'],service='remote_key',args={'key':key}))
                self.assertEqual(req.call_args.args[1]['commands'],[dict(component='main',capability='keypadInput',
                                                                          command='sendKey',arguments=[code])])
            for invalid in [{'key':'home'},{'key':'ok','text':'no'},{'key':[]}]:
                with self.assertRaises(VendorError):
                    src.send(dict(entity=rows[0]['entity_id'],service='remote_key',args=invalid))
            self.assertEqual(req.call_count,6)

    def test_smartthings_hub_capabilities_and_status(self):
        src=account('smartthings')
        with patch.object(src,'request',return_value=samsung_fixture()) as req:
            data=src.snapshot()
            self.assertNotIn('example-only',json.dumps(data))
            self.assertEqual(req.call_count,1)
            tv,lamp,washer,oven,dishwasher,dryer,audio,fridge=data['items']
            self.assertEqual(tv['attributes']['symbol'],'tv')
            self.assertEqual(tv['attributes']['children'],['Reading lamp'])
            self.assertEqual(lamp['attributes']['hub_id'],'tv')
            self.assertEqual(oven['attributes']['symbol'],'oven')
            self.assertEqual(washer['attributes']['readings'],[['Stage','rinse']])
            self.assertEqual(audio['attributes']['supported_features'],16389)
            for row in (oven,dishwasher,dryer,fridge,washer):
                for service in ('turn_on','setMachineState','cycle_start'):
                    with self.assertRaises(VendorError):
                        src.send(dict(entity=row['entity_id'],service=service))
            self.assertEqual(req.call_count,1)
            src.send(dict(entity=washer['entity_id'],service='cycle_pause'))
            self.assertEqual(req.call_args.args,('/devices/wash/commands',{'commands':[{
                'capability':'washerOperatingState','component':'main','command':'setMachineState','arguments':['pause']}]}))
            src.send(dict(entity=tv['entity_id'],service='volume_set',args={'volume_level':0.32}))
            self.assertEqual(req.call_args.args[1]['commands'][0]['arguments'],[32])
            src.send(dict(entity=audio['entity_id'],service='media_play'))
            self.assertEqual(req.call_args.args[1]['commands'][0]['command'],'play')
            with self.assertRaises(VendorError):
                src.send(dict(entity=tv['entity_id'],service='volume_set',args={'volume_level':1.5}))

    def test_tv_inputs_and_channels(self):
        src=account('smartthings')
        with patch.object(src,'request',return_value=samsung_fixture()) as req:
            tv=src.snapshot()['items'][0]['entity_id']
            for service,field,value,command in [('set_channel','channel','7.1','setTvChannel'),('select_source','source','HDMI2','setInputSource')]:
                src.send(dict(entity=tv,service=service,args={field:value}))
                result=req.call_args.args[1]['commands'][0]
                self.assertEqual((result['command'],result['arguments']),(command,[value]))
                for args in [{field:'HDMI42'},{field:value,'other':1},{}]:
                    with self.assertRaises(VendorError):
                        src.send(dict(entity=tv,service=service,args=args))

    def test_smartthings_health_pagination_and_missing_parent(self):
        src=account('smartthings')
        items=samsung_fixture()['items']
        items[1]['health']={'state':'OFFLINE'}
        start={'items':[items[1]],'_links':{'next':{'href':'https://api.smartthings.com/v1/devices?page=2'}}}
        with patch.object(src,'request',side_effect=[start,{'items':items[2:]}]):
            lamp=src.snapshot()['items'][0]
            self.assertEqual(lamp['state'],'unavailable')
            self.assertNotIn('hub',lamp['attributes'])
            with self.assertRaises(VendorError):
                src.send(dict(entity=lamp['entity_id'],service='turn_on'))
        start['_links']['next']['href']='https://outside.invalid/v1/devices'
        with patch.object(src,'request',return_value=start) as req,self.assertRaises(VendorError):
            src.snapshot()
        self.assertEqual(req.call_count,1)

    def test_sonos_playback_and_volume(self):
        src=account('sonos',choice='group:1')
        with patch.object(src,'request',side_effect=[
                {'households':[{'id':'one'}]}, {'groups':[{'id':'group:1','name':'Office'}]},
                {'playbackState':'PLAYBACK_STATE_PLAYING','availablePlaybackActions':{'canPause':True}},
                {'volume':15,'muted':False}, {},{}]) as req:
            row=src.snapshot()['items'][0]
            self.assertEqual(row['state'],'playing')
            src.send(dict(entity=row['entity_id'],service='media_pause'))
            self.assertEqual(req.call_args.args,('/groups/group:1/playback/pause',{}))
            src.send(dict(entity=row['entity_id'],service='volume_mute',args={'is_volume_muted':True}))
            self.assertEqual(req.call_args.args,('/groups/group:1/groupVolume/mute',{'muted':True}))
            with self.assertRaises(VendorError):
                src.send(dict(entity=row['entity_id'],service='media_next_track'))

    def test_homeconnect_monitor_only(self):
        src=account('homeconnect',choice='OVEN-1')
        catalog={'data':{'homeappliances':[dict(haId='OVEN-1',name='Kitchen',type='Oven',brand='Bosch')]}}
        status={'data':{'status':[dict(key='BSH.Common.Status.OperationState',value='BSH.Common.EnumType.OperationState.Run'),
                                  dict(key='Cooking.Oven.Status.CurrentCavityTemperature',value=155,unit='°C')]}}
        with patch.object(src,'request',side_effect=[catalog,status]) as req:
            row=src.snapshot()['items'][0]
            self.assertTrue(src.monitor)
            self.assertEqual(req.call_args.args,('/homeappliances/OVEN-1/status',))
            self.assertEqual(row['attributes']['readings'],[['Current Cavity Temperature','155 °C']])
            self.assertEqual(row['state'],'Run')
            with self.assertRaises(VendorError):
                src.send(dict(entity=row['entity_id'],service='turn_on'))

    def test_govee_catalog_and_packed_rgb(self):
        src=account('govee',choice='AA:BB')
        cap=[dict(instance=k,type='devices.capabilities.'+k,state={'value':v}) for k,v in
             [('powerSwitch',1),('brightness',45),('colorRgb',66051)]]
        data={'data':[{'device':'AA:BB','sku':'H1','type':'devices.types.light','capabilities':cap}]}
        with patch.object(src,'request',side_effect=[data,data,{'payload':{'capabilities':cap}},{}]) as req:
            self.assertEqual(src.catalog(),{'items':[{'id':'AA:BB','name':'H1'}]})
            row=src.snapshot()['items'][0]
            self.assertEqual(row['attributes']['rgb_color'],[1,2,3])
            src.send(dict(entity=row['entity_id'],service='turn_on',args={'rgb_color':[255,0,1]}))
            self.assertEqual(req.call_args.args[1]['payload']['capability']['value'],16711681)
            self.assertNotIn('Authorization',src.headers())

    def test_lifx_and_switchbot(self):
        src=account('lifx')
        lights=[{'id':'123','label':'Office','power':'on','brightness':0.5,'connected':True}]
        with patch.object(src,'request',side_effect=[lights,{'results':[{'status':'ok'}]}]) as req:
            row=src.snapshot()['items'][0]
            src.send(dict(entity=row['entity_id'],service='turn_off'))
            self.assertEqual(req.call_args.args,('/lights/id:123/state',{'power':'off'},'PUT'))
        src=account('switchbot',choice='123',secret='test-secret')
        self.assertNotIn('test-secret',json.dumps(src.headers()))
        self.assertNotEqual(src.headers()['nonce'],src.headers()['nonce'])
        with patch.object(src,'request',side_effect=[
                {'body':{'deviceList':[dict(deviceId='123',deviceName='Socket',deviceType='Plug Mini')]}},
                {'body':{'power':'on'}},{}]) as req:
            row=src.snapshot()['items'][0]
            src.send(dict(entity=row['entity_id'],service='turn_off'))
            self.assertEqual(req.call_args.args[1]['command'],'turnOff')

    def test_denied_and_invalid_credentials(self):
        for bad in ('','invalid\nkey','two words',None,'x'*8300):
            with self.assertRaises(VendorError):
                Vendor(dict(provider='smartthings',access=bad))
        src=Vendor(dict(provider='smartthings',access='example'))
        with patch.object(src,'request',return_value=samsung_fixture()) as req:
            row=src.snapshot()['items'][0]
            with self.assertRaises(VendorError):
                src.send(dict(entity=row['entity_id'],service='turn_off',monitor=False))
            self.assertEqual(req.call_count,1)
        with patch('vendor.http.client.HTTPSConnection') as conn:
            conn.return_value.getresponse.return_value.status=302
            with self.assertRaises(VendorError):
                src.snapshot()
            self.assertEqual(conn.call_count,1)
            self.assertEqual(conn.call_args.args,('api.smartthings.com',443))


class LocalTests(unittest.TestCase):
    def test_discovery_continues_after_a_transient_receive_error(self):
        packet=b'{"method":"getPilot","result":{"state":true}}'
        for error in (BlockingIOError,InterruptedError,ConnectionResetError,ConnectionRefusedError):
            with self.subTest(error=error),patch('nearby.socket.socket') as socket,patch('nearby.select.select') as ready:
                udp=socket.return_value.__enter__.return_value
                ready.side_effect=[([udp],[],[])]*3+[([],[],[])]
                udp.recvfrom.side_effect=[(packet,('192.168.1.21',38899)),error(),
                                          (packet,('192.168.1.22',38899))]
                self.assertEqual([d['address'] for d in nearby.discover()],['192.168.1.21','192.168.1.22'])
                udp.setblocking.assert_called_with(False)

    def test_discovery_reports_network_errors_without_retrying_forever(self):
        with patch('nearby.socket.socket') as socket,patch('nearby.select.select') as ready:
            udp=socket.return_value.__enter__.return_value
            ready.return_value=([udp],[],[])
            udp.recvfrom.side_effect=PermissionError()
            with self.assertRaises(PermissionError):
                nearby.discover()
            udp.recvfrom.assert_called_once()
            udp.recvfrom.reset_mock()
            udp.recvfrom.side_effect=ConnectionResetError()
            with self.assertRaises(ConnectionResetError):
                nearby.discover()
            self.assertLessEqual(udp.recvfrom.call_count,384)

    def test_ssdp_and_resources_stay_on_speaker(self):
        def packet(addr):
            return ('HTTP/1.1 200 OK\r\nST: '+nearby.TARGETS[2]+'\r\nLOCATION: http://'+addr+'\r\n\r\n').encode()
        ip='192.168.1.27'
        self.assertEqual(nearby.parse_ssdp(packet(ip+':1400/xml/device_description.xml'),ip)['provider'],'speaker')
        player=Player(ip,1400,'/xml/device_description.xml')
        for addr in [ip+':25/root.xml',ip+':1400/path?test=1','192.168.1.3:1400/device.xml','outside.invalid/a']:
            self.assertIsNone(nearby.parse_ssdp(packet(addr),ip))
            with self.assertRaises(SpeakerError):
                player.resource('http://'+addr)
        with self.assertRaises(SpeakerError):
            xml(b'<!DOCTYPE x><x/>')

    def test_mdns_and_wiz(self):
        ip='192.168.1.28'
        labels=nearby.question('_wled')[12:-4]
        value=b'\x04Desk'+labels
        data=struct.pack('!6H',0,0x8400,0,1,0,0)+labels+struct.pack('!HHIH',12,1,60,len(value))+value
        self.assertEqual(nearby.parse_mdns(data,ip)[0]['provider'],'wled')
        for packet in (data[:5],data[:-1],data[:12]+b'\xc0\x0c',b''):
            self.assertEqual(nearby.parse_mdns(packet,ip),[])
        self.assertEqual(nearby.parse_mdns(data,'127.0.0.1'),[])
        msg=b'{"method":"getPilot","result":{"state":true,"dimming":42}}'
        self.assertEqual(nearby.wiz_advertisement(msg,ip)['provider'],'wiz')
        self.assertIsNone(nearby.wiz_advertisement(msg,'8.8.8.8'))
        src=Source.from_form(dict(provider='wiz',address=ip,monitor=False))
        with patch('bridges.socket.socket') as socket:
            sock=socket.return_value.__enter__.return_value
            sock.recv.side_effect=[msg,b'{"method":"setPilot","result":{"success":true}}']
            light=src.snapshot()['items'][0]
            src.send(dict(entity=light['entity_id'],service='turn_on',args={'brightness_pct':62}))
            self.assertEqual(json.loads(sock.send.call_args.args[0]),{'method':'setPilot','params':{'state':True,'dimming':62}})
            self.assertEqual(sock.connect.call_args.args,((ip,38899),))

    def test_typed_identification(self):
        with patch.object(Source,'request',return_value={'name':'Desk','gen':2}) as req:
            self.assertEqual(identify('192.168.1.5')['provider'],'shelly')
            with self.assertRaises(DeviceError):
                identify('127.0.0.1')
            self.assertEqual(req.call_count,1)

    def test_speaker_description_and_control(self):
        p=Player('192.168.1.25',1400,'/desc.xml')
        root=xml(b'<root><device><friendlyName>Lounge</friendlyName><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/control</controlURL><SCPDURL>/spec</SCPDURL></service></device></root>')
        spec=xml(b'<scpd><action><name>GetVolume</name></action><action><name>SetVolume</name></action><stateVariable><name>Volume</name><allowedValueRange><maximum>80</maximum></allowedValueRange></stateVariable></scpd>')
        with patch.object(p,'fetch',side_effect=[root,spec,xml(b'<body><GetVolumeResponse><CurrentVolume>20</CurrentVolume></GetVolumeResponse></body>'),xml(b'<body><SetVolumeResponse/></body>')]) as fetch:
            state,data=p.state()
            self.assertEqual(data['volume_level'],0.25)
            self.assertEqual(data['supported_features'],4)
            p.send('volume_set',{'volume_level':.5},4)
            self.assertIn(b'<DesiredVolume>40</DesiredVolume>',fetch.call_args.args[2])
            with self.assertRaises(SpeakerError):
                p.send('media_play',{},4)

    def test_mac_output_requires_confirmation(self):
        with patch('mac_audio.sys.platform','darwin'),patch('mac_audio.Outputs') as outputs:
            with self.assertRaises(ValueError):
                mac_audio.choose({'output':12,'name':'Speakers'})
            outputs.assert_not_called()
            mac_audio.choose({'output':12,'name':'Speakers','confirmed':True})
            outputs.return_value.choose.assert_called_once_with(12,'Speakers')


class SessionTests(unittest.TestCase):
    setUp=test_server.ProfileTests.setUp
    call=test_server.ProfileTests.call

    def test_speaker_ref_bound_to_session_and_address(self):
        ip='192.168.1.26'
        tag=self.call('/api/register',self.user)['session']
        item=dict(provider='speaker',address=ip,name='Player',port=1400,path='/desc.xml')
        with patch('nearby.discover',return_value=[item]):
            row=self.call('/api/device',dict(action='discover',session=tag))['items'][0]
        self.assertNotIn('path',row)
        body=dict(action='connect',provider='speaker',address=ip,session=tag,ref=row['ref'])
        self.call('/api/device',dict(body,address='192.168.1.34'),400)
        self.call('/api/logout',dict(session=tag))
        body['session']=self.call('/api/login',self.user)['session']
        self.call('/api/device',body,400)

    def test_vendor_token_never_exported(self):
        tag=self.call('/api/register',self.user)['session']
        body=dict(action='connect',session=tag,provider='smartthings',access='test-private-key')
        with patch.object(Vendor,'request',return_value=samsung_fixture()):
            result=self.call('/api/device',body)
            self.assertNotIn(body['access'],json.dumps(result))
            self.assertNotIn(body['access'],json.dumps(self.call('/api/home')))
            self.call('/api/device',dict(action='disconnect',session=tag,id=result['id']))
            self.assertFalse(any(self.server.bridges.values()))


if __name__=='__main__':
    unittest.main()
