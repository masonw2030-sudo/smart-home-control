'use strict';

Object.assign(paths,{
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  home:'M2 11 12 3l10 8m-17-1v11h5v-7h4v7h5V10',
  back:'M9 5 3 11l6 6M3 11h12q6 0 6 7',play:'M7 4l13 8-13 8z',pause:'M8 5v14M16 5v14',
  stop:'M6 6h12v12H6z',mute:'M11 4 5 9H2v6h3l6 5zm5 5 6 6m0-6-6 6',
  forward:'M3 5l9 7-9 7zM12 5l9 7-9 7z',rewind:'M21 5l-9 7 9 7zM12 5l-9 7 9 7z',
  input:'M9 4h12v16H9M2 12h13m-4-4 4 4-4 4',menu:'M4 5h16M4 12h16M4 19h16',
  playpause:'M4 5l9 7-9 7zM16 5v14M21 5v14',erase:'M3 12l6-8h13v16H9zm8-3 6 6m-6 0 6-6'
});
const remoteMaps={
  samsung:{up:'KEY_UP',down:'KEY_DOWN',left:'KEY_LEFT',right:'KEY_RIGHT',ok:'KEY_ENTER',back:'KEY_RETURN',home:'KEY_HOME',
    input:'KEY_SOURCE',menu:'KEY_MENU',guide:'KEY_GUIDE',info:'KEY_INFO',exit:'KEY_EXIT',louder:'KEY_VOLUP',quieter:'KEY_VOLDOWN',
    mute:'KEY_MUTE',next_channel:'KEY_CHUP',previous_channel:'KEY_CHDOWN',play:'KEY_PLAY',pause:'KEY_PAUSE',stop:'KEY_STOP',
    forward:'KEY_FF',rewind:'KEY_REWIND',power:'KEY_POWER',...Object.fromEntries([...Array(10).keys()].map(n=>[n,'KEY_'+n]))},
  android:{up:'DPAD_UP',down:'DPAD_DOWN',left:'DPAD_LEFT',right:'DPAD_RIGHT',ok:'DPAD_CENTER',back:'BACK',home:'HOME',
    menu:'MENU',input:'TV_INPUT',louder:'VOLUME_UP',quieter:'VOLUME_DOWN',mute:'VOLUME_MUTE',previous_channel:'CHANNEL_DOWN',
    next_channel:'CHANNEL_UP',power:'POWER',playpause:'MEDIA_PLAY_PAUSE',rewind:'MEDIA_REWIND',forward:'MEDIA_FAST_FORWARD'},
  apple:{up:'up',down:'down',left:'left',right:'right',ok:'select',back:'menu',home:'home',louder:'volume_up',quieter:'volume_down',
    play:'play',pause:'pause',forward:'next',rewind:'previous'}
};
const series=new Map();
let panelSession=null;
const numeric=d=>d && typeof d.state==='string'&&d.state.trim()!==''&&Number.isFinite(Number(d.state))?Number(d.state):null;
function sampleOne(d){
  if(!d||!d.source)return;
  const key=d.entity_id;
  let h=series.get(key);
  if(!h || h.source!==sources.get(d.source) || h.unit!==d.attributes?.unit_of_measurement){
    h={source:sources.get(d.source),unit:d.attributes?.unit_of_measurement,samples:[],events:[]};
    series.set(key,h);
  }
  if(h.last===d.state)return h;
  const before=h.last,value=numeric(d),time=Date.now(),name=friendly(d);
  h.events.unshift({state:stateLabel(d),time});
  if(h.events.length>16)h.events.pop();
  if(value!==null){
    h.samples.push({value,time});
    if(h.samples.length>60)h.samples.shift();
  }
  h.last=d.state;
  const preference=prefs[key]||{};
  if(before!==undefined && preference.watchChange){
    const msg=name+' · '+stateLabel(d);
    record(msg,'warning');notify(msg);
  }
  const limit=preference.alert;
  if(limit && value!==null && limit.unit===(h.unit||'')){
    const crossed=limit.side==='below'?value<limit.value:value>limit.value;
    if(h.crossed===false && crossed){
      const msg=name+' · '+stateLabel(d)+' · '+limit.side+' '+limit.value+' '+(h.unit||'');
      record(msg,'warning');notify(msg);
    }
    h.crossed=crossed;
  }
  return h;
}
function sampleDevices(){
  for(const [id,h] of series){
    const d=byId.get(id);
    if(!d||sources.get(d.source)!==h.source)series.delete(id);
  }
  for(const d of entities){
    const pref=prefs[d.entity_id];
    if(series.has(d.entity_id)||pref?.alert||pref?.watchChange)sampleOne(d);
  }
}
function canAct(d){
  return d && d.source && sources.has(d.source) && !readOnly(d) && !offlineDevice(d)
    && d.attributes?.controllable!==false && !(d.state==='unknown' && domain(d)!=='scene') && ready&&!ended;
}
function showPanel(d){
  if(!d||ended)return;
  const live=byId.get(d.entity_id);
  if(!live || live.source!==d.source){notify('Device unavailable.');return}
  pendingType='';
  modal(friendly(live),'<div id="devicePanel"><div id="panelMain"></div><div id="panelFeedback" role="status"></div></div>');
  panelSession={id:d.entity_id,source:d.source,digits:'',view:'',last:null};
  const change=button('Change type',()=>{
    const source=sources.get(live.source);
    if(source?.device)askType(live,source);else showCatalogue(live);
  },'change-type');
  $('actions').append(change,button('Done',()=>dialog.close(),'primary'));
  refreshPanel(true);
  dialog.scrollTop=0;
}
dialog.addEventListener('close',()=>{if(!dialog.open)panelSession=null});
function panelAction(label,fn,glyph='',cls='panel-button'){
  const b=button(glyph?'':label,fn,cls);
  if(glyph)b.innerHTML=icon(glyph);
  b.title=label;b.setAttribute('aria-label',label);
  return b;
}
function fire(d,service,args={}){
  if(!canAct(d)||busy.has(d.entity_id))return;
  const feedback=$('panelFeedback');
  if(feedback)feedback.textContent='';
  command(d,service,args);
}
function livePair(d){
  const id=prefs[d.entity_id]?.remoteId;
  const mate=id&&byId.get(id);
  if(!mate||domain(mate)!=='remote')return;
  if(mate.source===d.source)return mate;
  if(sources.get(d.source)?.provider==='Samsung SmartThings'&&sources.get(mate.source)?.provider==='Samsung Wi-Fi'&&canAct(mate))return mate;
}
function refreshPanel(force=false){
  const s=panelSession,main=$('panelMain');
  if(!s||!main||!dialog.open)return;
  const d=byId.get(s.id);
  if(!d || d.source!==s.source){
    main.replaceChildren(node('p','This device disconnected. Reconnect to open its controls.'));
    $('actions').querySelector('.change-type').disabled=true;return;
  }
  const p=typeFor(d)||{title:typeLabel(deviceType(d)),hue:'blue',icon:symbolFor(d),face:'reading',headline:'Status'};
  const a=d.attributes||{},settings=prefs[s.id]||{},remote=livePair(d);
  const pending=(busy.has(s.id)&&!keyQueues.has(s.id))||!!(remote&&busy.has(remote.entity_id)&&!keyQueues.has(remote.entity_id));
  const extras=(settings.readings||[]).map(id=>byId.get(id)).filter(x=>x&&x.source===d.source);
  const signature=JSON.stringify([d.state,d.attributes,remote?.entity_id,remote?.source,remote?.state,
    isTV(d)?localRemotes().map(x=>x.source):[],settings,extras.map(x=>x.state)]);
  if(!force&&s.last===signature){
    const field=main.querySelector('fieldset');if(field)field.disabled=pending;
    main.setAttribute('aria-busy',String(pending));return;
  }
  if(!force&&canAct(d)&&main.querySelector('input:active, select:focus, input[type=number]:focus'))return;
  const focused=main.contains(document.activeElement)?document.activeElement.getAttribute('aria-label'):null;
  const scroll=dialog.scrollTop;
  const oldOpen=new Set([...main.querySelectorAll('details[open]')].map(el=>el.className));
  s.last=signature;
  const h=sampleOne(d);
  const hero=node('div','','panel-overview');
  const emblem=node('span','','panel-icon');
  emblem.innerHTML=icon(symbolFor(d));
  const caption=node('div','','panel-caption');
  const physical=settings.bluetoothType;
  const displayType=physical&&physical!==p.key?typeLabel(physical)+' · '+p.title:p.title;
  caption.append(node('small',displayType+' · '+(sources.get(d.source)?.provider||'Device')),node('strong',stateLabel(d)));
  hero.append(emblem,caption);
  main.dataset.face=p.face;main.dataset.hue=deviceColours.includes(settings.hue)?settings.hue:p.hue;
  main.replaceChildren(hero);
  main.setAttribute('aria-busy',String(pending));
  $('title').textContent=friendly(d);
  if(!canAct(d)){
    const reason=offlineDevice(d)?'Unavailable':readOnly(d)?'Monitor only':'Read only';
    hero.append(node('small',reason,'monitor-flag'));
  }
  if(a.model)main.append(node('small',a.model,'panel-model'));
  const field=node('fieldset','','panel-body');
  field.disabled=pending;main.append(field);
  if(p.face==='cycle'||p.face==='kitchen')appliancePanel(field,d,p);
  else if(p.face==='reading')readingPanel(field,d,p,h);
  else if(p.face==='contact')contactPanel(field,d,p,h);
  else if(p.face==='screen')screenPanel(field,d,p,remote);
  else controlPanel(field,d,p);
  if(!['cycle','kitchen'].includes(p.face)&&Array.isArray(a.readings)&&a.readings.length)facts(field,a.readings);
  if(extras.length)facts(field,extras.map(x=>[friendly(x),stateLabel(x)]),'extras');
  if(sources.get(d.source)?.items.some(x=>x.entity_id!==s.id && ['sensor','binary_sensor'].includes(domain(x)))){
    field.append(button('Choose related readings',()=>chooseReadings(d),'link-readings'));
  }
  if(sources.get(d.source)?.provider==='Samsung SmartThings'){
    if(a.is_hub||a.children?.length){
      const toggle=button(settings.hideHub?'Show hub links':'Hide hub links',()=>{
        savePref(d,{hideHub:!settings.hideHub});combine();
      },'outlined');
      field.append(toggle);
    }
    field.append(button(a.symbol==='hub'?'Hide hub in Forma':'Hide device in Forma',()=>{
      if(!confirm('Hide '+friendly(d)+' from this profile? Restore it in Connections → Hidden devices. SmartThings and linked devices stay connected.'))return;
      dialog.close();savePref(d,{hidden:true,hiddenName:friendly(d)});combine();
    },'outlined'));
  }
  if(!offlineDevice(d))alertControls(field,d,p,h);
  if(a.measurement)main.append(node('small',['headphones','speaker'].includes(physical)?
    'Only battery level is available here. For audio, choose Speakers & headphones.':
    'Bluetooth readings are read-only. Other controls require a supported integration.','panel-note'));
  else if(readOnly(d))main.append(node('small','Reconnect with Monitor only turned off to use supported controls.','panel-note'));
  for(const section of main.querySelectorAll('details'))if(oldOpen.has(section.className))section.open=true;
  if(focused)[...main.querySelectorAll('[aria-label]')].find(x=>x.getAttribute('aria-label')===focused)?.focus({preventScroll:true});
  dialog.scrollTop=scroll;
}
function facts(box,entries,cls=''){
  const grid=node('dl','','panel-facts '+cls);
  for(const row of entries.slice(0,24)){
    if(!Array.isArray(row)||row.length!==2)continue;
    const item=node('div','');item.append(node('dt',row[0]),node('dd',row[1]));grid.append(item);
  }
  if(grid.children.length)box.append(grid);
}
function chooseReadings(d){
  const picked=new Set(prefs[d.entity_id]?.readings||[]);
  const source=sources.get(d.source);
  modal('Related readings','<p>Choose up to six readings from this connection to show with the device.</p><input id="findReading" type="search" placeholder="Find a reading" aria-label="Find a reading"><div id="meterList"></div>','Save',()=>{
    if(sources.get(d.source)!==source||!byId.has(d.entity_id))throw Error('This connection changed. Reopen the device.');
    savePref(d,{readings:[...picked].filter(id=>byId.get(id)?.source===d.source)});
    showPanel(d);return false;
  });
  backTo(()=>showPanel(d));
  function paint(){
    const query=$('findReading').value.toLowerCase();
    const list=$('meterList');
    list.replaceChildren();
    const matches=source.items.filter(x=>x.entity_id!==d.entity_id && ['sensor','binary_sensor'].includes(domain(x)) &&
        (friendly(x)+' '+x.entity_id).toLowerCase().includes(query)).sort((a,b)=>Number(picked.has(b.entity_id))-Number(picked.has(a.entity_id)));
    const more=at=>{
      for(const item of matches.slice(at,at+50)){
        const input=node('input','');input.type='checkbox';input.checked=picked.has(item.entity_id);
        const line=node('label','','check');
        line.append(input,node('span',friendly(item)+' · '+stateLabel(item)));list.append(line);
        input.onchange=()=>{
          $('error').textContent='';
          if(input.checked && picked.size>=6){input.checked=false;$('error').textContent='Choose up to six readings.';return}
          input.checked?picked.add(item.entity_id):picked.delete(item.entity_id);
        };
      }
      if(matches.length>at+50)list.append(button('Show more',e=>{e.currentTarget.remove();more(at+50)}));
    };
    more(0);if(!matches.length)list.append(node('p','No matches.'));
  }
  $('findReading').oninput=paint;paint();
}
function alertControls(box,d,p,h){
  const pref=prefs[d.entity_id]||{};
  const details=node('details','','device-alert');
  details.append(node('summary',pref.alert||pref.watchChange?'Local alerts · On':'Local alerts'));
  const watch=node('label','','check');
  const toggle=node('input','');toggle.type='checkbox';toggle.checked=!!pref.watchChange;
  watch.append(toggle,node('span',p.face==='cycle'?'Alert me when the cycle state changes':'Alert me when the state changes'));
  toggle.onchange=()=>savePref(d,{watchChange:toggle.checked});
  details.append(watch);
  if(numeric(d)!==null){
    const line=node('div','','row limit-line');
    const side=node('select','');side.setAttribute('aria-label','Alert direction');
    options(side,[['above','Above'],['below','Below']],pref.alert?.side||p.shortcut||'above');
    const input=node('input','');input.type='number';input.step='any';input.required=true;
    input.placeholder=h.unit||'Value';input.setAttribute('aria-label','Alert threshold');input.value=pref.alert?.value??'';
    line.append(side,input,button('Set',()=>{
      if(!input.reportValidity())return;
      h.crossed=side.value==='above'?numeric(d)>input.valueAsNumber:numeric(d)<input.valueAsNumber;
      savePref(d,{alert:{value:input.valueAsNumber,side:side.value,unit:h.unit||''}});
    },'outlined'));
    details.append(line);
    if(pref.alert)details.append(button('Remove threshold',()=>savePref(d,{alert:null}),'danger'));
  }
  details.append(node('small','In-app alerts appear in Activity while Forma is open and receiving updates. They do not replace safety alarms.'));
  box.append(details);
}

function contactPanel(box,d,p,h){
  const on=d.state==='on'||d.state==='open'||d.state==='unlocked';
  const strip=node('div','',on?'status-strip highlighted':'status-strip');
  strip.append(node('small',p.headline),node('strong',on?p.shortcut:stateLabel(d)));
  box.append(strip);
  historyRows(box,h);
}
function historyRows(box,h){
  const list=node('div','','changes');
  list.append(node('h2','Recent readings'));
  for(const item of h.events.slice(0,5)){
    const r=node('div','','row');
    r.append(node('span',item.state),node('time',new Date(item.time).toLocaleTimeString()));
    list.append(r);
  }
  box.append(list);
}
function readingPanel(box,d,p,h){
  if(h.samples.length<2){
    historyRows(box,h);
    if(numeric(d)!==null)box.append(node('small','The graph starts after the next change.'));
    return;
  }
  const chart=node('canvas','','history-plot');
  chart.width=760;chart.height=180;
  const ctx=chart.getContext('2d'),ys=h.samples.map(x=>x.value);
  const low=Math.min(...ys),high=Math.max(...ys),start=h.samples[0].time;
  const end=h.samples.at(-1).time;
  ctx.strokeStyle=getComputedStyle(box).getPropertyValue('--tint')||'#147de6';
  ctx.lineWidth=5;ctx.lineJoin='round';ctx.lineCap='round';
  ctx.beginPath();
  h.samples.forEach((point,i)=>{
    const x=10+740*((end===start?i/(ys.length-1):(point.time-start)/(end-start)));
    const y=high===low?90:167-154*(point.value-low)/(high-low);
    ctx.lineTo(x,y);
  });
  ctx.stroke();
  chart.setAttribute('aria-label',p.headline+' · '+ys.join(', '));
  box.append(chart);
  const unit=' '+(h.unit||'');
  facts(box,[['Low',low+unit],['High',high+unit]]);
  historyRows(box,h);
}
function appliancePanel(box,d,p){
  const a=d.attributes||{},rows=(Array.isArray(a.readings)?a.readings:[]).filter(r=>Array.isArray(r)&&r.length===2);
  const order=p.focus.split('|');
  if(a.completion && Number.isFinite(Date.parse(a.completion)) && !['off','stop','stopped'].includes(d.state)){
    const finish=new Date(a.completion);
    rows.push(['Finish',finish.toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})]);
  }
  const rank=([key])=>order.includes(key)?order.indexOf(key):100;
  rows.sort((x,y)=>rank(x)-rank(y));
  const feature=node('div','','cycle-hero '+p.key);
  const art=node('div','','appliance-art');art.innerHTML=icon(p.icon);
  if(activeDevice(d))art.classList.add('running');
  const label=node('div','');
  const stage=rows.shift();
  label.append(node('small',stage?.[0]||p.headline),node('strong',stage?.[1]||stateLabel(d)));
  if(p.face==='cycle')label.append(node('small',p.headline));
  feature.append(art,label);box.append(feature);
  if(rows.length)facts(box,rows);
  if(canAct(d)&&domain(d)==='appliance'&&p.face==='cycle'){
    const actions=node('div','','row cycle-controls');
    for(const [method,title] of [['cycle_pause','Pause cycle'],['cycle_stop','Stop cycle']]){
      if(!a.actions?.includes(method))continue;
      actions.append(button(title,()=>{
        if(confirm(title+' on '+friendly(d)+'? Check the appliance first.'))fire(d,method);
      },method==='cycle_stop'?'danger':'primary'));
    }
    if(actions.children.length)box.append(actions);
  }
  if(p.face==='kitchen'||!a.actions?.length)box.append(node('small','Status from the appliance. Use its own controls for starting or heating.'));
}

function localRemotes(){
  return entities.filter(r=>domain(r)==='remote'&&sources.get(r.source)?.provider==='Samsung Wi-Fi'&&canAct(r));
}
function remoteConfig(panel,d,p,linked){
  const config=node('details','','remote-config');
  const source=sources.get(d.source);
  if(source.provider==='Samsung SmartThings'){
    if(restricted()||source.monitor||offlineDevice(d))return;
    config.append(node('summary',linked?'Wi-Fi remote · '+friendly(linked):'Use a Samsung Wi-Fi remote'));
    const choices=localRemotes();
    if(choices.length){
      const pick=node('select','');
      options(pick,[['','Use SmartThings only'],...choices.map(r=>[r.entity_id,friendly(r)+' · '+sources.get(r.source).address])],linked?.entity_id||'');
      pick.setAttribute('aria-label','Wi-Fi remote');
      pick.onchange=()=>{pick.blur();panelSession.view='';savePref(d,{remoteId:pick.value})};
      config.append(pick);
    }
    for(const item of Object.values(savedLinks)){
      if(item.provider!=='samsung'||choices.some(r=>sources.get(r.source).address===item.address))continue;
      config.append(button('Reconnect '+(item.name||item.address),()=>reconnectTV(item,d),'outlined'));
    }
    config.append(button('Pair remote over Wi-Fi',()=>samsungPair(false,{},d),'outlined'),
      node('small','Link the matching television for direct arrow and OK controls on your local network.'));
    if(!linked&&!d.attributes.remote_keys?.includes('ok'))config.open=true;
    panel.append(config);
    return;
  }
  if(d.source!=='ha')return;
  const direct=domain(d)==='remote';
  const possible=source.items.filter(x=>domain(x)==='remote'&&!offlineDevice(x));
  if(!direct&&!possible.length)return;
  config.append(node('summary',direct?'Remote layout':linked?'Linked remote':'Link a remote for navigation'));
  if(!direct){
    const pick=node('select','');
    options(pick,[['','No linked remote'],...possible.map(r=>[r.entity_id,friendly(r)])],linked?.entity_id||'');
    pick.setAttribute('aria-label','TV remote device');
    pick.onchange=()=>{pick.blur();savePref(d,{remoteId:pick.value,remoteMode:''})};
    config.append(pick);
  }
  if(direct||linked){
    const choose=node('select','');
    options(choose,[['','Choose remote layout'],['samsung','Samsung TV'],['android','Android TV'],['apple','Apple TV']],currentLayout(d,p));
    choose.setAttribute('aria-label','Remote layout');
    choose.onchange=()=>{choose.blur();panelSession.view='';savePref(d,{remoteMode:choose.value})};
    config.append(choose,node('small','Choose the layout that matches this Home Assistant remote. Key support varies by model.'));
    if(!currentLayout(d,p))config.open=true;
  }
  panel.append(config);
}
function currentLayout(d,p){
  return prefs[d.entity_id]?.remoteMode || ({android_tv:'android',apple_tv:'apple'})[p.key] || '';
}
// One bounded queue per live receiver. Never retry uncertain delivery or send
// leftover taps after a panel change, reconnect, sign-out or backgrounding.
const keyQueues=new Map();
async function remoteTap(receiver,key){
  const id=receiver.entity_id,source=sources.get(receiver.source),panel=panelSession;
  if(!panel||!canAct(receiver)||!source)return;
  let queue=keyQueues.get(id);
  const tap={key,at:performance.now()};
  if(queue){
    if(queue.panel!==panel||queue.taps.length>=10)return notify('Wait for the remote to catch up.');
    queue.taps.push(tap);return;
  }
  if(busy.has(id))return notify('Wait for the current command.');
  queue={panel,taps:[tap]};
  keyQueues.set(id,queue);busy.add(id);
  const local=source.provider==='Samsung Wi-Fi',feedback=$('panelFeedback');
  const current=()=>{
    const target=byId.get(panel.id),live=byId.get(id);
    return !ended&&!document.hidden&&dialog.open&&feedback?.isConnected&&panel===panelSession&&
      sources.get(receiver.source)===source&&live?.source===receiver.source&&canAct(live)&&
      target?.source===panel.source&&(target===live||livePair(target)===live);
  };
  try{
    feedback.textContent='';
    while(queue.taps.length){
      const next=queue.taps.shift();
      const delay=(source.nextKey||0)-performance.now();
      if(delay>0)await new Promise(resolve=>setTimeout(resolve,Math.ceil(delay)));
      if(!current())break;
      if(performance.now()-next.at>1500)throw Error('Remote response delayed. Pending keys cancelled.');
      const live=byId.get(id);
      if(!live.attributes.remote_keys.includes(next.key))throw Error('Key unavailable.');
      const reply=await api('device',{id:source.id,action:'send',entity:id,before:live.state,
        service:'remote_key',args:{key:next.key}});
      if(reply.id!==source.id)throw Error('Remote connection changed.');
      // Older Forma engines reject keys less than 60 ms apart.
      if(local)source.nextKey=performance.now()+63;
      if(current())record(friendly(live)+' · '+next.key.toUpperCase()+' sent','check');
    }
  }catch(err){
    if(err.status===401){endSession();return}
    if(current()){
      feedback.textContent=err.message;
      notify(err.message);
      if(err.status===410||(local&&err.message.startsWith('Remote disconnected'))){
        source.error=err.message;
        clearInterval(source.timer);source.timer=null;
        source.items=source.items.map(x=>({...x,state:'unavailable'}));
        combine();
      }
    }
  }finally{
    keyQueues.delete(id);busy.delete(id);
  }
}
function screenPanel(box,d,p,linked){
  const a=d.attributes||{},actions=new Set(Array.isArray(a.actions)?a.actions:[]);
  const flags=a.supported_features||0,ha=d.source==='ha'&&domain(d)==='media_player';
  const cloud=sources.get(d.source)?.provider==='Samsung SmartThings'&&Array.isArray(a.remote_keys);
  const receiver=domain(d)==='remote'?d:linked||(cloud?d:null);
  const native=receiver && sources.get(receiver.source)?.provider==='Samsung Wi-Fi';
  const layout=currentLayout(d,p);
  const codes=receiver?.source==='ha'&&Object.hasOwn(remoteMaps,layout)?remoteMaps[layout]:{};
  const keys=new Set(native||cloud?receiver.attributes.remote_keys:Object.keys(codes));
  const session=panelSession;
  const has=k=>canAct(receiver)&&keys.has(k);
  const display=node('div','','channel-screen');
  const station=Array.isArray(a.readings)?a.readings.find(x=>x[0]==='Channel')?.[1]:null;
  display.append(node('small',a.source||a.app_name||a.current_activity||p.headline),
    node('strong',a.media_title||station||(a.channel!=null?'Channel '+a.channel:friendly(d))));
  if(native)display.append(node('small','Paired · Keys sent over Wi-Fi'));
  box.append(display);
  remoteConfig(box,d,p,linked);
  if(!canAct(d)&&!linked)return;
  const remote=node('div','','physical');
  const head=node('div','','remote-top'),central=node('div','','remote-centre');
  function tap(k){
    if(!has(k))return;
    if(k==='power'&&!confirm('Send the power key to '+friendly(receiver)+'?'))return;
    if(native||cloud)remoteTap(receiver,k);
    else fire(receiver,'send_command',{command:codes[k]});
  }
  function key(k,label,glyph=k){
    const b=panelAction(label,()=>tap(k),glyph,'remote-key');
    b.dataset.key=k;return b;
  }
  function serviceButton(label,service,glyph,args={}){
    const b=panelAction(label,()=>fire(d,service,args),glyph,'remote-key');
    b.dataset.service=service;return b;
  }
  const off=d.state==='off'||a.power==='off';
  const power=off?'turn_on':'turn_off';
  if(actions.has(power)||(ha&&(flags&(off?128:256)))){
    head.append(serviceButton(off?'Turn on':'Turn off',power,'switch'));
  }else if(has('power'))head.append(key('power','Power','switch'));
  const numberEntry=actions.has('set_channel')&&!off;
  const numbers=numberEntry||has('1');
  const direction=['up','down','left','right','ok'].some(has);
  if(has('input'))head.append(key('input','Inputs'));
  if(has('menu'))head.append(key('menu','Menu'));
  if(numbers&&direction){
    const swap=panelAction(session.view==='digits'?'Arrows':'123',()=>{
      session.view=session.view==='digits'?'':'digits';refreshPanel(true);
    },'','remote-key');
    head.append(swap);
  }
  if(head.children.length)remote.append(head);
  function rocker(up,down,label){
    const part=node('div','','rocker');
    part.append(up,node('small',label),down);
    return part;
  }
  const realVolume=!off&&(flags&4)&&Number.isFinite(a.volume_level);
  if(has('louder')||realVolume||(!off&&(flags&1024))){
    const vol=delta=>{
      const glyph=delta>0?'plus':'minus',label=delta>0?'Volume up':'Volume down';
      if(has('louder'))return key(delta>0?'louder':'quieter',label,glyph);
      if(flags&1024)return serviceButton(label,delta>0?'volume_up':'volume_down',glyph);
      const level=Math.min(1,Math.max(0,Math.round(a.volume_level*100+delta*2)/100));
      return serviceButton(label,'volume_set',glyph,{volume_level:level});
    };
    central.append(rocker(vol(1),vol(-1),realVolume?Math.round(a.volume_level*100)+'%':'Vol'));
  }
  if(direction&&session.view!=='digits'){
    const pad=node('div','','dpad');
    for(const k of ['up','left','ok','right','down'])if(has(k))pad.append(key(k,k==='ok'?'OK':k[0].toUpperCase()+k.slice(1),k==='ok'?'':k));
    pad.setAttribute('role','group');pad.setAttribute('aria-label','TV navigation');
    central.append(pad);
  }else if(numbers){
    const pad=node('div','','digits');
    if(numberEntry){
      const entry=node('input','');
      entry.type='text';entry.maxLength=9;entry.inputMode='decimal';entry.autocomplete='off';
      entry.placeholder='Channel';entry.setAttribute('aria-label','Channel number');entry.value=session.digits;
      const submit=panelAction('Go',()=>{
        if(!/^[0-9]{1,5}([.-][0-9]{1,3})?$/.test(entry.value)){$('panelFeedback').textContent='Enter a channel such as 12 or 7.2.';return}
        const channel=entry.value;
        session.digits=entry.value='';fire(d,'set_channel',{channel});
      },'','remote-key enter-channel');
      entry.oninput=()=>session.digits=entry.value;
      entry.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit.click()}};
      pad.append(entry);
      for(const n of ['1','2','3','4','5','6','7','8','9','erase','0']){
        pad.append(panelAction(n==='erase'?'Delete digit':n,()=>{
          entry.value=session.digits=n==='erase'?session.digits.slice(0,-1):(session.digits+n).slice(0,9);
        },n==='erase'?'erase':'','remote-key'));
      }
      pad.append(submit);
    }else{
      for(const n of ['1','2','3','4','5','6','7','8','9','back','0','ok'])if(has(n))pad.append(key(n,n==='ok'?'OK':n,n==='back'?'back':''));
    }
    central.append(pad);
  }
  if(has('next_channel')||(!off&&actions.has('channel_up')&&actions.has('channel_down'))){
    const more=has('next_channel')?key('next_channel','Channel up','up'):serviceButton('Channel up','channel_up','up');
    const less=has('previous_channel')?key('previous_channel','Channel down','down'):serviceButton('Channel down','channel_down','down');
    central.append(rocker(more,less,'Ch'));
  }
  if(central.children.length)remote.append(central);
  const middle=node('div','','remote-utilities');
  for(const [k,title] of [['back','Back'],['home','Home'],['mute','Mute']])if(has(k))middle.append(key(k,title));
  if(!has('mute')&&!off&&(flags&8)&&typeof a.is_volume_muted==='boolean'){
    middle.append(serviceButton(a.is_volume_muted?'Unmute':'Mute','volume_mute',a.is_volume_muted?'media_player':'mute',{is_volume_muted:!a.is_volume_muted}));
  }
  if(middle.children.length)remote.append(middle);
  const media=node('div','','remote-transport');
  for(const [k,title,flag,action] of [['rewind','Previous',16,'media_previous_track'],['play','Play',16384,'media_play'],
    ['playpause','Play or pause',0],['pause','Pause',1,'media_pause'],['stop','Stop',4096,'media_stop'],['forward','Next',32,'media_next_track']]){
    if(has(k))media.append(key(k,k==='rewind'?'Rewind':k==='forward'?'Fast forward':title));
    else if(!off&&flag&&(flags&flag))media.append(serviceButton(title,action,k));
  }
  if(media.children.length)remote.append(media);
  const shortcuts=node('div','','remote-sub');
  for(const k of ['guide','info','exit'])if(has(k))shortcuts.append(key(k,k[0].toUpperCase()+k.slice(1),''));
  if(shortcuts.children.length)remote.append(shortcuts);
  if(remote.children.length)box.append(remote);
  if(direction&&session.view!=='digits')box.append(node('small','Arrow keys to move · Enter to select · Backspace to go back','key-help'));
  if(realVolume)volumeControl(box,d,p);
  if(!off && (actions.has('select_source') || (ha&&(flags&2048))))sourceSelect(box,d,'Input',a.source_list,a.source,'select_source','source');
  if(!off&&ha&&(flags&65536))sourceSelect(box,d,'Sound mode',a.sound_mode_list,a.sound_mode,'select_sound_mode','sound_mode');
  if(!remote.children.length&&domain(d)!=='remote'&&!realVolume&&!actions.size&&!flags)box.append(node('small','No remote commands reported by this connection.'));
}
dialog.addEventListener('keydown',e=>{
  if(!dialog.open||!$('devicePanel')||e.target.matches('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Enter'&&e.target.closest('button,summary,a')&&!e.target.closest('.dpad'))return;
  const commandName={Enter:'ok',ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',Backspace:'back',Home:'home'}[e.key];
  if(!commandName)return;
  const b=$('devicePanel').querySelector('[data-key="'+commandName+'"]');
  if(b){
    e.preventDefault();
    if(e.repeat&&(!e.key.startsWith('Arrow')||performance.now()-(panelSession.lastRepeat||0)<110))return;
    panelSession.lastRepeat=performance.now();
    if(b.closest('.dpad'))b.focus({preventScroll:true});
    b.classList.add('pressed');setTimeout(()=>b.classList.remove('pressed'),95);
    b.click();
  }
});
function sourceSelect(box,d,title,list,current,service,key){
  if(!Array.isArray(list)||!list.length)return;
  const label=node('label',title),choice=node('select','');
  choice.setAttribute('aria-label',title);
  const values=list.filter(x=>typeof x==='string'&&x.length>0&&x.length<160).slice(0,160);
  if(!values.length)return;
  options(choice,[['','Choose '+title.toLowerCase()],...values.map(x=>[x,x])],current);
  const line=node('div','','row control-option');
  const set=button('Apply',()=>{if(values.includes(choice.value))fire(d,service,{[key]:choice.value})},'outlined');
  choice.onchange=()=>{set.disabled=!choice.value||choice.value===current};
  choice.onchange();line.append(choice,set);label.append(line);box.append(label);
}
function quickSet(box,title,choices,choose,active){
  if(!choices.length)return;
  const line=node('div','','panel-presets');
  for(const [label,value] of choices){
    const b=button(label,()=>choose(value));
    if(active!==undefined)b.setAttribute('aria-pressed',String(active===value));
    line.append(b);
  }
  box.append(node('h2',title),line);
}
function volumeControl(box,d,p){
  const a=d.attributes;
  const label=node('label','Volume · '+Math.round(100*a.volume_level)+'%'),level=node('input','');
  level.type='range';level.min=0;level.max=100;level.value=Math.round(a.volume_level*100);
  level.setAttribute('aria-label','Volume');
  level.oninput=()=>label.firstChild.textContent='Volume · '+level.value+'%';
  level.onchange=()=>fire(d,'volume_set',{volume_level:Number(level.value)/100});
  label.append(level);box.append(label);
  if(p.shortcut)quickSet(box,'Listening levels',p.shortcut.split(' ').map(n=>[n+'%',Number(n)]),v=>fire(d,'volume_set',{volume_level:v/100}),Math.round(a.volume_level*100));
}
function controlPanel(box,d,p){
  const a=d.attributes||{},flags=a.supported_features||0,k=domain(d);
  const on=activeDevice(d),ha=d.source==='ha',live=canAct(d);
  const hasValue=n=>Number.isFinite(n);
  const values=(p.shortcut||'').split(' ').filter(Boolean).map(Number).filter(hasValue);
  const presets=(title,choose,current,unit='%',numbers=values)=>quickSet(box,title,numbers.map(v=>[v+unit,v]),choose,current);
  function dial(value,min,max,unit,label){
    const widget=node('div','','dial');
    widget.style.setProperty('--angle',Math.max(0,Math.min(360,(value-min)*360/(max-min||1)))+'deg');
    const text=node('div','');
    text.append(node('strong',value+unit),node('small',label));
    widget.append(text);box.append(widget);
  }
  if(p.face==='lighting'&&k==='light'){
    const brightness=Math.round(100*a.brightness/255);
    if(on&&hasValue(brightness))dial(brightness,0,100,'%','Brightness');
    if(live&&on&&hasValue(brightness))presets(p.headline,v=>fire(d,'turn_on',{brightness_pct:v}),brightness,'%',values.filter(v=>v>=(a.min_brightness||1)));
    if(live&&on&&p.focus&&Array.isArray(a.supported_color_modes)&&a.supported_color_modes.some(m=>['hs','xy','rgb','rgbw','rgbww'].includes(m))){
      const row=node('div','','palette-buttons');
      for(const c of p.focus.split(' ')){
        const rgb=c.split(',').map(Number);
        const btn=panelAction('Set RGB '+c,()=>fire(d,'turn_on',{rgb_color:rgb}),'','preset-swatch');
        btn.style.backgroundColor='rgb('+c+')';row.append(btn);
      }
      box.append(node('h2','Colour palette'),row);
    }
    if(live&&on&&ha&&flags&4)sourceSelect(box,d,'Effect',a.effect_list,a.effect,'turn_on','effect');
  }
  if(p.face==='audio'){
    const now=node('div','','now-card');
    const badge=node('div','','album-emblem');badge.innerHTML=icon(p.icon);
    const description=node('div','');
    description.append(node('small',a.media_artist||a.source||p.headline),node('strong',a.media_title||a.sound_mode||stateLabel(d)));
    now.append(badge,description);box.append(now);
    if(live&&!['off','standby'].includes(d.state)){
      if((flags&4)&&hasValue(a.volume_level))presets('Listening levels',value=>fire(d,'volume_set',{volume_level:value/100}),Math.round(a.volume_level*100));
      if(ha&&(flags&32768)&&typeof a.shuffle==='boolean')box.append(button(a.shuffle?'Shuffle off':'Shuffle on',()=>fire(d,'shuffle_set',{shuffle:!a.shuffle}),'outlined'));
      if(ha&&flags&262144)quickSet(box,'Repeat',[['Off','off'],['Track','one'],['All','all']],repeat=>fire(d,'repeat_set',{repeat}),a.repeat);
    }
  }
  if(p.face==='temperature'){
    const unit=a.temperature_unit||'°';
    if(hasValue(a.current_temperature))dial(a.current_temperature,a.min_temp||0,a.max_temp||40,unit,'Room temperature');
    if(live&&ha){
      if(flags&1&&hasValue(a.temperature)&&!['off','heat_cool'].includes(d.state)){
        const fahrenheit=unit.includes('F') || (a.max_temp>=80&&a.min_temp>=35);
        const step=a.target_temp_step||.5;
        const temps=values.map(v=>fahrenheit?Math.round((32+v*1.8)/step)*step:v)
          .filter(v=>v>=a.min_temp && v<=a.max_temp && Math.abs((v-a.min_temp)/step-Math.round((v-a.min_temp)/step))<.00001);
        presets(p.headline,temperature=>fire(d,'set_temperature',{temperature}),a.temperature,unit,temps);
      }
      if(Array.isArray(a.hvac_modes)){
        const modes=p.focus.split(' ').filter(key=>a.hvac_modes.includes(key));
        quickSet(box,'Quick modes',modes.map(key=>[key.replaceAll('_',' '),key]),hvac_mode=>fire(d,'set_hvac_mode',{hvac_mode}),d.state);
      }
    }
  }
  if(p.face==='airflow'&&on){
    if(hasValue(a.percentage))dial(a.percentage,0,100,'%','Fan speed');
    if(live&&ha&&k==='fan'){
      if(flags&1)presets(p.headline,percentage=>fire(d,'set_percentage',{percentage}),a.percentage);
      if(flags&4 && ['forward','reverse'].includes(a.direction))quickSet(box,'Direction',[['Forward','forward'],['Reverse','reverse']],direction=>fire(d,'set_direction',{direction}),a.direction);
      const modes=Array.isArray(a.preset_modes)?a.preset_modes.filter(m=>p.focus.split(' ').includes(String(m).toLowerCase())):[];
      if(flags&8)quickSet(box,'Quick modes',modes.map(v=>[v,v]),preset_mode=>fire(d,'set_preset_mode',{preset_mode}),a.preset_mode);
    }
  }
  if(p.face==='humidity'){
    if(hasValue(a.current_humidity))dial(a.current_humidity,0,100,'%','Current humidity');
    if(live&&ha&&on&&hasValue(a.humidity))presets(p.headline,humidity=>fire(d,'set_humidity',{humidity}),a.humidity,'%',values.filter(v=>v>=a.min_humidity&&v<=a.max_humidity));
  }
  if(p.face==='cover'&&usableCover(d)){
    const view=node('div','','cover-visual '+p.key);
    if(hasValue(a.current_position)){
      view.style.setProperty('--closed',(100-Math.min(100,Math.max(0,a.current_position)))+'%');
      view.append(node('strong',a.current_position+'% open'));box.append(view);
    }
    if(live&&ha){
      if(flags&4)presets(p.headline,position=>fire(d,'set_cover_position',{position}),a.current_position);
      if(flags&128)quickSet(box,'Tilt',[['Flat',0],['Half',50],['Full',100]],tilt_position=>fire(d,'set_cover_tilt_position',{tilt_position}),a.current_tilt_position);
      else if(flags&16 || flags&32){
        const tilt=node('div','','row');
        if(flags&16)tilt.append(button('Tilt open',()=>fire(d,'open_cover_tilt'),'outlined'));
        if(flags&32)tilt.append(button('Tilt closed',()=>fire(d,'close_cover_tilt'),'outlined'));
        box.append(tilt);
      }
    }
  }
  if(p.face==='vacuum'){
    const state=node('div','','cycle-hero');
    state.innerHTML=icon(p.icon);state.append(node('strong',a.status||stateLabel(d)));
    box.append(state);
    const rows=[['Battery',hasValue(a.battery_level)?a.battery_level+'%':null],['Fan speed',a.fan_speed],['Water',a.water_level]].filter(x=>x[1]!=null);
    facts(box,rows);
    if(live&&ha&&(flags&1024)&&['paused','idle','docked'].includes(d.state))box.append(button('Spot clean',()=>{if(confirm('Clean this area now?'))fire(d,'clean_spot')},'outlined'));
  }
  if(p.face==='power'||k==='switch'){
    const badge=node('div','','power-label');
    badge.innerHTML=icon(p.icon);badge.append(node('strong',p.headline));box.append(badge);
    if(live&&['on','off'].includes(d.state)){
      box.append(button(on?'Switch off':'Switch on',()=>{
        if(p.key!=='relay'||confirm('Switch this relay? Check the connected equipment.'))fire(d,on?'turn_off':'turn_on');
      },'wide-power '+(on?'powered':'')));
    }
    return;
  }
  if(!live)return;
  if(p.face==='utility'&&ha){
    if(k==='timer'){
      if(a.finishes_at&&Number.isFinite(Date.parse(a.finishes_at)))facts(box,[['Ends',new Date(a.finishes_at).toLocaleTimeString()]]);
      const buttons=node('div','','transport');
      if(d.state!=='active')buttons.append(button(d.state==='paused'?'Resume':'Start',()=>fire(d,'start'),'primary'));
      if(d.state==='active')buttons.append(button('Pause',()=>fire(d,'pause'),'outlined'));
      if(['active','paused'].includes(d.state))buttons.append(button('Cancel timer',()=>fire(d,'cancel'),'danger'));
      box.append(buttons);
      if(d.state==='idle')quickSet(box,'Start countdown',[[ '5 min','00:05:00'],['15 min','00:15:00'],['30 min','00:30:00']],duration=>fire(d,'start',{duration}));
    }
    if(['select','input_select'].includes(k))sourceSelect(box,d,'Option',a.options,d.state,'select_option','option');
    if(['input_number','number'].includes(k)&&hasValue(a.min)&&hasValue(a.max)&&hasValue(a.step)&&a.step>0){
      const number=node('input','');Object.assign(number,{type:'number',min:a.min,max:a.max,step:a.step,value:numeric(d)??'',required:true});
      number.setAttribute('aria-label','New level');
      const line=node('div','','row');
      line.append(number,button('Set level',()=>{if(number.reportValidity())fire(d,'set_value',{value:number.valueAsNumber})},'primary'));box.append(line);
    }
  }
  const controls=node('div','','expanded-controls'),state=node('div','','row panel-state');
  controls.append(state);populateControls(controls,state,d,false);
  if(!state.children.length)state.remove();
  if(controls.children.length)box.append(controls);
}
