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
const friendly = d => String(d.attributes?.friendly_name || d.entity_id);
const assigned = d => prefs[d.entity_id]?.room || '';
const favourite = d => !!prefs[d.entity_id]?.star;
const offlineDevice = d => d.state === 'unavailable';
const activeDevice = d => ['on','playing'].includes(d.state);
const stateLabel = d => {
  const unit = d.attributes?.unit_of_measurement;
  if (domain(d)==='scene' && !offlineDevice(d)) return 'Scene';
  return (String(d.state).replaceAll('_',' ') + (unit ? ' '+unit : '')).trim();
};
const roomOptions = () => home.floors.flatMap(f => f.rooms.map(r => [r.id, f.name+' / '+r.name]));
const symbolFor = d => Object.hasOwn(paths,domain(d)) ? domain(d) : 'cube';

function card(d, compact=false) {
  const id=d.entity_id, kind=domain(d), a=d.attributes || {};
  const on=activeDevice(d), flags=a.supported_features || 0;
  const busyNow=busy.has(id);
  const blocked=busyNow || !ready || offlineDevice(d) || (d.state==='unknown' && kind!=='scene');
  const box=node('article','',on ? 'on' : offlineDevice(d) ? 'unavailable' : '');
  box.dataset.entity=id;
  const row=node('div','','row card-top');
  const star=button('',()=>savePref(d,{star:!favourite(d)}),favourite(d)?'active':'');
  star.innerHTML=icon('star');
  star.title='Favourite '+friendly(d);
  star.setAttribute('aria-pressed',String(favourite(d)));
  const unit=a.unit_of_measurement;
  const symbol=kind==='sensor'?
    /battery/i.test(friendly(d))?'battery':unit==='%'?'humidifier':
    ['°C','°F','K'].includes(unit)?'climate':['W','kW','V','A'].includes(unit)?'bolt':'sensor':symbolFor(d);
  box.dataset.kind=kind;
  box.dataset.hue=({light:'gold',battery:'mint',climate:'orange',humidifier:'sky',switch:'blue',sensor:'purple',bolt:'mint',media_player:'pink'})[symbol]||'blue';
  const provider=sources.get(d.source)?.provider;
  const badge=node('span',provider||kind.replaceAll('_',' '),'kind');
  badge.insertAdjacentHTML('afterbegin',icon(symbol));
  row.append(badge,star);
  const state=node('div','','row card-state');
  const value=node('span',busyNow?'Sending…':stateLabel(d));
  state.append(value);
  const title=node('strong',friendly(d));
  title.title=id;
  const details=node('details','','identifier');
  details.append(node('summary','Details'),node('span',id));
  box.append(row,title,state);
  if(!compact)box.append(details);

  if (readOnly(d) || offlineDevice(d)) {
    if(readOnly(d))state.append(node('small','Monitor only','readonly'));
    if(!compact)box.append(roomSelect(d));
    return box;
  }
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
      slider('Brightness',Math.max(1,Math.round(a.brightness*100/255)),1,100,1,'%',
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
  if (kind==='media_player' && !['off','standby'].includes(d.state) && !blocked) {
    const panel=node('div','','transport');
    if (a.media_title) box.append(node('small',String(a.media_title)));
    if (flags&MEDIA.previous) panel.append(action('Prev','media_previous_track'));
    if (on && (flags&MEDIA.pause)) panel.append(action('Pause','media_pause'));
    if (!on && (flags&MEDIA.play)) panel.append(action('Play','media_play'));
    if (flags&MEDIA.next) panel.append(action('Next','media_next_track'));
    if (flags&MEDIA.mute && typeof a.is_volume_muted==='boolean') {
      panel.append(action(a.is_volume_muted?'Unmute':'Mute','volume_mute',{is_volume_muted:!a.is_volume_muted}));
    }
    if (panel.childElementCount) box.append(panel);
    if ((flags&MEDIA.volume) && Number.isFinite(a.volume_level)) {
      slider('Volume',Math.round(100*a.volume_level),0,100,1,'%','volume_set',n=>({volume_level:n/100}));
    }
  }
  if(!compact)box.append(roomSelect(d));
  return box;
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
    const meta=JSON.stringify([assigned(d),favourite(d),busy.has(d.entity_id),ready,compact?'':roomVersion]);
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
