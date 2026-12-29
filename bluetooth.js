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
function publishBluetooth(source){
  if(ended||!source.device.gatt.connected)throw Error('Bluetooth disconnected.');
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
    if(ended||!source.device.gatt.connected)return;
    const next=decodeBluetooth(spec,c.value);
    // An unchanged notification is still a fresh observation for routines.
    channel.lastRead=Date.now();
    if(next===channel.state)return;
    channel.state=next;
    if(sources.get(source.id)===source)window.formaHome?.checkHold('sensor.'+source.id+':'+spec.uuid);
    if(next!=='unavailable')source.arrived?.();
    if(document.hidden||source.redraw||sources.get(source.id)!==source)return;
    // Coalesce rapid deliveries. Don't open a new GATT request for every event.
    source.redraw=setTimeout(()=>{
      source.redraw=0;
      if(!ended&&source.device.gatt.connected&&sources.get(source.id)===source)publishBluetooth(source);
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
  if(source.reading)return source.reading;
  source.reading=(async()=>{
    // Some GATT implementations allow only a single pending operation.
    for(const channel of source.channels){
      if(!source.device.gatt.connected||ended)break;
      if(channel.changed)continue;
      try{channel.state=decodeBluetooth(channel.spec,await channel.characteristic.readValue())}
      catch{channel.state='unavailable'}
      channel.lastRead=Date.now();
    }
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
  try{await source.reading}finally{source.reading=null}
}

function closeBluetooth(source) {
  clearInterval(source.timer);
  clearTimeout(source.redraw);
  source.arrived?.();
  for(const {characteristic,changed} of source.channels){
    if(changed)characteristic.removeEventListener('characteristicvaluechanged',changed);
  }
  source.device.removeEventListener('gattserverdisconnected',source.lost);
  if(source.device.gatt.connected)source.device.gatt.disconnect();
}

const pairingBluetooth=new Set();
async function selectBluetoothDevice(prefix=''){
  if(profile?.access==='none')throw Error('Device connections are disabled.');
  if(!navigator.bluetooth?.requestDevice||!window.isSecureContext)
    throw Error('Use a browser with Web Bluetooth on localhost, or pair through Home Assistant.');
  let device;
  try{
    device=await navigator.bluetooth.requestDevice({
      ...(prefix?{filters:[{namePrefix:prefix}]}:{acceptAllDevices:true}),
      optionalServices:[0x180f,0x181a,0x180a]
    });
  }catch(err){
    throw Error(err.name==='NotFoundError'?'Selection cancelled.':'Bluetooth is unavailable. Check browser and system permissions.');
  }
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
    if(sources.get(id)!==source)return;
    sources.delete(id);
    closeBluetooth(source);
    record(source.name+' disconnected. Select the device again to reconnect.','warning');
    combine();
  };
  source.lost=lost;
  device.addEventListener('gattserverdisconnected',lost);
  try{
    let server;
    try{server=await device.gatt.connect()}
    catch{throw Error('Can’t connect. Move the device closer, wake it and disconnect any other app using it.')}
    if(ended||!picker.isConnected||!dialog.open)return;
    const model=[];
    for(const uuid of [0x2a29,0x2a24]){
      try{
        const service=await server.getPrimaryService(0x180a);
        const info=await service.getCharacteristic(uuid);
        const name=new TextDecoder().decode(await info.readValue()).replace(/[\x00-\x1f]/g,'').trim().slice(0,48);
        if(name)model.push(name);
      }catch{ /* Device information is optional. */ }
    }
    source.model=model.join(' · ');
    if(isComputer(source.model))throw Error('This looks like a computer. Nothing was added.');
    for(const spec of bleReadings){
      if(ended||!picker.isConnected||!dialog.open)break;
      try{
        const service=await server.getPrimaryService(spec.service);
        const characteristic=await service.getCharacteristic(spec.uuid);
        const channel={spec,characteristic,state:'unavailable'};
        const {read,notify,indicate}=characteristic.properties;
        if(!read){
          if(!notify&&!indicate)continue;
          await listenBluetooth(source,channel);
        }
        source.channels.push(channel);
      }catch{ /* An optional service or characteristic may be absent. */ }
    }
    if(ended||!picker.isConnected||!dialog.open)return;
    if(!source.channels.length)throw Error('This device does not expose a supported Bluetooth service. For audio, pair in system settings. For other controls, use its supported integration.');
    await readBluetooth(source);
    if(!offline && (await api('session')).session!==profile.session){endSession();return}
    if(ended||!picker.isConnected||!dialog.open||!device.gatt.connected)return;
    sources.set(id,source);
    source.timer=setInterval(()=>{
      if(!document.hidden&&!source.reading)readBluetooth(source).catch(()=>{});
    },30000);
    record('Connected · '+source.name+' (Bluetooth LE)');
    combine();tab('devices');
    identifyNewDevices(source,source.items,true);
  }finally{
    pairingBluetooth.delete(id);
    if(sources.get(id)!==source)closeBluetooth(source);
  }
}

document.addEventListener('visibilitychange',()=>{
  if(document.hidden||ended)return;
  for(const source of sources.values()){
    if(source.device?.gatt.connected&&source.channels.some(c=>c.changed))publishBluetooth(source);
  }
});
window.addEventListener('pagehide',()=>{
  for(const source of sources.values())if(source.device)closeBluetooth(source);
});
