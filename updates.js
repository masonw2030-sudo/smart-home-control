// Finish only after the current screen is ready. Checking GitHub and loading
// optional Google sign-in must never hold up the first view.
window.finishLaunch = (() => {
  const cover=document.getElementById('loading');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Count the minimum from the painted logo, in parallel with loading the view.
  const minimum=cover.querySelector('img').decode().catch(()=>{}).then(()=>new Promise(resolve=>{
    requestAnimationFrame(()=>setTimeout(resolve,3000));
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
  let status=null,running=false,box;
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
  function paint(){
    const available=!!status?.latest;
    if(initial)initial.textContent=available?'Update available':'Updates';
    ref('profile')?.classList.toggle('update-ready',available);
    if(!box?.open)return;
    ref('installed').textContent=status?.current?'Forma '+status.current:'Forma';
    const canManage=signed&&!!profile?.main;
    ref('updateHeadline').textContent=running?'Checking for updates…':status?.error?'Couldn’t check for updates':available?
      'Forma '+status.latest+' is available':status?.checked?'Forma is up to date':'Check for updates';
    ref('updateDescription').textContent=running?'Contacting GitHub for the latest stable release.':status?.error||
      (available?(status.manual?'This version needs a new engine. Download the matching app package. Your saved data stays here.':
        status.count+' changed '+(status.count===1?'file':'files')+' · '+(status.size/1024).toFixed(1)+' KB. '+
        (canManage?'The page will reload after verification. Reconnect your devices afterwards.':'Sign in to the main profile to install.')):
        status?.checked?'Last checked '+new Date(status.checked*1000).toLocaleString():'Find the latest version on GitHub.');
    ref('updateApply').hidden=!available||status.manual||!canManage||!!status.error;
    ref('updateRestore').hidden=!canManage||!status?.base||status.current===status.base;
    ref('updateSettings').hidden=!canManage;
    ref('updateAutomatic').checked=status?.automatic!==false;
    for(const b of box.querySelectorAll('button,input'))b.disabled=running&&b.id!=='exitUpdate';
  }
  async function scan(action){
    if(running)return;
    running=true;paint();
    try{status=await request(action)}catch(err){status={error:err.message}}
    finally{running=false;paint()}
  }
  async function change(action){
    if(running||!profile?.main)return;
    if(action==='restore'&&!confirm('Restore the original interface and reload? Your saved profiles will stay in place.'))return;
    running=true;
    const target=action==='restore'?status.base:status.latest;
    paint();
    ref('exitUpdate').disabled=true;
    box.oncancel=e=>e.preventDefault();
    ref('updateHeadline').textContent='Installing Forma '+target;
    ref('updateDescription').textContent='Verifying files before switching versions…';
    try{
      await flush();
      if(dirty||saving)throw Error('Finish saving your changes before installing.');
      if(busy.size)throw Error('Wait for the current device commands to finish.');
      const result=await request(action,{version:target,session:profile.session});
      if(!result.installed||result.current!==target)throw Error(result.error||'The installation did not complete.');
      const confirmed=await request('status');
      if(confirmed.current!==target)throw Error('Installation could not be confirmed.');
      await flush();
      if(dirty||saving)throw Error('Installed. Finish saving your changes before reloading.');
      location.reload();
    }catch(err){
      running=false;box.oncancel=null;
      ref('exitUpdate').disabled=false;paint();
      ref('updateHeadline').textContent='Update paused';
      ref('updateDescription').textContent=err.message;
    }
  }
  window.openUpdates=()=>{
    if(document.querySelector('dialog[open]'))document.querySelector('dialog[open]').close();
    box=document.createElement('dialog');
    box.id='versionPanel';
    box.innerHTML='<div class="update-nav"><b>Software update</b><button type="button" id="exitUpdate">Done</button></div>'+
      '<div class="version-heading"><img src="mark.svg" width="54" alt=""><div><b id="installed"></b><small>Home control</small></div></div>'+
      '<section><h1 id="updateHeadline"></h1><p role="status" id="updateDescription"></p><button id="updateApply" class="primary" hidden>Install and reload</button>'+
      '<button id="updateScan" class="outlined">Check for updates</button></section>'+
      '<label id="updateSettings" hidden><input type="checkbox" id="updateAutomatic">Check automatically when Forma opens</label>'+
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
      field.disabled=false;paint();
    };
    box.showModal();paint();
    scan('check');
  };
  if(initial)initial.onclick=window.openUpdates;
  scan('auto');
})();
