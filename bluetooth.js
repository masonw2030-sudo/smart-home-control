// Bluetooth LE connections use the browser permission picker. Only verified
// standard read-only measurements are exposed, never invented commands.
const bleReadings = [
  {service:0x180f, uuid:0x2a19, label:'Battery', unit:'%', size:1,
    decode:v=>v.getUint8(0), min:0, max:100},
  {service:0x181a, uuid:0x2a6e, label:'Temperature', unit:'°C', size:2,
    decode:v=>v.getInt16(0,true)/100, min:-273.15, max:327.67},
  {service:0x181a, uuid:0x2a6f, label:'Humidity', unit:'%', size:2,
    decode:v=>v.getUint16(0,true)/100, min:0, max:100},
  {service:0x181a,uuid:0x2a6d,label:'Pressure',unit:'hPa',size:4,
    decode:v=>v.getUint32(0,true)/1000,min:0,max:4294967.294},
  {service:0x181a,uuid:0x2afb,label:'Illuminance',unit:'lx',size:3,
    decode:v=>(v.getUint16(0,true)+65536*v.getUint8(2))/100,min:0,max:167772.14}
];

const bleType=new Map([[0x2a19,'battery'],[0x2a6e,'temperature'],[0x2a6f,'humidity'],[0x2a6d,'pressure'],[0x2afb,'illuminance']]);
// A few sensors only publish a value when it changes. Use their standard
// notifications without writing manufacturer-specific commands.
function decodeBluetooth(spec,data){
  if(data?.byteLength===spec.size){
    const value=spec.decode(data);
    if(value>=spec.min && value<=spec.max)return String(value);
  }
  return 'unavailable';
}
// The browser can reuse a device and its GATT object after reconnecting.
// An operation started by the previous connection still belongs to it.
function checkBluetooth(source){
  if(ended||source.closed||!source.device.gatt.connected)throw Error('Bluetooth disconnected.');
}
function publishBluetooth(source){
  checkBluetooth(source);
  const items=source.channels.map(({spec,state})=>({
    entity_id:'sensor.'+source.id+':'+spec.uuid,state,
    attributes:{model:source.model,measurement:bleType.get(spec.uuid),readingLabel:spec.label,
      friendly_name:source.name+' · '+spec.label,unit_of_measurement:spec.unit}
  }));
  const live=sources.get(source.id)===source;
  if(live){
    for(const d of items){
      const previous=byId.get(d.entity_id);
      if(previous && previous.state!==d.state)record(friendly(d)+' → '+stateLabel(d),'pulse');
    }
  }
  source.items=items;
  source.error=items.every(offlineDevice)?'No measurements received. Check the sensor, permissions and range.':'';
  if(live)combine();
}
async function listenBluetooth(source,channel){
  const {characteristic:c,spec}=channel;
  channel.changed=()=>{
    if(ended||source.closed||!source.device.gatt.connected)return;
    const next=decodeBluetooth(spec,c.value);
    if(next===channel.state)return;
    channel.state=next;
    if(next!=='unavailable')source.arrived?.();
    if(document.hidden||source.redraw||sources.get(source.id)!==source)return;
    // Coalesce rapid deliveries. Don't open a new GATT request for every event.
    source.redraw=setTimeout(()=>{
      source.redraw=0;
      if(!document.hidden&&!ended&&source.device.gatt.connected&&sources.get(source.id)===source)publishBluetooth(source);
    },350);
  };
  c.addEventListener('characteristicvaluechanged',channel.changed);
  try{await c.startNotifications()}
  catch(err){
    c.removeEventListener('characteristicvaluechanged',channel.changed);
    throw err;
  }
}
async function readBluetooth(source) {
  checkBluetooth(source);
  if(source.reading)return source.reading;
  const live=sources.get(source.id)===source;
  if(live&&document.hidden){source.refreshOnShow=true;return}
  source.refreshOnShow=false;
  source.reading=(async()=>{
    // Stage a complete poll, one GATT request at a time. Keep the actual
    // notification channels so events arriving mid-poll aren't overwritten.
    const readings=source.channels.map(channel=>channel.changed?channel:{...channel});
    for(const channel of readings){
      checkBluetooth(source);
      if(source.refreshOnShow)return;
      if(channel.changed)continue;
      try{channel.state=decodeBluetooth(channel.spec,await channel.characteristic.readValue())}
      catch{channel.state='unavailable'}
      channel.lastRead=Date.now();
    }
    checkBluetooth(source);
    if(source.refreshOnShow)return;
    source.channels=readings;
    if(!source.items.length&&source.channels.some(c=>c.changed)&&source.channels.every(c=>c.state==='unavailable')){
      await new Promise(resolve=>{
        const timeout=setTimeout(resolve,4500);
        source.arrived=()=>{clearTimeout(timeout);resolve()};
      });
      source.arrived=null;
    }
    publishBluetooth(source);
    if(source.error)throw Error(source.error);
  })();
  try{await source.reading}finally{
    source.reading=null;
    // A tab may have become visible again before the interrupted read settled.
    if(source.refreshOnShow&&!document.hidden&&!ended&&!source.closed&&sources.get(source.id)===source)
      readBluetooth(source).catch(()=>{});
  }
}

function closeBluetooth(source) {
  source.closed=true;
  clearInterval(source.timer);
  clearTimeout(source.redraw);
  source.arrived?.();
  for(const {characteristic,changed} of source.channels){
    if(changed)characteristic.removeEventListener('characteristicvaluechanged',changed);
  }
  source.device.removeEventListener('gattserverdisconnected',source.lost);
  if(source.device.gatt.connected&&(!sources.has(source.id)||sources.get(source.id)===source))
    source.device.gatt.disconnect();
}

const pairingBluetooth=new Set();
let bluetoothPicking=false;
async function selectBluetoothDevice(prefix=''){
  if(profile?.access==='none')throw Error('Device connections are disabled.');
  if(!navigator.bluetooth?.requestDevice||!window.isSecureContext)
    throw Error('Use a browser with Web Bluetooth on localhost, or pair through Home Assistant.');
  if(bluetoothPicking)throw Error('A Bluetooth selection is already open.');
  bluetoothPicking=true;
  let device;
  try{
    device=await navigator.bluetooth.requestDevice({
      ...(prefix?{filters:[{namePrefix:prefix}]}:{acceptAllDevices:true}),
      optionalServices:[0x180f,0x181a,0x180a]
    });
  }catch(err){
    throw Error(['NotFoundError','AbortError'].includes(err.name)?'Selection cancelled.':'Bluetooth is unavailable. Check browser and system permissions.');
  }finally{bluetoothPicking=false}
  if(isComputer(device.name))throw Error('This looks like a computer. Nothing was added.');
  return device;
}
async function chooseBluetooth(picker,selectedDevice){
  if(profile?.access==='none')throw Error('Device connections are disabled.');
  const device=selectedDevice||await selectBluetoothDevice();
  if(ended||!picker.isConnected||!dialog.open)return;
  if(isComputer(device.name))throw Error('This looks like a computer. Nothing was added.');
  if(!device.gatt)throw Error('No Bluetooth LE connection is available. Check Bluetooth permissions.');
  // Keep the device ID in the browser. Only a digest can be part of a saved preference.
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(device.id));
  const id='ble:'+Array.from(new Uint8Array(bytes,0,10),n=>n.toString(16).padStart(2,'0')).join('');
  if(ended||!picker.isConnected||!dialog.open)return;
  if(sources.has(id)||pairingBluetooth.has(id))throw Error('This device is connected or pairing already.');
  pairingBluetooth.add(id);
  const source={id,device,name:(device.name||'Bluetooth device').slice(0,70),
    provider:'Bluetooth LE',monitor:true,channels:[],items:[]};
  const lost=()=>{
    if(source.closed)return;
    const live=sources.get(id)===source;
    closeBluetooth(source);
    if(!live)return;
    sources.delete(id);
    newChannels.delete(id);
    record(source.name+' disconnected. Select the device again to reconnect.','warning');
    combine();
  };
  source.lost=lost;
  let abandoned=false;
  const cancelled=()=>abandoned||ended||!picker.isConnected||!dialog.open;
  const cancel=()=>{
    if(sources.get(id)===source)return;
    abandoned=true;
    closeBluetooth(source);
  };
  const checkPicker=()=>{if(cancelled())cancel()};
  // Back replaces the dialog content without firing a close event.
  const observer=new MutationObserver(checkPicker);
  observer.observe(dialog,{childList:true,subtree:true});
  dialog.addEventListener('close',checkPicker);
  window.addEventListener('pagehide',cancel);
  device.addEventListener('gattserverdisconnected',lost);
  try{
    let server;
    try{server=await device.gatt.connect()}
    catch{throw Error('Can’t connect. Move the device closer, wake it and disconnect any other app using it.')}
    const model=[];
    for(const uuid of [0x2a29,0x2a24]){
      if(cancelled())return;
      checkBluetooth(source);
      try{
        const service=await server.getPrimaryService(0x180a);
        if(cancelled())return;
        const info=await service.getCharacteristic(uuid);
        if(cancelled())return;
        const name=new TextDecoder().decode(await info.readValue()).replace(/[\x00-\x1f]/g,'').trim().slice(0,48);
        if(name)model.push(name);
      }catch{ /* Device information is optional. */ }
    }
    source.model=model.join(' · ');
    if(isComputer(source.model))throw Error('This looks like a computer. Nothing was added.');
    for(const spec of bleReadings){
      if(cancelled())return;
      checkBluetooth(source);
      try{
        const service=await server.getPrimaryService(spec.service);
        if(cancelled())return;
        const characteristic=await service.getCharacteristic(spec.uuid);
        if(cancelled())return;
        const channel={spec,characteristic,state:'unavailable'};
        const {read,notify,indicate}=characteristic.properties;
        if(!read){
          if(!notify&&!indicate)continue;
          await listenBluetooth(source,channel);
        }
        source.channels.push(channel);
      }catch{ /* An optional service or characteristic may be absent. */ }
    }
    if(cancelled())return;
    checkBluetooth(source);
    if(!source.channels.length)throw Error('This device does not expose a supported Bluetooth service. For audio, pair in system settings. For other controls, use its supported integration.');
    await readBluetooth(source);
    if(cancelled())return;
    if(!offline && (await api('session')).session!==profile.session){endSession();return}
    if(cancelled())return;
    checkBluetooth(source);
    sources.set(id,source);
    if(source.channels.some(c=>!c.changed))source.timer=setInterval(()=>{
      if(document.hidden)source.refreshOnShow=true;
      else if(!source.reading)readBluetooth(source).catch(()=>{});
    },30000);
    record('Connected · '+source.name+' (Bluetooth LE)');
    combine();tab('devices');
    identifyNewDevices(source,source.items,true);
  }catch(error){
    if(!abandoned)throw error;
  }finally{
    observer.disconnect();
    dialog.removeEventListener('close',checkPicker);
    window.removeEventListener('pagehide',cancel);
    pairingBluetooth.delete(id);
    if(sources.get(id)!==source)closeBluetooth(source);
  }
}

document.addEventListener('visibilitychange',()=>{
  if(ended)return;
  for(const source of sources.values()){
    if(!source.device?.gatt.connected||source.closed)continue;
    if(document.hidden){
      if(source.reading)source.refreshOnShow=true;
      clearTimeout(source.redraw);
      source.redraw=0;
      continue;
    }
    if(source.channels.some(c=>c.changed))publishBluetooth(source);
    if(source.refreshOnShow||source.channels.some(c=>!c.changed&&Date.now()-c.lastRead>=30000))
      readBluetooth(source).catch(()=>{});
  }
});
let restoreBluetoothList=false;
window.addEventListener('pagehide',()=>{
  for(const source of sources.values())if(source.device){
    closeBluetooth(source);
    sources.delete(source.id);
    newChannels.delete(source.id);
    restoreBluetoothList=true;
  }
});
window.addEventListener('pageshow',()=>{
  if(restoreBluetoothList&&!ended)combine();
  restoreBluetoothList=false;
});
