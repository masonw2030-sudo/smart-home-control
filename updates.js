// Finish only after the current screen is ready. Checking GitHub and loading
// optional Google sign-in must never hold up the first view.
window.finishLaunch = (() => {
  const cover=document.getElementById('loading');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A short transition while the profile and scripts load in parallel.
  const minimum=cover.querySelector('img').decode().catch(()=>{}).then(()=>new Promise(resolve=>{
    requestAnimationFrame(()=>setTimeout(resolve,reduced?0:320));
  }));
  return async error=>{
    await minimum;
    if(error){
      cover.classList.add('failed');
      document.getElementById('launchStatus').textContent=error;
      return;
    }
    document.body.classList.remove('booting');
    if(reduced){cover.remove();return}
    cover.classList.add('leaving');
    setTimeout(()=>cover.remove(),240);
  };
})();

// Check privately through localhost. Neither this page nor GitHub receives any saved device data.
(() => {
  if(location.protocol!=='http:')return;
  const start=document.querySelector('#signin');
  const guestPage=location.pathname==='/guest';
  const signed=!start&&!guestPage;
  let status=null,running=false,box,ready=false,retryTimer,recheck;
  const ref=id=>document.getElementById(id);
  const initial=ref('checkUpdates');
  async function request(action,options={}){
    const response=await fetch('/api/updates',{method:'POST',headers:{'Content-Type':'application/json'},
      cache:'no-store',credentials:guestPage?'omit':'same-origin',
      body:JSON.stringify({action,...options})});
    const value=await response.json();
    if(!response.ok)throw Error(value.error||'Check failed.');
    return value;
  }
  // The installed 2.2 engine can verify and swap only the original UI files.
  // Native changes require an explicit OS hand-off, never an executable in a UI patch.
  const releases='https://github.com/masonw2030-sudo/smart-home-control/releases/';
  function transferSize(bytes){
    if(bytes<1024*1024)return (bytes/1024).toFixed(1)+' KiB';
    if(bytes<1024**3)return (bytes/1024**2).toFixed(1)+' MiB';
    return (bytes/1024**3).toFixed(2)+' GiB';
  }
  function engineOptions(canManage){
    const area=ref('engineOptions');
    area.replaceChildren();
    area.hidden=true;
    if(!canManage||running||!status?.current)return;
    // Older engines can only install interface files. Use a visible,
    // user-approved native handoff, never execute a downloaded program here.
    if(!status.streaming){
      const platform=navigator.userAgentData?.platform||navigator.platform||'';
      const kind=!profile.desktop?'Portable':/Mac/i.test(platform)?'Mac':/Win/i.test(platform)?'Windows':'';
      const compatible=kind&&status.base==='2.4.0';
      area.hidden=false;
      const title=document.createElement('b');
      title.textContent='Enable larger updates';
      const help=document.createElement('p');
      help.textContent=compatible?
        'One-time '+kind+' engine patch for Forma 2.4. Back up ~/.forma and quit Forma before running the patch. It requires Python 3.11 or later.':
        'Install a complete 2.4.2 app once to enable larger updates. Back up ~/.forma and quit Forma before switching.';
      const details=document.createElement('a');
      details.target='_blank';details.rel='noopener noreferrer';
      details.href=releases+'tag/v2.4.2';
      details.textContent='Downloads, instructions and checksums ↗';
      area.append(title,help);
      if(compatible){
        const patch=document.createElement('a');
        patch.href=releases+'download/v2.4.2/Forma-'+kind+'-Patch.zip';
        patch.textContent='Get '+kind+' patch ↗';
        patch.target='_blank';patch.rel='noopener noreferrer';
        area.append(patch,document.createElement('br'));
      }
      area.append(details);
      return;
    }
    const needed=status.manual&&status.latest;
    if(!needed)return;
    area.hidden=false;
    const open=document.createElement('a');
    open.target='_blank';open.rel='noopener noreferrer';
    open.href=releases+'latest';
    open.textContent='View app updates ↗';
    area.append(open);
  }
  // Required maintenance is scoped to verified, compatible 2.4 fixes.
  // Other release lines and native packages keep their existing controls.
  const maintenance=v=>/^2[.]4[.][0-9]+$/.test(v||'');
  const required=()=>maintenance(status?.latest)&&!status.manual;
  function paint(){
    const available=!!status?.latest;
    if(initial)initial.textContent=available?'Update available':'Updates';
    ref('profile')?.classList.toggle('update-ready',available);
    if(!box?.open)return;
    ref('installed').textContent=status?.current?'Forma '+status.current:'Forma';
    const canManage=signed&&!!profile?.main;
    engineOptions(canManage);
    ref('updateHeadline').textContent=running?'Checking for updates…':status?.error?'Couldn’t check for updates':available?
      'Forma '+status.latest+(required()?' is required':' is available'):status?.checked?'Forma is up to date':'Check for updates';
    ref('updateDescription').textContent=running?'Contacting GitHub for the latest stable release.':status?.error||
      (available?(status.manual?'Open the app update options below. Local profiles stay in place.':
        status.count+' changed '+(status.count===1?'file':'files')+' · '+transferSize(status.size)+'. '+
        (canManage?((required()||status.automatic)?'Forma will install automatically when it is safe.':'The page will reload after verification.')+' Reconnect your devices afterwards.':'Sign in to the main profile to install.')):
        status?.checked?'Last checked '+new Date(status.checked*1000).toLocaleString():'Find the latest version on GitHub.');
    ref('updateApply').hidden=!available||status.manual||!canManage||!!status.error;
    ref('updateRestore').hidden=maintenance(status?.current)||required()||!canManage||!status?.base||status.current===status.base;
    ref('updateSettings').hidden=!canManage;
    ref('updateAutomatic').checked=status?.automatic!==false;
    for(const b of box.querySelectorAll('button,input'))b.disabled=running&&b.id!=='exitUpdate';
  }
  async function scan(action){
    if(running)return;
    running=true;paint();
    try{
      status=await request(action);
      // Engines with manual mode skip 'auto' entirely. A main-profile check
      // still discovers mandatory fixes without changing the saved setting.
      if(action==='auto'&&signed&&ready&&profile.main&&status.automatic===false&&
         Date.now()/1000-(status.checked||0)>=600)status=await request('check');
    }catch(err){status={error:err.message}}
    finally{
      running=false;paint();maybeInstall();
      clearTimeout(recheck);
      if(signed&&ready&&profile.main&&status?.error)
        recheck=setTimeout(()=>{if(!ended&&!document.hidden)scan('check')},60000);
    }
  }
  function maybeInstall(){
    clearTimeout(retryTimer);
    if(!ready||!signed||!profile?.main||ended||running||(!required()&&!status?.automatic)||
       !status.latest||status.manual||status.error)return;
    // Don't overwrite a form in progress, interrupt a device command or lose unsaved data.
    const active=document.querySelector('dialog[open]');
    if((active&&active!==box)||busy.size||dirty||saving||document.hidden){
      retryTimer=setTimeout(maybeInstall,2000);
      return;
    }
    if(!box?.open)showUpdates(false);
    void change('install');
  }
  async function change(action){
    if(running||!profile?.main)return;
    if(action==='restore'&&(maintenance(status?.current)||required()))return;
    if(action==='restore'&&!confirm('Restore the original interface and turn off automatic updates? Your saved profiles will stay in place.'))return;
    running=true;
    const target=action==='restore'?status.base:status.latest;
    paint();
    ref('exitUpdate').disabled=true;
    if(required())ref('exitUpdate').hidden=true;
    box.oncancel=e=>e.preventDefault();
    ref('updateHeadline').textContent='Installing Forma '+target;
    ref('updateDescription').textContent='Verifying files before switching versions…';
    try{
      await flush();
      if(dirty||saving)throw Error('Finish saving your changes before installing.');
      if(busy.size)throw Error('Wait for the current device commands to finish.');
      if(action==='restore'){
        const settings=await request('settings',{automatic:false,session:profile.session});
        if(settings.automatic!==false)throw Error(settings.error||'Could not pause automatic updates.');
      }
      const result=await request(action,{version:target,session:profile.session});
      if(!result.installed||result.current!==target)throw Error(result.error||'The installation did not complete.');
      const confirmed=await request('status');
      if(confirmed.current!==target)throw Error('Installation could not be confirmed.');
      await flush();
      if(dirty||saving)throw Error('Installed. Finish saving your changes before reloading.');
      location.reload();
    }catch(err){
      running=false;status={...status,error:err.message};box.oncancel=null;
      ref('exitUpdate').hidden=false;
      ref('exitUpdate').disabled=false;paint();
      if(required()&&!ended){
        clearTimeout(recheck);
        recheck=setTimeout(()=>{if(!ended&&!document.hidden)scan('check')},60000);
      }
      ref('updateHeadline').textContent='Update paused';
      ref('updateDescription').textContent=err.message;
    }
  }
  function showUpdates(check=true){
    if(document.querySelector('dialog[open]'))document.querySelector('dialog[open]').close();
    box=document.createElement('dialog');
    box.id='versionPanel';
    box.innerHTML='<div class="update-nav"><b>Software update</b><button type="button" id="exitUpdate">Done</button></div>'+
      '<div class="version-heading"><img src="mark.svg" width="54" alt=""><div><b id="installed"></b><small>Home control</small></div></div>'+
      '<section><h1 id="updateHeadline"></h1><p role="status" id="updateDescription"></p><button id="updateApply" class="primary" hidden>Install and reload</button>'+
      '<button id="updateScan" class="outlined">Check for updates</button></section>'+
      '<section id="engineOptions" hidden></section>'+
      '<label id="updateSettings" hidden><input type="checkbox" id="updateAutomatic">Auto-install optional updates. Compatible 2.4 fixes are required and checked automatically.</label>'+
      '<p class="update-foot">Checks use GitHub. No account, home or device details are sent. Forma keeps your original installation.</p>'+
      '<a href="https://github.com/masonw2030-sudo/smart-home-control/releases/latest" target="_blank" rel="noopener noreferrer">View releases ↗</a>'+
      '<button id="updateRestore" hidden>Restore bundled interface</button>';
    document.body.append(box);
    const current=box;
    current.onclose=()=>current.remove();
    ref('exitUpdate').onclick=()=>current.close();
    ref('updateScan').onclick=()=>scan('check');
    ref('updateApply').onclick=()=>change('install');
    ref('updateRestore').onclick=()=>change('restore');
    ref('updateAutomatic').onchange=async e=>{
      const field=e.target;
      field.disabled=true;
      try{status=await request('settings',{automatic:field.checked,session:profile.session})}
      catch(err){status={...status,error:err.message}}
      field.disabled=false;paint();if(field.checked)scan('auto');
    };
    box.showModal();paint();
    if(check)scan('check');
  }
  window.openUpdates=()=>showUpdates();
  if(initial)initial.onclick=window.openUpdates;
  if(signed){
    window.startUpdateChecks=()=>{
      if(ready)return;
      ready=true;
      scan('auto');
      setInterval(()=>{if(!ended&&!document.hidden)scan('auto')},600000);
      window.addEventListener('online',()=>{if(!ended&&status?.error)scan('check')});
      document.addEventListener('visibilitychange',()=>{
        if(!document.hidden&&!ended&&Date.now()/1000-(status?.checked||0)>=600)scan('auto');
      });
    };
  }else scan('auto');
})();
