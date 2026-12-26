const $=id=>document.getElementById(id);
let signup=false;
$('reveal').onclick=()=>{
 const visible=$('password').type==='password';
 $('password').type=visible?'text':'password';
 $('reveal').textContent=visible?'Hide':'Show';
 $('reveal').setAttribute('aria-pressed',String(visible));
};
$('switch').onclick=()=>{
 signup=!signup;
 document.querySelector('h1').textContent=document.querySelector('.primary').textContent=signup?'Create account':'Sign in';
 $('switch').textContent=signup?'Sign in':'Create account';
 $('prompt').textContent=signup?'Already registered?':'New to Forma?';
 $('intro').textContent=signup?'Choose a username and a password you can remember. There is no password reset.':'Open a profile saved on this computer.';
 $('password').value='';
 $('password').autocomplete=signup?'new-password':'current-password';
 $('error').textContent='';
};
async function login(path,body){
 const submit=document.querySelector('.primary');
 if(submit.disabled)return;
 submit.disabled=true;
 $('switch').disabled=true;
 $('error').textContent='';
 try{
   const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!response.ok)throw Error((await response.json()).error);
   location.replace('/');
 }catch(err){$('error').textContent=err.message;submit.disabled=false;$('switch').disabled=false}
}
$('signin').onsubmit=e=>{
 e.preventDefault();
 login(signup?'register':'login',{name:$('username').value.trim(),password:$('password').value});
};
async function googleButton(){
 const {client,desktop}=await (await fetch('/api/config')).json();
 if(desktop)setInterval(()=>fetch("/api/config").catch(()=>{}),45000);
 if(!client)return;
 const script=document.createElement('script');
 script.src='https://accounts.google.com/gsi/client';
 script.onload=()=>{
   google.accounts.id.initialize({client_id:client,callback:({credential})=>login('google',{credential})});
   google.accounts.id.renderButton($('google'),{theme:'outline',size:'large'});
 };
 script.onerror=()=>$('error').textContent='Google unavailable. Local sign-in still works.';
 document.head.append(script);
}
googleButton().catch(()=>$('error').textContent='Could not load sign-in options.');
