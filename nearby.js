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
    ['bluetooth','Bluetooth','Sensors & headphones','bluetooth','purple',bluetoothPicker],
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
  $('fields').append(connectionChoices());
  shortcutList($('fields'));
  $('actions').append(manualButton());
}
function wifiPicker(){
  if(offline){
    modal('Wi-Fi','<p>Open Forma from the desktop app or Start.command to look for devices on your local network.</p>');
    $('fields').append(button('Connect Home Assistant',()=>connectDialog('ha'),'outlined'));
    backTo(addPicker);return;
  }
  modal('Wi-Fi','<p id="discovery" role="status" class="looking">Looking for devices on this network…</p><div id="nearby"></div><small>Only compatible devices that announce themselves can appear. Select a result to review it.</small><div class="pick-foot"></div>');
  const list=$('nearby'),status=$('discovery');
  $('fields').querySelector('.pick-foot').append(button('Enter an address',addressPicker),button('Use an account',accountPicker));
  const reload=button('Search again',wifiPicker,'outlined');
  reload.disabled=true;
  $('actions').append(reload);backTo(addPicker);
  api('device',{action:'discover'}).then(({items})=>{
    if(!list.isConnected||!dialog.open)return;
    status.textContent=items.length?'Nearby on your network':'No compatible devices found. Check local network permissions and Wi-Fi.';
    for(const item of items){
      list.append(choiceRow(item.name,item.label+' · '+item.address,item.symbol,'blue',()=>reviewLocal(item)));
    }
  }).catch(e=>{status.textContent=e.message}).finally(()=>{status.classList.remove('looking');reload.disabled=false});
}
function addressPicker(){
  modal('Find a device','<p>Check one device on your home network for supported lighting, relay or speaker controls.</p><label>Local IP address<input id="address" required inputmode="decimal" placeholder="192.168.1.42"></label>','Identify',async()=>{
    const field=$('address'),address=field.value.trim();
    const result=await api('device',{action:'identify',address});
    if(field.isConnected&&dialog.open)reviewLocal({...result,address});
    return false;
  });
  backTo(wifiPicker);
}
function reviewLocal(row){
  const {provider,name,address,ref}=row;
  if(provider==='route')return speakerPicker(row);
  if(provider==='pair'){
    modal('Pair with Apple Home','<p>This device needs HomeKit pairing. Use the Home app to scan its setup code, or connect a compatible Home Assistant installation.</p>');
    backTo(wifiPicker);return;
  }
  if(provider==='ha'){
    if(socket)return connectionPanel();
    connectDialog('ha');$('url').value='http://'+address+':8123';return;
  }
  if(['esp','openhab'].includes(provider))return connectDialog(provider,row);
  modal('Connect over Wi-Fi','<div id="chosen"></div><p>Only connect hardware you recognise. Local traffic is unencrypted.</p>'+watchChoice,'Connect',async()=>{
    await addDirect({provider,name,address,ref,tls:false,monitor:$('monitor').checked});
  });
  const selected=choiceRow(name,names[provider]+' · '+address,row.symbol,'blue',null);
  selected.disabled=true;$('chosen').append(selected);
  backTo(wifiPicker);
}
function bluetoothPicker(){
  const supported=!!(navigator.bluetooth?.requestDevice && window.isSecureContext);
  modal('Bluetooth','<div id="btList"></div><p id="btHelp"></p>',supported?'Choose sensor':'',async()=>chooseBluetooth($('btList')));
  const list=$('btList');
  list.append(choiceRow('Speakers & headphones','Choose a connected audio output','speaker','pink',speakerPicker));
  $('btHelp').textContent=supported?'Choose a nearby Bluetooth LE sensor to read its battery or environmental measurements.':'For Bluetooth LE sensors, open Forma in Chrome on a compatible device and grant Bluetooth permission.';
  if(supported && navigator.bluetooth.getDevices)navigator.bluetooth.getDevices().then(devices=>{
    for(const device of devices.slice(0,16)){
      const b=choiceRow(device.name||'Sensor','Previously allowed · connect','bluetooth','purple',async()=>{
        b.disabled=true;
        try{await chooseBluetooth(list,device);if(list.isConnected)dialog.close()}
        catch(e){if(list.isConnected)$('error').textContent=e.message}
        finally{b.disabled=false}
      });
      list.append(b);
    }
  }).catch(()=>{});
  backTo(addPicker);
}
function accountPicker(){
  modal('Connect an account',offline?'<p>Use the Forma desktop app for Samsung, Sonos and other vendor accounts.</p>':'<p>Choose the service that already manages your devices.</p>');
  if(!offline)for(const [key,[name,detail,,,,symbol,hue]] of Object.entries(accountTypes)){
    const row=choiceRow(name,detail,symbol,hue,()=>vendorForm(key));
    row.dataset.provider=key;
    $('fields').append(row);
  }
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
    '<p class="token-note">Sent to this provider through your local Forma app. Credentials stay in memory for the session.</p>',
    select?'Find devices':'Connect',async()=>{
      const field=$('access'),secret=$('secret'),choice=$('choice');
      const data={provider,access:field.value.trim(),secret:secret?.value.trim(),monitor:$('monitor').checked,tls:true};
      if(select && !choice.value){
        const {items}=await api('device',{action:'catalog',...data});
        if(!field.isConnected || !dialog.open || data.access!==field.value.trim() || data.secret!==secret?.value.trim())return false;
        options(choice,items.map(d=>[d.id,d.name]),items[0].id);
        $('pickDevice').hidden=false;
        $('actions').querySelector('.primary').textContent='Connect';
        choice.focus();return false;
      }
      await addDirect({...data,choice:choice.value});
      field.value='';if(secret)secret.value='';
    });
  if(provider==='homeconnect'){
    $('monitor').disabled=true;
    $('monitor').parentElement.nextElementSibling.textContent='Home Connect is read-only in Forma.';
  }
  const link=node('a','Setup ↗');Object.assign(link,{target:'_blank',rel:'noopener noreferrer',href:url});
  $('vendorHelp').append(instructions+' ',link);
  if(select)for(const input of $('fields').querySelectorAll('input[type=password]'))input.oninput=()=>{
    $('choice').replaceChildren();$('pickDevice').hidden=true;
    $('actions').querySelector('.primary').textContent='Find devices';
  };
  backTo(accountPicker);
}

// Guides show compatible routes only. They do not create devices or contacts.
const deviceGuides=[
  ['tv','TVs','Try Wi-Fi for volume and playback on network TVs. For Samsung controls or a TV hub, use SmartThings.',['wifi','smartthings','ha']],
  ['speaker','Audio','Choose paired headphones, a Wi-Fi speaker or a group on your Sonos account.',['speakers','wifi','sonos','smartthings','ha']],
  ['light','Lights','Search for supported lights on your network or use your existing lighting account.',['wifi','lifx','govee','switchbot','smartthings','ha','openhab']],
  ['oven','Kitchen','Check ovens, cooktops, dishwashers, coffee machines, fridges and freezers. Availability depends on the model.',['smartthings','homeconnect','ha']],
  ['washer','Laundry','See washer and dryer progress. Some running SmartThings cycles can be paused or stopped.',['smartthings','homeconnect','ha']],
  ['climate','Climate','Find fans, thermostats, air conditioners, humidifiers and air quality readings.',['ha','smartthings','switchbot','bluetooth','openhab']],
  ['plug','Power','Find supported plugs, relays, dimmers and energy meters. Check what each switch powers before enabling controls.',['wifi','smartthings','switchbot','govee','ha','openhab']],
  ['sensor','Sensors','Check temperature, humidity, battery, movement and doors. Use a home hub for proprietary wireless sensors.',['bluetooth','wifi','smartthings','switchbot','ha','openhab']],
  ['shade','Shades','Adjust compatible blinds, shades and curtains through Home Assistant. SmartThings can show their status.',['ha','smartthings']],
  ['vacuum','Cleaning','Use Home Assistant to control a compatible vacuum or an appliance account to read its status.',['ha','smartthings','homeconnect']],
  ['hub','Hubs','Connect existing devices through a supported Samsung TV or home hub. Pair accessories in the hub app first.',['smartthings','ha','openhab']]
];
function guideBar(){
  const bar=node('div','','guides');
  const heading=node('h2','Browse by device');
  const list=node('div','','guide-grid');
  for(const [symbol,name,description,choices] of deviceGuides){
    const b=button(name,()=>{
      modal(name,'<p id="routeHelp"></p>');
      $('routeHelp').textContent=description;
      for(const key of choices){
        let tile;
        if(['wifi','speakers','bluetooth'].includes(key)){
          tile=connectionChoices().querySelector('[data-choice="'+key+'"]');
        }else if(['ha','openhab'].includes(key)){
          tile=choiceRow(names[key],key==='ha'?'Home hub':'Local network','hub','sky',()=>key==='ha'&&socket?connectionPanel():connectDialog(key));
        }else{
          const [brand,caption,,,,iconName,hue]=accountTypes[key];
          tile=choiceRow(brand,caption,iconName,hue,()=>vendorForm(key));
        }
        $('fields').append(tile);
      }
    });
    b.insertAdjacentHTML('afterbegin',icon(symbol));list.append(b);
  }
  bar.append(heading,list);return bar;
}
