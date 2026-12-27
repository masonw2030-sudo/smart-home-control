'use strict';
// A type describes a control surface, never a device or a permission.
// The integration remains the source of truth for available commands.
Object.assign(paths,{
  projector:'M3 9h18v10H3zM15 14a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM6 12h5M6 15h3M6 19v2m12-2v2M8 6l-2-3m6 3V2m4 4 2-3',
  stream:'M3 19h.1M3 14a5 5 0 0 1 5 5M3 9a10 10 0 0 1 10 10M3 5h18v14h-4M11 9l5 3-3 1.5',
  stereo:'M3 6h18v12H3zM6 10h7m-7 4h1m3 0h1m3 0h1m2-4a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z',
  bar:'M2 10h20v5H2zm3 2.5h.1m2.9 0h.1m7.9 0h.1m2.9 0h.1M7 6q5-5 10 0M9 19q3 3 6 0',
  radio:'M3 8h18v12H3zM5 8l12-6M6 12h1m3 0h1M6 15h1m3 0h1m4-1a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  music:'M9 17V6l12-3v12M9 10l12-3M9 17a3 3 0 1 0-6 0 3 3 0 0 0 6 0Zm12-2a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  lamp:'M8 3h8l4 10H4zM12 13v8m-5 0h10m0-8v4',
  strip:'M3 7h16a3 3 0 0 1 0 6H5a2 2 0 0 0 0 4h13M3 4h1m4 0h1m4 0h1M6 10h1m4 0h1m4 0h1M7 20h1m4 0h1',
  ceiling:'M4 3h16M12 3v5M5 15a7 7 0 0 1 14 0zM12 18v3m-5-3-2 2m12-2 2 2',
  moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12ZM17 3v6m-3-3h6',
  sun:'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1m12-12 1-1',
  panels:'M12 2l5 3v6l-5 3-5-3V5zm-5 9-5 3v5l5 3 5-3v-5m5-3 5 3v5l-5 3-5-3',
  garden:'M12 21V8M5 8l7-6 7 6H5ZM7 8l1 7h8l1-7M8 21h8',
  aircon:'M3 4h18v9H3zM6 10h12M7 16v1q0 3-3 3m8-4v6m5-6v1q0 3 3 3',
  heater:'M4 8h16v11H4zM7 11v5m5-5v5m5-5v5M7 19v2m10-2v2M8 5q-2-1 0-3m4 3q-2-1 0-3m4 3q-2-1 0-3',
  wind:'M3 8h10a3 3 0 1 0-3-3M2 12h17a2 2 0 1 0-2-2M4 16h10a3 3 0 1 1-3 3',
  filterAir:'M6 3h12v18H6zM9 6h6m-6 9h6m-6 3h6M12 9v2',
  snow:'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l3-1-1-3m14 8-3 1 1 3M4 14l3 1-1 3M20 10l-3-1 1-3',
  cooktop:'M3 3h18v18H3zM6 9a3 3 0 1 0 6 0 3 3 0 0 0-6 0Zm7 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM15 7h2m-9 9h1',
  microwave:'M2 5h20v14H2zm14 0v14m3-10h.1m-.1 3h.1M5 11q2-2 4 0t4 0m-8 3q2-2 4 0t4 0',
  hood:'M8 3h8v7l5 5H3l5-5zm0 7h8M6 18v2m6-2v4m6-4v2',
  mop:'M15 2 9 15M5 15h9l3 6H2zM16 9h4m-2-2v4',
  blind:'M3 3h18M5 3v13h14V3M5 7h14m-14 4h14m-7 5v5m-2 0h4',
  curtain:'M3 3h18M4 4v17h5l-2-7q4-4 4-10m9 0v17h-5l2-7q-4-4-4-10M4 14h3m10 0h3',
  awning:'M4 4h16l2 8H2zM3 12v2q3 4 6 0 3 4 6 0 3 4 6 0v-2M8 12l2-8m6 8-2-8M5 18v3m14-3v3',
  outlet:'M4 3h16v18H4zM12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12ZM10 10v2m4-2v2m-2 2v1',
  powerstrip:'M2 8h20v8H2zm4 3v2m3-2v2m4-2v2m3-2v2m3-1h.1',
  motion:'M3 12a9 9 0 0 1 18 0M6 12a6 6 0 0 1 12 0M9 12a3 3 0 0 1 6 0M12 15v6m-3-3 3-3 3 3',
  door:'M4 21V3h16v18M4 4l11 3v14H3m9-8h.1m6 8h3',
  window:'M4 3h16v17H4zM12 3v17M4 11h16M2 21h20',
  noise:'M3 9v6m4-9v12m5-16v20m5-16v12m4-9v6',
  energy:'M3 3v18h18M7 16v-5m5 5V7m5 9V4',
  gauge:'M3 17a9 9 0 1 1 18 0H3zm9-4 5-4m-9 1-.5-.5M12 7V6',
  leaf:'M3 21l12-12m-9 9C1 5 14 7 21 3c-1 13-5 19-15 15Z',
  cloud:'M6 18a5 5 0 1 1 .5-10A7 7 0 0 1 20 11a4 4 0 0 1-2 7z',
  remote:'M9 2h6q2 0 2 2v16q0 2-2 2H9q-2 0-2-2V4q0-2 2-2ZM12 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM10 14h.1m4 0h.1M10 17h.1m4 0h.1'
});

const typeLibrary=new Map();
function collection(group,face,domains,hue,entries){
  for(const [key,title,icon,headline,shortcut='',focus=''] of entries){
    typeLibrary.set(key,{key,title,icon,headline,shortcut,focus,group,face,domains:domains.split(' '),hue});
  }
}
// Preset values are suggestions. Only send one after a click, within the
// device's own range, with a service offered by that connection.
collection('Entertainment','screen','media_player remote','purple',[
  ['tv','TV','tv','TV remote','8 18 32','Channel|Input'],
  ['projector','Projector','projector','Projection','5 12 22','Input|Sound'],
  ['streamer','Streaming player','stream','Streaming remote','10 20 35','App|Input'],
  ['apple_tv','Apple TV','stream','Apple TV remote','6 15 25','App'],
  ['android_tv','Android TV','tv','Android TV remote','8 20 30','App|Input']
]);
collection('Entertainment','audio','media_player','pink',[
  ['speaker','Speaker','speaker','Now playing','10 25 40','Title|Artist'],
  ['soundbar','Soundbar','bar','TV sound','8 16 28','Sound|Input'],
  ['receiver','AV receiver','stereo','Home theatre','5 12 20','Input|Sound'],
  ['headphones','Headphones','headphones','Personal listening','5 10 15','Title'],
  ['radio','Radio','radio','On air','8 15 25','Station|Channel'],
  ['stereo','Hi-fi system','music','Listening room','10 18 30','Artist|Title']
]);
collection('Lighting','lighting','light','gold',[
  ['light','Light bulb','light','Room lighting','20 60 100','255,176,89 255,237,203 193,218,255'],
  ['lamp','Table lamp','lamp','Reading light','15 45 75','255,147,53 255,213,168 255,241,219'],
  ['strip','LED strip','strip','Accent colours','10 40 90','255,57,114 72,105,255 8,224,176'],
  ['pendant','Pendant light','ceiling','Dining light','15 35 85','255,128,52 255,187,106 255,222,164'],
  ['ceiling','Ceiling light','sun','Overhead light','25 65 100','255,196,125 255,243,212 215,238,255'],
  ['nightlight','Night light','moon','Bedside glow','1 5 12','255,34,8 255,90,24 255,154,59'],
  ['garden','Garden light','garden','Outdoor light','15 50 100','255,185,101 133,234,139 91,196,255'],
  ['panels','Light panels','panels','Wall colours','10 35 80','111,72,248 252,126,66 250,54,149'],
  ['dimmer','Dimmer','tune','Dimmer level','10 50 100'],
  ['desk','Desk light','lamp','Task lighting','35 75 100','255,212,150 255,242,228 203,231,255']
]);
collection('Climate','temperature','climate','orange',[
  ['climate','Thermostat','climate','Room comfort','18 21 23','auto heat cool'],
  ['ac','Air conditioner','aircon','Cooling','22 24 26','cool dry fan_only'],
  ['heater','Room heater','heater','Heating','16 19 21','heat auto'],
  ['heatpump','Heat pump','wind','Heat pump','18 20 22','heat_cool heat cool'],
  ['radiator','Radiator valve','heater','Radiator','15 18 20','heat auto'],
  ['floorheat','Underfloor heating','floor','Floor warmth','18 20 22','heat auto']
]);
collection('Climate','airflow','fan switch','sky',[
  ['fan','Fan','fan','Breeze','25 50 100','normal natural'],
  ['ceilingfan','Ceiling fan','ceiling','Circulation','20 40 80','breeze sleep'],
  ['towerfan','Tower fan','wind','Airflow','20 55 90','sleep natural'],
  ['purifier','Air purifier','filterAir','Air cleaning','25 60 100','auto silent turbo'],
  ['extractor','Extractor fan','fan','Ventilation','30 65 100','auto boost'],
  ['hood','Range hood','hood','Extraction','33 66 100','low medium high']
]);
collection('Climate','humidity','humidifier','sky',[
  ['humidifier','Humidifier','humidifier','Target humidity','40 45 50','normal sleep'],
  ['dehumidifier','Dehumidifier','filterAir','Drying target','45 50 55','auto laundry']
]);
collection('Window coverings','cover','cover','mint',[
  ['shade','Roller shade','shade','Daylight','10 50 100'],
  ['blind','Venetian blinds','blind','Slat angle','25 50 75','tilt'],
  ['curtain','Curtains','curtain','Curtain opening','15 50 100'],
  ['shutter','Shutters','window','Shutter height','10 30 70'],
  ['awning','Awning','awning','Extension','25 50 75'],
  ['screen','Projection screen','projector','Screen position','0 50 100']
]);
collection('Laundry & cleaning','cycle','appliance sensor binary_sensor','blue',[
  ['washer','Washing machine','washer','Wash cycle','','Stage|Cycle|Wash mode|Rinse|Spin|Temperature|Finish'],
  ['dryer','Dryer','dryer','Drying cycle','','Stage|Cycle|Dry level|Humidity|Temperature|Finish'],
  ['washerdryer','Washer dryer','washer','Wash & dry','','Cycle|Stage|Temperature|Humidity|Finish'],
  ['dishwasher','Dishwasher','dishwasher','Dishwashing','','Stage|Cycle|Door|Water|Temperature|Finish']
]);
collection('Laundry & cleaning','vacuum','vacuum appliance','purple',[
  ['vacuum','Robot vacuum','vacuum','Vacuuming','','Fan speed|Cleaning|Battery'],
  ['mop','Robot mop','mop','Mopping','','Water|Cleaning|Battery']
]);
collection('Kitchen','kitchen','appliance sensor binary_sensor','orange',[
  ['oven','Oven','oven','Oven temperature','','Temperature|Setpoint|Oven mode|Stage|Finish'],
  ['cooktop','Cooktop','cooktop','Cooking zones','','Power|Temperature|Mode'],
  ['microwave','Microwave','microwave','Cooking timer','','Finish|Stage|Power|Door'],
  ['coffee','Coffee machine','coffee','Coffee station','','Water|Filter|Stage|Door'],
  ['fridge','Fridge','fridge','Fresh food','','Temperature|Door|Filter|Energy'],
  ['freezer','Freezer','snow','Frozen food','','Temperature|Door|Energy'],
  ['wine','Wine cooler','climate','Wine storage','','Temperature|Humidity|Door']
]);
collection('Power','power','switch input_boolean','blue',[
  ['plug','Smart plug','plug','Outlet power','','Power|Energy|Voltage'],
  ['socket','Wall outlet','outlet','Socket power','','Voltage|Power|Energy'],
  ['powerstrip','Power strip','powerstrip','Power strip outlet','','Power|Current|Voltage'],
  ['switch','Wall switch','switch','Switch position','','Power|Energy'],
  ['relay','Relay','bolt','Relay output','','Voltage|Current|Power']
]);
collection('Utilities','utility','timer input_select select input_number number scene','purple',[
  ['timer','Timer','clock','Countdown','','timer'],
  ['selector','Mode selector','list','Operating mode','','select input_select'],
  ['level','Level controller','tune','Level control','','number input_number'],
  ['scene','Scene','scene','Scene settings','','scene']
]);
collection('Measurements','reading','sensor','mint',[
  ['temperature','Thermometer','climate','Temperature','above','temperature'],
  ['humidity','Humidity sensor','humidifier','Relative humidity','above','humidity'],
  ['pm25','Particle monitor','filterAir','Fine particles','above','pm25'],
  ['co2','CO₂ monitor','cloud','Carbon dioxide','above','carbon_dioxide'],
  ['illuminance','Light sensor','sun','Ambient light','below','illuminance'],
  ['noise','Sound meter','noise','Sound level','above','sound_pressure'],
  ['pressure','Barometer','gauge','Air pressure','below','atmospheric_pressure'],
  ['power','Power meter','bolt','Power demand','above','power'],
  ['energy','Electricity meter','energy','Energy used','above','energy'],
  ['battery','Battery monitor','battery','Charge remaining','below','battery'],
  ['moisture','Soil sensor','leaf','Soil moisture','below','moisture'],
  ['water','Water meter','humidifier','Water used','above','water'],
  ['sensor','Sensor','sensor','Live reading','above','']
]);
collection('Safety & access','contact','binary_sensor sensor lock cover appliance','coral',[
  ['door','Door sensor','door','Door state','Open','door'],
  ['window','Window sensor','window','Window state','Open','window'],
  ['motion','Motion detector','motion','Motion','Motion detected','motion'],
  ['occupancy','Presence sensor','pin','Occupancy','Occupied','occupancy'],
  ['leak','Leak detector','humidifier','Water detection','Wet','moisture'],
  ['smoke','Smoke sensor','smoke','Smoke status','Detected','smoke'],
  ['lock','Door lock','lock','Lock state','Unlocked','lock'],
  ['garage','Garage door','garage','Garage status','Open','garage']
]);
const typeLabel=key=>typeLibrary.get(key)?.title||String(key).replaceAll('_',' ');
const deviceType=d=>typeLibrary.has(prefs[d.entity_id]?.deviceType)?prefs[d.entity_id].deviceType:detectedType(d);
const typeFor=d=>typeLibrary.get(deviceType(d));
const typeIcon=type=>typeLibrary.get(type)?.icon;
const isTV=d=>typeFor(d)?.face==='screen';
const usableCover=d=>domain(d)==='cover' && ['blind','curtain','shade','shutter','awning'].includes(d.attributes?.device_class);
function fitsType(d,p){
  if(!p)return false;
  const k=domain(d),symbol=d.attributes?.symbol;
  if(k==='sensor'&&d.attributes?.measurement)return p.key===d.attributes.measurement||p.key==='sensor';
  if(k==='switch'&&p.face==='lighting')return p.key!=='dimmer';
  if(p.face==='utility')return p.focus.split(' ').includes(k);
  if(p.face==='cover')return usableCover(d);
  if(p.face==='contact'&&k==='cover')return p.key==='garage' && d.attributes?.device_class==='garage';
  if(k==='lock')return p.key==='lock';
  if(k==='remote'&&d.entity_id.startsWith('remote.samsung:'))return p.key==='tv';
  if(p.face==='vacuum'&&k==='appliance')return symbol==='vacuum';
  if(k==='appliance' && symbol && typeLibrary.has(symbol)){
    const from=typeLibrary.get(symbol);
    if(from.face!==p.face)return false;
    if(from.face==='cycle' && (symbol==='dishwasher'||p.key==='dishwasher'))return p.key===symbol;
  }
  return p.domains.includes(k);
}
function mediaType(name=''){
  const text=String(name).replaceAll('_',' ');
  for(const [pattern,key] of [[/apple tv/i,'apple_tv'],[/android tv/i,'android_tv'],[/projector/i,'projector'],[/\btv\b|television/i,'tv'],[/soundbar/i,'soundbar'],[/receiver/i,'receiver'],[/headphones?/i,'headphones'],[/\bradio\b/i,'radio'],[/speaker|sonos/i,'speaker']])
    if(pattern.test(text))return key;
}
function detectedType(d){
  const a=d.attributes||{},k=domain(d);
  if(a.measurement && typeLibrary.has(a.measurement))return a.measurement;
  if(k==='switch'&&a.device_class==='outlet')return 'plug';
  if(k==='media_player'&&a.symbol==='speaker'&&d.entity_id.startsWith('media_player.speaker:'))return mediaType(a.friendly_name)||'speaker';
  if(a.symbol && typeLibrary.has(a.symbol))return a.symbol;
  if(k==='remote')return 'tv';
  if(k==='cover')return usableCover(d)?({blind:'blind',shutter:'shutter',awning:'awning',curtain:'curtain'}[a.device_class]||'shade'):a.device_class==='garage'?'garage':'cover';
  if(k==='media_player')return mediaType([a.device_class,a.friendly_name,d.entity_id].join(' '))||'speaker';
  if(k==='sensor'||k==='binary_sensor'){
    if(a.device_class){
      const match=[...typeLibrary.values()].find(t=>t.face===(k==='sensor'?'reading':'contact') && t.focus===a.device_class);
      if(match)return match.key;
    }
    if(k==='sensor'){
      if(/battery/i.test(a.friendly_name||d.entity_id))return 'battery';
      const unit=({'°C':'temperature','°F':'temperature','W':'power','kW':'power','kWh':'energy','lx':'illuminance','hPa':'pressure'})[a.unit_of_measurement];
      if(typeof unit==='string')return unit;
      if(a.unit_of_measurement==='%'&&/humidity/i.test(a.friendly_name))return 'humidity';
    }
  }
  if(k==='input_boolean')return 'switch';
  if(k==='select'||k==='input_select')return 'selector';
  if(k==='number'||k==='input_number')return 'level';
  if(k==='humidifier'&&a.device_class==='dehumidifier')return 'dehumidifier';
  return inferredDeviceType(d);
}

let pendingType='';
dialog.addEventListener('close',()=>{if(!dialog.open)pendingType=''});
function profileButton(){
  const b=button('Choose device type',()=>showCatalogue(),'catalogue-start');
  b.insertAdjacentHTML('afterbegin',icon('grid'));return b;
}
function manualShelf(){
  const section=node('div','','profile-shelf'),header=node('div','','row');
  header.append(node('h2','Add by device'),button('All '+typeLibrary.size+' types  ›',()=>showCatalogue(),'browse-all'));
  const shelf=node('div','','short-types');
  for(const key of ['tv','speaker','light','washer','ac','vacuum','oven','blind']){
    const p=typeLibrary.get(key),tile=button('',()=>chooseType(p),'short-type');
    tile.dataset.hue=p.hue;tile.dataset.type=key;
    tile.innerHTML=icon(p.icon);tile.append(node('span',p.title));shelf.append(tile);
  }
  section.append(header,shelf);return section;
}
function showCatalogue(target=null){
  pendingType='';
  modal(target?'Change device type':'Choose device type',
    '<div id="catalogue"><div class="type-tools"><input type="search" id="findType" placeholder="Search TVs, lights, washing machines…" aria-label="Search device types"><select id="typeGroup" aria-label="Device category"></select></div><div id="typeResults"></div></div>');
  const list=$('typeResults'),search=$('findType'),group=$('typeGroup');
  const profiles=[...typeLibrary.values()].filter(p=>!target||fitsType(target,p));
  const sections=[...new Set(profiles.map(p=>p.group))];
  options(group,[['','All categories'],...sections.map(name=>[name,name])],'');
  if(target){
    $('actions').append(button('Use automatic type',()=>assignType(target,''),'outlined'));
    backTo(()=>showPanel(target));
  }
  const render=()=>{
    const query=search.value.toLowerCase().trim().replace(/s$/,'');
    list.replaceChildren();
    for(const groupName of sections){
      if(group.value&&group.value!==groupName)continue;
      const types=profiles.filter(t=>t.group===groupName && [t.group,t.key,t.title,t.headline,t.focus].join(' ').toLowerCase().includes(query));
      if(!types.length)continue;
      const grid=node('div','','type-grid');
      for(const p of types){
        const b=button('',()=>target?assignType(target,p.key):chooseType(p),'type-option');
        b.dataset.hue=p.hue;b.dataset.type=p.key;
        b.innerHTML=icon(p.icon);
        b.append(node('span',p.title));
        if(target)b.setAttribute('aria-pressed',String(deviceType(target)===p.key));
        grid.append(b);
      }
      list.append(node('h2',groupName),grid);
    }
    if(!list.children.length)list.append(node('p',target?'No matching types for this device.':'No matches. Try another name or category.'));
  };
  search.oninput=group.onchange=render;render();
}
function assignType(d,key,after){
  const live=byId.get(d.entity_id),p=typeLibrary.get(key);
  if(!live || live.source!==d.source || (key&&!fitsType(live,p))){
    $('error').textContent='That device changed. Choose a compatible device again.';return;
  }
  pendingType='';
  $('type').value='';
  const old=prefs[d.entity_id]||{};
  savePref(live,{deviceType:key,remoteMode:'',alert:null,watchChange:false,symbol:old.symbol||''});
  if(after)after();else showPanel(live);
}
function matchingTargets(p,items){
  return items.filter(d=>fitsType(d,p)).sort((a,b)=>Number(deviceType(b)===p.key)-Number(deviceType(a)===p.key));
}
function addMatches(p,items){
  const matches=matchingTargets(p,items);
  if(!matches.length)return false;
  const box=node('div','','pair-targets');
  const list=node('div','','target-list');
  box.append(node('h2','Choose a connected device'));
  const search=node('input','');search.type='search';search.placeholder='Find by name or room';search.setAttribute('aria-label','Find a connected device');
  if(matches.length>6)box.append(search);
  function populate(){
    const q=search.value.toLowerCase().trim();
    list.replaceChildren();
    const results=matches.filter(d=>[friendly(d),d.entity_id,...(roomOptions().find(r=>r[0]===assigned(d))||[])].join(' ').toLowerCase().includes(q));
    const append=start=>{
      for(const d of results.slice(start,start+40)){
        const provider=sources.get(d.source)?.name;
        const row=choiceRow(friendly(d),[provider,d.entity_id].join(' · '),symbolFor(d),p.hue,()=>assignType(d,p.key));
        row.dataset.target=d.entity_id;list.append(row);
      }
      if(results.length>start+40)list.append(button('Load more',e=>{e.currentTarget.remove();append(start+40)}));
    };
    append(0);
    if(!results.length)list.append(node('p','No matching devices.'));
  }
  search.oninput=populate;populate();box.append(list);$('fields').append(box);return true;
}
function finishType(key,source){
  const p=typeLibrary.get(key);
  if(!p||ended||!source)return;
  pendingType='';
  modal('Set up '+p.title,'<p>Choose the device to use with this control panel.</p>');
  if(!addMatches(p,source.items)){
    $('fields').replaceChildren(node('p','Connected, but this source did not report a compatible '+p.title.toLowerCase()+'. You can still open its devices.'));
    $('actions').append(button('View devices',()=>{dialog.close();filterRoom('')},'primary'));
  }
  backTo(()=>chooseType(p));
}
function chooseType(p){
  pendingType=p.key;
  modal(p.title,'<div id="typeIntro"></div>');
  const intro=$('typeIntro');intro.dataset.hue=p.hue;
  intro.innerHTML=icon(p.icon);
  intro.append(node('span',p.headline));
  const matched=addMatches(p,entities);
  $('fields').append(node('h2',matched?'Or connect another device':'Choose how to connect'));
  const rows=node('div','','type-routes');
  const add=(title,sub,iconName,hue,fn)=>rows.append(choiceRow(title,sub,iconName,hue,fn));
  if(!offline){
    if(p.key==='tv')add('Samsung TV over Wi-Fi','Pair using the TV’s local address','tv','purple',()=>samsungPair(true));
    if(['lighting','power','audio','screen','reading','airflow'].includes(p.face))add('Wi-Fi','Search for compatible devices','connection','blue',wifiPicker);
    if(p.face==='reading')add('Bluetooth','Nearby low energy sensors','bluetooth','purple',bluetoothPicker);
    const brands=({
      screen:['smartthings'],audio:['sonos','smartthings'],lighting:['lifx','govee','smartthings','switchbot'],
      cycle:['smartthings','homeconnect'],kitchen:['smartthings','homeconnect'],vacuum:['smartthings','homeconnect'],
      power:['smartthings','switchbot','govee'],contact:['smartthings','switchbot'],reading:['smartthings','switchbot','govee'],
      temperature:['smartthings'],airflow:['smartthings','govee'],humidity:['smartthings']
    })[p.face]||[];
    for(const key of brands){
      const [name,description,,,,symbol,hue]=accountTypes[key];
      add(name,description,symbol,hue,()=>vendorForm(key));
    }
    if(['power','lighting','reading'].includes(p.face))add('Enter device address','Choose a local integration manually','tune','blue',()=>connectDialog('wled'));
  }
  if(!socket)add('Home Assistant',p.face==='screen'?'Use a paired remote or media player':'Choose a device from your home hub','cube','sky',()=>connectDialog('ha'));
  if(!rows.children.length)rows.append(node('p','No other connections are available for this type. Check your existing home hub.'));
  $('fields').append(rows,node('small','Only controls provided by your connection will appear.'));
  backTo(()=>showCatalogue(),'All types');
}

async function reconnectTV(item,linkedTV){
  if(restricted())return notify('This profile cannot pair a remote.');
  const old=byId.get('remote.samsung:'+item.address);
  if(old&&offlineDevice(old)){
    try{await removeSource(old.source)}catch(e){if(e.status!==410)return notify(e.message)}
  }
  if(ended)return;
  samsungPair(false,item,linkedTV);
  $('form').requestSubmit();
}
function samsungPair(manualType=false,item={},linkedTV=null){
  if(restricted())return notify('This profile cannot pair a remote.');
  const encrypted=profile?.tvKeys&&profile.vault;
  const remember=guest?'':('<label class="check"><input id="rememberTV" type="checkbox" checked>Save TV on this profile</label>'+
    '<small>Save its name and address.'+(encrypted?' Encrypt the pairing key if the TV provides one.':' The TV may request approval when you reconnect.')+'</small>');
  modal('Samsung TV','<p>Turn on your TV and connect it to the same trusted network. Find its IP under Network Status on the TV.</p>'+
    '<label>TV address<input id="tvIP" placeholder="192.168.1.42" inputmode="decimal" required></label>'+
    '<label>Name (optional)<input id="tvName" placeholder="Living room TV" maxlength="48"></label>'+remember+
    '<small>For compatible Tizen televisions on port 8002.</small>','Check TV',async()=>{
    const field=$('tvIP'),address=field.value.trim(),name=$('tvName').value.trim();
    const save=!!$('rememberTV')?.checked;
    const {fingerprint}=await api('device',{action:'tvcheck',address});
    if(!field.isConnected||!dialog.open||ended||address!==field.value.trim())return false;
    const reuse=encrypted&&hasSavedKey('samsung',address);
    modal('Pair your TV','<p id="tvTarget"></p><details class="tv-setup"><summary>TV certificate</summary><code id="tvPin"></code></details>'+
      (reuse?'<label class="check"><input type="checkbox" checked id="useTVKey">Use saved pairing key</label>':'')+
      '<p id="tvWait" role="status">Confirm this is your television. Select Allow on the TV if prompted.</p>',
      reuse?'Reconnect remote':'Pair remote',async()=>{
        const status=$('tvWait');
        status.textContent='Waiting for the TV. Approve Forma on the screen within 30 seconds.';
        const data={provider:'samsung',address,name,fingerprint,confirmed:true,monitor:false,tls:true,
          saved:!!$('useTVKey')?.checked,rememberTV:save&&!!encrypted};
        try{
          const source=await addDirect(data,manualType);
          if(!source||ended)return false;
          if(save)rememberLink(data);
          const remote=source.items[0];
          if(linkedTV&&byId.get(linkedTV.entity_id)?.source===linkedTV.source){
            savePref(linkedTV,{remoteId:remote.entity_id});
            showPanel(linkedTV);
          }else if(!manualType)showPanel(remote);
        }finally{if(status.isConnected)status.textContent='Check the TV. If its key expired, untick Use saved pairing key and pair again.'}
      });
    $('tvTarget').textContent=(name||'Samsung TV')+' · '+address;
    $('tvPin').textContent=fingerprint;
    backTo(()=>samsungPair(manualType,{address,name},linkedTV));
    return false;
  });
  $('tvIP').value=item.address||'';
  $('tvName').value=item.name||(linkedTV?friendly(linkedTV).slice(0,48):'');
  backTo(linkedTV?()=>showPanel(linkedTV):manualType?wifiPicker:()=>chooseType(typeLibrary.get('tv')));
}

// Ask about an actual connection, never a discovery result or a made-up device.
// Use one question per Bluetooth peripheral, even if it exposes several readings.
function bluetoothTypes(source){
  const readings=source.items.map(d=>d.attributes.measurement);
  const types=readings.filter(k=>k!=='battery');
  if(readings.includes('battery'))types.push('battery');
  types.push('sensor');
  if(readings.length===1&&readings[0]==='battery')types.push('headphones','speaker');
  return types.map(key=>typeLibrary.get(key));
}
function needsType(d,source){
  const key=prefs[d.entity_id]?.deviceType;
  if(typeLibrary.has(key)&&fitsType(d,typeLibrary.get(key)))return false;
  const k=domain(d),a=d.attributes||{};
  if(isComputer(a.friendly_name,a.device_class,a.model,d.entity_id))return false;
  if(k==='media_player'&&source.provider==='Wi-Fi speaker')return !mediaType(a.friendly_name);
  if(a.tv_sensor||a.symbol==='hub'||(a.symbol&&typeLibrary.has(a.symbol)&&!['switch','sensor'].includes(a.symbol)))return false;
  if(k==='switch')return detectedType(d)==='switch';
  if(k==='media_player'||k==='remote')return !mediaType([a.device_class,a.friendly_name,d.entity_id].join(' '));
  if(k==='sensor'||k==='binary_sensor'){
    if(['V','A','mA','Hz','kV'].includes(a.unit_of_measurement))return false;
    return ['sensor','binary_sensor'].includes(detectedType(d));
  }
  return k==='appliance'&&!typeFor(d);
}
function readingDevice(source){
  return source.items.find(d=>d.attributes.measurement!=='battery')||source.items[0];
}
function questionCandidates(source,items){
  if(source.device){
    if(!items.length||source.items.some(d=>prefs[d.entity_id]?.bluetoothType || prefs[d.entity_id]?.deviceType))return [];
    return [readingDevice(source)];
  }
  return items.filter(d=>needsType(d,source));
}
function connectionKey(source){
  return source===sources.get('ha')?socket:source;
}
function stillConnected(source){
  return source.id?sources.get(source.id)===source:source.connection===socket && !!socket;
}
function identifyNewDevices(source,items=source.items,manual=false){
  if(ended||!stillConnected(source))return;
  const targets=manual?(source.device?(items.length?[readingDevice(source)]:[]):
    items.filter(d=>!isComputer(d.attributes?.friendly_name,d.attributes?.model,d.entity_id)&&
      [...typeLibrary.values()].some(p=>fitsType(d,p)))):questionCandidates(source,items);
  if(!targets.length)return;
  pendingType='';
  const list=targets.map(d=>d.entity_id),completed=new Set();
  function choose(){
    if(ended||!stillConnected(source)){dialog.close();return}
    const waiting=list.map(id=>byId.get(id)).filter(d=>d&&!completed.has(d.entity_id)&&(manual||needsType(d,source)));
    if(!waiting.length){dialog.close();return}
    modal('Identify devices','<p id="reviewCount"></p><input type="search" id="reviewSearch" aria-label="Search new devices" placeholder="Search new devices"><div id="reviewList" class="target-list"></div>');
    $('reviewCount').textContent=waiting.length===1?
      'Choose a type for this connected device. You can change it later from its card.':
      'Choose types for '+waiting.length+' connected devices. You can finish later from their cards.';
    const rows=$('reviewList'),field=$('reviewSearch');
    const render=()=>{
      const q=field.value.trim().toLowerCase();
      const visible=waiting.filter(d=>(friendly(d)+' '+d.entity_id).toLowerCase().includes(q));
      rows.replaceChildren();
      const more=offset=>{
        for(const d of visible.slice(offset,offset+32)){
          const row=choiceRow(friendly(d),d.entity_id,symbolFor(d),'blue',()=>askType(d,source,()=>{completed.add(d.entity_id);choose()}));
          rows.append(row);
        }
        if(visible.length>offset+32)rows.append(button('Show more',e=>{e.currentTarget.remove();more(offset+32)}));
      };
      more(0);
      if(!visible.length)rows.append(node('p','No devices match that name.'));
    };
    field.oninput=render;render();
    $('actions').append(button('Done',()=>dialog.close(),'primary'));
  }
  if(targets.length===1)askType(targets[0],source);
  else choose();
}
function askType(d,source,back){
  const ble=!!source.device,entity=d.entity_id;
  // Bluetooth hardware can be labelled with any physical type. Its live
  // panel continues to be determined by verified GATT readings, not the label.
  const candidates=ble?[...new Set([...bluetoothTypes(source),...typeLibrary.values()])]:
    [...typeLibrary.values()].filter(p=>fitsType(d,p));
  if(!candidates.length)return;
  if(domain(d)==='switch')candidates.sort((a,b)=>Number(b.face==='power')-Number(a.face==='power'));
  modal('What is this device?', '<div id="identifyType"><div class="identity-card"><span id="identityIcon"></span><div><strong id="identityName"></strong><small id="identitySource"></small></div></div><p id="identityHint"></p><div id="identityOptions"></div></div>');
  const panel=$('identifyType'),grid=$('identityOptions');
  const name=ble?source.name:friendly(d);
  $('identityName').textContent=name;
  $('identitySource').textContent=source.provider+' · '+(ble?source.items.map(x=>x.attributes.readingLabel).join(', '):source.address||d.entity_id);
  $('identityIcon').innerHTML=icon(ble?'bluetooth':domain(d)==='switch'?'switch':domain(d)==='media_player'?'media_player':'sensor');
  const note=ble?'Choose the physical device type. Only the measurements this connection provides will appear.':
    domain(d)==='switch'?'What does this switch control? This connection only supports power.':
    'Choose a layout. Only supported controls and readings will appear.';
  $('identityHint').textContent=note+
    (!ble&&source.monitor?' Monitor only is on.':'');
  function select(p){
    const live=byId.get(entity);
    if(!panel.isConnected||!dialog.open||ended)return;
    if(!live||!stillConnected(source)||live.source!==d.source||(!ble&&!fitsType(live,p))){
      $('error').textContent='The device disconnected or changed. Reconnect it to choose a type.';return;
    }
    if(ble){
      assignBluetoothType(source,p);
    }else assignType(live,p.key,back);
  }
  if(candidates.length>12){
    const field=node('input','');
    field.type='search';field.placeholder='Find a device type';field.id='identitySearch';
    field.setAttribute('aria-label','Find a device type');
    field.oninput=()=>render(field.value);
    grid.before(field);
  }
  function render(query=''){
    const q=query.toLowerCase().trim();
    grid.replaceChildren();
    const groups=new Set(candidates.map(p=>p.group));
    for(const group of groups){
      const matches=candidates.filter(p=>p.group===group&&[p.key,p.title,p.group].join(' ').toLowerCase().includes(q));
      if(!matches.length)continue;
      const row=node('div','','identity-grid');
      for(const p of matches){
        const b=button('',()=>select(p),'identity-option');
        b.dataset.type=p.key;b.dataset.hue=p.hue;
        b.innerHTML=icon(p.icon);
        b.append(node('span',ble&&p.key==='sensor'?'Other sensor':p.title));
        row.append(b);
      }
      if(groups.size>1)grid.append(node('h2',group));
      grid.append(row);
    }
    if(!grid.children.length)grid.append(node('p','No matching types for this connection.'));
  }
  render();
  if(back)backTo(back,'All devices');
  $('actions').append(button('Not now',()=>dialog.close(),'outlined'));
  $('actions').prepend(node('small',guest?'For this guest session':offline?'Remember in this browser':'Remember for this profile','identity-note'));
  dialog.scrollTop=0;
}
function assignBluetoothType(source,p){
  const main=source.items.find(x=>x.attributes.measurement===p.key)||readingDevice(source);
  if(!main||!stillConnected(source))return;
  const linked=source.items.filter(x=>x!==main).map(x=>x.entity_id);
  for(const item of source.items){
    const id=item.entity_id;
    // Keep the physical label separate from GATT measurement types. A pair of
    // headphones reporting battery level doesn't provide media controls.
    prefs[id]={...prefs[id],bluetoothType:p.key,deviceType:item.attributes.measurement,
      readings:item===main?linked:[]};
  }
  $('type').value='';
  savePreferences();
  showPanel(main);
}

// If a hub finds new channels while a dialog is open, finish that interaction
// first. An existing channel changing state must never reopen setup.
const newChannels=new Map();
function reviewChannels(source){
  const seen=source.seen;
  if(!seen)return;
  const fresh=source.items.filter(d=>!seen.has(d.entity_id));
  for(const d of fresh)seen.add(d.entity_id);
  if(!fresh.length)return;
  const id=source.id||'ha';
  const waiting=newChannels.get(id);
  const ids=waiting?.link===connectionKey(source)?waiting.ids:new Set();
  for(const d of fresh)if(needsType(d,source))ids.add(d.entity_id);
  if(!ids.size)return;
  newChannels.set(id,{link:connectionKey(source),ids,manual:waiting?.manual===true});
  nextQuestion();
}
function nextQuestion(){
  if(ended||document.hidden||document.querySelector('dialog[open]'))return;
  for(const [id,job] of newChannels){
    newChannels.delete(id);
    const source=sources.get(id);
    if(!source||job.link!==connectionKey(source))continue;
    identifyNewDevices(source,source.items.filter(d=>job.ids.has(d.entity_id)),job.manual===true);
    if(dialog.open)return;
  }
}
document.addEventListener('visibilitychange',nextQuestion);
document.addEventListener('close',()=>setTimeout(nextQuestion,0),true);
