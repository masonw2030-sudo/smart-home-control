// Only explicit choices initiate discovery or send a credential.
const accountTypes={
  smartthings:['Samsung SmartThings','TVs, appliances, hubs and sensors','Access token','Give Forma permission to list devices and read their status. For controls, also grant execute permission. New personal tokens last 24 hours.','https://account.smartthings.com/tokens','tv','blue'],
  homeconnect:['Home Connect','Bosch, Siemens & other appliances','OAuth access token','Read one appliance at a time with IdentifyAppliance and Monitor permissions. Status refreshes every five minutes.','https://api-docs.home-connect.com/authorization/','washer','sky'],
  sonos:['Sonos','Speaker groups and playback','OAuth access token','Use a Sonos Control API access token. For a speaker at home, try Wi-Fi first. A client ID or secret alone won’t work.','https://docs.sonos.com/docs/authorize','speaker','purple'],
  lifx:['LIFX','Light colour, brightness and power','Personal access token','Create a token in your LIFX cloud account. All accessible lights will be listed.','https://cloud.lifx.com/settings','light','orange'],
  govee:['Govee','Lights and compatible switches','API key','Request an API key under Settings in Govee Home. Choose a supported product from your account.','https://developer.govee.com/','light','sky'],
  switchbot:['SwitchBot','Meters, plugs and lighting','Token','Use the token and secret under Developer Options in the SwitchBot app. Cloud access must be enabled for the chosen device.','https://github.com/OpenWonderLabs/SwitchBotAPI','switch','coral']
};
const watchChoice='<label class="check"><input id="monitor" type="checkbox" checked>Monitor only</label><small>Turn this off to enable supported controls.</small>';
function choiceRow(name,description,symbol,hue,fn){
  const row=button('',fn,'choice');
  row.dataset.hue=hue;
  const label=node('span',name);
  label.append(node('small',description));
  row.innerHTML=icon(Object.hasOwn(paths,symbol)?symbol:'cube');
  row.append(label);
  return row;
}
// Both connection lists use plain device names. The selected transport is
// retained privately; no service name or inferred product icon is necessary.
function nearbyRow(name,fn){
  const b=button(name||'Unnamed device',fn,'nearby-row');
  return b;
}
function nearbyList(list,items,select){
  list.replaceChildren();
  const ordered=[...items].sort((a,b)=>(a.name||'').localeCompare(b.name||'',undefined,{sensitivity:'base'}));
  for(const item of ordered)list.append(nearbyRow(item.name,()=>select(item)));
}
function backTo(fn,text='Back'){$('actions').prepend(button(text,fn,'back'))}
function manualButton(){
  const b=button('Manual setup',()=>connectDialog(socket?(offline?'ble':'wled'):'ha'));
  b.classList.add('manual');
  return b;
}
function connectionChoices(){
  const tiles=node('div','','providers');
  for(const [key,label,detail,symbol,hue,fn] of [
    ['wifi','Wi-Fi','Find nearby devices','connection','blue',wifiPicker],
    ['bluetooth','Bluetooth','Find nearby devices','bluetooth','purple',bluetoothPicker],
    ['speakers','Speakers','Audio & playback','speaker','pink',speakerPicker],
    ['accounts','Accounts','Samsung, Sonos & more','hub','mint',accountPicker]
  ]){
    const tile=choiceRow(label,detail,symbol,hue,fn);
    tile.dataset.choice=key;
    tile.classList.add('outlined');
    tiles.append(tile);
  }
  return tiles;
}
function addPicker(){
  modal('Add a device','<p>How does it connect?</p>');
  pendingType='';
  $('fields').append(profileButton(),connectionChoices());
  shortcutList($('fields'));
  $('actions').append(manualButton());
}
// A laptop may advertise AirPlay or a battery level. Leave it alone.
function isComputer(...values){
  return values.some(value=>/\b(?:mac\s?book(?:\s?(?:pro|air))?\d*|mac\s?(?:mini|pro|studio)\d*|iMac(?:Pro)?\d*|laptop|notebook|chromebook|thinkpad|desktop|computer|pc|surface (?:pro|book|laptop))\b/i.test(String(value||'').replace(/[_-]/g,' ')));
}
// Going back to Wi-Fi during the same search must not start a second
// discovery against the server's single active search slot.
let wifiSearch;
function discoverWifi(session){
  if(wifiSearch&&wifiSearch.session===session)return wifiSearch.request;
  const request=api('device',{action:'discover'}).finally(()=>{
    if(wifiSearch?.request===request)wifiSearch=null;
  });
  wifiSearch={session,request};
  return request;
}
function wifiPicker(){
  pendingType='';
  if(offline){
    modal('Wi-Fi','<p>Open Forma from the desktop app or Start.command to look for devices on your local network.</p>');
    $('fields').append(button('Connect Home Assistant',()=>connectDialog('ha'),'outlined'));
    backTo(addPicker);return;
  }
  modal('Wi-Fi','<p id="discovery" role="status" class="looking">Looking for devices on this network…</p><div id="nearby" class="nearby-list" aria-label="Nearby Wi-Fi devices"></div><small>Choose a device by name. Only devices that advertise a supported service appear.</small><div class="pick-foot"></div>');
  const list=$('nearby'),status=$('discovery');
  $('fields').querySelector('.pick-foot').append(button('Samsung TV',()=>samsungPair(true)),button('Enter an address',addressPicker),button('Use an account',accountPicker));
  const reload=button('Search again',wifiPicker,'outlined');
  reload.disabled=true;
  $('actions').append(reload);backTo(addPicker);
  const session=profile.session;
  const current=()=>!ended&&profile.session===session&&list.isConnected&&dialog.open;
  discoverWifi(session).then(({items})=>{
    if(!current())return;
    items=items.filter(item=>!isComputer(item.name,item.model));
    status.textContent=items.length?'Nearby on your network':'No compatible devices found. Check local network permissions and Wi-Fi.';
    window.formaHome?.discovered(items);
    nearbyList(list,items,reviewLocal);
  }).catch(e=>{if(current())status.textContent=e.message}).finally(()=>{
    if(current()){status.classList.remove('looking');reload.disabled=false}
  });
}
function addressPicker(){
  modal('Find a device','<p>Check one device on your home network for supported lighting, relay or speaker controls.</p><label>Local IP address<input id="address" required inputmode="decimal" placeholder="192.168.1.42"></label>','Identify',async()=>{
    const field=$('address'),address=field.value.trim();
    let result;
    try{result=await api('device',{action:'identify',address})}
    catch(err){
      if(!field.isConnected||!dialog.open)return false;
      if(!err.message.startsWith('No supported API'))throw err;
      modal('What is this device?','<p>Forma couldn’t recognise a supported Wi-Fi service at this address. Choose a type to see other ways to connect. Nothing has been added.</p>');
      $('fields').append(profileButton());
      backTo(addressPicker,'Try another address');
      return false;
    }
    if(field.isConnected&&dialog.open){
      if(isComputer(result.name,result.model))throw Error('This looks like a computer. Nothing was added.');
      reviewLocal({...result,address});
    }
    return false;
  });
  backTo(wifiPicker);
}
function reviewLocal(row){
  pendingType='';
  const {provider,name,address,ref}=row;
  if(provider==='route'){
    modal('Connect over Wi-Fi','<div id="chosen" class="nearby-review"></div><label>Device type<select id="routeType"></select></label><p>This device uses a system audio or casting route. Choose its type, then select the real output.</p>','Continue',()=>{
      const type=$('routeType').value;
      if(!type)throw Error('Choose a device type first.');
      speakerPicker({...row,physicalType:type});
      return false;
    });
    $('chosen').append(node('strong',name,'nearby-selected'));
    options($('routeType'),[['','Choose a type'],...[...typeLibrary.values()].filter(p=>['screen','audio'].includes(p.face)).map(p=>[p.key,p.title])],'');
    backTo(wifiPicker);return;
  }
  if(provider==='pair'){
    modal('Pair with Apple Home','<p>This device needs HomeKit pairing. Use the Home app to scan its setup code, or connect a compatible Home Assistant installation.</p>');
    backTo(wifiPicker);return;
  }
  if(provider==='ha'){
    if(socket)return connectionPanel();
    connectDialog('ha',{url:'http://'+address+':8123'},true);return;
  }
  if(['esp','openhab'].includes(provider))return connectDialog(provider,row,true);
  // Discovery tickets for UPnP expire. Never store them as reusable addresses.
  const remember=!guest&&!ref?'<label class="check"><input id="remember" type="checkbox">Remember address on this profile</label>':'';
  modal('Connect over Wi-Fi','<div id="chosen"></div><p>Only connect hardware you recognise. Local traffic is unencrypted.</p>'+watchChoice+remember,'Connect',async()=>{
    const save=$('remember')?.checked;
    const data={provider,name,address,ref,tls:false,monitor:$('monitor').checked};
    if(await addDirect(data,true)===false)return false;
    if(save&&!ended)rememberLink(data);
  });
  const selected=node('strong',name,'nearby-selected');
  $('chosen').append(selected,node('small',address));
  $('chosen').className='nearby-review';
  backTo(wifiPicker);
}
function bluetoothPicker(){
  pendingType='';
  const supported=!!(navigator.bluetooth?.requestDevice&&window.isSecureContext);
  modal('Bluetooth','<p id="btHelp" role="status"></p><div id="btList" class="nearby-list" aria-label="Nearby Bluetooth devices"></div><div class="pick-foot"></div>',
    supported?'Search for devices':'',async()=>{
      const list=$('btList');
      const device=await selectBluetoothDevice();
      if(list.isConnected&&dialog.open)reviewBluetooth(device);
      return false;
    });
  const list=$('btList'),help=$('btHelp'),items=[];
  const render=()=>{
    if(!list.isConnected||!dialog.open)return;
    nearbyList(list,items,item=>item.audio?reviewBluetoothAudio(item):reviewBluetooth(item.device));
    help.textContent=items.length?'Choose a device by name. Search for devices to add another.':
      supported?'Search for nearby Bluetooth devices. Your browser opens its permission list.':
      'For nearby Bluetooth discovery, open Forma in a compatible Chrome browser.';
  };
  render();
  const foot=$('fields').querySelector('.pick-foot');
  foot.append(button('Speakers & headphones',()=>speakerPicker()));
  if(supported){
    // Remembered permissions are the only Bluetooth devices a browser may list
    // inline without asking again. New discovery is always user initiated.
    if(navigator.bluetooth.getDevices)navigator.bluetooth.getDevices().then(devices=>{
      if(!list.isConnected)return;
      for(const device of devices.filter(d=>!isComputer(d.name)).slice(0,64))
        items.push({name:device.name||'Unnamed Bluetooth device',device});
      render();
    }).catch(()=>{});
    const details=node('details','','bt-name');
    const field=node('input','');
    Object.assign(field,{type:'text',id:'sensorName',placeholder:'First letters of the device name',maxLength:28});
    field.setAttribute('aria-label','Bluetooth name prefix');
    const find=button('Find by name',async()=>{
      const prefix=field.value.trim();
      if(!prefix){field.focus();return}
      find.disabled=true;
      try{
        const device=await selectBluetoothDevice(prefix);
        if(list.isConnected&&dialog.open)reviewBluetooth(device);
      }catch(e){if(list.isConnected)$('error').textContent=e.message}
      finally{find.disabled=false}
    },'outlined');
    field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find.click()}};
    details.append(node('summary','Search by name instead'),node('p','Enter the beginning of the Bluetooth name, including capitals.'),field,find);
    $('fields').append(details);
  }
  if(!offline){
    api('device',{action:'outputs'}).then(({items:outputs})=>{
      if(!list.isConnected)return;
      for(const audio of outputs.filter(x=>x.kind==='Bluetooth'&&!isComputer(x.name)))
        items.push({name:audio.name,audio});
      render();
    }).catch(()=>{});
    if(!supported&&navigator.clipboard?.writeText){
      foot.append(button('Copy address for Chrome',async()=>{
        try{await navigator.clipboard.writeText(location.origin+(guest?'/guest':'/'));notify('Forma address copied.')}
        catch{if(help.isConnected)help.textContent='Open '+location.origin+' in Chrome on this device.'}
      }));
    }
  }
  backTo(addPicker);
}
function reviewBluetooth(device){
  if(isComputer(device.name))throw Error('This looks like a computer. Nothing was added.');
  modal('Connect over Bluetooth','<div id="chosen" class="nearby-review"></div><p>Connect only to a device you recognise. You can choose its device type after connecting.</p><small>Controls depend on the services this device exposes.</small>',
    'Connect',async()=>chooseBluetooth($('chosen'),device));
  $('chosen').append(node('strong',device.name||'Unnamed Bluetooth device','nearby-selected'));
  backTo(bluetoothPicker);
}
function reviewBluetoothAudio(item){
  const audio=item.audio;
  modal('Connect over Bluetooth','<div id="chosen" class="nearby-review"></div><label>Device type<select id="audioType"></select></label><p>Use this already paired audio output for playback. Switching output affects all apps on this Mac.</p>',
    'Connect',async()=>{
      const selected=$('audioType').value,name=audio.name;
      if(!selected)throw Error('Choose a device type first.');
      if(!audio.active&&!confirm('Switch sound for all apps on this Mac to '+name+'?'))return false;
      const panel=$('chosen');
      if(!audio.active)await api('device',{action:'output',output:audio.id,name,confirmed:true});
      if(!ended&&panel.isConnected&&dialog.open)await openPlayer('',name+' · '+typeLabel(selected));
    });
  $('chosen').append(node('strong',audio.name,'nearby-selected'));
  options($('audioType'),[['','Choose a type'],...[...typeLibrary.values()].filter(p=>p.face==='audio').map(p=>[p.key,p.title])],'');
  backTo(bluetoothPicker);
}
function accountPicker(){
  modal('Connect an account',offline?'<p>Use the Forma desktop app for Samsung, Sonos and other vendor accounts.</p>':'<p>Choose the service that already manages your devices.</p>');
  if(!offline)for(const [key,[name,detail,,,,symbol,hue]] of Object.entries(accountTypes)){
    const row=choiceRow(name,detail,symbol,hue,()=>vendorForm(key));
    row.dataset.provider=key;
    $('fields').append(row);
  }
  if(!socket)$('fields').append(choiceRow('Matter','Through your Home Assistant controller','hub','mint',()=>window.formaHome.matter()));
  if(!socket)$('fields').append(choiceRow('Home Assistant','Connect your own home hub','cube','sky',()=>connectDialog('ha')));
  if(!offline)$('fields').append(choiceRow('openHAB','Connect a local home hub','cube','orange',()=>connectDialog('openhab')));
  backTo(addPicker);
}
function vendorForm(provider){
  const [name,,keyLabel,instructions,url]=accountTypes[provider];
  const select=['homeconnect','sonos','govee','switchbot'].includes(provider);
  const tvGuide=provider==='smartthings'?'<details class="tv-setup"><summary>Use a Samsung TV as a hub</summary><p>Sign in to the same Samsung account on your TV and phone. On a supported TV, open SmartThings in Connected Devices, then turn on SmartThings Hub in Settings. Pair your devices in the SmartThings app first. Forma shows linked devices when Samsung reports their parent.</p><a href="https://www.samsung.com/au/support/tv-audio-video/using-smartthings-on-your-samsung-tv/" rel="noopener noreferrer" target="_blank">Samsung setup guide ↗</a></details>':'';
  modal(name,'<p id="vendorHelp"></p>'+tvGuide+
    '<label>'+keyLabel+'<input type="password" autocomplete="off" id="access" spellcheck="false" required maxlength="8192"></label>'+
    (provider==='switchbot'?'<label>Secret<input type="password" id="secret" autocomplete="off" required maxlength="8192"></label>':'')+
    '<label hidden id="pickDevice">Device or group<select id="choice"></select></label>'+watchChoice+
    '<p class="token-note">Sent to this provider through your local Forma app. Keys stay in memory unless you choose to save them.</p>',
    select?'Find devices':'Connect',async()=>{
      const field=$('access'),secret=$('secret'),choice=$('choice');
      const data={provider,saved:!!$('useSaved')?.checked,access:field.value.trim(),secret:secret?.value.trim(),monitor:$('monitor').checked,tls:true};
      if(select && !choice.value){
        const {items}=await api('device',{action:'catalog',...data});
        if(!field.isConnected || !dialog.open || data.saved!==!!$('useSaved')?.checked || data.access!==field.value.trim() || data.secret!==secret?.value.trim())return false;
        options(choice,items.map(d=>[d.id,d.name]),items[0].id);
        $('pickDevice').hidden=false;
        $('actions').querySelector('.primary').textContent='Connect';
        choice.focus();return false;
      }
      const save=!!$('saveKey')?.checked;
      if(await addDirect({...data,choice:choice.value})===false)return false;
      if(save&&!data.saved&&!ended)await saveDeviceKey(data);
      field.value='';if(secret)secret.value='';
    });
  if(provider==='homeconnect'){
    $('monitor').disabled=true;
    $('monitor').parentElement.nextElementSibling.textContent='Home Connect is read-only in Forma.';
  }
  const link=node('a','Setup ↗');Object.assign(link,{target:'_blank',rel:'noopener noreferrer',href:url});
  $('vendorHelp').append(instructions+' ',link);
  const reset=()=>{
    $('choice').replaceChildren();$('pickDevice').hidden=true;
    $('actions').querySelector('.primary').textContent='Find devices';
  };
  if(select)for(const input of $('fields').querySelectorAll('input[type=password]'))input.oninput=reset;
  keyOptions(($('secret')||$('access')).closest('label'),provider,'',select?reset:null);
  backTo(accountPicker);
}
