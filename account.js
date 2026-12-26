// File mode is a standalone notebook. Server mode stores account data in SQLite.
const offline=location.protocol==='file:';
let profile, queue=Promise.resolve(), unsaved=0, failed=false;
const retry=document.getElementById('retry');
const indicator=document.getElementById('saveState');
const account=document.getElementById('profile');
function readLocal(key){
 return offline?localStorage.getItem(key):profile.data[key];
}
function saveLocal(key,value){
 if(offline){localStorage.setItem(key,value);return}
 profile.data[key]=value;
 enqueueSave();
}
function enqueueSave(){
 unsaved++;
 indicator.textContent='Saving…';
 queue=queue.then(async()=>{
   if(failed)return;
   const response=await fetch('/api/home',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(profile)
   });
   const result=await response.json();
   if(!response.ok)throw Error(result.error);
   profile.version=result.version;
   unsaved--;
   if(!unsaved)indicator.textContent='Saved on device';
 }).catch(err=>{
   retry.hidden=false;
   failed=true;
   indicator.className='failed';
   indicator.textContent='Unsaved · '+err.message;
 });
}
retry.onclick=()=>{
 // Reuse the current revision. A newer save from another tab must win.
 failed=false;
 unsaved=0;
 retry.hidden=true;
 indicator.className='';
 enqueueSave();
};
window.addEventListener('beforeunload',e=>{
 if(unsaved){e.preventDefault();e.returnValue=true}
});
async function start(){
 if(!offline){
   const response=await fetch('/api/home',{cache:'no-store'});
   if(!response.ok)throw Error('Start python3 server.py and open http://localhost:8050');
   profile=await response.json();
   account.hidden=false;
   account.textContent=profile.name.slice(0,1);
   account.title=profile.name+' · Sign out';
   indicator.textContent='On this device';
   account.onclick=async()=>{
     await queue;
     if(unsaved&&!confirm('Unsaved changes will be lost. Sign out?'))return;
     try{
     const result=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session:profile.session})});
     if(result.ok||result.status===401){unsaved=0;location.replace('/')}
     else throw Error();
     }catch{alert('Unable to sign out. Check that Forma is running and try again.')}
   };
   async function checkSession(){
     try{
       const response=await fetch('/api/home',{cache:'no-store'});
       if(response.status===401||(response.ok&&(await response.json()).session!==profile.session)){
         if(typeof disconnect==='function')disconnect('Account session ended.');
         if(!unsaved)location.replace('/');
         else{
           indicator.className='failed';
           indicator.textContent='Session ended. Export your plan and reload.';
         }
       }
     }catch{indicator.textContent='Cannot reach local server'}
   }
   window.addEventListener('focus',checkSession);
   setInterval(checkSession,60000);
   window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 }else indicator.textContent='Local file · no account';
 for(const src of ['app.js','model.js','devices.js']){
   await new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.src=src;
     script.onload=resolve;
     script.onerror=()=>reject(Error('Unable to load '+src));
     document.body.append(script);
   });
 }
}
start().catch(err=>{indicator.className='failed';indicator.textContent=err.message});
