/* UI controls use the entity capabilities advertised by the connected HA server.
   Only explicit interactions issue commands. No service runs during refresh. */
Object.assign(paths, {
  shield:'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zm-4 10 3 3 5-6',
  battery:'M4 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM23 10v4M5 9v6m3-6v6m3-6v6',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
  bluetooth:'M5 5l14 14-7 4V1l7 5L5 19',
  light:'M9 18v-1c0-3-4-4-4-9a7 7 0 0 1 14 0c0 5-4 6-4 9v1zm1 4h4',
  switch:'M12 2v10M6 5a9 9 0 1 0 12 0',
  climate:'M14 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0M11 16v2m7-12h3m-3 4h2',
  media_player:'M11 4 5 9H2v6h3l6 5zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  fan:'M12 10C5-1 19-1 14 10M14 12c12-7 10 8 0 2m-3 0c-4 13-13 0-2-1m5-1a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  scene:'m11 3 2.6 6.4L20 12l-6.4 2.6L11 21l-2.6-6.4L2 12l6.4-2.6zm8-2v5m-2.5-2.5h5',
  sensor:'M3 17a10 10 0 1 1 18 0m-16 0h14M12 13l4-5',
  humidifier:'M12 2S5 10 5 15a7 7 0 0 0 14 0C19 10 12 2 12 2Z',
  check:'M4 12l5 5L20 6',
  warning:'M12 3 2 21h20zM12 9v4m0 3v1',
  connection:'M4 9a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0m-7 4a3 3 0 0 1 4 0M12 20h.01',
  pin:'M12 22s7-8 7-13A7 7 0 1 0 5 9c0 5 7 13 7 13ZM9 9a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  clock:'M12 7v5l3 2m7-2a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'
});

const MEDIA = {pause:1, volume:4, mute:8, previous:16, next:32, play:16384};
const domain = d => d.entity_id.split('.')[0];
const friendly = d => String(prefs[d.entity_id]?.alias || d.attributes?.friendly_name || d.entity_id);
const assigned = d => prefs[d.entity_id]?.room || '';
const favourite = d => !!prefs[d.entity_id]?.star;
const offlineDevice = d => d.state === 'unavailable';
const activeDevice = d => ['on','playing','run','running','heating','cooking','cleaning'].includes(d.state);
const stateLabel = d => {
  const unit = d.attributes?.unit_of_measurement;
  if(domain(d)==='appliance'){
    const label={run:'Running',pause:'Paused',stop:'Stopped',ready:'Ready',finished:'Finished',actionrequired:'Needs attention'}[d.state.toLowerCase()];
    if(typeof label==='string')return label;
  }
  if (domain(d)==='scene' && !offlineDevice(d)) return 'Scene';
  return (String(d.state).replaceAll('_',' ') + (unit ? ' '+unit : '')).trim();
};
const roomOptions = () => home.floors.flatMap(f => f.rooms.map(r => [r.id, f.name+' / '+r.name]));
Object.assign(paths,{
  coffee:'M4 8h13v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6ZM17 9h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2M3 21h16',
  tv:'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 21h8M12 18v3',
  hub:'M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6ZM10 10 6 6m8 4 4-4m-8 8-4 4m8-4 4 4M5 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4Zm14 0a2 2 0 1 0 0 4 2 2 0 1 0 0-4ZM5 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4Zm14 0a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z',
  speaker:'M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3ZM12 10a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9Zm0-5a1 1 0 1 0 0 2 1 1 0 1 0 0-2Z',
  headphones:'M3 16v-4a9 9 0 0 1 18 0v4M3 14h4v7H5q-2 0-2-2zm18 0h-4v7h2q2 0 2-2z',
  washer:'M4 3h16v18H4zM4 7h16M7 5h.1M12 9.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9ZM8 14q2-1 4 0t4 0',
  dryer:'M4 3h16v18H4zM4 7h16M7 5h.1M12 9.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9Zm-1 3 2 3m0-3 1 1',
  dishwasher:'M4 3h16v18H4zM4 8h16M9 5.5h6M7 17h10M8 11l2 5m1-5 2 5m1-5 2 5',
  oven:'M4 3h16v18H4zM4 8h16M7 11h10v7H7zM8 5.5h.1m3.9 0h.1m3.9 0h.1',
  fridge:'M5 4q0-2 2-2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2ZM5 10h14M8 6v1m0 6v3',
  vacuum:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4ZM6 16q6 4 12 0',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  shade:'M4 4h16v12H4zM4 8h16M4 12h16M12 16v5m-2 0h4',
  plug:'M6 9h12v3a6 6 0 0 1-12 0zM9 3v6m6-6v6m-3 9v4',
  camera:'M3 7h12v11H3zM15 11l6-4v11l-6-4',
  smoke:'M7 15h10a4 4 0 1 0-1-8 5 5 0 0 0-10 1 3.5 3.5 0 0 0 1 7zm1 3v2m4-2v3m4-3v2',
  garage:'M2 10 12 3l10 7M5 9v12h14V9M5 13h14M5 17h14'
});
const deviceIcons=['tv','speaker','headphones','hub','washer','dryer','dishwasher','oven','fridge','vacuum','fan','climate','humidifier','light','plug','switch','shade','lock','smoke','camera','garage','sensor','battery','bolt','coffee'];
const deviceColours=['blue','sky','mint','gold','orange','coral','pink','purple'];
function inferredDeviceType(d){
  const a=d.attributes||{};
  if(deviceIcons.includes(a.symbol))return a.symbol;
  const kind=domain(d);
  if(kind==='cover' && ['blind','curtain','shade','shutter','awning'].includes(a.device_class))return 'shade';
  if(!['media_player','sensor','binary_sensor','appliance','switch'].includes(kind))return kind;
  const hint=[a.device_class,a.friendly_name,d.entity_id].join(' ').replaceAll('_',' ').toLowerCase();
  if(/battery/.test(hint))return 'battery';
  for(const [pattern,name] of [[/dish ?washer/,'dishwasher'],[/wash(er|ing machine)/,'washer'],[/dryer/,'dryer'],
    [/oven|microwave|cooktop/,'oven'],[/refrigerator|fridge|freezer/,'fridge'],[/\btv\b|television/,'tv'],
    [/speaker|soundbar|sonos/,'speaker'],[/vacuum/,'vacuum'],[/garage/,'garage'],[/smoke/,'smoke'],[/plug|socket/,'plug']])
    if(pattern.test(hint))return name;
  return kind;
}
function symbolFor(d){
  const symbol=prefs[d.entity_id]?.symbol;
  if(deviceIcons.includes(symbol))return symbol;
  const physical=prefs[d.entity_id]?.bluetoothType;
  if(d.attributes?.measurement&&typeLibrary.has(physical)&&(prefs[d.entity_id]?.readings?.length||sources.get(d.source)?.items.length===1))return typeIcon(physical);
  const kind=deviceType(d),unit=d.attributes?.unit_of_measurement;
  if(kind==='sensor'){
    if(unit==='%')return 'humidifier';
    if(['°C','°F','K'].includes(unit))return 'climate';
    if(['W','kW','V','A'].includes(unit))return 'bolt';
  }
  return typeIcon(kind)||(Object.hasOwn(paths,kind)?kind:'cube');
}
function customiseDevice(d){
  const prior=prefs[d.entity_id]||{};
  let symbol=prior.symbol||'',hue=prior.hue||'';
  modal('Device appearance','<label>Display name<input id="deviceAlias" maxlength="64"></label><h2>Icon</h2><div id="glyphs"></div><h2>Colour</h2><div id="tints"></div>','Save',()=>{
    if(byId.get(d.entity_id)?.source!==d.source)throw Error('Device disconnected.');
    const deviceType=$('deviceProfile').value;
    const reset=deviceType!==(prior.deviceType||'')?{remoteMode:'',alert:null,watchChange:false}:{};
    savePref(d,{alias:$('deviceAlias').value.trim(),symbol,hue,deviceType,...reset});
  });
  const select=node('select','');select.id='deviceProfile';
  const label=node('label','Device type');label.append(select);
  $('deviceAlias').parentElement.after(label);
  options(select,[['','Automatic · '+typeLabel(detectedType(d))],...[...typeLibrary.values()].filter(p=>fitsType(d,p)).map(p=>[p.key,p.title])],prior.deviceType||'');
  $('deviceAlias').placeholder=d.attributes?.friendly_name||d.entity_id;
  $('deviceAlias').value=prior.alias||'';
  for(const [list,choices] of [[$('glyphs'),deviceIcons],[$('tints'),deviceColours]]){
    const update=()=>{for(const b of list.children)b.setAttribute('aria-pressed',String(b.value===(list.id==='glyphs'?symbol:hue)))};
    for(const key of ['',...choices]){
      const b=button(key?'':'Auto',()=>{if(list.id==='glyphs')symbol=key;else hue=key;update()});
      b.value=key;b.title=key||'Automatic';b.setAttribute('aria-label',b.title);
      if(key && list.id==='glyphs')b.innerHTML=icon(key);
      if(key && list.id==='tints'){b.dataset.hue=key;b.append(node('i',''))}
      list.append(b);
    }
    update();
  }
}
function deviceInfo(box,d){
  const a=d.attributes||{};
  if(a.model)box.append(node('small',String(a.model)));
  if(a.hub&&hubVisible(d))box.append(node('small','Via '+a.hub,'linked'));
  if(Array.isArray(a.children)&&a.children.length&&!prefs[d.entity_id]?.hideHub){
    const linked=button('Linked devices · '+(a.child_count||a.children.length),()=>{
      tab('devices');filterRoom('');$('hubFilter').value=a.parent_id||a.hub_id;renderDevices();
    },'outlined linked');
    linked.title=a.children.join(', ');
    box.append(linked);
  }
  const readings=Array.isArray(a.readings)?a.readings.filter(pair=>Array.isArray(pair)&&pair.length===2).slice(0,16):[];
  if(a.completion && Number.isFinite(Date.parse(a.completion)) && !['off','stop','stopped'].includes(d.state)){
    const time=new Date(a.completion);
    readings.unshift(['Finish',time.toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})]);
  }
  if(readings.length){
    const grid=node('dl','','device-facts');
    for(const [title,value] of readings)grid.append(node('dt',title),node('dd',value));
    box.append(grid);
  }
}
function card(d, compact=false) {
  const id=d.entity_id, kind=domain(d), a=d.attributes || {};
  const on=activeDevice(d);
  const busyNow=busy.has(id);
  const box=node('article','',on ? 'on' : offlineDevice(d) ? 'unavailable' : '');
  box.dataset.entity=id;
  const row=node('div','','row card-top');
  const star=button('',()=>savePref(d,{star:!favourite(d)}),favourite(d)?'active':'');
  star.innerHTML=icon('star');
  star.title='Favourite '+friendly(d);
  star.setAttribute('aria-pressed',String(favourite(d)));
  const symbol=symbolFor(d);
  box.dataset.kind=kind;
  box.dataset.hue=deviceColours.includes(prefs[id]?.hue)?prefs[id].hue:({light:'gold',battery:'mint',climate:'orange',humidifier:'sky',switch:'blue',sensor:'purple',bolt:'mint',media_player:'pink',tv:'purple',speaker:'pink',oven:'orange',fridge:'sky',dryer:'coral',hub:'mint',dishwasher:'sky'})[symbol]||'blue';
  const provider=sources.get(d.source)?.provider;
  const badge=node('span',provider==='Samsung SmartThings'?'SmartThings':provider||kind.replaceAll('_',' '),'kind');
  badge.insertAdjacentHTML('afterbegin',icon(symbol));
  row.append(badge,star);
  if(!compact){
    const custom=button('',()=>customiseDevice(d),'edit-device');
    custom.innerHTML=icon('tune');custom.title='Customise '+friendly(d);
    custom.setAttribute('aria-label',custom.title);row.append(custom);
  }
  const state=node('div','','row card-state');
  const value=node('span',busyNow?'Sending…':stateLabel(d));
  state.append(value);
  const title=node('strong',friendly(d));
  title.title=id;
  const details=node('details','','identifier');
  details.append(node('summary','Details'),node('span',id));
  box.append(row,title,state);
  if(!compact){
    const profile=typeFor(d);
    if(profile){
      box.dataset.profile=profile.key;
      if(!deviceColours.includes(prefs[id]?.hue))box.dataset.hue=profile.hue;
    }
    const view=button(isTV(d)?'Open remote':profile?.headline||'View details',()=>showPanel(byId.get(id)||d),'open-panel');
    view.insertAdjacentHTML('afterbegin',icon(isTV(d)?'remote':symbol));
    view.setAttribute('aria-label',view.textContent+' for '+friendly(d));
    box.append(view,details);deviceInfo(box,d)
  }

  if (readOnly(d) || offlineDevice(d) || a.controllable===false) {
    if(a.controllable===false && !readOnly(d))state.append(node('small','Read only','readonly'));
    if(readOnly(d))state.append(node('small','Monitor only','readonly'));
    if(!compact)box.append(roomSelect(d));
    return box;
  }
  populateControls(box,state,d,compact);
  if(!compact)box.append(roomSelect(d));
  return box;
}
function populateControls(box,state,d,compact=false){
  const id=d.entity_id,kind=domain(d),a=d.attributes||{},on=activeDevice(d),flags=a.supported_features||0;
  const blocked=busy.has(id)||!ready||offlineDevice(d)||(d.state==='unknown'&&kind!=='scene');
  function action(label,service,data={},cls='outlined') {
    const b=button(label,()=>command(d,service,data),cls);
    b.disabled=blocked;
    b.title=label+' · '+friendly(d);
    return b;
  }
  function slider(label,initial,min,max,step,unit,service,format) {
    if (![initial,min,max,step].every(Number.isFinite) || step<=0 || min>=max) return;
    const line=node('label','','reading');
    const display=node('span',label+' · '+initial+unit);
    const input=node('input','');
    Object.assign(input,{type:'range',min,max,step,value:initial,disabled:blocked});
    input.setAttribute('aria-label',label+' for '+friendly(d));
    input.oninput=()=>display.textContent=label+' · '+input.value+unit;
    input.onchange=()=>command(d,service,format(Number(input.value)));
    line.append(display,input);
    box.append(line);
  }

  // Only offer choices declared by this entity. A selection is staged until
  // Apply, which also checks that the active entity still supports the option.
  function choices(label,values,current,service,field,attr){
    if(compact||!Array.isArray(values))return;
    const valid=[...new Set(values.filter(s=>typeof s==='string'&&s.length>0&&s.length<=150))].slice(0,160);
    if(!valid.length)return;
    const line=node('div','','row control-option'),select=node('select','');
    select.setAttribute('aria-label',label+' for '+friendly(d));
    options(select,[['',label],...valid.map(x=>[x,x.replaceAll('_',' ')])],current);
    const send=button('Apply',()=>{
      const allowed=byId.get(id)?.attributes?.[attr];
      if(select.value && Array.isArray(allowed)&&allowed.includes(select.value))command(d,service,{[field]:select.value});
      else notify('Options changed. Check this device again.');
    },'outlined');
    select.onchange=()=>{send.disabled=blocked||!select.value||select.value===current};
    select.onchange();line.append(select,send);box.append(line);
  }
  if(d.source==='ha' && !blocked){
    if(kind==='vacuum'){
      const controls=node('div','','transport');
      if(flags&4 && d.state==='cleaning')controls.append(action('Pause','pause'));
      if(flags&8 && ['cleaning','returning','paused'].includes(d.state))controls.append(action('Stop','stop'));
      if(flags&16 && !['docked','returning'].includes(d.state))controls.append(action('Dock','return_to_base'));
      if(flags&512)controls.append(action('Locate','locate'));
      if(flags&8192 && ['paused','docked','idle'].includes(d.state)){
        const start=action(d.state==='paused'?'Resume':'Start','start');
        start.onclick=()=>{if(confirm('Start '+friendly(d)+'? Make sure the floor is clear.'))command(d,'start')};
        controls.append(start);
      }
      if(controls.childElementCount)box.append(controls);
      if(flags&32)choices('Fan speed',a.fan_speed_list,a.fan_speed,'set_fan_speed','fan_speed','fan_speed_list');
    }
    if(kind==='cover' && ['blind','curtain','shade','shutter','awning'].includes(a.device_class)){
      const controls=node('div','','transport');
      if(flags&1)controls.append(action('Open','open_cover'));
      if(flags&8)controls.append(action('Stop','stop_cover'));
      if(flags&2)controls.append(action('Close','close_cover'));
      if(controls.childElementCount)box.append(controls);
      if(flags&4)slider('Open',a.current_position,0,100,1,'%','set_cover_position',position=>({position}));
    }
    if(kind==='media_player'){
      if(d.state==='off' && (flags&128))state.append(action('Turn on','turn_on'));
      if(d.state!=='off' && (flags&256))state.append(action('Turn off','turn_off'));
      if(d.state!=='off' && (flags&2048))choices('Input',a.source_list,a.source,'select_source','source','source_list');
      if(d.state!=='off' && (flags&65536))choices('Sound',a.sound_mode_list,a.sound_mode,'select_sound_mode','sound_mode','sound_mode_list');
    }
    if(kind==='fan'&&on){
      if(flags&2 && typeof a.oscillating==='boolean')box.append(action(a.oscillating?'Stop oscillating':'Oscillate','oscillate',{oscillating:!a.oscillating}));
      if(flags&8)choices('Preset',a.preset_modes,a.preset_mode,'set_preset_mode','preset_mode','preset_modes');
    }
    if(kind==='climate'){
      choices('Mode',a.hvac_modes,d.state,'set_hvac_mode','hvac_mode','hvac_modes');
      if(flags&8)choices('Fan',a.fan_modes,a.fan_mode,'set_fan_mode','fan_mode','fan_modes');
      if(flags&16)choices('Preset',a.preset_modes,a.preset_mode,'set_preset_mode','preset_mode','preset_modes');
    }
    if(kind==='humidifier'&&on){
      slider('Humidity',a.humidity,a.min_humidity,a.max_humidity,1,'%','set_humidity',humidity=>({humidity}));
      if(flags&1)choices('Mode',a.available_modes,a.mode,'set_mode','mode','available_modes');
    }
  }
  if (['light','switch','fan','input_boolean','humidifier'].includes(kind) &&
      ['on','off'].includes(d.state)) {
    const toggle=action(on?'Turn off':'Turn on',on?'turn_off':'turn_on',{},'toggle');
    toggle.setAttribute('role','switch');
    toggle.setAttribute('aria-checked',String(on));
    toggle.setAttribute('aria-label',(on?'Turn off ':'Turn on ')+friendly(d));
    state.append(toggle);
  }
  if (kind==='scene' && !offlineDevice(d)) {
    const run=action('Activate','turn_on');
    run.onclick=()=>{if(confirm('Activate '+friendly(d)+'? This may change several devices.'))command(d,'turn_on')};
    state.append(run);
  }
  if (kind==='light' && on) {
    if (Number.isFinite(a.brightness)) {
      slider('Brightness',Math.max(1,Math.round(a.brightness*100/255)),a.min_brightness||1,100,1,'%',
        'turn_on',brightness_pct=>({brightness_pct}));
    }
    const modes=Array.isArray(a.supported_color_modes)?a.supported_color_modes:[];
    if (!compact && modes.some(mode=>['hs','xy','rgb','rgbw','rgbww'].includes(mode))) {
      const label=node('label','Light colour','row');
      const picker=node('input','');
      picker.type='color';
      if (Array.isArray(a.rgb_color)) {
        picker.value='#'+a.rgb_color.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
      } else picker.value='#ffffff';
      picker.disabled=blocked;
      picker.onchange=()=>command(d,'turn_on',{rgb_color:picker.value.slice(1).match(/../g).map(x=>parseInt(x,16))});
      label.append(picker);
      box.append(label);
    }
    if (!compact && modes.includes('color_temp')) {
      slider('White temperature',a.color_temp_kelvin,a.min_color_temp_kelvin,a.max_color_temp_kelvin,1,
        ' K','turn_on',color_temp_kelvin=>({color_temp_kelvin}));
    }
  }
  if (kind==='fan' && on && (flags&1)) {
    slider('Speed',a.percentage,1,100,1,'%','set_percentage',percentage=>({percentage}));
  }
  if (kind==='climate' && !blocked) {
    const unit=a.temperature_unit || '';
    if (Number.isFinite(a.current_temperature)) box.append(node('small','Current temperature · '+a.current_temperature+unit));
    if ((flags&1) && d.state!=='off' && d.state!=='heat_cool' && Number.isFinite(a.temperature)) {
      const input=node('input','');
      const step=a.target_temp_step || 0.5;
      Object.assign(input,{type:'number',value:a.temperature,step,required:true});
      if (Number.isFinite(a.min_temp)) input.min=a.min_temp;
      if (Number.isFinite(a.max_temp)) input.max=a.max_temp;
      input.setAttribute('aria-label','Target temperature for '+friendly(d));
      const line=node('div','','row temperature');
      const apply=button('Set',()=>{
        if(input.reportValidity())command(d,'set_temperature',{temperature:input.valueAsNumber});
      },'outlined');
      line.append(node('span','Target '+unit),input,apply);
      box.append(line);
    }
  }
  const actions=Array.isArray(a.actions)?a.actions:[];
  if(kind==='media_player' && ['on','off'].includes(a.power)){
    const service=a.power==='on'?'turn_off':'turn_on';
    if(actions.includes(service))state.append(action(a.power==='on'?'Turn off':'Turn on',service));
  }
  if(kind==='appliance'){
    const panel=node('div','','transport');
    for(const [service,label] of [['cycle_pause','Pause cycle'],['cycle_stop','Stop cycle']]){
      if(!actions.includes(service))continue;
      const b=action(label,service);
      b.onclick=()=>{if(confirm(label+' on '+friendly(d)+'? Check the appliance before continuing.'))command(d,service)};
      panel.append(b);
    }
    if(panel.childElementCount)box.append(panel);
  }
  if (kind==='media_player' && !['off','standby'].includes(d.state) && !blocked) {
    const panel=node('div','','transport');
    if (a.media_title) box.append(node('small',String(a.media_title)));
    if (flags&MEDIA.previous) panel.append(action('Prev','media_previous_track'));
    if (d.state==='playing' && (flags&MEDIA.pause)) panel.append(action('Pause','media_pause'));
    if (d.state!=='playing' && (flags&MEDIA.play)) panel.append(action('Play','media_play'));
    if ((flags&4096) && !['idle','stopped'].includes(d.state))panel.append(action('Stop','media_stop'));
    if (actions.includes('channel_down'))panel.append(action('Ch −','channel_down'));
    if (actions.includes('channel_up'))panel.append(action('Ch +','channel_up'));
    if (flags&MEDIA.next) panel.append(action('Next','media_next_track'));
    if (flags&1024 && !(flags&MEDIA.volume))panel.append(action('Vol −','volume_down'),action('Vol +','volume_up'));
    if (flags&MEDIA.mute && typeof a.is_volume_muted==='boolean') {
      panel.append(action(a.is_volume_muted?'Unmute':'Mute','volume_mute',{is_volume_muted:!a.is_volume_muted}));
    }
    if (panel.childElementCount) box.append(panel);
    if (!compact && d.source==='ha' && flags&2)slider('Position',Math.floor(a.media_position),0,Math.floor(a.media_duration),1,' s','media_seek',seek_position=>({seek_position}));
    if ((flags&MEDIA.volume) && Number.isFinite(a.volume_level)) {
      slider('Volume',Math.round(100*a.volume_level),0,100,1,'%','volume_set',n=>({volume_level:n/100}));
    }
  }
}

function roomSelect(d) {
    const select=node('select','');
    select.setAttribute('aria-label','Room for '+friendly(d));
    options(select,[['','Unassigned'],...roomOptions()],assigned(d));
    select.onchange=()=>savePref(d,{room:select.value});
    return select;
}

// Keep focus and active slider gestures intact during unrelated state updates.
function paintCards(container, devices, compact=false) {
  const current=new Map([...container.querySelectorAll('article')].map(el=>[el.dataset.entity,el]));
  const order=[];
  for(const d of devices){
    const old=current.get(d.entity_id);
    const meta=JSON.stringify([prefs[d.entity_id],busy.has(d.entity_id),ready,compact?'':roomVersion]);
    let next=old;
    if(!old || old.source!==d || old.meta!==meta){
      next=card(d,compact);
      next.source=d;
      next.meta=meta;
      if(old){
        const active=old.contains(document.activeElement)?document.activeElement:null;
        const index=active?[...old.querySelectorAll('button,select,input')].indexOf(active):-1;
        old.replaceWith(next);
        if(index>=0)next.querySelectorAll('button,select,input')[index]?.focus({preventScroll:true});
      }
    }
    order.push(next);
  }
  const keep=new Set(order);
  for(const el of [...container.children])if(!keep.has(el))el.remove();
  order.forEach((el,i)=>{if(container.children[i]!==el)container.insertBefore(el,container.children[i]||null)});
}

function quickControls() {
  const panel=$('selection').querySelector('.quick');
  if (!panel || !selected) return;
  if (!ready) {panel.replaceChildren();return}
  const devices=entities.filter(d=>assigned(d)===selected).sort((a,b)=>Number(favourite(b))-Number(favourite(a)));
  paintCards(panel,devices.slice(0,4),true);
  if(devices.length>4)panel.append(node('p','View devices for all '+devices.length+' entities.'));
  if(!devices.length)panel.append(node('p','Choose devices to start controlling this room.'));
}

function assignmentDialog(room){
  if (!ready) { $('connect').click(); return }
  const ws=socket, keys=[...sources.keys()].join();
  const chosen=new Set(entities.filter(d=>assigned(d)===room.id).map(d=>d.entity_id));
  const original=new Set(chosen);
  modal('Devices in '+room.name,
    '<p>Assign devices to this room in Forma. Changes only affect this profile.</p>'+
    '<input id="pickSearch" type="search" placeholder="Find a device" aria-label="Find a device">'+
    '<div id="picks"></div><small id="pickCount"></small>','Save assignments',()=>{
      if(socket!==ws || !ready || keys!==[...sources.keys()].join())throw Error('Connection changed. Reopen the device picker.');
      for(const d of entities){
        const id=d.entity_id;
        if(chosen.has(id)!==original.has(id)) prefs[id]={...prefs[id],room:chosen.has(id)?room.id:''};
      }
      savePreferences();
    });
  const syncCount=()=>$('pickCount').textContent=chosen.size+' selected';
  const names=new Map(roomOptions());
  function populate(){
    const q=$('pickSearch').value.trim().toLowerCase();
    const items=entities.filter(d=>(friendly(d)+' '+d.entity_id).toLowerCase().includes(q))
      .sort((a,b)=>Number(original.has(b.entity_id))-Number(original.has(a.entity_id))||friendly(a).localeCompare(friendly(b)));
    const list=$('picks');
    list.replaceChildren();
    const append=start=>{
      for(const d of items.slice(start,start+50)){
        const row=node('label','','check pick');
        const checkbox=node('input','');
        checkbox.type='checkbox';checkbox.checked=chosen.has(d.entity_id);
        checkbox.onchange=()=>{
          if(checkbox.checked)chosen.add(d.entity_id);
          else chosen.delete(d.entity_id);
          syncCount();
        };
        const title=node('span',friendly(d));
        title.append(node('small',d.entity_id+' · '+(names.get(assigned(d))||'Unassigned')));
        row.append(checkbox,title);
        list.append(row);
      }
      if(items.length>start+50)list.append(button('Show more',e=>{e.currentTarget.remove();append(start+50)}));
    };
    append(0);
    if(!items.length) list.append(node('p','No matches.'));
    syncCount();
  }
  $('pickSearch').oninput=populate;
  populate();
}
