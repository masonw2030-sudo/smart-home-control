// Run with node --test tools/test_routines.mjs. No network, browser or real clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

process.env.TZ='Australia/Sydney';
const source=readFileSync(new URL('../devices.js',import.meta.url),'utf8');
// Expose the closure to this test only. Use the shipping scheduler, preview,
// reference resolver and action allowlist without adding a debug API to Forma.
const home=source.slice(source.indexOf('window.formaHome=(()=>{')).replace(
  'return {render,update,event,',
  'return {state,armed,enableRoutine,run,previewRoutine,nextOccurrence,describeTrigger,evaluate,render,update,event,'
);
const monday=+new Date(2026,11,28,7,59,30);
const origin='ws://test.invalid/api/websocket';
const watch={id:'sensor.meter',name:'Power',origin};
const light={id:'light.desk',name:'Lamp',origin,action:'turn_off'};
const scene={id:'one',name:'Evening',trigger:'manual',steps:[light]};
const time={...scene,trigger:'time',time:'08:00'};
const sensor={...scene,trigger:'state',watch,op:'above',value:'800'};
const sustained={...sensor,holdSeconds:10};
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('a failed direct poll does not refresh hold freshness',async()=>{
  const pollSource=source.slice(
    source.indexOf('async function pollDirect'),
    source.indexOf('\n// Re-read local states')
  );
  const direct={
    id:'direct',provider:'Samsung Wi-Fi',polling:false,lastRead:100,
    items:[{entity_id:'sensor.direct',state:'900'}],
  };
  const context={
    Date:{now:()=>1000},
    sources:new Map([['direct',direct]]),
    api:async()=>{throw Object.assign(new Error('Wait a moment'),{status:503})},
    keyQueues:new Map(),byId:new Map(),record(){},combine(){},
    reviewChannels(){},endSession(){},clearInterval(){},
  };
  runInNewContext(pollSource,context);
  await assert.rejects(context.pollDirect(direct),/Wait a moment/);
  assert.equal(direct.lastRead,100);

  direct.polling=false;
  context.api=async()=>({items:[{entity_id:'sensor.direct',state:'900'}]});
  await context.pollDirect(direct);
  assert.equal(direct.lastRead,1000);
});

function fixture(rule,initial=monday){
  let now=initial;
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[now]))}
    static now(){return now}
  }
  const messages=[],commands=[],events={};
  const hub={provider:'Home Assistant',monitor:false},sources=new Map([['ha',hub]]);
  const meter={entity_id:watch.id,source:'ha',state:'400'};
  const lamp={entity_id:light.id,source:'ha',state:'on'};
  const byId=new Map([[watch.id,meter],[light.id,lamp]]);
  const elements=new Map();
  function node(tag,text=''){
    return {tag,text,hidden:true,append(...children){this.text+=children.map(c=>c.text).join(' ')},querySelector(){return {}}};
  }
  function $(id){
    if(!elements.has(id))elements.set(id,node('div'));
    return elements.get(id);
  }
  const listen=(key,fn)=>(events[key]??=[]).push(fn);
  const context={
    Date:Clock,$,node,modal(){elements.clear()},button:text=>node('button',text),
    window:{addEventListener:listen},navigator:{platform:''},document:{hidden:false,addEventListener:listen},
    setInterval(){},ended:false,readLocal:()=>JSON.stringify({rules:[rule]}),
    saveLocal(){assert.fail('Unexpected profile write')},
    byId,sources,socket:{url:origin},busy:new Set(),restricted:()=>context.monitor,
    readOnly:d=>context.monitor||sources.get(d.source)?.monitor,
    canAct:d=>d&&!context.readOnly(d)&&!context.offlineDevice(d)&&d.state!=='unknown'&&d.attributes?.controllable!==false,
    domain:d=>d.entity_id.split('.')[0],offlineDevice:d=>d.state==='unavailable',
    numeric:d=>d.state.trim()&&Number.isFinite(+d.state)?+d.state:null,stateLabel:d=>d.state,
    command:async(d,key,args)=>{commands.push([d.entity_id,key,args]);return true},
    record:(msg,type)=>messages.push([msg,type]),notify(){},
  };
  runInNewContext(home,context);
  const api=context.window.formaHome,r=api.state.rules[0];
  const tick=ms=>{now+=ms;api.evaluate()};
  const advance=seconds=>{for(let i=0;i<seconds;i++)tick(1000)};
  const sample=value=>{meter.state=value;api.evaluate()};
  const event=key=>events[key].forEach(fn=>fn());
  const preview=()=>{api.previewRoutine(r);return $('routinePreview').text};
  return {api,r,context,commands,messages,hub,lamp,meter,byId,sources,tick,advance,sample,event,preview,enable:()=>api.enableRoutine(r)};
}

test('old daily schedules, old immediate crossings and manual scenes retain their behaviour',async()=>{
  const daily=fixture(time);
  assert.equal(daily.api.describeTrigger(daily.r),'Daily at 08:00');
  daily.enable();daily.tick(30000);daily.tick(1000);
  assert.equal(daily.commands.length,1);
  await settle();
  daily.tick(86400000);
  assert.equal(daily.commands.length,2);
  const change=fixture(sensor);
  change.enable();change.sample('800');change.sample('801');change.sample('810');
  assert.equal(change.commands.length,1);
  const manual=fixture(scene);
  await manual.api.run(manual.r);
  assert.equal(manual.commands.length,1);
});
test('start at the selected local minute only, without replay or firing on enable',async()=>{
  const f=fixture({...time,days:[2,4]});
  assert.equal(f.api.nextOccurrence(f.r,new Date(monday)).getDay(),2);
  f.enable();f.tick(30000);
  f.tick(86400000+60000); // Tuesday 08:01. No catch-up.
  f.tick(86400000-60000);
  assert.equal(f.commands.length,0);
  f.tick(86400000);await settle();f.tick(20000);
  assert.equal(f.commands.length,1);
  const late=fixture(time,monday+30000);
  late.enable();late.tick(1000);
  assert.equal(late.commands.length,0);
  for(const days of [[],[7],['1'],null])assert.equal(fixture({...time,days}).enable(),false);
});
test('Sunday midnight crosses the week and year at the correct local time',()=>{
  const f=fixture({...time,time:'00:00',days:[0]},+new Date(2026,11,31,23,59,59));
  f.enable();f.tick(1000);f.tick(86400000);
  assert.equal(f.commands.length,0);
  f.tick(86400000);
  assert.equal(f.commands.length,1);
});
test('Sydney daylight saving skips the missing hour and runs a repeated hour only once',async()=>{
  const r={...time,time:'02:30',days:[0]};
  const spring=new Date(2026,9,4,1,59,59),f=fixture(r,+spring);
  assert.equal(f.api.nextOccurrence(f.r,spring).getDate(),11);
  f.enable();f.tick(1000);f.tick(1800000);
  assert.equal(f.commands.length,0);
  const first=Date.parse('2026-04-05T02:30:00+11:00');
  const autumn=fixture(r,first-1000);
  autumn.enable();autumn.tick(1000);await settle();autumn.tick(3600000);
  assert.equal(autumn.commands.length,1);
  const missed=fixture(r,first-1000);
  missed.enable();missed.tick(3601000);
  assert.equal(missed.commands.length,0);
});
test('a sustained trigger requires a fresh crossing and fires only once',()=>{
  const f=fixture(sustained);
  f.sample('900');f.enable();f.advance(12);
  assert.equal(f.commands.length,0);
  f.sample('800');f.sample('801');f.advance(9);
  assert.equal(f.commands.length,0);
  f.advance(1);f.advance(70);
  assert.equal(f.commands.length,1);
});
test('a sub-refresh false event resets the hold before the next rendered snapshot',()=>{
  const f=fixture(sustained);
  f.enable();f.sample('900');f.advance(9);
  f.meter.state='800';f.api.checkHold(watch.id);
  f.meter.state='901';f.api.checkHold(watch.id);
  f.tick(100);f.advance(9);
  assert.equal(f.commands.length,0);
  f.advance(1);
  assert.equal(f.commands.length,1);
});
for(const reason of ['unknown','unavailable','invalid','blank','removed','disconnected','replaced','sleep','rollback','hidden','pagehide','paused']){
  test('hold is cancelled when '+reason,()=>{
    const f=fixture(sustained);
    f.enable();f.sample('900');f.advance(8);
    switch(reason){
      case 'removed':f.byId.delete(watch.id);f.api.checkHold(watch.id);f.byId.set(watch.id,f.meter);break;
      case 'disconnected':f.sources.delete('ha');f.tick(10000);f.sources.set('ha',f.hub);break;
      case 'replaced':f.sources.set('ha',{...f.hub});break;
      case 'sleep':f.tick(60000);break;
      case 'rollback':f.tick(-30000);break;
      case 'hidden':f.context.document.hidden=true;f.event('visibilitychange');f.advance(12);
        f.context.document.hidden=false;f.event('visibilitychange');break;
      case 'pagehide':f.event('pagehide');break;
      case 'paused':f.api.armed.clear();break;
      default:f.sample(reason==='blank'?' ':reason);f.sample('900');
    }
    f.advance(45);
    assert.equal(f.commands.length,0);
    if(reason==='paused')f.enable();
    f.sample('799');f.sample('950');f.advance(10);
    assert.equal(f.commands.length,1);
  });
}
test('a polled sensor must supply a confirming sample, and stale collection cancels the hold',()=>{
  const f=fixture(sustained);
  f.hub.pollMs=15000;f.hub.lastRead=monday;
  f.enable();f.sample('900');f.advance(15);
  assert.equal(f.commands.length,0);
  f.hub.lastRead=monday+15000;f.tick(1);
  assert.equal(f.commands.length,1);
  const g=fixture(sustained);
  g.hub.pollMs=15000;g.hub.lastRead=monday;
  g.enable();g.sample('900');g.advance(35);
  g.hub.lastRead=monday+35000;g.tick(1);
  assert.equal(g.commands.length,0);
});
test('preview does not change arming, save a profile, or send a command',()=>{
  for(const r of [scene,time,sustained]){
    const f=fixture(r);
    if(r.trigger!=='manual')f.enable();
    f.sample('900');f.advance(2);
    const before=JSON.stringify([...f.api.armed]);
    assert.match(f.preview(),/Ready/);assert.match(f.preview(),/No commands sent/);
    assert.equal(JSON.stringify([...f.api.armed]),before);
    assert.equal(f.commands.length,0);
  }
});
test('read-only, wrong controller, busy and unsupported actions cannot issue commands',async()=>{
  for(const setup of [f=>f.hub.monitor=true,f=>f.context.monitor=true,f=>f.context.socket.url='ws://other.invalid',
                      f=>f.context.busy.add(light.id),f=>f.r.steps[0].action='unlock',f=>f.lamp.state='unavailable']){
    const f=fixture(time);setup(f);
    assert.match(f.preview(),/Would stop|Skipped/);
    assert.equal(f.enable(),false);
    await f.api.run(f.r);assert.equal(f.commands.length,0);
  }
});
test('an exact condition is rechecked at the deadline and unavailable never matches',async()=>{
  const f=fixture({...sustained,condition:light,equals:'on'});
  f.enable();f.sample('900');f.advance(9);f.lamp.state='off';f.advance(1);
  assert.match(f.preview(),/Condition not met/);
  f.lamp.state='on';f.advance(12);
  assert.equal(f.commands.length,0);
  f.r.equals=f.lamp.state='unknown';
  await f.api.run(f.r);assert.equal(f.commands.length,0);
});
test('a failed second action stops the third and reports partial completion',async()=>{
  const f=fixture({...scene,steps:[light,light,light]});
  let calls=0;f.context.command=async()=>++calls===1;
  await f.api.run(f.r);
  assert.equal(calls,2);assert.match(f.messages[0][0],/1 of 3 actions accepted/);
  assert.equal(f.messages[0][1],'warning');
});
test('pause, permission loss and deletion stop remaining automatic steps',async()=>{
  for(const stop of [f=>f.api.armed.clear(),f=>f.context.monitor=true,f=>f.api.state.rules=[]]){
    const f=fixture({...sensor,steps:[light,light]});
    f.enable();f.sample('900');stop(f);await settle();
    assert.equal(f.commands.length,1);
  }
});
test('automatic retries respect the one-minute cooldown and never queue a crossing',async()=>{
  const f=fixture(sensor);f.enable();f.sample('900');await settle();
  f.tick(59999);f.sample('400');f.sample('900');await settle();f.tick(1);
  assert.equal(f.commands.length,1);
  f.sample('400');f.sample('900');
  assert.equal(f.commands.length,2);
});

// Exercise the actual BLE event callback without opening a picker or connecting.
const bluetooth=readFileSync(new URL('../bluetooth.js',import.meta.url),'utf8');
function bluetoothFixture(){
  const id='ble:test',watch={id:'sensor.'+id+':1',name:'Lux',origin:'Bluetooth LE'};
  const f=fixture({...sustained,watch,value:'8'});
  const spec={uuid:1,size:1,min:0,max:100,decode:data=>data.getUint8(0)};
  const characteristic={addEventListener(){},startNotifications(){}};
  const channel={state:'4',spec,characteristic,lastRead:monday};
  const ble={id,device:{gatt:{connected:true}},provider:watch.origin,monitor:true,timer:1,channels:[channel],items:[]};
  f.sources.set(id,ble);
  f.byId.set(watch.id,{entity_id:watch.id,source:id,state:'4'});
  f.context.setTimeout=()=>1;
  f.context.combine=()=>f.api.evaluate();
  f.context.friendly=()=>watch.name;
  const methods=runInNewContext(bluetooth+'\n;({listenBluetooth,readBluetooth})',f.context);
  return {...f,ble,channel,characteristic,...methods};
}
test('coalesced Bluetooth notifications still reset a pending hold',async()=>{
  const f=bluetoothFixture();
  await f.listenBluetooth(f.ble,f.channel);
  const emit=n=>{f.characteristic.value=new DataView(Uint8Array.of(n).buffer);f.channel.changed()};
  f.enable();emit(9);f.tick(1);f.advance(9);
  emit(4);emit(10);f.tick(1);f.advance(2);
  assert.equal(f.commands.length,0);
  f.advance(8);assert.equal(f.commands.length,1);
});
test('periodic Bluetooth reads need a fresh sample from the same characteristic',async()=>{
  const f=bluetoothFixture();
  f.characteristic.readValue=async()=>new DataView(Uint8Array.of(10).buffer);
  f.enable();await f.readBluetooth(f.ble);
  f.advance(12);
  assert.equal(f.commands.length,0);
  await f.readBluetooth(f.ble);
  assert.equal(f.commands.length,1);
});
test('notification-only BLE never finishes a long hold on a stale value',async()=>{
  const f=bluetoothFixture();
  f.r.holdSeconds=120;
  await f.listenBluetooth(f.ble,f.channel);
  f.enable();
  f.characteristic.value=new DataView(Uint8Array.of(10).buffer);
  f.channel.changed();f.tick(0);f.advance(61);
  assert.match(f.preview(),/Reading unavailable/);
  f.channel.changed();f.advance(59);
  assert.equal(f.commands.length,0);
});
test('fresh equal-value notifications renew the observation without restarting the hold',async()=>{
  const f=bluetoothFixture();
  f.r.holdSeconds=120;
  await f.listenBluetooth(f.ble,f.channel);
  f.enable();
  f.characteristic.value=new DataView(Uint8Array.of(10).buffer);
  f.channel.changed();f.tick(0);
  for(let i=0;i<3;i++){
    f.advance(39);f.channel.changed();
    assert.equal(f.channel.lastRead,monday+(i+1)*39000);
    assert.equal(f.commands.length,0);
  }
  f.advance(3);
  assert.equal(f.commands.length,1);
});
for(const pollMs of [15000,60000,300000]){
  test('freshness expires relative to a '+pollMs+' ms poll without a catch-up action',()=>{
    const f=fixture({...sustained,holdSeconds:600});
    f.hub.pollMs=pollMs;f.hub.lastRead=monday;
    f.enable();f.sample('900');f.advance(pollMs/1000+10);
    assert.match(f.preview(),/Matching for/);
    f.advance(1);
    assert.match(f.preview(),/Reading unavailable/);
    f.hub.lastRead=f.context.Date.now();f.tick(1);
    assert.match(f.preview(),/new crossing/);
    assert.equal(f.commands.length,0);
  });
}
test('a second command cannot start while the same routine is running',async()=>{
  const f=fixture(scene);
  await Promise.all([f.api.run(f.r),f.api.run(f.r)]);
  assert.equal(f.commands.length,1);
});
test('exact text uses case-insensitive matching and below is a strict crossing',()=>{
  const exact=fixture({...sustained,op:'is',value:'On'});
  exact.enable();exact.sample('ON');exact.advance(10);
  assert.equal(exact.commands.length,1);
  const below=fixture({...sustained,op:'below',value:'400'});
  below.enable();below.sample('399');below.advance(9);below.sample('400');below.advance(10);
  assert.equal(below.commands.length,0);
  below.sample('399');below.advance(10);
  assert.equal(below.commands.length,1);
});
test('preview identifies the conflicting device and common days without touching either rule',()=>{
  const f=fixture({...time,days:[1,3,6]});
  const on={...light,action:'turn_on'};
  const other={...time,id:'two',name:'Early start',days:[3,5,6],steps:[on,on]};
  f.api.state.rules.push(other);
  const before=JSON.stringify(f.api.state);
  const preview=f.preview();
  assert.match(preview,/Schedule conflicts/);
  assert.match(preview,/Early start · Wed, Sat at 08:00/);
  assert.equal(preview.split('Turn off \/ Turn on').length,2);
  assert.match(preview,/At least one paused/);
  f.enable();f.api.enableRoutine(other);
  assert.match(f.preview(),/Both enabled/);
  assert.equal(JSON.stringify(f.api.state),before);
  assert.equal(f.commands.length,0);
});
test('conflicts exclude other origins, disjoint days, times, scenes and mutually exclusive guards',()=>{
  const f=fixture({...time,days:[1,2],condition:watch,equals:'ON'});
  const on={...light,action:'turn_on'};
  const other={...time,id:'two',name:'Opposite',steps:[on]};
  for(const change of [{steps:[light]},{steps:[{...on,origin:'other'}]},{steps:[{...on,id:'light.hall'}]},
                       {days:[3]},{time:'08:01'},{trigger:'manual'},{trigger:'state'},{condition:watch,equals:'off'}]){
    f.api.state.rules=[f.r,{...other,...change}];
    assert.doesNotMatch(f.preview(),/Schedule conflicts/);
  }
  f.api.state.rules=[f.r,{...other,condition:watch,equals:'on'}];
  assert.match(f.preview(),/Schedule conflicts/);
});
test('play and pause conflict, but mute and play can coincide',()=>{
  const speaker={id:'media_player.lounge',origin,name:'Lounge',action:'media_play'};
  const f=fixture({...time,steps:[speaker]});
  const other={...time,id:'two',steps:[{...speaker,action:'mute'}]};
  f.api.state.rules.push(other);
  assert.doesNotMatch(f.preview(),/Schedule conflicts/);
  other.steps[0].action='media_pause';
  assert.match(f.preview(),/Lounge · Play \/ Pause/);
});
