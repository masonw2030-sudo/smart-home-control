// Credentials are only used for the WebSocket handshake.
let entities=[], socket=null, ready=false, seq=0, prefs={}, storage='', timeout;
const pending=new Map(),busy=new Set();
const domain=d=>d.entity_id.split('.')[0];
const friendly=d=>d.attributes?.friendly_name||d.entity_id;
const assigned=d=>prefs[d.entity_id]?.room||'';
const favourite=d=>!!prefs[d.entity_id]?.star;
function record(text){
 $('quiet')?.remove();
 const line=node('div','','row');
 line.append(node('time',new Date().toLocaleTimeString()),node('span',text));
 $('events').prepend(line);
 if($('events').childElementCount>150)$('events').lastChild.remove();
}
function connectionStatus(text){
 $('connect').classList.toggle('live',ready);
 $('connect').querySelector('span').textContent=text;
 $('refresh').disabled=!ready;
}
function disconnect(reason){
 clearTimeout(timeout);
 const old=socket;
 socket=null;
 old?.close();
 ready=false;
 for(const job of pending.values())job.reject(Error(reason));
 pending.clear();busy.clear();
 entities=[];prefs={};
 connectionStatus('Connect home');
 record(reason);notify(reason);renderDevices();draw();
}
function request(type,data={}){
 const ws=socket;
 return new Promise((resolve,reject)=>{
   if(!ws||ws.readyState!==WebSocket.OPEN)return reject(Error('Disconnected'));
   const id=++seq;
   const timer=setTimeout(()=>{
     pending.delete(id);
     reject(Error('No response. Refresh to check the state.'));
   },12000);
   pending.set(id,{
     resolve:value=>{clearTimeout(timer);resolve(value)},
     reject:error=>{clearTimeout(timer);reject(error)}
   });
   ws.send(JSON.stringify({id,type,...data}));
 });
}
let revision=0;
async function refresh(){
 const ws=socket, before=revision;
 const result=await request('get_states');
 if(ws!==socket)return;
 if(!Array.isArray(result))throw Error('Unexpected device list.');
 if(before===revision)entities=result.filter(d=>typeof d?.entity_id==='string');
 renderDevices();draw();
}
function openConnection(target,token){
 const ws=new WebSocket(target);
 socket=ws;
 connectionStatus('Connecting…');
 timeout=setTimeout(()=>disconnect('Connection timed out.'),20000);
 storage='forma.devices.'+target.href;
 try{prefs=JSON.parse(readLocal(storage))||{}}catch{prefs={}}
 ws.onclose=()=>{if(ws===socket)disconnect('Connection closed. Check your address and network.')};
 ws.onmessage=async event=>{
   if(ws!==socket)return;
   try{
     const msg=JSON.parse(event.data);
     switch(msg.type){
       case 'auth_required':
         ws.send(JSON.stringify({type:'auth',access_token:token}));
         token='';
         break;
       case 'auth_invalid':disconnect('Authentication failed. Check your token.');break;
       case 'auth_ok':
         await request('subscribe_events',{event_type:'state_changed'});
         if(ws!==socket)return;
         await refresh();
         if(ws!==socket)return;
         clearTimeout(timeout);ready=true;connectionStatus('Connected');
         record('Connected to '+target.host);renderDevices();tab('devices');
         break;
       case 'result':{
         const job=pending.get(msg.id);
         pending.delete(msg.id);
         if(msg.success)job?.resolve(msg.result);
         else job?.reject(Error(msg.error?.message||'Request rejected.'));
         break;
       }
       case 'event':{
         const {entity_id,new_state,old_state}=msg.event.data;
         if(ready)revision++;
         const index=entities.findIndex(d=>d.entity_id===entity_id);
         if(!new_state){if(index>=0)entities.splice(index,1)}
         else if(index<0)entities.push(new_state);
         else entities[index]=new_state;
         if(new_state?.state!==old_state?.state)record(entity_id+' → '+(new_state?.state??'removed'));
         if(ready){scheduleCards();if(entity_id.startsWith('light.'))draw()}
         break;
       }
     }
   }catch(err){if(ws===socket)disconnect(err.message)}
 };
}
$('connect').onclick=()=>{
 if(socket){
   modal('Home Assistant','<p id="server"></p>','Disconnect',()=>disconnect('Disconnected.'));
   $('server').textContent=socket.url;
   return;
 }
 modal('Connect Home Assistant',
   '<p>Pair devices in Home Assistant first. Enter your own trusted server address and a long-lived access token from your profile.</p>'+
   '<label>Server URL<input id="url" type="url" placeholder="https://your-home-server" required></label>'+
   '<label>Access token<input type="password" autocomplete="off" id="token" required></label>'+
   '<p>HTTPS recommended. HTTP sends your token unencrypted. Reloading disconnects this session.</p>',
   'Connect',()=>{
     const target=new URL($('url').value);
     if(!['http:','https:'].includes(target.protocol)||target.username||target.password||target.search||target.hash)throw Error('Use a plain HTTP or HTTPS server URL.');
     if(target.protocol==='http:'&&!confirm('HTTP exposes the token on your network. Continue on this trusted network?'))return false;
     target.protocol=target.protocol==='https:'?'wss:':'ws:';
     target.pathname=target.pathname.replace(/\/$/,'')+'/api/websocket';
     const token=$('token').value.trim();
     if(!token)throw Error('Enter a token.');
     openConnection(target,token);
     $('token').value='';
   });
};
$('refresh').onclick=()=>refresh().catch(e=>notify(e.message));
function savePref(d,data){
 prefs[d.entity_id]={...prefs[d.entity_id],...data};
 try{saveLocal(storage,JSON.stringify(prefs))}
 catch{notify('Browser storage unavailable. Changes apply to this session only.')}
 renderDevices();draw();
}
async function command(d,service,extra={}){
 const id=d.entity_id,ws=socket;
 if(!ready||busy.has(id))return;
 const latest=entities.find(item=>item.entity_id===id);
 if(!latest||latest.state!==d.state){notify("State changed. Check the device and retry.");renderDevices();return}
 busy.add(id);renderDevices();
 try{
   await request('call_service',{domain:domain(d),service,service_data:{entity_id:id,...extra}});
   if(ws===socket){record(id+' · '+service+' accepted');await refresh()}
 }catch(err){if(ws===socket)notify(err.message)}
 finally{if(ws===socket){busy.delete(id);renderDevices()}}
}
function quickControls(){
 const panel=$('selection').querySelector('.quick');
 if(!panel||!ready||!selected){panel?.replaceChildren();return}
 const devices=entities.filter(d=>assigned(d)===selected);
 panel.replaceChildren(...devices.slice(0,4).map(d=>card(d,true)));
 if(devices.length>4)panel.append(node('p','View devices for all '+devices.length+' entities.'));
}
function card(d,compact=false){
 const id=d.entity_id,kind=domain(d),on=d.state==='on',a=d.attributes||{};
 const box=node('article','',on?'on':'');
 const row=node('div','','row');
 const star=button('',()=>savePref(d,{star:!favourite(d)}),favourite(d)?'active':'');
 star.innerHTML=icon('star');star.title='Favourite '+friendly(d);
 star.setAttribute('aria-pressed',String(favourite(d)));
 row.append(node('small',kind.replaceAll('_',' ')),star);
 const state=node('div','','row');
 state.append(node('span',d.state+' '+(a.unit_of_measurement||'')));
 box.append(row,node('strong',friendly(d)),node('small',id),state);
 const power=['light','switch','fan','input_boolean','humidifier'].includes(kind);
 const blocked=busy.has(id)||!ready||['unavailable','unknown'].includes(d.state);
 if(power&&['on','off'].includes(d.state)){
   const toggle=button(busy.has(id)?'Sending…':on?'Turn off':'Turn on',()=>command(d,on?'turn_off':'turn_on'),'outlined');
   toggle.disabled=blocked;state.append(toggle);
 }
 if(kind==='scene'){
   const run=button('Activate',()=>{if(confirm('Activate '+friendly(d)+'?'))command(d,'turn_on')},'outlined');
   run.disabled=!ready||busy.has(id)||d.state==='unavailable';state.append(run);
 }
 function slider(text,value,service,field){
   const label=node('label',''),caption=node('span',text+' · '+value+'%'),input=node('input','');
   input.type='range';input.min=1;input.max=100;input.value=value;
   input.disabled=blocked;
   input.oninput=()=>caption.textContent=text+' · '+input.value+'%';
   input.onchange=()=>command(d,service,{[field]:+input.value});
   label.append(caption,input);box.append(label);
 }
 if(kind==='light'&&on&&Number.isFinite(a.brightness))slider('Brightness',Math.round(a.brightness/2.55),'turn_on','brightness_pct');
 if(kind==='fan'&&on&&Number.isFinite(a.percentage)&&(a.supported_features&1))slider('Speed',a.percentage,'set_percentage','percentage');
 if(compact)return box;
 const select=node('select','');
 select.setAttribute('aria-label','Room for '+friendly(d));
 options(select,[['','Unassigned'],...roomOptions()],assigned(d));
 select.onchange=()=>savePref(d,{room:select.value});
 box.append(select);
 return box;
}
const roomOptions=()=>home.floors.flatMap(f=>f.rooms.map(r=>[r.id,f.name+' / '+r.name]));
let onlyStars=false,scheduled,shown=60;
function scheduleCards(){
 if(scheduled)return;
 scheduled=setTimeout(()=>{
   scheduled=null;
   if(document.activeElement.matches('article input:active,article select:focus'))scheduleCards();
   else renderDevices();
 },250);
}
function filterRoom(id){
 $('search').value='';$('type').value='';onlyStars=false;
 $('filter').value=id;renderDevices();
}
function renderDevices(){
 quickControls();
 $('count').textContent=ready?entities.length+' entities from Home Assistant':'';
 document.querySelector('.filters').hidden=!ready;
 $('refresh').hidden=!ready;
 options($('filter'),[['','All rooms'],['none','Unassigned'],...roomOptions()],$('filter').value);
 options($('type'),[['','All types'],...Array.from(new Set(entities.map(domain))).sort().map(k=>[k,k])],$('type').value);
 $('stars').classList.toggle('active',onlyStars);
 const q=$('search').value.toLowerCase(),f=$('filter').value,k=$('type').value;
 const ids=new Set(allRooms().map(r=>r.id));
 const items=entities.filter(d=>
   (!f||(f==='none'?!ids.has(assigned(d)):assigned(d)===f))&&
   (!k||domain(d)===k)&&(!onlyStars||favourite(d))&&
   (friendly(d)+' '+d.entity_id).toLowerCase().includes(q));
 const cards=$('cards');
 cards.replaceChildren();
 if(!ready||!items.length){
   const empty=node('div','','empty');
   empty.innerHTML=icon('grid');
   empty.append(node('h1',ready?'No matching entities':socket?'Connecting…':'Connect your home'));
   if(!socket)empty.append(node('p','Link Home Assistant to see your devices and assign them to rooms.'),button('Connect Home Assistant',()=>$('connect').click(),'primary'));
   else if(ready)empty.append(button('Clear filters',()=>filterRoom(''),'outlined'));
   cards.append(empty);return;
 }
 cards.append(...items.slice(0,shown).map(d=>card(d)));
 if(items.length>shown)cards.append(button('Show more',()=>{shown+=60;renderDevices()},'outlined'));
}
$('stars').onclick=()=>{onlyStars=!onlyStars;renderDevices()};
for(const id of ['search','filter','type'])$(id).oninput=renderDevices;
$('quiet').insertAdjacentHTML('afterbegin',icon('pulse'));
new ResizeObserver(draw).observe(canvas);
connectionStatus('Connect home');render();tab('plan');fit();
