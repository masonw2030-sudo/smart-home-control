'use strict';
const $ = id => document.getElementById(id);
const paths = {
 home23:'M2 11 12 3l10 8m-17-1v11h5v-7h4v7h5V10',
 tune:'M3 6h4m4 0h10M3 18h10m4 0h4M9 3v6m6 6v6M3 12h18',
 floor:'M2 12 12 6l10 6-10 6z',
 cube:'M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10',
 list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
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
dialog.onclose=()=>{
 if(dialog.open)return;
 $('fields').replaceChildren();
 $('form').onsubmit=null;
};
function modal(title,html,action,submit){
 $('title').textContent=title;
 $('fields').innerHTML=html;
 $('error').textContent='';
 $('actions').replaceChildren();
 const confirmButton=node('button',action||'','primary');
 if(action)$('actions').append(confirmButton);
 $('form').onsubmit=async e=>{
   e.preventDefault();
   if(!submit||confirmButton.disabled)return;
   confirmButton.disabled=true;
   try{
     if(await submit()!==false&&confirmButton.isConnected)dialog.close();
   }catch(err){
     if(confirmButton.isConnected)$('error').textContent=err.message;
   }finally{ confirmButton.disabled=false }
 };
 if(!dialog.open)dialog.showModal();
 $('fields').querySelector('input:not([type="file"]),select')?.focus();
}
const colors=['#84afff','#7ad5bc','#c29df2','#f4be80','#f2a1b8','#bdcf83','#a0afc4'];
const accents={Blue:'#0669d0',Violet:'#7043c6',Teal:'#04756f',Rose:'#b32c59',Clay:'#a44a22',Graphite:'#2c3954'};
const defaults={name:'My home',accent:'Blue',snap:.5,grid:true,labels:'Name',walls:'Full',gap:0};
const settings=()=>({...defaults,...home.view});
const metres=n=>Math.round(n*100)/100;
// Work in whole decimetres so negative coordinates and shared boundaries
// round identically even when a binary sum is slightly below its midpoint.
const gridValue=(n,size=settings().snap)=>metres(Math.round(metres(n*10)/(size*10))*size);
const onGrid=r=>['x','y','w','d'].every(k=>gridValue(r[k])===r[k]);
$('alignRooms').onclick=()=>{
 const spacing=settings().snap;
 if(!confirm('Round room edges on this storey to the nearest '+spacing+' m? This can change dimensions. You can undo it.'))return;
 try{
   edit(()=>{
     for(const r of floor().rooms){
       const x=gridValue(r.x),y=gridValue(r.y);
       r.w=Math.max(spacing,.5,metres(gridValue(r.x+r.w)-x));
       r.d=Math.max(spacing,.5,metres(gridValue(r.y+r.d)-y));
       r.x=x;r.y=y;
     }
   });
   fit();notify('Rooms aligned to the '+spacing+' m grid.');
 }catch(err){notify('Plan unchanged. '+err.message)}
};
function swatches(el,entries,current,choose){
 for(const [name,value] of entries){
   const b=button('',()=>{
     for(const sibling of el.children)sibling.setAttribute('aria-pressed',String(sibling===b));
     choose(value);
   });
   b.title=name;
   b.setAttribute('aria-label',name);
   b.style.background=value;
   b.setAttribute('aria-pressed',String(current===value));
   el.append(b);
 }
}
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
const key='forma.plan.v1';
let home={floors:[{id:uid(),name:'Ground floor',height:2.8,rooms:[]}]};
function validate(obj){
 const ids=new Set();
 const v={...defaults,...obj.view};
 if(typeof v.name!=='string'||!v.name.trim()||v.name.length>32||
    !Object.hasOwn(accents,v.accent)||![.1,.5,1].includes(v.snap)||
    !['Name','Area','Dimensions','Hidden'].includes(v.labels)||
    !['Full','Low','Glass'].includes(v.walls)||![0,1,2,4].includes(v.gap)||
    typeof v.grid!=='boolean')throw Error('Check your planner preferences.');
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
     if(r.surface!==undefined&&(typeof r.surface!=='string'||!(/^[a-z0-9_-]{1,100}$/i.test(r.surface))))throw Error('Invalid surface.');
     if(typeof r.color!=='string'||!/^#[0-9a-f]{6}$/i.test(r.color)||!['Plain','Boards','Tiles'].includes(r.finish??'Plain')||![r.x,r.y,r.w,r.d].every(v=>Number.isFinite(v)&&Number.isInteger(v*10)&&Math.abs(v)<=500)||r.w<.5||r.d<.5)throw Error('Use 0.1 m steps within 500 m.');
     if(f.rooms.some(b=>b!==r&&r.x<metres(b.x+b.w)&&b.x<metres(r.x+r.w)&&r.y<metres(b.y+b.d)&&b.y<metres(r.y+r.d)))throw Error('Rooms overlap. Move or resize the room.');
   }
 }
 return obj;
}
try{const raw=readLocal(key);if(raw!=null)home=validate(JSON.parse(raw))}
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
 try{fn();validate(home);checkSize(JSON.stringify(home))}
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
 if(name==='overview')window.formaHome?.render();
 if(name==='devices')renderDevices();
 if(name==='activity')filterEvents();
 if(name==='plan'){quickControls();draw()}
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
function entry({id,name},active,click,change,color){
 const row=node('div','','entry'+(active?' active':''));
 const main=button(name,click);
 main.id='plan-item-'+id;
 main.setAttribute('aria-current',String(active));
 if(color){
   const dot=node('i','');
   dot.style.background=color;
   main.prepend(dot);
 }else main.insertAdjacentHTML('afterbegin',icon('layers'));
 const pencil=button('',change);
 pencil.id='plan-edit-'+id;
 pencil.innerHTML=icon('draw');
 pencil.title='Edit '+name;
 row.append(main,pencil);
 return row;
}
function plannerToggle(control,active){
 control.classList.toggle('active',active);
 control.setAttribute('aria-pressed',String(active));
}
function render(){
 // Rebuilding the lists removes the focused button. Names and positions can
 // change, so follow the saved item ID and the same action on that item.
 const focused=document.querySelector('#floors .entry button:focus,#rooms .entry button:focus')?.id;
 const view=settings();
 $('deviceHome').textContent=view.name;
 document.documentElement.style.setProperty('--accent',accents[view.accent]);
 $('homeTitle').textContent=view.name;
 plannerToggle($('gridToggle'),view.grid);
 $('levelLabel').textContent=stack?'All levels':floor().name;
 $('summary').replaceChildren();
 const rooms=allRooms();
 const area=rooms.reduce((sum,r)=>sum+r.w*r.d,0);
 for(const [value,title] of [[home.floors.length,'Storeys'],[rooms.length,'Rooms'],[metres(area)+' m²','Total area']]){
   const part=node('div',title);
   part.prepend(node('b',value));
   $('summary').append(part);
 }
 $('undo').disabled=!historyBack.length;
 $('redo').disabled=!historyNext.length;
 $('floors').replaceChildren(...home.floors.map((f,i)=>entry(f,i===level,()=>{
   level=i;selected='';stack=false;render();fit();
 },()=>floorForm(i))).reverse());
 $('alignRooms').hidden=stack || floor().rooms.every(onGrid);
 $('alignRooms').lastChild.textContent='Align to '+view.snap+' m grid';
 $('rooms').replaceChildren(...floor().rooms.map(r=>entry(r,selected===r.id,()=>{
   selected=r.id;setMode('select');fit();
 },()=>roomForm(r),r.color)));
 if(!floor().rooms.length){
   const empty=node('div','','empty');
   empty.innerHTML=icon('cube');
   empty.append(node('p','Drag on the grid or enter your room measurements.'),button('Add first room',()=>roomForm(),'primary'));
   $('rooms').append(empty);
 }else floor().rooms.forEach((item,i)=>{
   $('rooms').children[i].children[0].append(node('small',metres(item.w*item.d)+' m²'));
 });
 const r=floor().rooms.find(x=>x.id===selected);
 $('selection').replaceChildren();
 if(r){
   $('selection').append(node('p',r.w+' × '+r.d+' m  ·  '+metres(r.w*r.d)+' m²'),
     button('View devices',()=>{tab('devices');filterRoom(r.id)},'outlined'),
     button('Edit room',()=>roomForm(r)),button('Assign devices',()=>assignmentDialog(r),'assign'), node('div','','quick'));
   quickControls();
 }
 for(const b of document.querySelectorAll('[data-mode]'))plannerToggle(b,b.dataset.mode===mode);
 plannerToggle($('single'),!stack);
 plannerToggle($('stack'),stack);
 if(focused)$(focused)?.focus({preventScroll:true});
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
       const rooms=$('copyRooms')?.checked?floor().rooms.map(r=>({...r,id:uid()})):[];
       home.floors.push({...data,id:uid(),rooms});
       level=home.floors.length-1;selected='';
     }
   });
   setMode('draw');fit();
 });
 if(!f&&floor().rooms.length){
   $('fields').insertAdjacentHTML('beforeend','<label class="check"><input type="checkbox" id="copyRooms">Copy rooms from the current storey</label>');
 }
 $('name').value=f?.name??'Level '+home.floors.length;
 $('height').value=f?.height??2.8;
 if(f&&home.floors.length>1)removeAction('Delete this storey and its rooms?',()=>{
   home.floors.splice(i,1);level=0;selected='';
 });
}
$('addFloor').onclick=()=>floorForm();
function roomForm(r={}){
 const spacing=settings().snap;
 const number=(id,text,min=-500)=>'<label>'+text+' (m)<input type="number" required id="'+id+'" min="'+(min>0?Math.max(min,spacing):min)+'" step="'+spacing+'" max="500"></label>';
 modal(r.id?'Edit room':'New room',nameField+'<div class="row">'+number('w','Width',.5)+number('d','Depth',.5)+'</div><div class="row">'+number('x','X')+number('y','Y')+'</div><div class="row"><label>Floor finish<select id="finish"><option>Plain</option><option>Boards</option><option>Tiles</option></select></label><label>Custom colour<input type="color" id="color"></label></div><div class="swatches" id="palette"></div>','Save room',()=>{
   edit(()=>{
     const data={id:r.id||uid(),name:$('name').value.trim(),color:$('color').value,finish:$('finish').value};
     if($('finish').dataset.surface)data.surface=$('finish').dataset.surface;
     for(const k of ['x','y','w','d'])data[k]=+$(k).value;
     floor().rooms=floor().rooms.filter(a=>a.id!==r.id).concat(data);
     selected=data.id;
   });
   setMode('draw');fit();
 });
 $('name').value=r.name||'';
 $('name').placeholder='Room name';
 $('w').value=r.w??4;$('d').value=r.d??3;
 const right=Math.max(0,...floor().rooms.map(a=>metres(a.x+a.w)));
 $('x').value=r.x??metres(Math.ceil(metres(right/spacing))*spacing);
 $('y').value=r.y??0;
 if(r.id)for(const k of ['x','y','w','d']){
   // Existing off-grid dimensions are preserved when only the name changes.
   if(gridValue(r[k])!==r[k]){
     const input=$(k);
     input.step='.1';if(k==='w'||k==='d')input.min=.5;
     input.onchange=()=>{if(input.value && input.valueAsNumber!==r[k])input.value=gridValue(input.valueAsNumber)};
   }
 }
 $('finish').value=r.finish||'Plain';
 if(r.surface)$('finish').dataset.surface=r.surface;
 $('finish').onchange=()=>delete $('finish').dataset.surface;
 surfacePicker(r);
 $('color').value=r.color||colors[floor().rooms.length%colors.length];
 swatches($('palette'),colors.map((c,i)=>[['Sky','Mint','Lilac','Sand','Rose','Lime','Slate'][i],c]),$('color').value,value=>{$('color').value=value;$('finish').dispatchEvent(new Event('change'))});
 $('color').oninput=()=>{$('finish').dispatchEvent(new Event('change'));for(const b of $('palette').children)b.setAttribute('aria-pressed','false')};
 if(r.id)removeAction('Delete this room?',()=>{floor().rooms=floor().rooms.filter(a=>a.id!==r.id);selected=''});
}
$('addRoom').onclick=()=>roomForm();
function checkSize(text){
 if(new Blob([text]).size>500000)throw Error('The layout must be smaller than 500 KB.');
}
function download(blob,filename){
 const link=node('a','');
 link.download=filename;
 link.href=URL.createObjectURL(blob);
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function exportLayout(){
 download(new Blob([JSON.stringify(home)],{type:'application/json'}),'forma-plan.json');
}
function importLayout(text){
 checkSize(text);
 let data;
 try{data=JSON.parse(text)}catch{throw Error('Choose a valid Forma JSON file.')}
 data=validate(data);
 edit(()=>{home=data;level=0;selected=''});
 stack=false;
 setMode('draw');
 fit();
}
$('backup').onclick=()=>{
 modal('Plans & exports',`
   <p>Save a copy of this layout. Exports leave out device assignments, sign-in details and activity.</p>
   <div class="accountActions">
    <button type="button" class="outlined" id="export">Download layout · JSON</button>
    <button type="button" class="outlined" id="imageExport">Save current view · PNG</button>
   </div><label>Import a layout<input type="file" id="file" accept=".json"></label>
   <small>Import replaces your layout. Use Undo to go back.</small>`);
 $('export').onclick=exportLayout;
 $('imageExport').onclick=exportImage;
 if(!offline&&!guest)document.querySelector('.accountActions').append(button('Layout history',showRevisions,'outlined'));
 $('file').onchange=async e=>{
   const input=e.target,file=input.files[0];
   if(!file)return;
   try{
     if(file.size>500000)throw Error('Maximum file size is 500 KB.');
     const text=await file.text();
     if(!dialog.open||!input.isConnected)return;
     importLayout(text);
     dialog.close();
     notify('Layout imported.');
   }catch(err){
     input.value='';
     if(input.isConnected)$('error').textContent=err.message;
   }
 };
};
$('gridToggle').onclick=()=>edit(()=>{home.view={...settings(),grid:!settings().grid}});
$('custom').onclick=()=>{
 const view=settings();
 let accent=view.accent;
 modal('Personalise',`
  <label>Home name<input id="houseName" maxlength="32" required></label>
  <label>Open Forma on<select id="startView"><option value="devices">Devices</option><option value="overview">Home dashboard</option><option value="plan">Floor plan</option></select></label>
  <h2>Accent colour</h2><div class="swatches" id="accents"></div>
  <h2>Floor plan</h2>
  <div class="row">
   <label>Snap distance<select id="spacing"><option value=".1">10 cm</option><option value=".5">50 cm</option><option value="1">1 m</option></select></label>
   <label>Room labels<select id="labels"><option>Name</option><option>Area</option><option>Dimensions</option><option>Hidden</option></select></label>
  </div>
  <div class="row">
   <label>Wall style<select id="walls"><option>Full</option><option>Low</option><option>Glass</option></select></label>
   <label>Space between levels<select id="gap"><option value="0">Actual height</option><option value="1">+1 m</option><option value="2">+2 m</option><option value="4">+4 m</option></select></label>
  </div>
  <label class="check"><input id="showGrid" type="checkbox">Show grid</label>
 `,'Apply',()=>{
   edit(()=>{home.view={name:$('houseName').value.trim(),accent,grid:$('showGrid').checked,
     labels:$('labels').value,walls:$('walls').value,gap:+$('gap').value,snap:+$('spacing').value}});
   saveLocal('forma.start',$('startView').value);
   fit();
 });
 function populate(v){
   $('startView').value=v===defaults?(offline?'plan':'devices'):startView();
   accent=v.accent;
   $('houseName').value=v.name;
   $('accents').replaceChildren();
   swatches($('accents'),Object.entries(accents),accents[accent],value=>{
     accent=Object.keys(accents).find(k=>accents[k]===value);
   });
   $('spacing').selectedIndex=[.1,.5,1].indexOf(v.snap);
   $('showGrid').checked=v.grid;
   for(const k of ['labels','walls','gap'])$(k).value=v[k];
 }
 populate(view);
 $('actions').prepend(button('Reset',()=>populate(defaults)));
};
