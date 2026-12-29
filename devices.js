// Keep the Home Assistant event stream and explicitly paired LAN sources independent.
let entities=[], socket=null, haReady=false, ready=false, seq=0, prefs={}, storage='';
let timeout, heartbeat, connecting=false, scheduled, roomVersion='', onlyStars=false, shown=60;
const pending=new Map(), busy=new Set(), sources=new Map(), byId=new Map();
const restricted=()=>!!profile?.access&&profile.access!=='control';
const readOnly = d => restricted()||!!sources.get(d.source)?.monitor;
const localKey='forma.devices.direct.v1';
const names={wiz:'WiZ',speaker:'Sonos · local',ha:'Home Assistant',wled:'WLED',shelly:'Shelly Gen 2+',shelly1:'Shelly Gen 1',ble:'Bluetooth LE',tasmota:'Tasmota',esp:'ESPHome',openhab:'openHAB'};
const info={
 wiz:'Connect a local WiZ light or plug with local communication enabled.',
 speaker:'Use the local address of a Sonos player. For other Wi-Fi speakers use Find Wi-Fi speakers.',
 ble:'Choose a nearby Bluetooth device. Compatible standard services can report battery and environmental readings.',
 shelly1:'Connect a first-generation Shelly device for relay control, metering and available sensor readings.',
 ha:'Lights, switches, sensors, fans, scenes, media players and thermostats from your existing server.',
 wled:'Connect an LED controller running WLED. Controls global power, brightness and main segment colour.',
 shelly:'Power and brightness for supported Shelly Gen 2+ devices. Available power, voltage and sensor readings appear separately.',
 tasmota:'Read individual relay states and switch outputs using the Tasmota HTTP API.',
 esp:'Connect a single component by its exact name on an ESPHome device with the web server enabled.',
 openhab:'Connect switches, dimmers and readings exposed by your openHAB REST API.'
};
const directPrefs=loadPreferences(localKey);
function loadPreferences(key){
  try{
    const saved=JSON.parse(readLocal(key));
    return saved && typeof saved==='object'&&!Array.isArray(saved)?saved:{};
  } catch {return {}}
}

const activityNames={connection:'Connections',pulse:'Changes',check:'Controls',warning:'Alerts'};
function record(text,type='connection'){
  const line=node('div','','row event'),date=new Date();
  line.dataset.category=type;
  line.innerHTML=icon(type);
  const time=node('time',date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}));
  time.dateTime=date.toISOString();time.title=date.toLocaleString();
  const message=node('span',text);
  message.prepend(node('small',activityNames[type]));
  line.append(message,time);
  $('events').prepend(line);
  if($('events').childElementCount>150)$('events').lastChild.remove();
  window.formaHome?.event(text,type);
  if(!$('activity').hidden)filterEvents();
}
function filterEvents(){
  const query=$('eventSearch').value.toLowerCase().trim(),type=$('eventType').value;
  let visible=0;
  const counts={connection:0,check:0,pulse:0,warning:0};
  for(const row of $('events').children){
    ++counts[row.dataset.category];
    row.hidden=!!((type && row.dataset.category!==type)|| !row.textContent.toLowerCase().includes(query));
    if(!row.hidden)visible++;
  }
  for(const b of $('metrics').children){
    b.querySelector('strong').textContent=counts[b.dataset.category];
    b.setAttribute('aria-pressed',String(b.dataset.category===type));
  }
  const empty=!$('events').childElementCount;
  $('clearEvents').disabled=empty;
  $('quiet').hidden=!empty;
  $('noEvents').hidden=empty||visible>0;
}
function initActivity(){
  $('quiet').insertAdjacentHTML('afterbegin',icon('pulse'));
  for(const [kind,label] of Object.entries(activityNames)){
    const b=button('',()=>{
      $('eventType').value=$('eventType').value===kind?'':kind;filterEvents();
    });
    b.dataset.category=kind;
    b.innerHTML=icon(kind);
    b.append(node('span',label),node('strong','0'));
    $('metrics').append(b);
  }
  $('eventSearch').oninput=filterEvents;
  $('eventType').onchange=filterEvents;
  $('clearEvents').onclick=()=>{
    $('events').replaceChildren();
    $('eventSearch').value='';$('eventType').value='';
    filterEvents();
  };
  filterEvents();
}

function combine(){
  byId.clear();
  for(const [key,source] of sources)for(const d of source.items){
    d.source=key;
    if(!prefs[d.entity_id]?.hidden)byId.set(d.entity_id,d);
  }
  entities=Array.from(byId.values());
  ready=sources.size>0;
  const active=[...sources.values()].filter(s=>!s.error).length;
  $('connect').classList.toggle('live',active>0);
  $('connect').setAttribute('aria-label',ready?'Manage connections':'Connect home');
  $('connect').querySelector('span').textContent=connecting?'Connecting…':active?active+' connected':ready?'Check links':'Connect';
  $('refresh').disabled=!ready;
  sampleDevices();
  window.formaHome?.update();
  if(!ready || !$('devices').hidden)renderDevices();
  else refreshPanel();
  if(!$('plan').hidden){quickControls();draw()}
}

function message(ws,type,data={}){
  return new Promise((resolve,reject)=>{
    if(ws!==socket||!ws||ws.readyState!==WebSocket.OPEN)return reject(Error('Not connected.'));
    const id=++seq;
    const timer=setTimeout(()=>{
      pending.delete(id);
      reject(Error('No response. Check the device before trying again.'));
    },12000);
    pending.set(id,{
      resolve:value=>{clearTimeout(timer);resolve(value)},
      reject:error=>{clearTimeout(timer);reject(error)}
    });
    try {ws.send(JSON.stringify({id,type,...data}))}
    catch(err){pending.get(id).reject(err);pending.delete(id)}
  });
}

function stopHA(reason){
  clearTimeout(timeout);
  clearInterval(heartbeat);
  const old=socket;
  socket=null;haReady=false;connecting=false;
  old?.close();
  for(const job of pending.values())job.reject(Error(reason));
  pending.clear();
  for(const d of sources.get('ha')?.items||[])busy.delete(d.entity_id);
  sources.delete('ha');newChannels.delete('ha');
  prefs={...directPrefs};
  record(reason);notify(reason);combine();
}

function disconnect(reason){
  // Session expiry is also enforced on the server.
  for(const [key,source] of sources){
    if(source.audio)closePlayer(source);
  else if(source.device)closeBluetooth(source);
    else if(key!=='ha')clearInterval(source.timer);
  }
  sources.clear();busy.clear();newChannels.clear();
  stopHA(reason);
}

function validEntity(d){
  return d && typeof d.state==='string' && /^[a-z0-9_]+\.[a-z0-9_]+$/i.test(d.entity_id);
}
function mergeEvent(map,id,value){
  if(!value)map.delete(id);
  else if(validEntity(value)&&value.entity_id===id)map.set(id,value);
}
async function syncHA(){
  const ws=socket;
  if(!ws)return;
  if(ws.syncing){
    await ws.syncing;
    if(socket!==ws)return;
    if(ws.syncing)return ws.syncing;
  }
  // Buffer changes while get_states is in flight. A busy sensor should never
  // prevent an unrelated light from receiving its refreshed state.
  ws.buffer=new Map();
  ws.syncing=(async()=>{
    const states=await message(ws,'get_states');
    if(socket!==ws)return;
    if(!Array.isArray(states))throw Error('Unexpected Home Assistant response.');
    const next=new Map();
    for(const d of states)if(validEntity(d))next.set(d.entity_id,d);
    for(const [id,d] of ws.buffer){
      const stamp=next.get(id)?.last_updated;
      if(d && stamp && d.last_updated && Date.parse(stamp)>Date.parse(d.last_updated))continue;
      mergeEvent(next,id,d);
    }
    ws.states=next;
    const source=sources.get('ha')||{name:'Home Assistant',provider:'Home Assistant',connection:ws,monitor:ws.monitor,tls:ws.url.startsWith('wss:')};
    source.items=[...next.values()];
    if(!source.seen)source.seen=new Set();
    sources.set('ha',source);
    combine();
    if(haReady)reviewChannels(source);
  })();
  try{await ws.syncing}finally{ws.buffer=null;ws.syncing=null}
}

function openConnection(target,token,monitor,saveFor='',manualType=false){
  let pendingCredential=saveFor?{url:saveFor,provider:'ha',access:token}:null;
  const chosenType=pendingType;
  if(profile?.access==='none')throw Error('Device connections are disabled.');
  if(restricted())monitor=true;
  if(socket)throw Error('Home Assistant already connected.');
  const ws=new WebSocket(target);
  socket=ws;connecting=true;
  ws.states=new Map();ws.monitor=monitor;
  combine();
  timeout=setTimeout(()=>{if(ws===socket)stopHA('Connection timed out.')},20000);
  storage='forma.devices.'+target.href;
  prefs={...directPrefs,...loadPreferences(storage)};
  ws.onclose=()=>{if(ws===socket)stopHA('Home Assistant disconnected. Check your network or reconnect.')};
  ws.onmessage=async event=>{
    if(ws!==socket)return;
    try{
      const msg=JSON.parse(event.data);
      switch(msg.type){
        case 'auth_required':
          if(token)ws.send(JSON.stringify({type:'auth',access_token:token}));
          token='';break;
        case 'auth_invalid':stopHA('Authentication failed. Check your Home Assistant token.');break;
        case 'auth_ok':
          await message(ws,'subscribe_events',{event_type:'state_changed'});
          if(ws!==socket)return;
          await syncHA();
          if(ws!==socket)return;
          clearTimeout(timeout);haReady=true;connecting=false;
          heartbeat=setInterval(async()=>{
            if(document.hidden||ws!==socket)return;
            try{await message(ws,'ping')}catch{if(ws===socket)stopHA('No response from Home Assistant. Reconnect to refresh.') }
          },30000);
          if(pendingCredential){saveDeviceKey(pendingCredential);pendingCredential=null}
          window.formaHome?.registry(ws);
          record('Connected to '+target.host);
          combine();tab('devices');
          if(manualType){
            const source=sources.get('ha');source.seen=new Set(ws.states.keys());
            if(!dialog.open)identifyNewDevices(source,source.items,true);
            else newChannels.set('ha',{link:ws,ids:new Set(ws.states.keys()),manual:true});
          }else if(chosenType&&!dialog.open){
            const source=sources.get('ha');source.seen=new Set(ws.states.keys());
            finishType(chosenType,source);
          }
          else reviewChannels(sources.get('ha'));
          break;
        case 'pong':
        case 'result':{
          const job=pending.get(msg.id);
          pending.delete(msg.id);
          if(msg.success||msg.type==='pong')job?.resolve(msg.result);
          else job?.reject(Error(msg.error?.message||'Request rejected.'));
          break;
        }
        case 'event':{
          const {entity_id:id,new_state:d,old_state:old}=msg.event.data;
          if(ws.buffer)ws.buffer.set(id,d);
          mergeEvent(ws.states,id,d);
          if(d?.state!==old?.state)record((d?friendly(d):id)+' → '+(d?stateLabel(d):'removed'),'pulse');
          if(!haReady)return;
          if(d&&validEntity(d)){d.source='ha';byId.set(id,d)}else byId.delete(id);
          window.formaHome?.checkHold(id);
          scheduleCards();
          break;
        }
      }
    }catch(err){if(ws===socket)stopHA(err.message)}
  };
}

function scheduleCards(){
  if(scheduled)return;
  scheduled=setTimeout(()=>{
    scheduled=null;
    if(!haReady)return;
    if(document.activeElement?.matches('article input:active,article select:focus')){
      scheduleCards();return;
    }
    const source=sources.get('ha');
    source.items=[...socket.states.values()];
    combine();reviewChannels(source);
  },150);
}

async function addDirect(data,manualType=false){
  const chosenType=pendingType;
  if(restricted())data.monitor=true;
  const panel=$('fields').firstElementChild;
  const result=await api('device',{action:'connect',...data});
  if(ended||!dialog.open||!panel?.isConnected){
    if(!ended)await api('device',{action:'disconnect',id:result.id});
    return false;
  }
  const {id,name,items,provider}=result;
  if(result.keys)profile.keys=result.keys;
  if(result.keyError)notify('TV connected. '+result.keyError);
  if(data.provider==='speaker'&&isComputer(name,items[0]?.attributes?.model)){
    await api('device',{action:'disconnect',id});
    throw Error('This looks like a computer. Nothing was added.');
  }
  const existing=new Set([...sources.values()].flatMap(s=>s.items.map(d=>d.entity_id)));
  if(items.some(d=>existing.has(d.entity_id))){
    await api('device',{action:'disconnect',id});
    throw Error('Already connected to this device.');
  }
  const source={id,name,items,provider,address:data.address,cloud:Object.hasOwn(accountTypes,data.provider),error:'',polling:false,tls:data.tls,monitor:data.monitor};
  source.lastRead=Date.now();
  source.pollMs=data.provider==='homeconnect'?300000:source.cloud?60000:15000;
  source.timer=setInterval(()=>{
    if(!document.hidden && !source.polling && !source.items.some(d=>busy.has(d.entity_id)))pollDirect(source).catch(()=>{});
  },source.pollMs);
  sources.set(id,source);
  record('Connected · '+name+' ('+provider+')');
  combine();tab('devices');
  source.seen=new Set(items.map(d=>d.entity_id));
  if(data.provider==='samsung'&&!manualType)pendingType='';
  else if(manualType)identifyNewDevices(source,source.items,true);
  else if(chosenType)finishType(chosenType,source);else identifyNewDevices(source);
  return source;
}

async function pollDirect(source,cmd){
  if(cmd?.service==='remote_key'&&keyQueues.has(cmd.entity))throw Error('Remote is busy.');
  if(source.polling){
    if(!cmd)return source.polling;
    try{await source.polling}catch{throw Error('Check the device before sending a command.')}
  }
  const id=source.id;
  if(!sources.has(id))return;
  if(cmd && (source.monitor || !source.items.some(d=>d.entity_id===cmd.entity && d.state===cmd.before)))throw Error('Device changed. Review its state and try again.');
  source.polling=(async()=>{
    let succeeded=false;
    try{
      const response=await api('device',{id,action:cmd?'send':'read',...cmd});
      if(!sources.has(id))return;
      if(source.error)record(source.name+' reconnected');
      for(const d of response.items){
        const previous=byId.get(d.entity_id);
        if(previous && !source.error && previous.state!==d.state)record(friendly(d)+' → '+stateLabel(d),'pulse');
      }
      source.items=response.items;
      source.error='';
      succeeded=true;
    }catch(err){
      if(!sources.has(id))return;
      if(err.status===401){endSession();return}
      if(source.provider==='Samsung Wi-Fi' && err.message.startsWith('Wait a moment'))throw err;
      if(source.provider==='Samsung Wi-Fi'||err.status===410 || (source.cloud && err.message.startsWith('Access denied'))){
        clearInterval(source.timer);
        source.timer=null;
      }
      if(!source.error)record(source.name+' · '+err.message,'warning');
      source.error=err.message;
      source.items=source.items.map(d=>({...d,state:'unavailable'}));
      throw err;
    }finally{
      source.polling=null;
      if(succeeded)source.lastRead=Date.now();
      if(sources.has(id)){combine();reviewChannels(source)}
    }
  })();
  return source.polling;
}

// Re-read local states after sleep. Don't replay a command or bypass a
// provider's timer, and don't initiate a connection in the background.
document.addEventListener('visibilitychange',()=>{
  if(document.hidden||ended)return;
  for(const source of sources.values()){
    if(source.cloud||!source.timer||!source.lastRead||Date.now()-source.lastRead<15000)continue;
    if(!source.polling&&!source.items.some(d=>busy.has(d.entity_id)))pollDirect(source).catch(()=>{});
  }
});

async function removeSource(key){
  if(key==='ha'){stopHA('Home Assistant disconnected.');return}
  const source=sources.get(key);
  if(!source)return;
  if(source.audio)closePlayer(source);
  else if(source.device)closeBluetooth(source);
  else await api('device',{action:'disconnect',id:key});
  clearInterval(source.timer);
  sources.delete(key);newChannels.delete(key);
  record(source.name+' disconnected.');
  combine();
}

function connectionPanel(){
  if(!ready && !socket)return addPicker();
  modal('Connections','<div id="links"></div><p>Connections last for this tab session. Commands are never replayed automatically.</p>');
  const links=[...sources];
  if(socket && !haReady)links.push(['ha',{name:'Home Assistant',items:[],error:'Connecting…'}]);
  for(const [key,source] of links){
    const line=node('div','','row version');
    const info=node('div',source.name);
    info.append(node('small',source.error||(source.audio?'Local playback':source.items.length+' items · '+(source.device?'Bluetooth':source.cloud?'Account':source.provider==='WiZ'?'Wi-Fi':source.tls?'TLS':'HTTP')+' · '+(source.monitor?'Monitor only':'Controls on'))));
    const b=button('Disconnect',async()=>{
      b.disabled=true;
      try{await removeSource(key);dialog.close()}catch(err){$('error').textContent=err.message;b.disabled=false}
    },'danger');
    line.append(info,b);$('links').append(line);
  }
  shortcutList($('fields'));
  if(links.length>1)$('actions').append(button('Disconnect all',async()=>{
    const results=await Promise.allSettled(links.map(([key])=>removeSource(key)));
    if(results.some(r=>r.status==='rejected')){connectionPanel();$('error').textContent='Some connections could not be closed.'}
    else dialog.close();
  },'danger'));
  $('actions').append(button('Add connection',addPicker,'primary'));
}
$('connect').onclick=connectionPanel;

const savedKey='forma.sources.v1';
const savedLinks=offline||guest?{}:loadPreferences(savedKey);
function rememberLink({provider,address,tls,name,component,entity}){
  // Explicit allowlist. Never persist tokens or permission to issue commands.
  const id=[provider,address,component,entity].join(':');
  savedLinks[id]={provider,address,tls,name,component,entity};
  saveLocal(savedKey,JSON.stringify(savedLinks));
}
function shortcutList(target){
  const hidden=Object.entries(prefs).filter(([,p])=>p?.hidden);
  if(hidden.length){
    const details=node('details','','shortcuts');
    details.append(node('summary','Hidden devices · '+hidden.length));
    for(const [id,p] of hidden){
      const row=node('div','','row');
      row.append(node('span',p.alias||p.hiddenName||id),button('Show',()=>{
        savePref({entity_id:id},{hidden:false,hiddenName:''});
        combine();connectionPanel();
      },'outlined'));
      details.append(row);
    }
    target.append(details);
  }
  if(profile?.vault && profile.keys.length){
    const saved=node('div','','shortcuts stored-services');
    saved.append(node('h2','Saved connections'));
    for(const {provider,endpoint} of profile.keys){
      if(provider==='ha'&&socket)continue;
      const title=accountTypes[provider]?.[0]||({ha:'Home Assistant',openhab:'openHAB'})[provider];
      if(!title)continue;
      const open=button(title,()=>{
        if(provider==='ha')connectDialog('ha',{url:endpoint});
        else if(provider==='openhab')connectDialog('openhab',{address:endpoint,tls:true});
        else vendorForm(provider);
      });
      open.append(node('small',endpoint||'Encrypted key on this computer'));
      const line=node('div','','row');
      line.append(open);
      saved.append(line);
    }
    if(saved.childElementCount>1)target.append(saved);
  }
  if(!Object.keys(savedLinks).length)return;
  const list=node('div','','shortcuts');
  list.append(node('h2','Saved addresses'));
  for(const [key,item] of Object.entries(savedLinks)){
    if(!item||(item.provider!=='samsung'&&!Object.hasOwn(names,item.provider))||['ha','ble'].includes(item.provider))continue;
    const row=node('div','','row');
    const tv=item.provider==='samsung';
    const live=tv&&byId.get('remote.samsung:'+item.address);
    const open=button(item.name||item.entity||(tv?'Samsung TV':names[item.provider]),()=>{
      if(!tv)return connectDialog(item.provider,item);
      if(live&&!offlineDevice(live))return showPanel(live);
      reconnectTV(item);
    });
    open.append(node('small',(tv?(live&&!offlineDevice(live)?'Open remote':'Reconnect TV'):names[item.provider])+' · '+item.address));
    const remove=button('Forget',async()=>{
      if(!confirm(tv?'Forget this saved TV and its pairing key? A live connection stays open until you disconnect.':'Forget this address on this profile?'))return;
      if(tv&&profile.keys?.some(k=>k.provider==='samsung'&&k.endpoint===item.address)){
        try{profile.keys=(await api('vault',{action:'forget',provider:'samsung',address:item.address,tls:true})).keys}
        catch(e){notify(e.message);return}
      }
      delete savedLinks[key];saveLocal(savedKey,JSON.stringify(savedLinks));
      row.remove();
      if(!list.querySelector('.row'))list.remove();
      renderDevices();
    },'danger');
    row.append(open,remove);list.append(row);
  }
  target.append(list);
}

function connectDialog(initial='ha',saved,manualType=false){
  modal('Manual setup',`
    <label>Integration<select id="provider"></select></label>
    <p id="guide"></p><div id="inputs"></div>
    <label class="check" id="monitorLabel"><input type="checkbox" id="monitor" checked>Monitor only · disable controls</label>
    <small id="privacy"></small>`,'Connect',async()=>{
    const kind=$('provider').value,monitor=$('monitor').checked;
    if(kind==='ble')return chooseBluetooth($('guide'));
    if(kind==='ha'){
      const target=new URL($('url').value);
      if(!['http:','https:'].includes(target.protocol)||target.username||target.password||target.search||target.hash)
        throw Error('Use a plain HTTP or HTTPS server URL.');
      if(target.protocol==='http:'&&!confirm('HTTP sends the access token unencrypted. Only continue on a trusted network.'))return false;
      const endpoint=target.href;
      target.protocol=target.protocol==='https:'?'wss:':'ws:';
      target.pathname=target.pathname.replace(/\/$/,'')+'/api/websocket';
      const store=$('saveKey')?.checked,field=$('token');
      const token=$('useSaved')?.checked?(await api('vault',{action:'use',provider:'ha',url:endpoint})).access:field.value.trim();
      if(!field.isConnected||!dialog.open||new URL($('url').value).href!==endpoint)return false;
      if(!token)throw Error('Enter an access token.');
      openConnection(target,token,monitor,store?endpoint:'',manualType);
      $('token').value='';
    }else{
      const data={provider:kind,monitor,address:$('ip').value.trim(),name:$('alias').value.trim(),
        tls:$('tls').checked,entity:$('entityName')?.value,component:$('component')?.value,access:$('access')?.value};
      if(!data.tls&&!confirm('This connection sends unencrypted traffic to '+data.address+'. Only continue if you trust this device and network.'))return false;
      const remember=!guest && $('remember').checked;
      const save=kind==='openhab'&&data.tls&&$('saveKey')?.checked;
      if(kind==='openhab'&&data.tls)data.saved=!!$('useSaved')?.checked;
      if(save&&!data.access)throw Error('Enter a token first.');
      if(await addDirect(data,manualType)===false)return false;
      if(remember && !ended)rememberLink(data);
      if(save&&!data.saved&&!ended)await saveDeviceKey(data);
    }
  });
  options($('provider'),Object.entries(names).filter(([kind])=>kind==='ha'?!socket:kind==='ble'||!offline),initial);
  function inputs(){
    const kind=$('provider').value;
    $('guide').textContent=info[kind];
    $('monitorLabel').hidden=kind==='ble';
    $('monitor').checked=true;
    const submit=$('actions').querySelector('.primary');
    submit.disabled=false;
    submit.textContent=kind==='ble'?'Search for devices':'Connect';
    if(kind==='ble'){
      $('inputs').replaceChildren();
      submit.disabled=!navigator.bluetooth?.requestDevice || !window.isSecureContext;
      $('privacy').textContent=submit.disabled?
        'This browser does not provide Web Bluetooth. Try Chrome on a compatible device or use Home Assistant.':
        'Choose a nearby device in your browser. Supported readings refresh every 30 seconds while visible.';
      return;
    }
    if(kind==='ha'){
      $('inputs').innerHTML=`
        <label>Server URL<input id="url" type="url" placeholder="https://your-home-server" required></label>
        <label>Long-lived access token<input id="token" type="password" autocomplete="off" required></label>`;
      $('url').oninput=()=>{
        $('keyOptions')?.remove();
        $('token').closest('label').hidden=$('token').disabled=false;
        try{
          const url=new URL($('url').value);
          if(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&!url.search)keyOptions($('token').closest('label'),'ha',url.href);
        }catch{}
      };
      const previous=profile?.keys?.find(x=>x.provider==='ha');
      if(previous){$('url').value=previous.endpoint;$('url').oninput()}
      $('privacy').textContent='Use your trusted Home Assistant URL. Saving a token requires HTTPS.'+
        (offline?' Run server.py for additional LAN integrations.':'');
      return;
    }
    $('inputs').innerHTML=`
      <label>Device name (optional)<input id="alias" maxlength="48" placeholder="e.g. Desk lamp"></label>
      <label>Private IPv4 address<input id="ip" inputmode="decimal" required placeholder="192.168.1.42"></label>`+
      (kind==='esp'?'<div class="row"><label>Component<select id="component"><option>switch</option><option>light</option><option>sensor</option><option>binary_sensor</option></select></label><label>Entity name<input id="entityName" required maxlength="100"></label></div>':'')+
      '<label class="check"><input id="tls" type="checkbox">Use HTTPS with a trusted certificate</label>'+
      (guest?'':'<label class="check"><input id="remember" type="checkbox">Remember address on this profile</label>')+
      (kind==='openhab'?'<label id="credential" hidden>openHAB token (optional)<input id="access" type="password" autocomplete="off"></label>':'');
    $('tls').parentElement.hidden=['wiz','speaker'].includes(kind);
    $('tls').onchange=()=>{
      if(kind==='openhab'){
        $('keyOptions')?.remove();
        $('access').disabled=false;
        $('credential').hidden=!$('tls').checked;
        if($('tls').checked)keyOptions($('credential'),'openhab',$('ip').value.trim());
        if(!$('tls').checked)$('access').value='';
      }
    };
    if(kind==='openhab')$('ip').oninput=$('tls').onchange;
    $('privacy').textContent='Reads this address only. '+(kind==='wiz'?'Uses UDP port 38899. ':kind==='speaker'?'Uses port 1400. ':kind==='openhab'?'Uses ports 8080 or 8443. ':'Uses ports 80 or 443. ')+
      'For protected hardware, use the matching Home Assistant integration. Keep device authentication enabled.';
  }
  $('provider').onchange=inputs;
  inputs();
  if(saved && initial==='ha'){
    $('url').value=saved.url;
    $('url').oninput();
  }else if(saved){
    $('ip').value=saved.address;
    $('alias').value=saved.name||'';
    $('tls').checked=saved.tls===true;
    $('tls').onchange();
    if(initial==='esp'){
      $('component').value=saved.component||'switch';
      $('entityName').value=saved.entity||'';
    }
  }
}

$('refresh').onclick=async()=>{
  $('refresh').disabled=true;
  const result=await Promise.allSettled([...sources].map(([key,s])=>key==='ha'?syncHA():s.audio?null:s.device?readBluetooth(s):pollDirect(s)));
  $('refresh').disabled=!ready;
  notify(result.some(r=>r.status==='rejected')?'Some sources could not refresh. Check Connections.':'Device states refreshed.');
};

function savePreferences(){
  const ha={};
  for(const [key,val] of Object.entries(prefs)){
    if(key.includes(':'))directPrefs[key]=val;
    else ha[key]=val;
  }
  if(haReady)saveLocal(storage,JSON.stringify(ha));
  if(Object.keys(directPrefs).length)saveLocal(localKey,JSON.stringify(directPrefs));
  renderDevices();draw();
}
function savePref(d,data){
  prefs[d.entity_id]={...prefs[d.entity_id],...data};
  savePreferences();
}

async function command(d,service,args={}){
  const id=d.entity_id, key=d.source, source=sources.get(key);
  if(!ready||ended||busy.has(id)||!source||readOnly(d))return false;
  const latest=byId.get(id);
  if(!latest||latest.source!==key||latest.state!==d.state||offlineDevice(latest)){
    notify('Device changed. Check the latest state and try again.');renderDevices();return;
  }
  busy.add(id);renderDevices();
  try{
    if(!offline && key==='ha'){
      const session=await api('session');
      if(session.session!==profile.session){endSession();return}
      if(source!==sources.get(key)||byId.get(id)?.state!==d.state)throw Error('State changed. Check the device.');
    }
    if(key==='ha'){
      const ws=socket;
      await message(ws,'call_service',{domain:domain(d),service,service_data:{entity_id:id,...args}});
      if(ws!==socket)return;
      record(friendly(d)+' · '+service.replaceAll('_',' ')+' accepted','check');
      if(service!=='send_command')try{await syncHA()}catch{notify('Command accepted. Refresh to verify the state.')}
    }else{
      await pollDirect(source,{entity:id,before:d.state,service,args});
      if(sources.has(key))record(friendly(d)+' · '+service.replaceAll('_',' ')+' sent','check');
    }
    return true;
  }catch(err){
    if(err.status===401){endSession();return}
    if(sources.has(key)){
      if(!source.error)record(friendly(d)+' · '+err.message,'warning');
      notify(err.message);
      if($('panelFeedback'))$('panelFeedback').textContent=err.message;
    }
  }finally{
    busy.delete(id);renderDevices();
  }
}

function filterRoom(id){
  $('hubFilter').value='';
  $('search').value='';$('type').value='';$('origin').value='';onlyStars=false;
  $('filter').value=id;shown=60;renderDevices();
}
function hubVisible(d){
  const id=d.attributes?.hub_id;
  if(!id)return true;
  const parent=sources.get(d.source)?.items.find(x=>x.attributes?.parent_id===id);
  const p=prefs[parent?.entity_id];
  return !p?.hidden&&!p?.hideHub;
}
function renderDevices(){
  refreshPanel();
  const rooms=roomOptions();
  roomVersion=JSON.stringify(rooms);
  quickControls();
  document.querySelector('.filters').hidden=!ready;
  $('deviceHeading').hidden=!ready;
  $('count').hidden=!ready;
  $('refresh').hidden=!ready;
  $('addSource').hidden=!ready;
  const active=entities.filter(activeDevice).length, away=entities.filter(offlineDevice).length;
  $('count').textContent=ready?entities.length+' items   ·   '+active+' active   ·   '+away+' unavailable':'';
  options($('filter'),[['','All rooms'],['none','Unassigned'],...rooms],$('filter').value);
  options($('origin'),[['','All sources'],...[...sources].map(([key,s])=>[key,s.name])],$('origin').value);
  $('origin').hidden=sources.size<2;
  const hubs=new Map();
  for(const d of entities)if(d.attributes?.hub_id && d.attributes.hub&&hubVisible(d))hubs.set(d.attributes.hub_id,d.attributes.hub);
  options($('hubFilter'),[['','All hubs'],...hubs],$('hubFilter').value);
  $('hubFilter').hidden=!hubs.size;
  options($('type'),[['','All types'],...Array.from(new Set(entities.map(deviceType))).sort().map(k=>[k,typeLabel(k)])],$('type').value);
  $('stars').classList.toggle('active',onlyStars);
  $('stars').setAttribute('aria-pressed',String(onlyStars));
  const q=$('search').value.trim().toLowerCase(),f=$('filter').value,k=$('type').value,src=$('origin').value;
  const ids=new Set(rooms.map(r=>r[0]));
  const items=entities.filter(d=>
    (!f||(f==='none'?!ids.has(assigned(d)):assigned(d)===f))&&
    (!k||deviceType(d)===k)&&(!onlyStars||favourite(d))&&(!src||d.source===src)&&
    (!$('hubFilter').value||(d.attributes?.hub && d.attributes.hub_id===$('hubFilter').value))&&
    [friendly(d),d.entity_id,deviceType(d),typeLabel(deviceType(d)),d.attributes?.model,d.attributes?.hub,sources.get(d.source)?.provider].join(' ').toLowerCase().includes(q));
  const cards=$('cards');
  $('more').hidden=items.length<=shown;
  if(ready&&!entities.length&&sources.has('audio')){cards.replaceChildren();return}
  if(!ready||!items.length){
    const empty=node('div','','empty');
    empty.innerHTML=icon('connection');
    empty.append(node('h1',ready?'No matching devices':socket?'Connecting…':'Connect your home'));
    if(!socket && !ready){
      empty.classList.add('setup');
      empty.firstElementChild.remove();
      empty.prepend(node('span',settings().name,'home-label'));
      empty.append(node('p','Choose your device or connect a whole home account.'),profileButton(),connectionChoices());
      shortcutList(empty);
      empty.append(manualShelf());
      const privacy=node('div','','privacy-line');
      privacy.innerHTML=icon('shield');
      privacy.append(node('span','Device discovery starts when you ask. Saving keys is optional.'));
      empty.append(privacy);
      {
        const foot=node('div','','setup-foot');
        foot.append(manualButton());
        if(!offline)foot.append(guest?button('Guest · no saving',guestMenu):button('Security & sign-in',securityDialog),button('Open floor plan',()=>tab('plan')));
        empty.append(foot);
      }
    }else if(ready)empty.append(button('Clear filters',()=>filterRoom(''),'outlined'));
    cards.replaceChildren(empty);return;
  }
  paintCards(cards,items.slice(0,shown));
}
$('stars').onclick=()=>{onlyStars=!onlyStars;shown=60;renderDevices()};
$('more').onclick=()=>{shown+=60;renderDevices()};
$('addSource').onclick=addPicker;
for(const id of ['search','filter','type','origin','hubFilter'])$(id).oninput=()=>{shown=60;renderDevices()};
initActivity();
prefs={...directPrefs};
new ResizeObserver(draw).observe(canvas);
function layoutMode(mode,save=false){
  $('cards').classList.toggle('list-view',mode==='rows');
  for(const key of ['tiles','rows'])$(key).setAttribute('aria-pressed',String(mode===key));
  if(save)saveLocal('forma.cards',mode);
}
for(const key of ['tiles','rows'])$(key).onclick=()=>layoutMode(key,true);
try{layoutMode(readLocal('forma.cards')==='rows'?'rows':'tiles')}catch{layoutMode('tiles')}
window.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')&&!ended){
    e.preventDefault();window.formaHome?.palette();
  }
});
function startView(){
  try{
    const choice=readLocal('forma.start');
    if(['plan','devices','overview'].includes(choice))return choice;
  }catch{ /* Use defaults if the browser blocks file storage. */ }
  return offline?'plan':'devices';
}
render();tab(startView());fit();combine();

window.addEventListener('pagehide',()=>{
  if(offline||guest||ended)return;
  for(const [id,source] of sources){
    if(source.device || source.audio || id==='ha')continue;
    clearInterval(source.timer);
    fetch('/api/device',{keepalive:true,credentials:'same-origin',method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'disconnect',id,session:profile.session})}).catch(()=>{});
  }
});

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
  const week=[1,2,3,4,5,6,0],dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const durations=[0,10,30,60,120,300,600,900,1800,3600];
  const actionTitles={turn_on:'Turn on',turn_off:'Turn off',media_pause:'Pause',media_play:'Play',mute:'Mute'};
  const opposite={turn_on:'turn_off',turn_off:'turn_on',media_pause:'media_play',media_play:'media_pause'};
  const durationText=s=>s===0?'Immediately':s<60?s+' seconds':s===60?'1 minute':s/60+' minutes';
  const minute=d=>d.toTimeString().slice(0,5);
  function repeatDays(r){
    if(r.days===undefined)return week; // Existing daily routines.
    return Array.isArray(r.days)&&r.days.every(d=>week.includes(d))?week.filter(d=>r.days.includes(d)):[];
  }
  function dayLabel(days){
    return days.length===7?'Daily':days.join()==='1,2,3,4,5'?'Weekdays':days.join()==='6,0'?'Weekends':
      days.map(d=>dayNames[d].slice(0,3)).join(', ');
  }
  function describeTrigger(r){
    if(r.trigger==='manual')return 'Manual scene';
    if(r.trigger==='time'){
      const name=dayLabel(repeatDays(r));
      return name?name+' at '+r.time:'Choose repeat days';
    }
    const op={is:'becomes',above:'rises above',below:'falls below'}[r.op];
    return r.watch.name+' '+op+' '+r.value+(r.holdSeconds?' for '+durationText(r.holdSeconds):'');
  }
  // Construct local dates rather than adding 24 hours. Skip a missing spring
  // minute, and consider only the first occurrence of a repeated autumn minute.
  function nextOccurrence(r,now,lastDay){
    const days=repeatDays(r),[hour,min]=r.time.split(':').map(Number);
    for(let offset=0;offset<=14;offset++){
      const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset,hour,min);
      if(d>now&&minute(d)===r.time&&days.includes(d.getDay())&&dateKey(d)!==lastDay)return d;
    }
    return null;
  }
  function dayPicker(selected){
    const box=make(''),chips=make('h-chips'),summary=caption('');
    chips.id='ruleDays';chips.setAttribute('role','group');chips.setAttribute('aria-label','Repeat on');
    summary.setAttribute('aria-live','polite');
    const buttons=week.map(day=>{
      const name=dayNames[day],b=button(name.slice(0,3),()=>{
        selected.has(day)?selected.delete(day):selected.add(day);
        paint();
      });
      b.setAttribute('aria-label',name);chips.append(b);return b;
    });
    function paint(){
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(selected.has(week[i]))));
      summary.textContent=selected.size===7?'Every day':selected.size?selected.size+' '+(selected.size===1?'day':'days')+' a week':'Choose at least one day.';
    }
    function preset(name,days){
      return link(name,()=>{selected.clear();days.forEach(d=>selected.add(d));paint()});
    }
    box.append(node('strong','Repeat'),make('h-controls',preset('Every day',week),preset('Weekdays',week.slice(0,5)),preset('Weekends',[6,0])),chips,summary);
    paint();return box;
  }
  function routines(){
    root.append(line(node('h2','Scenes & automations'),button('New routine',()=>ruleForm(null,'time'),'primary')));
    const list=card('Saved routines');
    if(!state.rules.length)list.append(empty('Combine lights and playback in a scene, or use a time or device change to run it.','Create a scene',()=>ruleForm()));
    for(const r of state.rules){
      const details=describeTrigger(r);
      const row=make('h-rule',label(r.name,details+' · '+r.steps.length+(r.steps.length===1?' action':' actions')+(r.condition?' · If '+r.condition.name+' is '+r.equals:'')));
      const editRule=link('Edit',()=>ruleForm(r)),runNow=link('Run now',()=>run(r));
      editRule.disabled=runNow.disabled=restricted()||running.has(r.id);
      const bar=make('h-controls',editRule,link('Preview',()=>previewRoutine(r)),runNow);
      if(r.trigger!=='manual'){
        const toggleRule=button(armed.has(r.id)?'Pause':'Enable',()=>{
          if(armed.has(r.id))armed.delete(r.id);
          else if(!enableRoutine(r))return;
          render();
        },'outlined');
        toggleRule.disabled=restricted()&&!armed.has(r.id);
        bar.append(toggleRule);
      }
      row.append(bar);list.append(row);
    }
    list.append(line(link('New scene',()=>ruleForm()),link('New automation',()=>ruleForm(null,'time'))));
    root.append(list,caption('Enable automations in one open, awake tab. Times are local. Missed times are skipped. Preview sends no commands. Run now skips the trigger but checks the condition.'));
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
      const read=el=>{const d=resolve(choices.get(el.value));if(!d)throw Error('Select a connected device.');return reference(d)};
      const next={name,trigger:kind,id:rule?.id||uid(),time:time.value,op:op.value,value:value.value.trim(),
        watch:kind==='state'?read(watch):null,condition:condition.value?read(condition):null,equals:equals.value.trim(),
        steps:steps.map(({device,action})=>{
          const ref=read(device);
          if(!actions(resolve(ref)).some(([v])=>v===action.value))throw Error('This action is no longer available.');
          return {...ref,action:action.value};
        })};
      if(kind==='time'){
        if(!time.value)throw Error('Choose a time.');
        if(!days.size)throw Error('Choose at least one repeat day.');
        next.days=week.filter(d=>days.has(d));
      }
      if(kind==='state')next.holdSeconds=Number(hold.value);
      if(kind==='state'&&(!next.value||(op.value!=='is'&&!Number.isFinite(+next.value))))throw Error('Enter a valid trigger value.');
      if(next.condition&&!next.equals)throw Error('Enter the required state.');
      if(next.watch&&next.steps.some(s=>s.id===next.watch.id))throw Error('The trigger cannot control itself.');
      if(!rule&&state.rules.length>=30)throw Error('Save up to 30 routines.');
      armed.delete(next.id);state.rules=state.rules.filter(r=>r.id!==next.id).concat(next);save();go(1);
    });
    $('ruleName').value=rule?.name||'';
    const choices=new Map(entities.map(d=>[d.entity_id,reference(d)]));
    const inputs=entities.map(d=>[d.entity_id,friendly(d)+' · '+stateLabel(d)]);
    const trigger=pick([['manual','Run manually'],['time','At a scheduled time'],['state','When a device changes']],rule?.trigger||initial,'triggerKind');
    const time=node('input','');time.type='time';time.value=rule?.time||'18:00';
    const watch=pick([['','Choose a device'],...inputs],resolve(rule?.watch)?.entity_id);
    const op=pick([['is','Becomes'],['above','Rises above'],['below','Falls below']],rule?.op);
    const value=node('input','');value.value=rule?.value||'';value.maxLength=64;value.placeholder='State or number';
    const watchRow=make('h-stack',field('Device',watch),line(field('Trigger',op),field('Value',value)));
    const days=new Set(repeatDays(rule||{})),schedule=make('',field('Local time',time),dayPicker(days));
    const hold=pick(durations.map(s=>[String(s),durationText(s)]),String(rule?.holdSeconds||0),'ruleHold');
    const holdField=field('Keep matching for',hold);
    trigger.onchange=()=>{
      watchRow.hidden=holdField.hidden=trigger.value!=='state';
      schedule.hidden=trigger.value!=='time';
    };trigger.onchange();
    $('whenRule').append(field('When',trigger),schedule,watchRow,holdField);
    const condition=pick([['','Always'],...inputs],rule?.condition?.id,'ruleCondition');
    // Never turn an unavailable guard into "Always" just by opening the editor.
    if(rule?.condition&&!resolve(rule.condition)){
      condition.add(new Option('Reconnect '+rule.condition.name,'!missing',true,true));
    }
    const equals=node('input','');equals.placeholder='Exact state, e.g. on';equals.value=rule?.equals||'';equals.maxLength=64;
    const guard=field('Required state',equals);condition.onchange=()=>guard.hidden=!condition.value;condition.onchange();
    $('guardRule').append(field('Only if',condition),guard);
    const steps=[];
    function append(step){
      if(steps.length>=12)return;
      const device=pick([['','Choose a device'],...targets.map(d=>[d.entity_id,friendly(d)])],resolve(step)?.entity_id);
      const action=pick([]);device.setAttribute('aria-label','Action device');action.setAttribute('aria-label','Action');
      device.onchange=()=>options(action,actions(resolve(choices.get(device.value))),step?.action);device.onchange();
      if(step&&device.value&&action.value!==step.action)action.selectedIndex=-1;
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
  function reading(ref,now=Date.now()){
    let d=resolve(ref);
    const source=d&&sources.get(d.source);
    if(!source||source.error)return null;
    if(source.pollMs&&(!Number.isFinite(source.lastRead)||source.lastRead>now||now-source.lastRead>source.pollMs+10000))return null;
    // The displayed BLE value can lag a notification by 350 ms. Consult the
    // live channel, including its own sample time for polled characteristics.
    if(source.device){
      const c=source.channels?.find(c=>'sensor.'+source.id+':'+c.spec.uuid===ref.id);
      if(!source.device.gatt?.connected||!Number.isFinite(c?.lastRead)||c.lastRead>now)return null;
      if(now-c.lastRead>(c.changed?60000:40000))return null;
      d={...d,state:c.state,observed:c.changed?null:c.lastRead};
    }
    return offlineDevice(d)||!d.state?.trim()||d.state==='unknown'?null:d;
  }
  function matchesTrigger(r,d){
    if(!d)return null;
    if(r.op==='is')return d.state.toLowerCase()===r.value.toLowerCase();
    const n=numeric(d);return n===null?null:r.op==='above'?n>+r.value:n<+r.value;
  }
  function guardProblem(r){
    if(!r.condition)return '';
    const d=reading(r.condition);
    if(!d)return 'Condition device unavailable.';
    return d.state.toLowerCase()===r.equals.toLowerCase()?'':'Condition not met.';
  }
  function actionProblem(s){
    const d=resolve(s);
    if(!d||!sources.has(d.source))return 'Reconnect the original device.';
    if(readOnly(d))return 'Controls are read-only.';
    if(!reading(s))return 'Device unavailable.';
    if(busy.has(s.id))return 'Device busy.';
    return actions(d).some(([key])=>key===s.action)?'':'Action unavailable.';
  }
  // Compare saved references, not display names or the current controller.
  // Guards on the same entity with different required states cannot coincide.
  function scheduleConflicts(r){
    const conflicts=[],days=repeatDays(r);
    const same=(a,b)=>a.id===b.id&&a.origin===b.origin;
    for(const other of state.rules){
      if(other.id===r.id||other.trigger!=='time'||other.time!==r.time)continue;
      if(r.condition&&other.condition&&same(r.condition,other.condition)&&
         r.equals.toLowerCase()!==other.equals.toLowerCase())continue;
      const common=repeatDays(other).filter(d=>days.includes(d));
      if(!common.length)continue;
      const clashes=new Set();
      for(const s of r.steps){
        if(other.steps.some(t=>same(s,t)&&opposite[s.action]===t.action)){
          clashes.add(s.name+' · '+actionTitles[s.action]+' / '+actionTitles[opposite[s.action]]);
        }
      }
      if(clashes.size)conflicts.push({other,common,clashes});
    }
    return conflicts;
  }
  // A snapshot only. Do not call run, evaluate, command or any network API.
  function previewRoutine(r){
    modal('Routine preview','<div id="routinePreview"></div>');
    const box=$('routinePreview'),a=armed.get(r.id),now=new Date();
    box.append(label(r.name,describeTrigger(r)));
    if(r.trigger==='time'){
      const next=nextOccurrence(r,now,a?.lastDay);
      box.append(node('p',(a?'Enabled':'Paused')+' · '+(next?'Next scheduled time: '+when(next):'No scheduled day.')));
      const conflicts=scheduleConflicts(r);
      if(conflicts.length){
        box.append(node('h2','Schedule conflicts'),caption('These routines request opposite actions. Check the times and conditions before enabling both.'));
        for(const {other,common,clashes} of conflicts){
          const status=a&&armed.has(other.id)?'Both enabled':'At least one paused';
          box.append(make('h-rule',label(other.name+' · '+dayLabel(common)+' at '+r.time,status+' · '+[...clashes].join(', '))));
        }
      }
    }else if(r.trigger==='state'){
      const d=reading(r.watch),match=matchesTrigger(r,d);
      const status=match===null?'Reading unavailable':a?.since!=null?
        'Matching for '+Math.max(0,Math.floor((now-a.since)/1000))+' seconds':
        match?'Already matches. A new crossing is needed.':'Waiting for a match';
      box.append(node('p',(a?'Enabled':'Paused')+' · '+(d?stateLabel(d)+' · ':'')+status));
    }
    if(r.condition){
      const d=reading(r.condition);
      box.append(label('Only if '+r.condition.name+' is '+r.equals,d?'Currently '+stateLabel(d):'Reading unavailable'));
    }
    let blocked=restricted()?'This profile is read-only.':running.has(r.id)?'Already running.':guardProblem(r);
    box.append(node('h2','If you ran it now'),caption(blocked||'The trigger would be skipped. Actions run in order.'));
    r.steps.forEach((step,i)=>{
      const reason=actionProblem(step);
      const text=blocked?'Skipped':reason?'Would stop here':'Ready';
      box.append(make('h-rule',label((i+1)+'. '+step.name+' · '+(actionTitles[step.action]||'Unknown action'),text+(reason?' · '+reason:''))));
      blocked=blocked||reason;
    });
    box.append(caption('No commands sent. This snapshot cannot guarantee a device will respond.'));
    $('actions').append(button('Refresh preview',()=>previewRoutine(r),'outlined'));
  }
  function enableRoutine(r,now=new Date()){
    if(ended||restricted())return false;
    const problem=r.steps.map(actionProblem).find(Boolean);
    if(problem){notify(problem);return false}
    if(r.trigger==='time'&&!repeatDays(r).length){notify('Choose repeat days first.');return false}
    if(r.trigger==='state'&&!durations.includes(r.holdSeconds??0)){notify('Choose a valid duration.');return false}
    const d=reading(r.watch);
    armed.set(r.id,{last:matchesTrigger(r,d),source:d&&sources.get(d.source),since:null,
      checked:+now,lastRun:null,lastDay:minute(now)===r.time?dateKey(now):null});
    return true;
  }
  async function run(r,automatic=null){
    if(ended||restricted()||running.has(r.id))return;
    const guard=guardProblem(r);
    if(guard){notify(guard);return}
    running.add(r.id);let done=0,reason='';
    try{
      for(const s of r.steps){
        if(ended||restricted()||!state.rules.includes(r)||(automatic&&armed.get(r.id)!==automatic)){
          reason='Stopped.';break;
        }
        reason=actionProblem(s);
        if(reason)break;
        if(!await command(resolve(s),s.action==='mute'?'volume_mute':s.action,s.action==='mute'?{is_volume_muted:true}:{})){
          reason='Command not confirmed.';break;
        }
        done++;
      }
      const ok=done===r.steps.length,msg=r.name+' · '+done+' of '+r.steps.length+(r.steps.length===1?' action':' actions')+' accepted'+(reason?' · '+reason:'');
      if(!ended){record(msg,ok?'check':'warning');notify(msg)}
    }finally{running.delete(r.id);updateView()}
  }

  // HA and BLE batch card refreshes. A brief false or missing sample must break
  // continuity even when a second event replaces it in the very same batch.
  function checkHold(id){
    if(!armed.size)return;
    for(const r of state.rules){
      const a=armed.get(r.id);
      if(!a||!r.holdSeconds||r.watch?.id!==id)continue;
      const match=matchesTrigger(r,reading(r.watch));
      if(match!==true){a.since=null;a.last=match}
    }
  }
  function suspendHolds(){
    for(const r of state.rules){
      const a=armed.get(r.id);
      if(a&&r.holdSeconds){a.since=null;a.last=null}
    }
  }
  function stateDue(r,a,now){
    const d=reading(r.watch,now),source=d&&sources.get(d.source),match=matchesTrigger(r,d);
    const crossed=a.last===false&&match===true;
    a.last=match;
    if(!r.holdSeconds)return crossed;
    // Don't count time in a sleeping tab, a clock jump, a stale poll or a
    // different connection. Start again only after a fresh crossing.
    const gap=now-a.checked;
    a.checked=now;
    const observed=source?.device?d.observed:source?.pollMs?source.lastRead:null;
    if(document.hidden||gap<0||gap>5000||source!==a.source){
      a.source=source;a.since=null;
      if(document.hidden)a.last=null;
      return false;
    }
    if(match!==true)a.since=null;
    else if(crossed)a.since=now;
    if(a.since===null)return false;
    const due=a.since+r.holdSeconds*1000;
    // Polled devices must supply a confirming observation at/after the deadline.
    if(now<due||(observed!=null&&observed<due))return false;
    a.since=null;return true;
  }
  function timeDue(r,a,now){
    if(minute(now)!==r.time||!repeatDays(r).includes(now.getDay()))return false;
    const day=dateKey(now);
    if(a.lastDay===day)return false;
    a.lastDay=day;
    // A fall-back can repeat an hour even if the first occurrence was missed.
    const first=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours(),now.getMinutes());
    return now-first<60000;
  }
  function evaluate(){
    if(!armed.size)return;
    if(ended||restricted()){armed.clear();return}
    const now=new Date();
    for(const r of state.rules){
      const a=armed.get(r.id);if(!a)continue;
      const fire=r.trigger==='time'?timeDue(r,a,now):r.trigger==='state'&&stateDue(r,a,+now);
      if(fire&&(a.lastRun===null||now-a.lastRun>=60000)){a.lastRun=+now;void run(r,a)}
    }
  }
  document.addEventListener('visibilitychange',suspendHolds);
  window.addEventListener('pagehide',suspendHolds);
  setInterval(evaluate,1000);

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
    if(!pendingSave)pendingSave=setTimeout(flushHistory,4000);
  }
  function flushHistory(){
    if(pendingSave&&!ended){clearTimeout(pendingSave);pendingSave=null;save()}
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
        const ds=s.items.filter(d=>!prefs[d.entity_id]?.hidden&&[friendly(d),info(d),s.name,d.entity_id].join(' ').toLowerCase().includes(q));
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
    const access=card('Device permissions',caption(({none:'No connections',monitor:'Monitor only',control:'Full control'})[profile?.access]||(offline?'Local browser':'Shared access · this engine does not enforce household restrictions.')));
    if(!offline&&!guest){
      access.append(link('Household profiles',householdPicker));
      if(profile.main&&profile.guestAccess){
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
  return {render,update,event,checkHold,flushHistory,registry,palette,matter,discovered:items=>{nearby=items;updateView()}};
})();
