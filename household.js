// The household shares a single sign-in. Workspaces keep separate plans and preferences.
function householdPicker(){
  modal('Who’s home?', '<p>Choose a profile to open its rooms and devices.</p><div id="household"></div><small>Switching profiles disconnects live devices. Restricted profiles need a new sign-in to switch.</small>');
  const grid=$('household');
  if(restricted()){
    grid.replaceChildren(node('p','Sign out and sign in with the main account to switch profiles.'));
    $('actions').append(button('Sign out',()=>signOut(),'danger'));return;
  }
  for(const person of profile.people){
    const current=person.id===profile.owner;
    const tile=button('',async()=>{
      if(current){dialog.close();return}
      if(ended || grid.inert)return;
      grid.inert=true;
      try{
        await flush();
        if(dirty || saving)throw Error('Save your changes before switching profiles.');
        if(busy.size)throw Error('Wait for your device commands to finish.');
        if(!grid.isConnected||!dialog.open)return;
        const next=await api('switch',{id:person.id});
        ended=true;disconnect('Profile changed.');
        if((await api('session')).session!==next.session)throw Error('Reload Forma to continue.');
        location.replace('/');
      }catch(e){$('error').textContent=e.message;grid.inert=false}
    },'person');
    tile.dataset.colour=person.colour;
    tile.setAttribute('aria-pressed',String(current));
    const initials=person.name.split('@')[0].split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();
    tile.append(node('span',initials,'portrait'),node('b',person.name),node('small',person.main?'Main profile':current?'Active':'Household'));
    grid.append(tile);
  }
  if(profile.main&&profile.people.length<12){
    const add=button('',()=>editPerson(),'person new-person');
    add.append(node('span','+','portrait'),node('b','Add profile'),node('small','On this device'));
    grid.append(add);
  }
  $('actions').append(button('Sign out',()=>signOut(),'danger'));
  if(profile.main&&profile.people.length>1)$('actions').append(button('Edit profiles',()=>{
    modal('Edit profiles','<p>Select a household profile to review its settings.</p>');
    for(const p of profile.people.slice(1))$('fields').append(button(p.name,()=>editPerson(p),'outlined edit-person'));
    backTo(householdPicker);
  },'outlined'));
}
function editPerson(person=null){
  modal(person?'Edit profile':'New profile','<label>Profile name<input id="personName" maxlength="32" required placeholder="Name"></label><p>Choose a colour</p><div id="peopleColours"></div><small>Profiles have their own plans, favourites and saved keys. They share the main sign-in.</small>',
    person?'Save profile':'Create profile',async()=>{
      const result=await api('people',{id:person?.id,name:$('personName').value,colour:colour,access:$('personAccess')?.value});
      profile.people=result.people;
      if($('personName')&&dialog.open)householdPicker();
      return false;
    });
  $('personName').value=person?.name||'';
  const label=node('label','Device access'),access=node('select','');
  access.id='personAccess';
  options(access,[['control','Full control'],['monitor','Monitor only'],['none','No device connections']],person?.access||'monitor');
  label.append(access);
  if(profile.access)$('fields').append(label,node('small','Restricted profiles must sign out to switch. Saving changes signs this profile out of active sessions.'));
  let colour=person?.colour||'mint';
  for(const tint of ['blue','rose','mint','gold','violet','sky']){
    const opt=button('',()=>{
      colour=tint;
      for(const o of $('peopleColours').children)o.setAttribute('aria-pressed',String(o===opt));
    });
    opt.dataset.colour=tint;
    opt.setAttribute('aria-label',tint);
    opt.setAttribute('aria-pressed',String(tint===colour));
    $('peopleColours').append(opt);
  }
  backTo(householdPicker);
}

function keyMenu(){
  modal('Saved device keys','<p id="keyInfo"></p><div id="keyList"></div><small>Keys stay encrypted in the local database. They are used only when you choose a connection. Removing one leaves the existing connection open until you disconnect.</small>');
  $('keyInfo').textContent=!profile.vault?(profile.provider==='google'?'Google profiles use session-only credentials.':'To save device keys, use the desktop app or install requirements-local.txt and restart.'):
    profile.keys.length?'These connections can reuse a saved key in this profile.':'Tick “Save encrypted key” when connecting a service to keep the key here.';
  for(const entry of profile.keys){
    const label=accountTypes[entry.provider]?.[0]||({ha:'Home Assistant',openhab:'openHAB',samsung:'Samsung TV'})[entry.provider];
    const row=node('div','','key-item'),title=node('span',label);
    if(entry.endpoint)title.append(node('small',entry.endpoint));
    row.append(title,button('Forget',async()=>{
      if(!confirm('Remove this key from '+profile.name+'?'))return;
      try{
        profile.keys=(await api('vault',{action:'forget',provider:entry.provider,address:entry.endpoint,url:entry.endpoint,tls:true})).keys;
        renderDevices();keyMenu();
      }catch(err){$('error').textContent=err.message}
    },'danger'));
    $('keyList').append(row);
  }
  backTo(accountMenu);
}
function hasSavedKey(provider,endpoint=''){
  return profile?.vault&&profile.keys.some(row=>row.provider===provider&&row.endpoint===endpoint);
}
function keyOptions(under,provider,endpoint='',reset=null){
  if(!profile?.vault)return;
  const group=node('div','','vault-options');
  group.id='keyOptions';
  const existing=hasSavedKey(provider,endpoint);
  group.innerHTML=(existing?'<label class="check"><input type="checkbox" id="useSaved" checked>Use saved key</label>':'')+
    '<label class="check"><input type="checkbox" id="saveKey">'+(existing?'Replace encrypted key':'Save encrypted key')+' on this computer</label>';
  under.after(group);
  const refresh=()=>{
    const saved=!!$('useSaved')?.checked;
    for(const field of [$('access'),$('secret'),$('token')].filter(Boolean)){
      field.disabled=saved;
      field.closest('label').hidden=saved;
      if(saved)field.value='';
    }
    $('saveKey').closest('label').hidden=saved;
    if(saved)$('saveKey').checked=false;
    if(reset)reset();
  };
  if(existing)$('useSaved').onchange=refresh;
  refresh();
}
async function saveDeviceKey(data){
  try{
    const {provider,access,secret,url,address,tls}=data;
    profile.keys=(await api('vault',{action:'save',provider,access,secret,url,address,tls})).keys;
    notify('Key saved on this computer.');
  }catch(err){notify('Key not saved. '+err.message)}
}
