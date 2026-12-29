// Run with node --test tools/test_connectivity.mjs. No browser, radio or network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const scripts=['nearby.js','bluetooth.js'].map(file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')).join('\n');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const value=n=>new DataView(Uint8Array.of(n,n>>8).slice(0,n>255?2:1).buffer);
function deferred(){
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
  return {promise,resolve,reject};
}

function fixture(){
  const device=Object.assign(new EventTarget(),{id:'fixture',name:'Meter'});
  const channels=new Map();
  const battery={properties:{read:true},readValue:async()=>value(42)};
  channels.set(0x2a19,battery);
  const calls={connect:0,updates:0};
  device.gatt={
    connected:false,
    async connect(){calls.connect++;this.connected=true;return this},
    disconnect(){this.connected=false;device.dispatchEvent(new Event('gattserverdisconnected'))},
    async getPrimaryService(){
      return {async getCharacteristic(id){
        if(!channels.has(id))throw Error('Not supported');
        return channels.get(id);
      }};
    }
  };
  const window=Object.assign(new EventTarget(),{isSecureContext:true});
  const document=Object.assign(new EventTarget(),{hidden:false});
  const dialog=Object.assign(new EventTarget(),{open:true});
  const picker={isConnected:true,parentNode:dialog};
  const sources=new Map(),intervals=new Set(),timeouts=new Set();
  const bluetooth={requestDevice:async()=>device};
  const globals={
    document,window,dialog,navigator:{bluetooth},TextEncoder,TextDecoder,
    crypto:{subtle:{digest:async()=>new ArrayBuffer(32)}},
    offline:true,profile:{access:'control'},ended:false,sources,byId:new Map(),newChannels:new Map(),
    offlineDevice:item=>item.state==='unavailable',
    record(){},combine(){calls.updates++},tab(){},identifyNewDevices(){},
    setInterval(fn){intervals.add(fn);return fn},clearInterval:fn=>intervals.delete(fn),
    setTimeout(fn){timeouts.add(fn);return fn},clearTimeout:fn=>timeouts.delete(fn),
    MutationObserver:class{
      constructor(callback){this.callback=callback}
      observe(){dialog.addEventListener('replace',this.callback)}
      disconnect(){dialog.removeEventListener('replace',this.callback)}
    }
  };
  const methods=runInNewContext(scripts+'\n;({chooseBluetooth,selectBluetoothDevice,readBluetooth,wifiPicker})',globals);
  return {device,battery,channels,window,dialog,picker,bluetooth,sources,intervals,timeouts,globals,calls,...methods,
    pair:()=>methods.chooseBluetooth(picker,device),source:()=>sources.values().next().value,
    hide(hidden){document.hidden=hidden;document.dispatchEvent(new Event('visibilitychange'))},
    tick(){for(const poll of intervals)poll()},
    notifyOnly(){
      channels.clear();
      const c=Object.assign(new EventTarget(),{properties:{notify:true},async startNotifications(){}});
      c.emit=n=>{c.value=value(n);c.dispatchEvent(new Event('characteristicvaluechanged'))};
      channels.set(0x2a19,c);return c;
    }};
}

test('one permission picker at a time, cancellation allows a fresh selection',async()=>{
  const f=fixture(),result=deferred();
  let count=0;
  f.bluetooth.requestDevice=()=>++count===1?result.promise:Promise.resolve(f.device);
  const first=f.selectBluetoothDevice();
  await assert.rejects(f.selectBluetoothDevice('Met'),/already/i);
  assert.equal(count,1);
  result.reject(Object.assign(Error(),{name:'NotFoundError'}));
  await assert.rejects(first,/cancelled/);
  assert.equal(await f.selectBluetoothDevice(),f.device);
});

test('a connection that finishes after cancellation cannot start browsing services',async()=>{
  const f=fixture(),link=deferred();
  let requests=0;
  f.device.gatt.connect=async function(){await link.promise;this.connected=true;return this};
  f.device.gatt.getPrimaryService=async()=>{requests++;throw Error('cancelled')};
  const attempt=f.pair();await turn();
  f.dialog.open=false;
  f.dialog.dispatchEvent(new Event('close'));
  link.resolve();await attempt;
  assert.equal(requests,0);
  assert.equal(f.device.gatt.connected,false);assert.equal(f.sources.size,0);
});

test('duplicate pairing never disconnects the active link',async()=>{
  const f=fixture(),reading=deferred();
  f.battery.readValue=()=>reading.promise;
  const first=f.pair();await turn();
  await assert.rejects(f.pair(),/already/);
  reading.resolve(value(54));await first;
  await assert.rejects(f.pair(),/already/);
  assert.equal(f.calls.connect,1);assert.equal(f.device.gatt.connected,true);
});

for(const action of ['close','replace','disconnect']){
  test(action+' ends the initial notification wait and allows retry',async()=>{
    const f=fixture(),c=f.notifyOnly();
    const result=f.pair().catch(e=>e);
    await turn();
    assert.equal(f.timeouts.size,1);
    if(action==='disconnect')f.device.gatt.disconnect();
    else{
      if(action==='close')f.dialog.open=false;
      else f.picker.isConnected=false;
      f.dialog.dispatchEvent(new Event(action));
    }
    await turn();
    assert.equal(f.timeouts.size,0);
    assert.equal(f.device.gatt.connected,false);
    assert.equal(f.sources.size,0);
    const outcome=await result;
    if(action==='disconnect')assert.match(outcome.message,/disconnect/i);
    else assert.equal(outcome,undefined);
    f.dialog.open=f.picker.isConnected=true;
    const retry=f.pair();await turn();c.emit(61);await retry;
    assert.equal(f.source().items[0].state,'61');
  });
}

test('late results from an old connection cannot read another channel after reconnect',async()=>{
  const f=fixture(),late=deferred();
  let otherReads=0;
  f.channels.set(0x2a6e,{properties:{read:true},async readValue(){otherReads++;return value(2100)}});
  await f.pair();
  const old=f.source();
  f.battery.readValue=()=>late.promise;
  const pending=f.readBluetooth(old).catch(e=>e);
  f.device.gatt.disconnect();
  f.battery.readValue=async()=>value(66);
  await f.pair();
  late.resolve(value(3));await pending;
  assert.equal(otherReads,2);
  assert.equal(f.source().items[0].state,'66');
  assert.equal(old.channels[0].state,'42');
  assert.equal(f.intervals.size,1);
});

test('a hidden tab stops a multi-channel poll and refreshes once on return',async()=>{
  const f=fixture(),late=deferred();
  let otherReads=0,attempts=0;
  f.channels.set(0x2a6e,{properties:{read:true},async readValue(){otherReads++;return value(2150)}});
  await f.pair();
  f.battery.readValue=async()=>++attempts===1?late.promise:value(58);
  f.tick();f.hide(true);f.tick();
  late.resolve(value(9));await turn();
  assert.equal(otherReads,1);assert.equal(f.calls.updates,1);
  f.hide(false);await turn();
  assert.equal(otherReads,2);assert.equal(attempts,2);
  assert.equal(f.source().items[0].state,'58');
});

test('returning before an old poll completes starts one fresh read after it settles',async()=>{
  const f=fixture(),late=deferred();
  await f.pair();
  let reads=0;
  f.battery.readValue=async()=>++reads===1?late.promise:value(80);
  f.tick();f.hide(true);f.hide(false);f.tick();
  assert.equal(reads,1);
  late.resolve(value(2));await turn();
  assert.equal(reads,2);assert.equal(f.calls.updates,2);
  assert.equal(f.source().items[0].state,'80');
});

test('a notification during a read survives publication of the other channel',async()=>{
  const f=fixture(),c=f.notifyOnly(),late=deferred();
  const temperature={properties:{read:true},readValue:async()=>value(2150)};
  f.channels.set(0x2a6e,temperature);
  await f.pair();
  temperature.readValue=()=>late.promise;
  const pending=f.readBluetooth(f.source());
  c.emit(77);late.resolve(value(2030));await pending;
  assert.deepEqual(Array.from(f.source().items,d=>d.state),['77','20.3']);
});

test('a queued notification redraw waits for visibility',async()=>{
  const f=fixture(),c=f.notifyOnly();
  const result=f.pair();await turn();c.emit(62);await result;
  c.emit(63);f.hide(true);
  for(const fn of f.timeouts)fn();
  assert.equal(f.calls.updates,1);
  f.hide(false);
  assert.equal(f.source().items[0].state,'63');assert.equal(f.calls.updates,2);
  assert.equal(f.intervals.size,0);
});

test('page navigation cannot leave a disconnected sensor blocking a new pairing',async()=>{
  const f=fixture();await f.pair();
  f.window.dispatchEvent(new Event('pagehide'));
  assert.equal(f.sources.size,0);assert.equal(f.intervals.size,0);
  assert.equal(f.device.gatt.connected,false);
  f.window.dispatchEvent(new Event('pageshow'));
  assert.equal(f.calls.updates,2);
  await f.pair();assert.equal(f.sources.size,1);
});

function wifiFixture(api){
  const f=fixture(),els={};
  const element=()=>({isConnected:true,classList:{remove(){}},append(){},prepend(){},replaceChildren(){},querySelector:()=>element()});
  Object.assign(f.globals,{offline:false,pendingType:'',button:element,$:key=>els[key],api,
    modal(){
      for(const el of Object.values(els))el.isConnected=false;
      for(const id of ['nearby','discovery','fields','actions'])els[id]=element();
    }
  });
  return {...f,els};
}

test('reopening the Wi-Fi picker shares a pending search and permits a retry',async()=>{
  const first=deferred();
  let requests=0;
  const f=wifiFixture(()=>++requests===1?first.promise:Promise.resolve({items:[]}));
  f.wifiPicker();f.wifiPicker();await turn();
  assert.equal(requests,1);
  first.reject(Error('Local network unavailable'));await turn();
  assert.match(f.els.discovery.textContent,/unavailable/);
  f.wifiPicker();await turn();
  assert.equal(requests,2);assert.match(f.els.discovery.textContent,/No compatible/);
});

test('a new session cannot reuse results or lose its search when an earlier one finishes',async()=>{
  const earlier=deferred(),current=deferred();
  let requests=0;
  const f=wifiFixture(()=>++requests===1?earlier.promise:current.promise);
  const delivered=[];
  f.window.formaHome={discovered:items=>delivered.push(items)};
  f.globals.profile.session='first';f.wifiPicker();
  f.globals.profile.session='second';f.wifiPicker();
  earlier.resolve({items:[{name:'Old'}]});await turn();
  f.wifiPicker();assert.equal(requests,2);
  current.resolve({items:[]});await turn();
  assert.deepEqual(delivered,[[]]);
});
