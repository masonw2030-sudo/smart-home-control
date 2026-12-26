// Forma Home. Keep the dashboard independent of the planner's render loop.
window.formaHome=(()=>{
  'use strict';
  const root=$('homeBody'), sections=['Overview','Routines','Insights','Network','Media','Security'];
  let view=0,nearby=[],registryInfo=new Map(),registrySocket,edit=false,refresh,scope='day',meter=null,searchNetwork='',visitorDraft=null;
  const key='forma.dashboard.v1';
  let config={};
  try{config=JSON.parse(readLocal(key)||'{}')||{}}catch{}
  const state={widgets:['favourites','batteries','scenes','activity'],wide:[],rules:[],tracks:[],log:[],...config};
  const armed=new Map(), running=new Set(),last=new Map(),liveSamples=new Map();
  const save=()=>saveLocal(key,JSON.stringify(state));
  const make=(cls,...parts)=>{const el=node('div','',cls);el.append(...parts);return el};
  const line=(...parts)=>make('row h-line',...parts);
  const caption=text=>node('small',text);
  const label=(name,note)=>make('h-label',node('strong',name),caption(note));
  const card=(title,...parts)=>make('h-card',node('h2',title),...parts);
  const link=(text,fn)=>button(text,fn,'h-link');
  const empty=(text,action,fn)=>make('h-empty',node('p',text),...(action?[button(action,fn,'outlined')]:[]));
  const glyph=(name,hue='blue')=>{
    const el=node('span','','h-glyph');el.dataset.hue=hue;
    el.innerHTML=icon(Object.hasOwn(paths,name)?name:'grid');return el;
  };
  const openDevice=id=>{const d=byId.get(id);if(d)showPanel(d);else notify('Reconnect this device first.')};
  const when=t=>new Date(t).toLocaleString(undefined,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const battery=d=>d.attributes?.measurement==='battery'||d.attributes?.device_class==='battery'||deviceType(d)==='battery';
  const origin=d=>d.source==='ha'?socket?.url:sources.get(d.source)?.provider;
  const reference=d=>({id:d.entity_id,origin:origin(d),name:friendly(d).slice(0,90)});
  const resolve=r=>{const d=byId.get(r?.id);return d&&origin(d)===r.origin?d:null};
  function pick(items,value='',id=''){
    const el=node('select','');if(id)el.id=id;options(el,items,value);return el;
  }
  function field(title,input){const el=node('label',title);el.append(input);return el}
  function toggle(text,checked,fn){
    const c=node('input','');c.type='checkbox';c.checked=checked;c.onchange=()=>fn(c.checked);
    const l=node('label','','check');l.append(c,node('span',text));return l;
  }
  function go(i){view=i;edit=false;tab('overview')}
  function render(){
    if(ended||$('overview').hidden)return;
    $('homeName').textContent=settings().name;
    const tabs=$('homeViews');
    if(!tabs.childElementCount)sections.forEach((name,i)=>tabs.append(button(name,()=>go(i))));
    Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===view)));
    root.replaceChildren();
    [overview,routines,insights,network,media,security][view]();
  }
  function updateView(){
    if(refresh||$('overview').hidden)return;
    refresh=setTimeout(()=>{
      refresh=null;
      if(!edit&&!root.querySelector('input:focus,select:focus,details[open],button:active,button:focus-visible'))render();
    },320);
  }
  const widgets={favourites:'Favourites',batteries:'Batteries',scenes:'Scenes',activity:'Recent activity',power:'Power now',rooms:'Rooms',media:'Now playing'};
  const widgetIcons={favourites:['star','gold'],batteries:['battery','mint'],scenes:['play','purple'],
    activity:['pulse','coral'],power:['bolt','orange'],rooms:['layers','blue'],media:['music','pink']};
  function overview(){
    const online=entities.filter(d=>!offlineDevice(d)).length;
    const stats=make('h-stats');
    for(const [num,title] of [[online,'Available'],[entities.length-online,'Unavailable'],[roomOptions().length,'Rooms']])
      stats.append(make('',node('strong',String(num)),caption(title)));
    const hero=make('h-hero',make('h-intro',node('h2',ready?'Home at a glance':'Connect your first device'),stats,
      line(button(ready?'View devices':'Add device',()=>ready?tab('devices'):addPicker(),'primary'),link('Network',()=>go(3)))));
    const art=node('img','');art.src='layers.svg';art.alt='';hero.append(art);
    root.append(hero,line(node('h2','Dashboard'),link(edit?'Done':'Edit dashboard',()=>{edit=!edit;render()})));
    if(edit){
      const menu=make('h-chips');
      for(const [k,title] of Object.entries(widgets)){
        const b=button(title,()=>{
          state.widgets=state.widgets.includes(k)?state.widgets.filter(v=>v!==k):[...state.widgets,k];save();render();
        });
        b.setAttribute('aria-pressed',String(state.widgets.includes(k)));menu.append(b);
      }
      root.append(menu);
    }
    const grid=make('h-grid');
    for(const [index,k] of state.widgets.entries()){
      if(!Object.hasOwn(widgets,k))continue;
      const c=card(widgets[k]);c.firstChild.prepend(glyph(...widgetIcons[k]));c.dataset.widget=k;c.classList.toggle('wide',state.wide.includes(k));
      if(edit){
        const move=delta=>{const [v]=state.widgets.splice(index,1);state.widgets.splice(index+delta,0,v);save();render()};
        const prev=link('Earlier',()=>move(-1)),next=link('Later',()=>move(1));
        prev.disabled=!index;next.disabled=index===state.widgets.length-1;
        c.append(line(prev,next,link(state.wide.includes(k)?'Half width':'Full width',()=>{
          state.wide=state.wide.includes(k)?state.wide.filter(v=>v!==k):[...state.wide,k];save();render();
        })));
      }
      if(k==='rooms'){
        for(const [id,name] of roomOptions()){
          const ds=entities.filter(d=>assigned(d)===id);
          c.append(link(name+' · '+ds.length,()=>{tab('devices');filterRoom(id)}));
        }
        if(!roomOptions().length)c.append(empty('Create rooms in your floor plan.','Floor plan',()=>tab('plan')));
      }else if(k==='activity'){
        const entries=[...$('events').children].slice(0,4);
        for(const e of entries)c.append(line(node('span',e.querySelector('span').lastChild.textContent),caption(e.querySelector('time').textContent)));
        if(!entries.length)c.append(empty('Device events will appear here.'));
        c.append(link('Open activity',()=>tab('activity')));
      }else if(k==='scenes'){
        for(const r of state.rules.filter(r=>r.trigger==='manual'))c.append(sceneButton(r));
        c.append(link('New scene',()=>ruleForm()));
      }else{
        const ds=entities.filter(({favourites:favourite,batteries:battery,power:d=>['W','kW'].includes(d.attributes?.unit_of_measurement),media:d=>domain(d)==='media_player'})[k]);
        for(const d of ds.slice(0,8))c.append(deviceRow(d));
        if(!ds.length)c.append(empty(({favourites:'Star a device to pin its controls here.',batteries:'No connected battery readings.',power:'Connect a power meter to see live usage.',media:'No media players connected.'})[k],k==='favourites'?'Devices':'Connect',()=>k==='favourites'?tab('devices'):addPicker()));
        if(ds.length>8)c.append(link('All devices',()=>tab('devices')));
      }
      grid.append(c);
    }
    root.append(grid);
  }
  function deviceRow(d,subtitle=stateLabel(d)){
    const b=button('',()=>openDevice(d.entity_id),'h-device');
    b.append(glyph(symbolFor(d),typeFor(d)?.hue),label(friendly(d),subtitle));
    const row=line(b);
    if(canAct(d)&&['light','switch'].includes(domain(d))&&['on','off'].includes(d.state)){
      const power=button(d.state==='on'?'Turn off':'Turn on',()=>command(d,d.state==='on'?'turn_off':'turn_on'),'outlined');
      power.disabled=busy.has(d.entity_id);row.append(power);
    }
    return row;
  }

  // Only pre-defined actions for connected, writable lights and media players.
  // No raw services, arbitrary payloads, locks or appliance starts.
  function actions(d){
    if(!d||!canAct(d))return [];
    const f=d.attributes?.supported_features||0;
    if(domain(d)==='light')return [['turn_on','Turn on'],['turn_off','Turn off']];
    if(domain(d)==='media_player')return [[1,'media_pause','Pause'],[16384,'media_play','Play'],[8,'mute','Mute']].filter(a=>f&a[0]).map(a=>a.slice(1));
    return [];
  }
  function sceneButton(rule){
    const b=button(rule.name,()=>run(rule),'h-scene');b.prepend(glyph('play','purple'));b.disabled=running.has(rule.id)||restricted();return b;
  }
  function routines(){
    root.append(line(node('h2','Scenes & automations'),button('New routine',()=>ruleForm(null,'time'),'primary')));
    const list=card('Saved routines');
    if(!state.rules.length)list.append(empty('Combine lights and playback in a scene, or use a time or device change to run it.','Create a scene',()=>ruleForm()));
    for(const r of state.rules){
      const details=r.trigger==='manual'?'Manual scene':r.trigger==='time'?'Daily at '+r.time:r.watch.name+' '+r.op+' '+r.value;
      const row=make('h-rule',label(r.name,details+' · '+r.steps.length+(r.steps.length===1?' action':' actions')+(r.condition?' · If '+r.condition.name+' is '+r.equals:'')));
      const bar=make('h-controls',link('Edit',()=>ruleForm(r)),link('Run now',()=>run(r)));
      if(r.trigger!=='manual')bar.append(button(armed.has(r.id)?'Pause':'Enable',()=>{
        if(armed.has(r.id))armed.delete(r.id);
        else if(r.steps.every(s=>actions(resolve(s)).some(([v])=>v===s.action))){
          armed.set(r.id,{last:test(r),stamp:minute(),lastRun:0});
        }else return notify('Reconnect the action devices and enable controls first.');
        render();
      },'outlined'));
      row.append(bar);list.append(row);
    }
    list.append(line(link('New scene',()=>ruleForm()),link('New automation',()=>ruleForm(null,'time'))));
    root.append(list,caption('Enable automations for this tab after connecting devices. Keep Forma open and awake. Missed times are skipped. Actions run in order and may partially complete.'));
  }
  function ruleForm(rule=null,initial='manual'){
    if(restricted())return notify('This profile cannot run routines.');
    const targets=entities.filter(d=>actions(d).length);
    if(!targets.length){
      modal('Connect an action device','<p>Connect a controllable light or a media player with supported playback controls. Turn off Monitor only for that connection.</p>');
      $('actions').append(button('Add device',addPicker,'primary'));return;
    }
    modal(rule?'Edit routine':'New routine','<label>Name<input id="ruleName" maxlength="48" placeholder="Movie night" required></label><div id="whenRule"></div><div id="guardRule"></div><h2>Actions</h2><div id="steps"></div>','Save',()=>{
      const name=$('ruleName').value.trim(),kind=trigger.value;
      if(!name||!steps.length)throw Error('Enter a name and at least one action.');
      const read=el=>{const d=byId.get(el.value);if(!d)throw Error('Select a connected device.');return reference(d)};
      const next={name,trigger:kind,id:rule?.id||uid(),time:time.value,op:op.value,value:value.value.trim(),
        watch:kind==='state'?read(watch):null,condition:condition.value?read(condition):null,equals:equals.value.trim(),
        steps:steps.map(({device,action})=>{
          const ref=read(device);
          if(!actions(resolve(ref)).some(([v])=>v===action.value))throw Error('This action is no longer available.');
          return {...ref,action:action.value};
        })};
      if(kind==='time'&&!time.value)throw Error('Choose a time.');
      if(kind==='state'&&(!next.value||(op.value!=='is'&&!Number.isFinite(+next.value))))throw Error('Enter a valid trigger value.');
      if(next.condition&&!next.equals)throw Error('Enter the required state.');
      if(next.watch&&next.steps.some(s=>s.id===next.watch.id))throw Error('The trigger cannot control itself.');
      if(!rule&&state.rules.length>=30)throw Error('Save up to 30 routines.');
      armed.delete(next.id);state.rules=state.rules.filter(r=>r.id!==next.id).concat(next);save();go(1);
    });
    $('ruleName').value=rule?.name||'';
    const inputs=entities.map(d=>[d.entity_id,friendly(d)+' · '+stateLabel(d)]);
    const trigger=pick([['manual','Run manually'],['time','At a time each day'],['state','When a device changes']],rule?.trigger||initial,'triggerKind');
    const time=node('input','');time.type='time';time.value=rule?.time||'18:00';
    const watch=pick([['','Choose a device'],...inputs],rule?.watch?.id);
    const op=pick([['is','Becomes'],['above','Rises above'],['below','Falls below']],rule?.op);
    const value=node('input','');value.value=rule?.value||'';value.maxLength=64;value.placeholder='State or number';
    const watchRow=make('h-stack',field('Device',watch),line(field('Trigger',op),field('Value',value)));
    const timeField=field('Local time',time);
    trigger.onchange=()=>{watchRow.hidden=trigger.value!=='state';timeField.hidden=trigger.value!=='time'};trigger.onchange();
    $('whenRule').append(field('When',trigger),timeField,watchRow);
    const condition=pick([['','Always'],...inputs],rule?.condition?.id,'ruleCondition');
    const equals=node('input','');equals.placeholder='Exact state, e.g. on';equals.value=rule?.equals||'';equals.maxLength=64;
    const guard=field('Required state',equals);condition.onchange=()=>guard.hidden=!condition.value;condition.onchange();
    $('guardRule').append(field('Only if',condition),guard);
    const steps=[];
    function append(step){
      if(steps.length>=12)return;
      const device=pick([['','Choose a device'],...targets.map(d=>[d.entity_id,friendly(d)])],step?.id,'');
      const action=pick([]);device.setAttribute('aria-label','Action device');action.setAttribute('aria-label','Action');
      device.onchange=()=>options(action,actions(byId.get(device.value)),step?.action);device.onchange();
      const entry={device,action};steps.push(entry);
      const row=make('h-step',device,action,link('Remove',()=>{steps.splice(steps.indexOf(entry),1);row.remove()}));
      $('steps').append(row);
    }
    for(const step of rule?.steps||[null])append(step);
    $('fields').append(link('Add action',()=>append()),caption('Only connected lights and supported playback actions are available.'));
    if(rule)$('actions').prepend(button('Delete',()=>{
      if(!confirm('Delete this routine?'))return;
      armed.delete(rule.id);state.rules=state.rules.filter(r=>r!==rule);save();dialog.close();go(1);
    },'danger'));
  }
  const minute=()=>new Date().toTimeString().slice(0,5);
  function test(r){
    const d=resolve(r.watch);
    if(!d||offlineDevice(d)||d.state==='unknown')return null;
    if(r.op==='is')return d.state.toLowerCase()===r.value.toLowerCase();
    const n=numeric(d);return n===null?null:r.op==='above'?n>+r.value:n<+r.value;
  }
  async function run(r){
    if(ended||restricted()||running.has(r.id))return;
    if(r.condition){
      const d=resolve(r.condition);
      if(!d||offlineDevice(d)||d.state.toLowerCase()!==r.equals.toLowerCase()){notify('Condition not met.');return}
    }
    running.add(r.id);let done=0;
    try{
      for(const s of r.steps){
        const d=resolve(s);
        if(!actions(d).some(([v])=>v===s.action)||ended)break;
        if(!await command(d,s.action==='mute'?'volume_mute':s.action,s.action==='mute'?{is_volume_muted:true}:{}))break;
        done++;
      }
      const ok=done===r.steps.length,msg=r.name+' · '+done+' of '+r.steps.length+(r.steps.length===1?' action':' actions')+' accepted';
      if(!ended){record(msg,ok?'check':'warning');notify(msg)}
    }finally{running.delete(r.id);updateView()}
  }
  function evaluate(){
    if(ended||restricted()||!armed.size)return;
    const now=minute();
    for(const r of state.rules){
      const a=armed.get(r.id);if(!a)continue;
      const matches=test(r);
      const fire=r.trigger==='time'?now===r.time&&now!==a.stamp:a.last===false&&matches===true;
      a.last=matches;a.stamp=now;
      if(fire&&Date.now()-a.lastRun>60000){a.lastRun=Date.now();void run(r)}
    }
  }
  setInterval(evaluate,10000);

  // Samples are opt-in and bounded. Power estimates never span a disconnection,
  // a page reload or a large sampling gap. Counters restart at their new value.
  const energyUnits=['W','kW','Wh','kWh'];
  const dateKey=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
  function accumulate(track,previous,value,now){
    if(!previous||now<=previous.t||now-previous.t>360000||!energyUnits.includes(track.unit))return;
    const counter=track.unit.endsWith('h');
    const delta=counter?value-previous.v:(value+previous.v)/2*(now-previous.t)/3600000;
    if(delta<0||!Number.isFinite(delta))return;
    const total=delta/(track.unit.startsWith('k')?1:1000);
    let start=previous.t;
    while(start<now){
      const midnight=new Date(start);midnight.setHours(24,0,0,0);
      const stop=Math.min(now,midnight.getTime()),day=dateKey(start);
      track.days[day]=(track.days[day]||0)+total*(stop-start)/(now-previous.t);
      start=stop;
    }
    const keys=Object.keys(track.days).sort();
    for(const k of keys.slice(0,-370))delete track.days[k];
  }
  let pendingSave;
  function deferSave(){
    if(!pendingSave)pendingSave=setTimeout(()=>{pendingSave=null;if(!ended)save()},4000);
  }
  function sample(now=Date.now()){
    if(ended)return;
    for(const h of state.tracks){
      const d=resolve(h),v=numeric(d),prev=liveSamples.get(h);
      if(v===null||(d?.attributes?.unit_of_measurement||'')!==h.unit||document.hidden){
        liveSamples.delete(h);continue;
      }
      if(prev&&prev.v===v&&now-prev.t<60000)continue;
      if(prev&&prev.source===sources.get(d.source))accumulate(h,prev,v,now);
      liveSamples.set(h,{v,t:now,source:sources.get(d.source)});
      h.points.push([now,v]);if(h.points.length>240)h.points.shift();
      deferSave();
    }
  }
  setInterval(()=>{if(state.tracks.length){sample();updateView()}},60000);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      liveSamples.clear();
      if(pendingSave&&!ended){clearTimeout(pendingSave);pendingSave=null;save()}
    }
  });
  function chart(values,labels,unit,bars){
    const wrap=make('h-chart'),canvas=node('canvas','');
    canvas.width=1100;canvas.height=300;
    const ctx=canvas.getContext('2d'),numbers=values.filter(Number.isFinite);
    if(!numbers.length)return empty('Waiting for more readings.');
    const lo=bars?0:Math.min(...numbers),hi=Math.max(...numbers);
    const x=i=>36+(i+.5)*1028/values.length,y=v=>246-(v-lo)/(hi-lo||1)*216;
    ctx.lineWidth=2;ctx.strokeStyle='#e9edf4';
    for(const top of [30,84,138,192,246]){ctx.beginPath();ctx.moveTo(30,top);ctx.lineTo(1070,top);ctx.stroke()}
    const fill=ctx.createLinearGradient(0,15,0,250);fill.addColorStop(0,'#4aabff');fill.addColorStop(1,'#2369e9');
    ctx.fillStyle=fill;ctx.strokeStyle='#176ae5';ctx.lineWidth=5;ctx.lineJoin='round';ctx.beginPath();
    values.forEach((v,i)=>{
      if(v==null)return;
      if(bars){
        const w=620/values.length,h=Math.max(2,246-y(v));
        ctx.beginPath();ctx.roundRect(x(i)-w/2,246-h,w,h,Math.min(10,h/2));ctx.fill();
      }else if(values.length===1){ctx.arc(x(i),y(v),7,0,Math.PI*2);ctx.fill()}
      else ctx.lineTo(x(i),y(v));
    });
    if(!bars)ctx.stroke();
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Range '+lo+' to '+hi+' '+unit+'. See readings below.');
    const details=node('details','');details.append(node('summary','View readings'));
    labels.forEach((name,i)=>details.append(line(node('span',name),caption(values[i]==null?'No data':Number(values[i].toFixed(5))+' '+unit))));
    wrap.append(line(caption('Low '+Math.min(...numbers).toLocaleString()+' '+unit),caption('High '+hi.toLocaleString()+' '+unit)),canvas,line(caption(labels[0]),caption(labels.at(-1))),details);
    return wrap;
  }
  function trackForm(){
    const available=entities.filter(d=>numeric(d)!==null&&!state.tracks.some(t=>resolve(t)===d));
    if(!available.length){modal('Track a reading','<p>Connect a new numeric reading, such as temperature, watts or cumulative kWh.</p>');return}
    available.sort((a,b)=>Number(energyUnits.includes(b.attributes?.unit_of_measurement))-Number(energyUnits.includes(a.attributes?.unit_of_measurement)));
    modal('Track a reading','<label>Device<select id="trackChoice"></select></label><p>Save up to 240 readings and 370 daily energy totals per meter on this device. Collection pauses when the tab is hidden.</p>','Start tracking',()=>{
      const d=byId.get($('trackChoice').value);
      if(!d||numeric(d)===null||state.tracks.length>=12)throw Error('Reconnect the reading or remove a track. Limit 12.');
      const h={...reference(d),unit:d.attributes?.unit_of_measurement||'',points:[],days:{}};
      state.tracks.push(h);meter=h;sample();save();render();
    });
    options($('trackChoice'),available.map(d=>[d.entity_id,friendly(d)+' · '+stateLabel(d)]),'');
  }
  function insights(){
    root.append(line(node('h2','Reading history'),button('Track reading',trackForm,'primary')));
    const h=state.tracks.includes(meter)?meter:state.tracks[0];
    if(!h)root.append(empty('Choose a meter for energy totals or a numeric reading for a history graph.','Choose reading',trackForm));
    else{
      const select=pick(state.tracks.map((t,i)=>[String(i),t.name+' · '+t.unit+(resolve(t)?'':' · Paused')]),String(state.tracks.indexOf(h)),'meterChoice');
      select.setAttribute('aria-label','Tracked reading');
      select.onchange=()=>{meter=state.tracks[select.selectedIndex];render()};
      const detail=card('Latest readings',select);
      detail.append(caption(resolve(h)?'Connected · '+stateLabel(resolve(h)):'Paused · reconnect the source'));
      detail.append(chart(h.points.map(p=>p[1]),h.points.map(p=>when(p[0])),h.unit,false));
      detail.append(link('Remove history',()=>{
        if(!confirm('Delete this reading and its history?'))return;
        state.tracks=state.tracks.filter(t=>t!==h);liveSamples.delete(h);save();render();
      }));root.append(detail);
      if(energyUnits.includes(h.unit)){
        const chips=make('h-chips');
        for(const [v,t] of [['day','Daily'],['month','Monthly']]){
          const b=button(t,()=>{scope=v;render()});b.setAttribute('aria-pressed',String(scope===v));chips.append(b);
        }
        const sum={};
        for(const [day,kwh] of Object.entries(h.days)){
          const k=scope==='day'?day:day.slice(0,7);sum[k]=(sum[k]||0)+kwh;
        }
        const ticks=Array.from({length:scope==='day'?7:12},(_,i)=>{
          const d=new Date();if(scope==='day')d.setDate(d.getDate()+i-6);
          else{d.setDate(1);d.setMonth(d.getMonth()+i-11)}
          return dateKey(d).slice(0,scope==='day'?10:7);
        });
        root.append(card('Energy · kWh',chips,chart(ticks.map(k=>sum[k]??null),ticks,'kWh',true),caption(
          (h.unit.endsWith('h')?'Changes in the cumulative meter. Decreases start a new baseline.':'Estimated from average power between samples.')+' Only observed intervals count. Gaps over six minutes are excluded.')));
      }
    }
    const log=card('Activity history',toggle('Keep the last 100 events on this device',state.history||false,on=>{
      state.history=on;if(!on)state.log=[];save();render();
    }));
    if(state.history)for(const [t,msg] of state.log)log.append(line(node('span',msg),caption(when(t))));
    root.append(log);
  }
  function event(text,type){
    if(ended)return;
    if(state.history){state.log.unshift([Date.now(),String(text).slice(0,180)]);state.log.length=Math.min(100,state.log.length);deferSave()}
    if(/disconnected|connection expired/i.test(text))alertLocal(String(text));
    updateView();
  }
  function alertLocal(msg){
    if(!state.alerts||ended)return;
    notify(msg);
    if(state.desktopAlerts&&window.Notification?.permission==='granted'){
      try{new Notification('Forma',{body:msg,tag:'forma-'+msg.slice(0,70)})}catch{}
    }
  }
  function update(){
    if(ended)return;
    if(registrySocket!==socket){registryInfo.clear();registrySocket=socket}
    for(const id of last.keys())if(!byId.has(id))last.delete(id);
    for(const d of entities){
      const old=last.get(d.entity_id),low=battery(d)&&numeric(d)!==null&&numeric(d)<=20;
      if(low&&!old?.low)alertLocal(friendly(d)+' · Low battery · '+stateLabel(d));
      if(old&&old.state!=='unavailable'&&offlineDevice(d))alertLocal(friendly(d)+' disconnected');
      if(old&&/^(run|running|washing|drying|cleaning)$/i.test(old.state)&&/^(complete|completed|finished|end|docked)$/i.test(d.state))alertLocal(friendly(d)+' · Cycle finished');
      last.set(d.entity_id,{state:d.state,low});
    }
    sample();evaluate();updateView();
  }

  // The controller owns commissioning and credentials. Registry access is
  // optional and denied requests don't interrupt the live entity subscription.
  async function registry(ws){
    registrySocket=ws;registryInfo.clear();
    const [display,hardware]=await Promise.all([
      message(ws,'config/entity_registry/list_for_display').catch(()=>null),
      message(ws,'config/device_registry/list').catch(()=>null)
    ]);
    if(ws!==socket||ended)return;
    const devices=new Map((Array.isArray(hardware)?hardware:[]).filter(Boolean).map(d=>[d.id,d]));
    for(const e of Array.isArray(display?.entities)?display.entities:[]){
      if(!e?.ei)continue;
      const device=devices.get(e.di);
      registryInfo.set(e.ei,{platform:e.pl,maker:device?.manufacturer,model:device?.model});
    }
    updateView();
  }
  function info(d){
    const a=d.attributes||{},r=registryInfo.get(d.entity_id)||{};
    const source=sources.get(d.source);
    const platform=r.platform==='matter'?'Matter':r.platform||source?.provider;
    const maker=r.maker||a.manufacturer||a.brand||(/^(shelly|wiz|tasmota|sonos|samsung|lifx|govee|switchbot)/i.exec(source?.provider||'')?.[0]);
    return [...new Set([platform,maker,r.model||a.model,a.hub].filter(Boolean))].join(' · ');
  }
  function matter(){
    if(!socket){
      modal('Matter','<p>Pair devices in Home Assistant using its Matter integration. Then connect the controller here to use its devices and live updates.</p><p>For Thread devices, your home also needs a compatible Thread border router.</p><a href="https://www.home-assistant.io/integrations/matter/" target="_blank" rel="noopener noreferrer">Controller setup guide ↗</a>');
      $('actions').append(button('Connect controller',()=>connectDialog('ha'),'primary'));return;
    }
    const devices=entities.filter(d=>registryInfo.get(d.entity_id)?.platform==='matter');
    modal('Matter','<div id="matterDevices"></div>');
    const list=$('matterDevices');
    if(!devices.length)list.append(node('p','No Matter entities identified. Check the controller’s integration, pairing and registry permissions. Other entities remain available in Devices.'));
    for(const d of devices)list.append(deviceRow(d,info(d)));
    $('actions').append(button('Refresh',async e=>{
      const b=e.currentTarget;b.disabled=true;
      try{if(socket){await Promise.all([syncHA(),registry(socket)]);if(list.isConnected&&dialog.open)matter()}}
      catch(err){if(list.isConnected)$('error').textContent=err.message}
      finally{b.disabled=false}
    },'outlined'));
  }
  function transport(s){
    if(s.audio)return 'System audio';
    if(s.device)return 'Bluetooth LE · browser permission';
    if(s.cloud)return 'Provider API · HTTPS';
    if(s.provider==='Samsung Wi-Fi')return 'Local TLS · paired TV';
    return s.tls?'Encrypted local or hub connection':'Unencrypted · trusted network only';
  }
  function diagnostics(s){
    modal('Connection details','<div id="diagnosis"></div>');
    const list=$('diagnosis');
    const missing=s.items.filter(offlineDevice).length;
    list.append(label(s.name,s.provider+' · '+transport(s)),node('p',s.error||(!missing?'No reported connection errors.':missing+' unavailable.')),
      node('p',s.device?'Check Bluetooth permissions, battery and range. Close other apps using the device.':
        s.cloud?'Check account permissions and token expiry. Reconnect with a fresh token if access is denied.':
        s.audio?'Verify the selected output in system settings.':'Check the device address, power and local network permissions. Confirm the device and Forma can reach each other.'));
    if(s.lastRead)list.append(caption('Last poll '+when(s.lastRead)));
    if(!s.audio)$('actions').append(button('Check now',async e=>{
      const b=e.currentTarget;b.disabled=true;
      try{
        if(![...sources.values()].includes(s))throw Error('Reconnect this source first.');
        if(s===sources.get('ha'))await syncHA();else if(s.device)await readBluetooth(s);else await pollDirect(s);
        if(list.isConnected&&dialog.open)diagnostics(s);
      }catch(err){if(list.isConnected)$('error').textContent=err.message}
      finally{b.disabled=false}
    },'primary'));
    backTo(connectionPanel,'Connections');
  }
  function network(){
    root.append(line(node('h2','Connection map'),make('h-controls',link('Matter',matter),button('Find Wi-Fi devices',wifiPicker,'outlined'))));
    const map=make('h-tree',line(glyph('home23'),label('Forma',sources.size+(sources.size===1?' connected source':' connected sources'))));
    const query=node('input','');query.type='search';query.placeholder='Filter devices, manufacturers or protocols';query.value=searchNetwork;query.setAttribute('aria-label',query.placeholder);
    const branches=make('h-branches');
    function draw(){
      searchNetwork=query.value;
      const q=query.value.trim().toLowerCase();branches.replaceChildren();
      for(const s of sources.values()){
        const ds=s.items.filter(d=>[friendly(d),info(d),s.name,d.entity_id].join(' ').toLowerCase().includes(q));
        if(q&&!ds.length)continue;
        const group=make('h-branch',line(label(s.name,s.error||transport(s)),link('Diagnose',()=>diagnostics(s))));
        const more=n=>{
          for(const d of ds.slice(n,n+25)){
            const b=button('',()=>openDevice(d.entity_id),'h-device');
            b.append(glyph(symbolFor(d),typeFor(d)?.hue),label(friendly(d),info(d)+' · '+stateLabel(d)));
            group.append(b);
          }
          if(ds.length>n+25)group.append(link('Show more',e=>{e.currentTarget.remove();more(n+25)}));
        };
        more(0);branches.append(group);
      }
      if(!branches.children.length)branches.append(empty(q?'No matching devices.':'Connect a device to see its path to Forma.','Add device',addPicker));
    }
    query.oninput=draw;draw();map.append(query,branches);root.append(map);
    if(nearby.length){
      const results=card('Last Wi-Fi search');
      for(const d of nearby)results.append(line(label(d.name,d.label+' · '+d.address),link('Review',()=>reviewLocal(d))));
      root.append(results);
    }
  }
  function groupable(d){return d?.source==='ha'&&domain(d)==='media_player'&&canAct(d)&&!!(d.attributes?.supported_features&524288)}
  function groupForm(lead){
    const members=entities.filter(d=>d!==lead&&groupable(d));
    modal('Multi-room audio','<p id="leadSpeaker"></p><div id="groupMembers"></div><small>Choose compatible players from the same audio system. The controller decides which can play together.</small>',members.length?'Group speakers':'',async()=>{
      const ids=[...$('groupMembers').querySelectorAll('input:checked')].map(el=>el.value);
      const current=byId.get(lead.entity_id);
      if(!ids.length||!groupable(current)||ids.some(id=>!groupable(byId.get(id))))throw Error('Select available speakers.');
      if(!await command(current,'join',{group_members:ids}))throw Error('Could not group these speakers. Check their system and connection.');
    });
    $('leadSpeaker').textContent='Play from '+friendly(lead);
    if(!members.length)$('groupMembers').append(node('p','Connect another player with grouping support.'));
    for(const d of members){
      const l=toggle(friendly(d),false,()=>{});l.querySelector('input').value=d.entity_id;$('groupMembers').append(l);
    }
    if(lead.attributes?.group_members?.length>1)$('actions').prepend(link('Leave group',async()=>{
      if(await command(lead,'unjoin'))dialog.close();
    }));
  }
  function media(){
    root.append(line(node('h2','Speakers & TVs'),button('Audio output',()=>speakerPicker(),'outlined')));
    const grid=make('h-grid');
    for(const d of entities.filter(d=>['media_player','remote'].includes(domain(d)))){
      const a=d.attributes||{},c=card(friendly(d),caption([stateLabel(d),a.media_title,a.media_artist].filter(Boolean).join(' · ')));
      const buttons=make('h-controls',link(isTV(d)?'Open remote':'Controls',()=>openDevice(d.entity_id)));
      for(const [action,title] of actions(d)){
        if(action==='mute')buttons.append(link(a.is_volume_muted?'Unmute':'Mute',()=>command(d,'volume_mute',{is_volume_muted:!a.is_volume_muted})));
        else buttons.append(link(title,()=>command(d,action)));
      }
      if(canAct(d)&&(a.supported_features&16))buttons.append(link('Previous',()=>command(d,'media_previous_track')));
      if(canAct(d)&&(a.supported_features&32))buttons.append(link('Next',()=>command(d,'media_next_track')));
      if(groupable(d))buttons.append(link('Group',()=>groupForm(d)));
      c.append(buttons);
      if(canAct(d)&&Number.isFinite(a.volume_level)&&(a.supported_features&4)){
        const slider=node('input','');Object.assign(slider,{type:'range',min:0,max:100,value:Math.round(a.volume_level*100)});
        slider.onchange=()=>command(d,'volume_set',{volume_level:+slider.value/100});
        c.append(field('Volume',slider));
      }
      if(canAct(d)&&d.source==='ha'&&(a.supported_features&2048)&&Array.isArray(a.source_list)){
        const apps=make('h-chips');
        for(const title of a.source_list.filter(t=>typeof t==='string'&&t).slice(0,50)){
          const b=button(title,()=>{
            const live=byId.get(d.entity_id);
            if(live?.attributes.source_list?.includes(title)&&canAct(live))command(live,'select_source',{source:title});
          });
          b.setAttribute('aria-pressed',String(a.source===title));apps.append(b);
        }
        c.append(caption('Apps & inputs'),apps);
      }
      grid.append(c);
    }
    if(!grid.children.length)root.append(empty('Connect a TV or speaker to open its controls.','Connect',addPicker));
    else root.append(grid);
    if(sources.has('audio'))root.append(link('Open Forma player',()=>tab('devices')));
  }
  function security(){
    root.append(line(node('h2','Security & privacy'),caption(guest?'Temporary guest':offline?'Local file':profile.name)));
    const grid=make('h-grid');
    const access=card('Device permissions',caption(({none:'No connections',monitor:'Monitor only',control:'Full control'})[profile?.access]||'Local browser'));
    if(!offline&&!guest){
      access.append(link('Household profiles',householdPicker));
      if(profile.main){
        const guestMode=pick([['control','Full control'],['monitor','Monitor only'],['none','No device connections']],visitorDraft??profile.guestAccess,'visitorAccess');
        guestMode.onchange=()=>{visitorDraft=guestMode.value};
        access.append(field('Signed-out guest access',guestMode),link('Save guest access',async()=>{
          try{profile.guestAccess=(await api('guest-access',{access:guestMode.value})).access;if(visitorDraft===guestMode.value)visitorDraft=null;notify('Guest access saved. Active guest tabs are signed out.')}
          catch(e){notify(e.message)}
        }));
      }
    }
    const vault=card('Saved credentials',caption(profile?.vault&&!restricted()?profile.keys.length+' encrypted credentials in this profile':'Saved credentials unavailable for this session.'));
    if(!offline&&!guest&&!restricted())vault.append(link('Saved device keys',keyMenu),link('Security & sign-in',securityDialog));
    const alerts=card('Local notifications',toggle('Low batteries, disconnects and finished cycles',!!state.alerts,on=>{state.alerts=on;save();render()}));
    if(state.alerts&&window.Notification)alerts.append(link(state.desktopAlerts&&Notification.permission==='granted'?'Turn off desktop alerts':'Enable desktop alerts',async()=>{
      try{
        state.desktopAlerts=state.desktopAlerts&&Notification.permission==='granted'?false:await Notification.requestPermission()==='granted';
        save();render();if(Notification.permission==='denied')notify('Allow notifications in browser settings.');
      }catch{notify('Desktop notifications unavailable. In-app alerts remain active.')}
    }));
    alerts.append(caption('While Forma is open and receiving updates. Only use desktop alerts if device names may appear on your lock screen.'));
    const links=card('Connections');
    for(const s of sources.values())links.append(line(label(s.name,transport(s)+' · '+(s.monitor||restricted()?'Monitor only':'Controls allowed')),link('Check',()=>diagnostics(s))));
    if(!sources.size)links.append(empty('No active connections.'));
    grid.append(access,vault,alerts,links);root.append(grid);
  }
  function palette(){
    if(ended)return;
    modal('Quick actions','<input type="search" id="actionQuery" aria-label="Search devices and actions" placeholder="Find a device, scene or action"><div id="commandList"></div>');
    const q=$('actionQuery'),list=$('commandList');
    const entries=[...sections.map((name,i)=>[name,()=>go(i)]),['Connect a device',addPicker],['Floor plan',()=>tab('plan')],['Activity',()=>tab('activity')],['Search devices',()=>{tab('devices');$('search').focus()}],
      ...state.rules.filter(r=>r.trigger==='manual').map(r=>['Run '+r.name,()=>run(r)]),...entities.map(d=>[friendly(d),()=>openDevice(d.entity_id),stateLabel(d)])];
    let selected=0;
    function paint(){
      selected=0;list.replaceChildren();
      for(const [title,fn,note] of entries.filter(a=>a[0].toLowerCase().includes(q.value.trim().toLowerCase())).slice(0,30)){
        const b=button('',()=>{dialog.close();fn()},'h-command');b.append(node('span',title));if(note)b.append(caption(note));list.append(b);
      }
      if(!list.children.length)list.append(node('p','No matches.'));
      else list.firstChild.classList.add('current');
    }
    q.oninput=paint;q.onkeydown=e=>{
      if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
      e.preventDefault();const rows=list.querySelectorAll('button');if(!rows.length)return;
      if(e.key==='Enter')return rows[selected].click();
      rows[selected].classList.remove('current');selected=(selected+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length;
      rows[selected].classList.add('current');rows[selected].scrollIntoView({block:'nearest'});
    };paint();q.focus();
  }
  $('findAction').onclick=palette;
  $('findAction').querySelector('kbd').textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
  if(restricted()){
    const enforce=()=>{
      const monitor=$('monitor');if(monitor){monitor.checked=true;monitor.disabled=true}
      for(const b of document.querySelectorAll('[data-choice=speakers]'))b.disabled=true;
    };
    new MutationObserver(enforce).observe(document.body,{childList:true,subtree:true});enforce();
  }
  render();
  return {render,update,event,registry,palette,matter,discovered:items=>{nearby=items;updateView()}};
})();
