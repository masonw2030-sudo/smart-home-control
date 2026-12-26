// Standard read-only Bluetooth LE services. No device discovery outside the
// browser's permission picker, manufacturer commands or background pairing.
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
async function readBluetooth(source) {
  if(source.reading)return source.reading;
  source.reading=(async()=>{
    const items=[];
    // A GATT connection handles one operation at a time on some platforms.
    for(const {characteristic, spec} of source.channels){
      if(!source.device.gatt.connected || ended)break;
      let state='unavailable';
      try{
        const data=await characteristic.readValue();
        if(data.byteLength===spec.size){
          const value=spec.decode(data);
          if(value>=spec.min && value<=spec.max)state=String(value);
        }
      }catch{ /* Keep other readable channels usable. */ }
      items.push({entity_id:'sensor.'+source.id+':'+spec.uuid,state,
        attributes:{model:source.model,measurement:bleType.get(spec.uuid),readingLabel:spec.label,friendly_name:source.name+' · '+spec.label,unit_of_measurement:spec.unit}});
    }
    if(ended||!source.device.gatt.connected)throw Error('Bluetooth disconnected.');
    const live=sources.get(source.id)===source;
    if(live){
      for(const d of items){
        const previous=byId.get(d.entity_id);
        if(previous && previous.state!==d.state)record(friendly(d)+' → '+stateLabel(d),'pulse');
      }
    }
    source.items=items;
    source.error=items.every(offlineDevice)?'Unable to read this sensor. Check its permissions and range.':'';
    if(live)combine();
    if(source.error)throw Error(source.error);
  })();
  try{await source.reading}finally{source.reading=null}
}

function closeBluetooth(source) {
  clearInterval(source.timer);
  source.device.removeEventListener('gattserverdisconnected',source.lost);
  if(source.device.gatt.connected)source.device.gatt.disconnect();
}

async function chooseBluetooth(picker,selectedDevice) {
  if(!navigator.bluetooth?.requestDevice || !window.isSecureContext)
    throw Error('Use a browser with Web Bluetooth on localhost, or pair through Home Assistant.');
  let device;
  try{
    device=selectedDevice||await navigator.bluetooth.requestDevice({
      filters:[{services:[0x180f]},{services:[0x181a]}],
      optionalServices:[0x180f,0x181a,0x180a]
    });
  }catch(err){
    throw Error(err.name==='NotFoundError'?'Selection cancelled.':'Bluetooth is unavailable. Check browser and system permissions.');
  }
  if(ended||!picker.isConnected||!dialog.open)return;
  if(isComputer(device.name))throw Error('This looks like a computer. Nothing was added.');
  if(!device.gatt)throw Error('No Bluetooth LE connection is available. Check Bluetooth permissions.');
  // Keep the device ID in the browser. Only a digest can be part of a saved preference.
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(device.id));
  const id='ble:'+Array.from(new Uint8Array(bytes,0,10),n=>n.toString(16).padStart(2,'0')).join('');
  if(ended||!picker.isConnected||!dialog.open)return;
  if(sources.has(id))throw Error('This sensor is already connected.');
  const source={id,device,name:(device.name||'Bluetooth sensor').slice(0,70),
    provider:'Bluetooth LE',monitor:true,channels:[],items:[]};
  const lost=()=>{
    if(sources.get(id)!==source)return;
    sources.delete(id);
    closeBluetooth(source);
    record(source.name+' disconnected. Select the sensor again to reconnect.','warning');
    combine();
  };
  source.lost=lost;
  device.addEventListener('gattserverdisconnected',lost);
  try{
    const server=await device.gatt.connect();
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
        if(characteristic.properties.read)source.channels.push({spec,characteristic});
      }catch{ /* An optional service or characteristic may be absent. */ }
    }
    if(!source.channels.length)throw Error('No readable battery or environmental measurements found.');
    await readBluetooth(source);
    if(!offline && (await api('session')).session!==profile.session){endSession();return}
    if(ended||!picker.isConnected||!dialog.open||!device.gatt.connected)return;
    sources.set(id,source);
    source.timer=setInterval(()=>{
      if(!document.hidden&&!source.reading)readBluetooth(source).catch(()=>{});
    },30000);
    record('Connected · '+source.name+' (Bluetooth LE)');
    combine();tab('devices');
    if(pendingType)finishType(pendingType,source);else identifyNewDevices(source);
  }finally{
    if(!sources.has(id))closeBluetooth(source);
  }
}

window.addEventListener('pagehide',()=>{
  for(const source of sources.values())if(source.device)closeBluetooth(source);
});
