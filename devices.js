// Keep the Home Assistant event stream and explicitly paired LAN sources independent.
let entities=[], socket=null, haReady=false, ready=false, seq=0, prefs={}, storage='';
let timeout, heartbeat, connecting=false, scheduled, roomVersion='', onlyStars=false, shown=60;
const pending=new Map(), busy=new Set(), sources=new Map(), byId=new Map();
const readOnly = d => !!sources.get(d.source)?.monitor;
const localKey='forma.devices.direct.v1';
const names={ha:'Home Assistant',wled:'WLED',shelly:'Shelly Gen 2+',shelly1:'Shelly Gen 1',ble:'Bluetooth LE',tasmota:'Tasmota',esp:'ESPHome',openhab:'openHAB'};
const hues={ha:'sky',ble:'blue',wled:'gold',shelly:'mint',shelly1:'orange',esp:'purple',tasmota:'pink',openhab:'coral'};
const captions={ha:'Home hub',wled:'LED lighting',shelly:'Lights & sensors',shelly1:'Relays & meters',ble:'Nearby sensors',
  tasmota:'Relay outputs',esp:'DIY electronics',openhab:'Home hub'};
const info={
 ble:'Select a nearby Bluetooth sensor with a standard battery or environmental service. Read battery level, temperature and humidity.',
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

function record(text,type='connection'){
  $('quiet')?.remove();
  const line=node('div','','row event');
  line.dataset.category=type;
  line.innerHTML=icon(type);
  line.append(node('time',new Date().toLocaleTimeString()),node('span',text));
  $('events').prepend(line);
  if($('events').childElementCount>150)$('events').lastChild.remove();
  if($('eventSearch').value || $('eventType').value)filterEvents();
  else $('noEvents').hidden=true;
}

function filterEvents(){
  const query=$('eventSearch').value.toLowerCase(), type=$('eventType').value;
  let visible=0;
  for(const row of $('events').children){
    row.hidden=!!row.dataset.category && ((type && row.dataset.category!==type)|| !row.textContent.toLowerCase().includes(query));
    if(!row.hidden)visible++;
  }
  $('noEvents').hidden=visible>0;
}
$('eventSearch').oninput=filterEvents;
$('eventType').onchange=filterEvents;
$('clearEvents').onclick=()=>{
  $('events').replaceChildren();
  $('eventSearch').value='';$('eventType').value='';
  filterEvents();
};

function combine(){
  byId.clear();
  for(const [key,source] of sources)for(const d of source.items){
    d.source=key;
    byId.set(d.entity_id,d);
  }
  entities=Array.from(byId.values());
  ready=sources.size>0;
  const active=[...sources.values()].filter(s=>!s.error).length;
  $('connect').classList.toggle('live',active>0);
  $('connect').setAttribute('aria-label',ready?'Manage connections':'Connect home');
  $('connect').querySelector('span').textContent=connecting?'Connecting…':active?active+' connected':ready?'Check links':'Connect';
  $('refresh').disabled=!ready;
  if(!ready || !$('devices').hidden)renderDevices();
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
  sources.delete('ha');
  prefs={...directPrefs};
  record(reason);notify(reason);combine();
}

function disconnect(reason){
  // Session expiry is also enforced on the server.
  for(const [key,source] of sources){
    if(source.device)closeBluetooth(source);
    else if(key!=='ha')clearInterval(source.timer);
  }
  sources.clear();busy.clear();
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
    sources.set('ha',{name:'Home Assistant',provider:'Home Assistant',items:[...next.values()],monitor:ws.monitor,tls:ws.url.startsWith('wss:')});
    combine();
  })();
  try{await ws.syncing}finally{ws.buffer=null;ws.syncing=null}
}

function openConnection(target,token,monitor){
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
          record('Connected to '+target.host);
          combine();tab('devices');break;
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
    sources.get('ha').items=[...socket.states.values()];
    combine();
  },150);
}

async function addDirect(data){
  const result=await api('device',{action:'connect',...data});
  if(ended)return;
  const {id,name,items,provider}=result;
  if(items.some(d=>byId.has(d.entity_id))){
    await api('device',{action:'disconnect',id});
    throw Error('Already connected to this device.');
  }
  const source={id,name,items,provider,error:'',polling:false,tls:data.tls,monitor:data.monitor};
  source.timer=setInterval(()=>{
    if(!document.hidden && !source.polling && !source.items.some(d=>busy.has(d.entity_id)))pollDirect(source).catch(()=>{});
  },15000);
  sources.set(id,source);
  record('Connected · '+name+' ('+provider+')');
  combine();tab('devices');
}

async function pollDirect(source,cmd){
  if(source.polling){
    if(!cmd)return source.polling;
    try{await source.polling}catch{throw Error('Check the device before sending a command.')}
  }
  const id=source.id;
  if(!sources.has(id))return;
  if(cmd && (source.monitor || !source.items.some(d=>d.entity_id===cmd.entity && d.state===cmd.before)))throw Error('Device changed. Review its state and try again.');
  source.polling=(async()=>{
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
    }catch(err){
      if(!sources.has(id))return;
      if(err.status===401){endSession();return}
      if(err.status===410)clearInterval(source.timer);
      if(!source.error)record(source.name+' · '+err.message,'warning');
      source.error=err.message;
      source.items=source.items.map(d=>({...d,state:'unavailable'}));
      throw err;
    }finally{
      source.polling=null;
      if(sources.has(id))combine();
    }
  })();
  return source.polling;
}

async function removeSource(key){
  if(key==='ha'){stopHA('Home Assistant disconnected.');return}
  const source=sources.get(key);
  if(!source)return;
  if(source.device)closeBluetooth(source);
  else await api('device',{action:'disconnect',id:key});
  clearInterval(source.timer);
  sources.delete(key);
  record(source.name+' disconnected.');
  combine();
}

function connectionPanel(){
  if(!ready && !socket)return connectDialog();
  modal('Connections','<div id="links"></div><p>Connections last for this tab session. Commands are never replayed automatically.</p>');
  const links=[...sources];
  if(socket && !haReady)links.push(['ha',{name:'Home Assistant',items:[],error:'Connecting…'}]);
  for(const [key,source] of links){
    const line=node('div','','row version');
    const info=node('div',source.name);
    info.append(node('small',source.error||source.items.length+' entities · '+(source.device?'Bluetooth LE':source.tls?'TLS':'HTTP')+' · '+(source.monitor?'Monitor only':'Controls on')));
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
  $('actions').append(button('Add connection',()=>connectDialog(socket?(offline?'ble':'wled'):'ha'),'primary'));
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
  if(!Object.keys(savedLinks).length)return;
  const list=node('div','','shortcuts');
  list.append(node('h2','Saved addresses'));
  for(const [key,item] of Object.entries(savedLinks)){
    if(!item||!Object.hasOwn(names,item.provider)||['ha','ble'].includes(item.provider))continue;
    const row=node('div','','row');
    const open=button(item.name||item.entity||names[item.provider],()=>connectDialog(item.provider,item));
    open.append(node('small',names[item.provider]+' · '+item.address));
    const remove=button('Forget',()=>{
      if(!confirm('Forget this address on this profile?'))return;
      delete savedLinks[key];saveLocal(savedKey,JSON.stringify(savedLinks));
      row.remove();
      if(!list.querySelector('.row'))list.remove();
      renderDevices();
    },'danger');
    row.append(open,remove);list.append(row);
  }
  target.append(list);
}

function connectDialog(initial='ha',saved){
  modal('Connect a source',`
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
      target.protocol=target.protocol==='https:'?'wss:':'ws:';
      target.pathname=target.pathname.replace(/\/$/,'')+'/api/websocket';
      const token=$('token').value.trim();
      if(!token)throw Error('Enter an access token.');
      openConnection(target,token,monitor);
      $('token').value='';
    }else{
      const data={provider:kind,monitor,address:$('ip').value.trim(),name:$('alias').value.trim(),
        tls:$('tls').checked,entity:$('entityName')?.value,component:$('component')?.value,access:$('access')?.value};
      if(!data.tls&&!confirm('This connection uses unencrypted HTTP to '+data.address+'. Only continue if you trust this device and network.'))return false;
      const remember=!guest && $('remember').checked;
      await addDirect(data);
      if(remember && !ended)rememberLink(data);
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
    submit.textContent=kind==='ble'?'Choose sensor':'Connect';
    if(kind==='ble'){
      $('inputs').replaceChildren();
      submit.disabled=!navigator.bluetooth?.requestDevice || !window.isSecureContext;
      $('privacy').textContent=submit.disabled?
        'This browser does not provide Web Bluetooth. Try Chrome on a compatible device or use Home Assistant.':
        'Read-only. You choose one sensor in your browser. Forma reads it every 30 seconds while visible.';
      return;
    }
    if(kind==='ha'){
      $('inputs').innerHTML=`
        <label>Server URL<input id="url" type="url" placeholder="https://your-home-server" required></label>
        <label>Long-lived access token<input id="token" type="password" autocomplete="off" required></label>`;
      $('privacy').textContent='Use your trusted Home Assistant URL and a token from your profile. Prefer HTTPS. Tokens are not saved.'+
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
    $('tls').onchange=()=>{
      if(kind==='openhab'){
        $('credential').hidden=!$('tls').checked;
        if(!$('tls').checked)$('access').value='';
      }
    };
    $('privacy').textContent='Reads this address only. '+(kind==='openhab'?'Uses ports 8080 or 8443. ':'Uses ports 80 or 443. ')+
      'For protected hardware, use the matching Home Assistant integration. Keep device authentication enabled.';
  }
  $('provider').onchange=inputs;
  inputs();
  if(saved){
    $('ip').value=saved.address;
    $('alias').value=saved.name||'';
    $('tls').checked=saved.tls===true;
    $('tls').onchange();
    if(initial==='esp'){
      $('component').value=saved.component;
      $('entityName').value=saved.entity;
    }
  }
}

$('refresh').onclick=async()=>{
  $('refresh').disabled=true;
  const result=await Promise.allSettled([...sources].map(([key,s])=>key==='ha'?syncHA():s.device?readBluetooth(s):pollDirect(s)));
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
  if(!ready||ended||busy.has(id)||!source||source.monitor)return;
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
      try{await syncHA()}catch{notify('Command accepted. Refresh to verify the state.')}
    }else{
      await pollDirect(source,{entity:id,before:d.state,service,args});
      if(sources.has(key))record(friendly(d)+' · '+service.replaceAll('_',' ')+' sent','check');
    }
  }catch(err){
    if(err.status===401){endSession();return}
    if(sources.has(key)){
      record(friendly(d)+' · '+err.message,'warning');
      notify(err.message);
    }
  }finally{
    busy.delete(id);renderDevices();
  }
}

function filterRoom(id){
  $('search').value='';$('type').value='';$('origin').value='';onlyStars=false;
  $('filter').value=id;shown=60;renderDevices();
}
function renderDevices(){
  const rooms=roomOptions();
  roomVersion=JSON.stringify(rooms);
  quickControls();
  document.querySelector('.filters').hidden=!ready;
  $('deviceHeading').hidden=!ready;
  $('count').hidden=!ready;
  $('refresh').hidden=!ready;
  $('addSource').hidden=!ready;
  const active=entities.filter(activeDevice).length, away=entities.filter(offlineDevice).length;
  $('count').textContent=ready?entities.length+' entities   ·   '+active+' active   ·   '+away+' unavailable':'';
  options($('filter'),[['','All rooms'],['none','Unassigned'],...rooms],$('filter').value);
  options($('origin'),[['','All sources'],...[...sources].map(([key,s])=>[key,s.name])],$('origin').value);
  $('origin').hidden=sources.size<2;
  options($('type'),[['','All types'],...Array.from(new Set(entities.map(domain))).sort().map(k=>[k,k.replaceAll('_',' ')])],$('type').value);
  $('stars').classList.toggle('active',onlyStars);
  $('stars').setAttribute('aria-pressed',String(onlyStars));
  const q=$('search').value.trim().toLowerCase(),f=$('filter').value,k=$('type').value,src=$('origin').value;
  const ids=new Set(rooms.map(r=>r[0]));
  const items=entities.filter(d=>
    (!f||(f==='none'?!ids.has(assigned(d)):assigned(d)===f))&&
    (!k||domain(d)===k)&&(!onlyStars||favourite(d))&&(!src||d.source===src)&&
    (friendly(d)+' '+d.entity_id).toLowerCase().includes(q));
  const cards=$('cards');
  $('more').hidden=items.length<=shown;
  if(!ready||!items.length){
    const empty=node('div','','empty');
    empty.innerHTML=icon('connection');
    empty.append(node('h1',ready?'No matching entities':socket?'Connecting…':'Connect your home'));
    if(!socket && !ready){
      empty.append(node('p',offline?'Choose Home Assistant or Bluetooth. Open the desktop app for more local connections.':
        'Choose a hub or device. Monitor only is on by default. You can enable controls when connecting.'));
      empty.classList.add('setup');
      empty.firstElementChild.remove();
      const heading=empty.querySelector('h1');
      heading.before(node('span',settings().name,'home-label'));
      heading.textContent='Connect your home';
      const tiles=node('div','','providers');
      for(const [key,label] of Object.entries(names)){
        if(offline && !['ha','ble'].includes(key))continue;
        const tile=button(label,()=>connectDialog(key),'outlined');
        tile.insertAdjacentHTML('afterbegin',icon(({ha:'cube',wled:'light',shelly:'switch',shelly1:'pulse',ble:'bluetooth',esp:'sensor',tasmota:'switch',openhab:'grid'})[key]));
        tile.dataset.hue=hues[key];
        tile.append(node('small',captions[key]));
        tiles.append(tile);
      }
      shortcutList(empty);
      empty.append(tiles);
      const privacy=node('div','','privacy-line');
      privacy.innerHTML=icon('shield');
      privacy.append(node('span','You choose each connection. Forma never scans your network.'));
      empty.append(privacy);
      if(!offline){
        const foot=node('div','','setup-foot');
        foot.append(guest?button('Guest · no saving',guestMenu):button('Security & sign-in',securityDialog),button('Open floor plan',()=>tab('plan')));
        empty.append(foot);
      }
    }else if(ready)empty.append(button('Clear filters',()=>filterRoom(''),'outlined'));
    cards.replaceChildren(empty);return;
  }
  paintCards(cards,items.slice(0,shown));
}
$('stars').onclick=()=>{onlyStars=!onlyStars;shown=60;renderDevices()};
$('more').onclick=()=>{shown+=60;renderDevices()};
$('addSource').onclick=()=>connectDialog(socket?(offline?'ble':'wled'):'ha');
for(const id of ['search','filter','type','origin'])$(id).oninput=()=>{shown=60;renderDevices()};
$('quiet').insertAdjacentHTML('afterbegin',icon('pulse'));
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
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!dialog.open&&ready&&!ended){
    e.preventDefault();
    tab('devices');$('search').focus();$('search').select();
  }
});
function startView(){
  try{
    const choice=readLocal('forma.start');
    if(['plan','devices'].includes(choice))return choice;
  }catch{ /* Use defaults if the browser blocks file storage. */ }
  return offline?'plan':'devices';
}
render();tab(startView());fit();combine();
