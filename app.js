'use strict';
const $ = id => document.getElementById(id);
const paths = {
 cube:'M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 pulse:'M2 12h5l3-9 4 18 3-9h5', save:'M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6',
 plus:'M12 4v16M4 12h16',minus:'M4 12h16',undo:'M9 4 3 10l6 6M4 10h10a7 7 0 0 1 7 7',
 redo:'M15 4l6 6-6 6m5-6H10a7 7 0 0 0-7 7',fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 cursor:'M4 3l16 8-7 2-3 7Z',draw:'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
 orbit:'M21 11a9 9 0 1 0-3 8M21 5v6h-6M10 12h4',pan:'M12 2v20M2 12h20M9 5l3-3 3 3m-6 14 3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
 star:'M12 2l3 7 7 .5-5 5 1 7-6-4-6 4 1-7-5-5L9 9Z',
 layers:'M2 8l10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5'
};
function icon(key){
 return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';
}
for(const el of document.querySelectorAll('[data-icon]'))el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon));
function node(tag,text,cls=''){
 const el=document.createElement(tag);
 el.textContent=text;
 el.className=cls;
 return el;
}
function button(text,fn,cls=''){
 const b=node('button',text,cls);
 b.type='button';
 b.onclick=fn;
 return b;
}
function options(select,items,value){
 select.replaceChildren(...items.map(([id,name])=>new Option(name,id)));
 if(items.some(([id])=>id===value))select.value=value;
}
let timer;
function notify(text){
 $('toast').textContent=text;
 $('toast').hidden=false;
 clearTimeout(timer);
 timer=setTimeout(()=>$('toast').hidden=true,3400);
}
const dialog=document.querySelector('dialog');
$('close').onclick=()=>dialog.close();
dialog.onclose=()=>{$('fields').replaceChildren();$('form').onsubmit=null};
function modal(title,html,action,submit){
 $('title').textContent=title;
 $('fields').innerHTML=html;
 $('error').textContent='';
 $('actions').replaceChildren();
 if(action)$('actions').append(node('button',action,'primary'));
 $('form').onsubmit=e=>{
   e.preventDefault();
   try{if(submit && submit()!==false)dialog.close()}
   catch(err){$('error').textContent=err.message}
 };
 dialog.showModal();
}
const colors=['#67e7cc','#7eaaff','#c19aff','#ffba77','#fa8bb1','#cee580'];
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
const key='forma.plan.v1';
let home={floors:[{id:uid(),name:'Ground floor',height:2.8,rooms:[]}]};
function validate(obj){
 const ids=new Set();
 function identity(o){
   if(typeof o.id!=='string'||!/^[0-9]+-[0-9]+$/.test(o.id)||typeof o.name!=='string'||!o.name.trim()||o.name.length>42||ids.has(o.id))throw Error('Invalid name or ID.');
   ids.add(o.id);
 }
 if(!Array.isArray(obj.floors)||!obj.floors.length||obj.floors.length>100)throw Error('A plan needs a storey.');
 for(const f of obj.floors){
   identity(f);
   if(!Number.isFinite(f.height)||f.height<1||f.height>12||!Array.isArray(f.rooms))throw Error('Check storey height.');
   for(const r of f.rooms){
     identity(r);
     if(!colors.includes(r.color)||![r.x,r.y,r.w,r.d].every(v=>Number.isFinite(v)&&Number.isInteger(v*2)&&Math.abs(v)<=500)||r.w<.5||r.d<.5)throw Error('Use half-metre steps within 500 m.');
     if(f.rooms.some(b=>b!==r&&r.x<b.x+b.w&&b.x<r.x+r.w&&r.y<b.y+b.d&&b.y<r.y+r.d))throw Error('Rooms overlap. Move or resize the room.');
   }
 }
 return obj;
}
try{home=validate(JSON.parse(readLocal(key))||home)}
catch{notify('Could not load the saved plan. Check browser storage.')}
let level=0,selected='',mode='draw',stack=false;
const floor=()=>home.floors[level];
const allRooms=()=>home.floors.flatMap(f=>f.rooms);
const historyBack=[],historyNext=[];
const snapshot=()=>JSON.stringify({home,level,selected});
function restore(value){({home,level,selected}=JSON.parse(value))}
function persist(){
 try{saveLocal(key,JSON.stringify(home))}
 catch{notify('Storage unavailable. Export your plan before leaving.')}
 render();
}
function edit(fn){
 const before=snapshot();
 try{fn();validate(home)}
 catch(e){restore(before);throw e}
 historyBack.push(before);
 if(historyBack.length>60)historyBack.shift();
 historyNext.length=0;
 persist();
}
function step(from,to){
 if(!from.length)return;
 to.push(snapshot());restore(from.pop());persist();fit();
}
$('undo').onclick=()=>step(historyBack,historyNext);
$('redo').onclick=()=>step(historyNext,historyBack);
function tab(name){
 for(const b of document.querySelectorAll('[data-tab]')){
   b.setAttribute('aria-pressed',String(b.dataset.tab===name));
   $(b.dataset.tab).hidden=b.dataset.tab!==name;
   b.classList.toggle('active',b.dataset.tab===name);
 }
 if(name==='devices')renderDevices();
 if(name==='plan')draw();
}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>tab(b.dataset.tab);
function setMode(value){
 mode=value;
 if(mode==='draw'||mode==='select')stack=false;
 render();
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>setMode(b.dataset.mode);
$('stack').onclick=()=>{stack=true;setMode('orbit');fit()};
$('single').onclick=()=>{stack=false;setMode('draw');fit()};
function entry(label,active,click,change,color){
 const row=node('div','','entry'+(active?' active':''));
 const main=button(label,click);
 if(color){
   const dot=node('i','');
   dot.style.background=color;
   main.prepend(dot);
 }else main.insertAdjacentHTML('afterbegin',icon('layers'));
 const pencil=button('',change);
 pencil.innerHTML=icon('draw');
 pencil.title='Edit '+label;
 row.append(main,pencil);
 return row;
}
function render(){
 $('levelLabel').textContent=stack?'All levels':floor().name;
 $('summary').replaceChildren();
 const rooms=allRooms();
 const area=rooms.reduce((sum,r)=>sum+r.w*r.d,0);
 for(const [value,title] of [[home.floors.length,'Storeys'],[rooms.length,'Rooms'],[area+' m²','Total area']]){
   const part=node('div',title);
   part.prepend(node('b',value));
   $('summary').append(part);
 }
 $('undo').disabled=!historyBack.length;
 $('redo').disabled=!historyNext.length;
 $('floors').replaceChildren(...home.floors.map((f,i)=>entry(f.name,i===level,()=>{
   level=i;selected='';stack=false;render();fit();
 },()=>floorForm(i))).reverse());
 $('rooms').replaceChildren(...floor().rooms.map(r=>entry(r.name,selected===r.id,()=>{
   selected=r.id;setMode('select');fit();
 },()=>roomForm(r),r.color)));
 if(!floor().rooms.length){
   const empty=node('div','','empty');
   empty.innerHTML=icon('cube');
   empty.append(node('p','Drag on the grid or enter your room measurements.'),button('Add first room',()=>roomForm(),'primary'));
   $('rooms').append(empty);
 }else floor().rooms.forEach((item,i)=>{
   $('rooms').children[i].children[0].append(node('small',item.w*item.d+' m²'));
 });
 const r=floor().rooms.find(x=>x.id===selected);
 $('selection').replaceChildren();
 if(r){
   $('selection').append(node('p',r.w+' × '+r.d+' m  ·  '+r.w*r.d+' m²'),
     button('View devices',()=>{tab('devices');filterRoom(r.id)},'outlined'),
     button('Edit room',()=>roomForm(r)), node('div','','quick'));
   quickControls();
 }
 for(const b of document.querySelectorAll('[data-mode]'))b.classList.toggle('active',b.dataset.mode===mode);
 $('single').classList.toggle('active',!stack);
 $('stack').classList.toggle('active',stack);
 $('hint').textContent={draw:'Drag across the grid to draw a room',orbit:'Drag to rotate the model',pan:'Drag to reposition the view',select:'Drag a room to move it'}[mode];
 canvas.style.cursor={draw:'crosshair',orbit:'grab',select:'pointer',pan:'move'}[mode];
 draw();
}
function removeAction(label,fn){
 $('actions').prepend(button('Delete',()=>{
   if(confirm(label)){edit(fn);dialog.close();fit()}
 },'danger'));
}
document.addEventListener('keydown',e=>{
 if(dialog.open||$('plan').hidden||e.target.matches('input,select,textarea'))return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
   e.preventDefault();$(e.shiftKey?'redo':'undo').click();
 }
 if(e.key==='Escape'){drag=preview=null;selected='';render()}
});
const nameField='<label>Name<input id="name" maxlength="42" required></label>';
function floorForm(i){
 const f=home.floors[i];
 modal(f?'Edit storey':'New storey',nameField+'<label>Ceiling height (m)<input id="height" type="number" min="1" max="12" step=".1" required></label>','Save storey',()=>{
   edit(()=>{
     const data={name:$('name').value.trim(),height:+$('height').value};
     if(f)Object.assign(home.floors[i],data);
     else{
       home.floors.push({...data,id:uid(),rooms:[]});
       level=home.floors.length-1;selected='';
     }
   });
   setMode('draw');fit();
 });
 $('name').value=f?.name??'Level '+home.floors.length;
 $('height').value=f?.height??2.8;
 if(f&&home.floors.length>1)removeAction('Delete this storey and its rooms?',()=>{
   home.floors.splice(i,1);level=0;selected='';
 });
}
$('addFloor').onclick=()=>floorForm();
function roomForm(r={}){
 const number=(id,text,min=-500)=>'<label>'+text+' (m)<input type="number" required id="'+id+'" min="'+min+'" step=".5" max="500"></label>';
 modal(r.id?'Edit room':'New room',nameField+'<div class="row">'+number('w','Width',.5)+number('d','Depth',.5)+'</div><div class="row">'+number('x','X')+number('y','Y')+'</div><label>Floor colour<select id="color"></select></label>','Save room',()=>{
   edit(()=>{
     const data={id:r.id||uid(),name:$('name').value.trim(),color:$('color').value};
     for(const k of ['x','y','w','d'])data[k]=+$(k).value;
     floor().rooms=floor().rooms.filter(a=>a.id!==r.id).concat(data);
     selected=data.id;
   });
   setMode('draw');fit();
 });
 $('name').value=r.name||'';
 $('name').placeholder='Room name';
 $('w').value=r.w??4;$('d').value=r.d??3;
 $('x').value=r.x??Math.max(0,...floor().rooms.map(a=>a.x+a.w));
 $('y').value=r.y??0;
 options($('color'),colors.map((c,i)=>[c,['Mint','Sky','Lilac','Apricot','Rose','Lime'][i]]),r.color||colors[floor().rooms.length%colors.length]);
 if(r.id)removeAction('Delete this room?',()=>{floor().rooms=floor().rooms.filter(a=>a.id!==r.id);selected=''});
}
$('addRoom').onclick=()=>roomForm();
$('backup').onclick=()=>{
 modal('Floor plan files','<p>Export the layout only. Import replaces this layout and can be undone.</p><button type="button" class="outlined" id="export">Export JSON</button><label>Import layout<input type="file" id="file" accept=".json"></label>');
 $('export').onclick=()=>{
   const link=node('a','');
   link.download='forma-plan.json';
   link.href=URL.createObjectURL(new Blob([JSON.stringify(home,null,2)],{type:'application/json'}));
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 };
 $('file').onchange=async e=>{
   const file=e.target.files[0];
   if(!file)return;
   try{
     if(file.size>500000)throw Error('Maximum file size is 500 KB.');
     const data=validate(JSON.parse(await file.text()));
     edit(()=>{home=data;level=0;selected=''});
     dialog.close();fit();
   }catch(err){$('error').textContent=err.message}
 };
};
