// Local files keep their own notebook. Server mode talks only to the current origin.
const offline = location.protocol === 'file:';
const guest = !offline && location.pathname === '/guest';
const guestHeaders = () => guest && profile?.guestKey ? {'X-Forma-Guest':profile.guestKey} : {};
const indicator = document.getElementById('saveState');
const retry = document.getElementById('retry');
const account = document.getElementById('profile');
const localPending = new Map();
let profile, ended = false, saving, dirty = false, saveError = null;
const readLocal = key => offline ? localStorage.getItem(key) : profile.data[key];

function saveStatus(message, error = false) {
  indicator.classList.toggle('failed', error);
  indicator.textContent = message;
  retry.hidden = !error || ended;
}

async function api(path, data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), data?.provider==='samsung'?45000:15000);
  try {
    const response = await fetch('/api/' + path, {
      cache:'no-store', signal:controller.signal, credentials:guest?'omit':'same-origin',
      headers:{...guestHeaders(), ...(data ? {'Content-Type':'application/json'} : {})},
      ...(data ? {
        method:'POST', body:JSON.stringify({...data, session:profile?.session})
      } : {})
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(Error(result.error || 'Request failed.'), {status:response.status});
    return result;
  } catch (err) {
    if (!err.status) throw Error('Could not reach Forma. Check the local server.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Coalesce rapid edits without acknowledging a revision until SQLite commits it.
function flush() {
  if(!dirty)window.formaHome?.flushHistory?.();
  if (guest || saving || !dirty || ended || saveError) return saving;
  saving = Promise.resolve().then(async () => {
    saveStatus('Saving…');
    while (dirty && !ended) {
      dirty = false;
      if (offline) {
        for (const [key,value] of localPending) {
          localStorage.setItem(key,value);
          localPending.delete(key);
        }
      } else {
        const ack = await api('home', {data:profile.data, version:profile.version});
        profile.version = ack.version;
      }
    }
    if (!ended) saveStatus(offline ? 'Saved in this browser' : 'Saved on device');
  }).catch(err => {
    dirty = true;
    saveError = err;
    if (err.status === 401) return endSession();
    saveStatus('Unsaved · ' + err.message, true);
  }).finally(() => {
    saving = null;
    if (dirty && !saveError && !ended) flush();
  });
  return saving;
}

function saveLocal(key, value) {
  if (ended) return;
  if (guest) {profile.data[key]=value;return}
  if (offline) localPending.set(key,value);
  else profile.data[key] = value;
  dirty = true;
  flush();
}

retry.onclick = async () => {
  if (!saveError) return;
  if (saveError.status === 409) {
    modal('A newer version exists',
      '<p>Another tab saved this profile. Download this layout before reloading to preserve your edits. Device assignments are not included in the download.</p>',
      'Reload saved version', () => { dirty = false; location.reload() });
    $('actions').prepend(button('Download layout', exportLayout, 'outlined'));
    return;
  }
  saveError = null;
  await flush();
};

window.addEventListener('beforeunload', e => {
  if (dirty || saving) { e.preventDefault(); e.returnValue = true }
});

function endSession() {
  if (ended) return;
  ended = true;
  if (typeof disconnect === 'function') disconnect('Signed out.');
  if (!dirty && !saving) return location.replace('/');
  saveStatus('Session ended', true);
  document.querySelector('dialog[open]')?.close();
  document.querySelectorAll('body > :not(dialog)').forEach(el => el.hidden = true);
  const locked = document.createElement('dialog');
  locked.innerHTML = '<h1>Session ended</h1><p>This tab has unsaved edits. Sign in to the original profile in a new tab, then return here to download your layout.</p>';
  const message=node('p','');
  message.setAttribute('role','alert');
  const recover=button('Download layout',async()=>{
    recover.disabled=true;
    try{
      const current=await api('home');
      if(current.owner!==profile.owner||!current.owner){
        message.textContent='Sign in to the original profile first.';
        return;
      }
      exportLayout();
      message.textContent='Layout downloaded. You can close this tab.';
    }catch{message.textContent='Sign in to the original profile and try again.'}
    finally{recover.disabled=false}
  },'outlined');
  locked.oncancel = e => e.preventDefault();
  locked.append(button('Open sign-in',()=>window.open('/','_blank','noopener'),'primary'),recover,message,
    button('Discard unsaved changes',()=>{
      if(!confirm('Discard the unsaved changes in this tab?'))return;
      dirty=false;saving=null;location.replace('/');
    },'danger'));
  document.body.append(locked);
  locked.showModal();
}

async function checkSession() {
  if (ended || offline || !profile) return;
  const current = profile.session;
  try {
    const remote = await api('session');
    if (current === profile.session && remote.session !== current) endSession();
  } catch (err) {
    const expired=Date.now()>=profile.expires*1000 ||
      (profile.idle && Date.now()-lastInteraction>=profile.idle*60000);
    if ((err.status === 401 || expired) && current === profile.session) endSession();
  }
}

async function signOut(quit=false) {
  if(quit===true&&!confirm('Quit Forma and end all sessions in this app?'))return;
  await flush();
  if (dirty && !confirm('Sign out and discard unsaved edits?')) return;
  try {
    await api(quit===true?'quit':'logout', {});
    dirty = false;
    ended = true;
    if(quit===true){
      disconnect('Forma closed.');
      dialog.close();
      document.body.replaceChildren(node('p','Forma has quit. You can close this tab.','page'));
      return;
    }
    location.replace('/');
  } catch (err) {
    if (err.status === 401) endSession();
    else $('error').textContent = err.message;
  }
}

function guestMenu() {
  modal('Guest mode','<p>Changes stay in this tab. Reloading, leaving or closing it clears your layout, favourites and connections. Device commands still affect real equipment.</p>',
    'Leave guest mode',async()=>{
      try{await api('logout',{})}finally{endSession()}
    });
  $('actions').prepend(button('Updates',openUpdates,'outlined'));
}

function releaseGuest(){
  if(ended || !profile?.guestKey)return;
  ended=true;
  fetch('/api/logout',{method:'POST',credentials:'omit',keepalive:true,
    headers:{...guestHeaders(),'Content-Type':'application/json'},
    body:JSON.stringify({session:profile.session})}).catch(()=>{});
  if(typeof disconnect==='function')disconnect('Guest session ended.');
}

function accountMenu() {
  modal('Your profile', '<p id="identity"></p><p id="method"></p><div class="accountActions"></div>');
  $('identity').textContent = profile.name;
  $('method').textContent = (profile.provider === 'local' ? 'Local account' : 'Google sign-in') +
    ' · Data stored on this computer';
  const list = document.querySelector('.accountActions');
  list.append(button('Household profiles', householdPicker, 'outlined'));
  if(!restricted())list.append(button('Saved device keys', keyMenu, 'outlined'));
  if(!restricted())list.append(button('Security & sign-in', securityDialog, 'outlined'));
  list.append(button(account.classList.contains('update-ready')?'Updates · New version':'Updates',openUpdates,'outlined'));
  list.append(button('Layout history', showRevisions, 'outlined'));
  if (profile.main && profile.provider === 'local') list.append(button('Change password', passwordDialog, 'outlined'));
  const exit = button('Sign out', () => signOut(), 'danger');
  exit.id = 'signOut';
  list.append(exit);
  if(profile.desktop)list.append(button('Quit Forma',()=>signOut(true),'danger'));
}

function securityDialog() {
  modal('Security & sign-in', `
    <p id="providerInfo"></p>
    <label>Sign out after inactivity<select id="idle">
      <option value="0">Session limit only (12 hours)</option>
      <option value="5">5 minutes</option><option value="15">15 minutes</option>
      <option value="30">30 minutes</option><option value="60">1 hour</option>
    </select></label>
    <p>Automatic sign-out disconnects controls. Background sensor updates do not count as interaction.</p>
    <small>Connections end on sign-out. Optional encrypted keys stay on this computer. Your plan and preferences are saved locally in SQLite. Protect this computer and its backups.</small>`,
    'Save settings',async()=>{
      const result=await api('idle',{minutes:Number($('idle').value)});
      profile.idle=result.idle;
      notify('Sign-in preferences saved.');
    });
  $('providerInfo').textContent=profile.name+' · '+profile.provider+' · Session ends by '+
    new Date(profile.expires*1000).toLocaleString();
  $('idle').value=profile.idle;
}
let lastActive=0, lastInteraction=Date.now();
function markActive(e) {
  if(ended || !e.isTrusted)return;
  lastInteraction=Date.now();
  if(Date.now()-lastActive<15000)return;
  lastActive=Date.now();
  api('active',{}).catch(err=>{if(err.status===401)checkSession()});
}

function passwordDialog() {
  modal('Change password', `
    <p>Other sessions for this account will be signed out.</p>
    <label>Current password<input type="password" id="current" autocomplete="current-password" maxlength="256" required></label>
    <label>New password<input type="password" id="replacement" autocomplete="new-password" minlength="12" maxlength="256" placeholder="At least 12 characters" required></label>
    <label>Confirm new password<input type="password" id="repeat" autocomplete="new-password" minlength="12" maxlength="256" required></label>`, 'Update password', async () => {
    const newPassword = $('replacement').value;
    if (newPassword !== $('repeat').value) throw Error('The two new passwords must match.');
    await flush();
    if (dirty) throw Error('Resolve unsaved edits before changing your password.');
    const result = await api('password', {password:$('current').value,newPassword});
    Object.assign(profile,result);
    disconnect('Password changed. Other sessions signed out. Reconnect your devices.');
  });
}

async function showRevisions() {
  modal('Layout history', '<p>Restore an earlier layout. You can undo the change. Device preferences stay as they are.</p><div id="versions" role="status">Loading…</div>');
  const list = $('versions');
  try {
    await flush();
    if (dirty) throw Error('Resolve unsaved changes before restoring a layout.');
    const {items} = await api('revisions', {});
    list.textContent = items.length ? '' : 'Earlier versions will appear after your next layout edit.';
    for (const item of items) {
      const line = node('div','','row version');
      const info = node('div',new Date(item.saved*1000).toLocaleString());
      info.append(node('small', 'Revision ' + item.version + ' · ' + item.floors + ' levels · ' + item.rooms + ' rooms'));
      const restore = button('Restore', async () => {
        restore.disabled = true;
        try {
          const response = await api('revision',{version:item.version});
          if (!dialog.open || !list.isConnected) return;
          importLayout(response.layout);
          dialog.close();
          notify('Earlier layout restored.');
        } catch (err) {
          if (list.isConnected) $('error').textContent = err.message;
          restore.disabled = false;
        }
      },'outlined');
      line.append(info,restore);
      list.append(line);
    }
  } catch (err) {list.textContent = err.message}
}

async function start() {
  if (!offline) {
    if(guest){
      profile = {...await api('guest',{}),data:Object.create(null)};
      document.body.classList.add('guest-mode');
      account.classList.add('guest');
      account.textContent='Guest';
      account.title='Guest mode · no saving';
      account.setAttribute('aria-label',account.title);
      account.onclick=guestMenu;
      document.getElementById('backup').hidden=true;
      indicator.classList.add('temporary');
      saveStatus('Guest · changes won’t be saved');
      window.addEventListener('pagehide',releaseGuest);
    }else{
      profile = await api('home');
      account.textContent = profile.name.slice(0,1);
      account.title = profile.name + ' · Your profile';
      account.onclick = accountMenu;
      saveStatus('On this device');
    }
    account.hidden = false;
    window.addEventListener('focus',checkSession);
    for(const event of ['pointerdown','keydown','wheel'])window.addEventListener(event,markActive,{passive:true});
    document.addEventListener('visibilitychange', () => {if (!document.hidden) checkSession()});
    setInterval(checkSession,15000);
    window.addEventListener('pageshow', e => {if (e.persisted) location.reload()});
  } else saveStatus('Local file · no account');
  const scripts=['app.js','surfaces.js','model.js','studio.js','controls.js','bluetooth.js','audio.js','nearby.js','catalogue.js','panels.js','household.js','devices.js'];
  await Promise.all(scripts.map(src => {
    return new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.async = false;
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(Error('Unable to load ' + src));
      document.body.append(script);
    });
  }));
  await finishLaunch();
  if(!guest&&!offline&&location.hash==='#profiles'){
    history.replaceState(null,'','/');
    householdPicker();
  }
  if(!guest&&!offline)window.startUpdateChecks?.();
}

start().catch(err => {
  if (err.status === 401) return location.replace('/');
  finishLaunch(err.message || 'Unable to open your home.');
});
