const $=id=>document.getElementById(id);
const submit=document.querySelector('#signin .primary');
let signup=false;
function reveal(visible){
  $('password').type=visible?'text':'password';
  $('reveal').textContent=visible?'Hide':'Show';
  $('reveal').setAttribute('aria-pressed',String(visible));
}
$('reveal').onclick=()=>reveal($('password').type==='password');
$('password').onkeyup=e=>{$('caps').hidden=!e.getModifierState('CapsLock')};
$('password').onblur=()=>{$('caps').hidden=true};
$('switch').onclick=()=>{
  signup=!signup;
  document.querySelector('h1').textContent=submit.textContent=signup?'Create account':'Sign in';
  $('switch').textContent=signup?'Sign in':'Create account';
  $('prompt').textContent=signup?'Already registered?':'New to Forma?';
  $('intro').textContent=signup?'Create the main account for this computer. Add household profiles after signing in. There is no password reset.':'Open a profile saved on this computer.';
  $('nameHint').hidden=!signup;
  reveal(false);
  $('password').value='';
  $('password').autocomplete=signup?'new-password':'current-password';
  $('error').textContent='';
  ($('username').value.trim() ? $('password') : $('username')).focus();
};

async function login(path,body){
  if(submit.disabled)return;
  submit.disabled=$('switch').disabled=true;
  const label=submit.textContent;
  submit.textContent=path==='register'?'Creating account…':'Signing in…';
  $('error').textContent='';
  let accepted=false;
  try{
    const response=await fetch('/api/'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},
      cache:'no-store',body:JSON.stringify(body)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Could not sign in.');
    accepted=true;
    // Check that the browser actually kept this server's session before redirecting.
    const check=await fetch('/api/session',{cache:'no-store'});
    if(!check.ok||(await check.json()).session!==result.session){
      throw Error((path==='register'?'Account created. ':'')+'Allow cookies for localhost and sign in again, or continue as guest.');
    }
    if(result.choose){
      history.replaceState(null,'','/#profiles');
      location.reload();
    }else location.replace('/');
  }catch(err){
    $('error').textContent=err instanceof TypeError?'Could not reach Forma. Check that the app is still running.':err.message;
    submit.disabled=$('switch').disabled=false;
    submit.textContent=label;
    if(accepted&&signup){
      const reason=$('error').textContent;
      $('switch').click();
      $('error').textContent=reason;
    }
  }
}

$('signin').onsubmit=e=>{
  e.preventDefault();
  const name=$('username').value.trim(),password=$('password').value;
  if(!name){$('error').textContent='Enter your username or email.';$('username').focus();return}
  if(Array.from(password).length<12){
    $('error').textContent='Your password needs at least 12 characters.';
    $('password').focus();
    return;
  }
  login(signup?'register':'login',{name,password,remember:$('rememberName').checked,resume:$('resumeHere').checked});
};
async function googleButton(){
  const {client,desktop,configured,remembered,resume}=await (await fetch('/api/config')).json();
  $('resumeHere').closest('label').hidden=!resume;
  if(configured){
    $('switch').closest('.join').hidden=true;
    $('intro').textContent='Sign in to open your household profiles.';
  }
  if(remembered&&!$('username').value&&!signup){
    $('username').value=remembered;
    $('rememberName').checked=true;
  }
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

finishLaunch();
