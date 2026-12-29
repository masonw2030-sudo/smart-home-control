// Orthographic camera with inverse ground-plane projection for grid snapping.
const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
let angle=.58, pitch=.64, zoom=1, panX=0, panY=0, cx=0, cy=0, span=14;
let drag=null, preview=null, unproject, hits=[];
function fit(){
 const items=stack?allRooms():floor().rooms;
 const left=Math.min(...items.map(r=>r.x)),right=Math.max(...items.map(r=>r.x+r.w));
 const near=Math.min(...items.map(r=>r.y)),far=Math.max(...items.map(r=>r.y+r.d));
 cx=items.length?(left+right)/2:0;
 cy=items.length?(near+far)/2:0;
 span=items.length?Math.max(10,Math.hypot(right-left,far-near)+3):14;
 zoom=1;panX=panY=0;
 draw();
}
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 const ratio=Math.min(devicePixelRatio,2);
 canvas.width=w*ratio;canvas.height=h*ratio;ctx.scale(ratio,ratio);
 const c=Math.cos(angle),s=Math.sin(angle),p=Math.sin(pitch),q=Math.cos(pitch);
 const view=settings(),accent=accents[view.accent];
 $('top').textContent=pitch===Math.PI/2?'3D':'2D';
 const levels=stack?home.floors:[floor()];
 const height=levels.reduce((sum,f)=>sum+f.height,0)+view.gap*(levels.length-1);
 const unit=zoom*Math.min(w/(span*1.14),(h-134)/(span*p+height*q));
 const ox=w/2+panX,oy=h*.47+panY+(levels.some(f=>f.rooms.length)?height*unit*q*.38:0);
 const depth=(x,y)=>s*x+c*y;
 const project=(x,y,z=0)=>[ox+unit*((x-cx)*c-(y-cy)*s),oy+unit*(depth(x-cx,y-cy)*p-z*q)];
 unproject=(u,v)=>{
   const a=(u-ox)/unit,b=(v-oy)/unit/p;
   return [cx+a*c+b*s,cy-a*s+b*c];
 };
 function path(points,stroke,fill,width=1){
   ctx.beginPath();
   points.forEach(([x,y])=>ctx.lineTo(x,y));
   if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
   if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
 }
 function label(x,y,text,color,bg){
   ctx.font='600 13px Arial,sans-serif';ctx.textAlign='center';
   const width=ctx.measureText(text).width+20;
   if(bg){
     ctx.beginPath();ctx.roundRect(x-width/2,y-14,width,27,8);
     ctx.save();ctx.shadowColor='#24150b40';ctx.shadowBlur=10;ctx.shadowOffsetY=3;
     ctx.fillStyle=bg;ctx.fill();ctx.restore();
     ctx.strokeStyle="#48301d42";ctx.lineWidth=.8;ctx.stroke();
   }
   ctx.fillStyle=color;ctx.fillText(text,x,y+4);
 }
 // Grid lines stay aligned to the snap interval as the camera moves.
 const step=view.snap*2**Math.max(0,Math.ceil(Math.log2(3.5/(unit*view.snap*p))));
 const measure=step*Math.max(1,Math.ceil(42/(unit*step)));
 $('scale').textContent=metres(measure)+' m · Snap '+view.snap+' m';
 $('scale').style.setProperty('--measure',measure*unit+'px');
 if(view.grid){
   const bounds=[[0,0],[w,0],[0,h],[w,h]].map(a=>unproject(...a));
   const extent=i=>[Math.floor(Math.min(...bounds.map(a=>a[i]))/step),Math.ceil(Math.max(...bounds.map(a=>a[i]))/step)];
   const [x0,x1]=extent(0),[y0,y1]=extent(1);
   const grid=i=>i===0?'#eabd8594':i%4?'#e2bf952b':'#e3bf914f';
   for(let i=x0;i<=x1;i++)path([project(i*step,y0*step),project(i*step,y1*step)],grid(i));
   for(let i=y0;i<=y1;i++)path([project(x0*step,i*step),project(x1*step,i*step)],grid(i));
   // Keep the actual room boundary visible at zooms where a dense grid
   // would turn into a solid fill. Highlight both endpoints while dragging.
   const guides=preview?[preview]:step>view.snap&&!stack?floor().rooms.filter(onGrid):[];
   const pen=preview?'#ffd59bd9':'#e3bf914f';
   for(const x of new Set(guides.flatMap(r=>[r.x,metres(r.x+r.w)])))
     path([project(x,y0*step),project(x,y1*step)],pen);
   for(const y of new Set(guides.flatMap(r=>[r.y,metres(r.y+r.d)])))
     path([project(x0*step,y),project(x1*step,y)],pen);
   const fade=ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*.18,w/2,h/2,Math.hypot(w,h)*.52);
   fade.addColorStop(0,'#211c1800');fade.addColorStop(1,'#211c18db');
   ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
 }
 if(!floor().rooms.length&&!stack&&!preview){
   const origin=project(0,0);
   for(const [x,y,text,col] of [[3,0,'X','#c33c45'],[0,3,'Y','#087869'],[0,0,'Z',accent]]){
     if(text==='Z'&&pitch===Math.PI/2)continue;
     const end=project(x,y,text==='Z'?2.6:0);
     path([origin,end],col,null,2);label(...end,text,col,'#fff8ed');
   }
   ctx.beginPath();ctx.arc(...origin,5,0,7);ctx.fillStyle=accent;ctx.fill();
 }
 let z=0;
 hits=[];
 const labels=[];
 const litRooms=new Set(entities.filter(d=>d.entity_id.startsWith('light.')&&d.state==='on').map(assigned));
 for(const f of levels){
   const items=f.rooms.filter(r=>!preview?.id||r.id!==preview.id);
   if(preview&&f===floor())items.push(preview);
   const order=r=>depth(r.x+r.w/2,r.y+r.d/2);
   for(const r of items.sort((a,b)=>order(a)-order(b))){
     const x=r.x,y=r.y,X=x+r.w,Y=y+r.d;
     const corners=[[x,y],[X,y],[X,Y],[x,Y]];
     const base=corners.map(a=>project(...a,z)),col=r.color||colors[0];
     const lit=r.id && litRooms.has(r.id);
     const focus=r===preview||r.id===selected;
     const edge=focus?accent:'#90755e';
     const front=[c>0?2:0,s>0?1:3];
     const wall=(i,low,high,fill,stroke=edge)=>{
       const a=corners[i],b=corners[(i+1)%4];
       path([project(...a,low),project(...b,low),project(...b,high),project(...a,high)],stroke,fill,focus?1.4:1);
     };
     ctx.save();
     ctx.shadowColor=lit?'#ffbd55ae':'#160d087a';
     ctx.shadowBlur=lit?35:24;
     ctx.shadowOffsetY=14;
     path(base,edge,'white');
     ctx.restore();
     for(const i of front)wall(i,z-.16,z,i%2?'#9b806a':'#bfa690');
     const texture=floorTexture(ctx,r.surface,base[0],unit,c,s,p);
     path(base,edge,texture||col+(focus?'c9':'9a'),2);
     if(lit)path(base,'#efac32','#ffdb79aa');
     if(!texture&&r.finish&&r.finish!=='Plain'){
       const boards=r.finish==='Boards';
       const spacing=Math.max(boards ? .18 : .5,4/unit);
       for(let u=x+spacing;u<X;u+=spacing){
         path([project(u,y,z),project(u,Y,z)],'#1b395029',null,.8);
         if(boards){
           const offset=(Math.round((u-x)/spacing)%3)*.62;
           for(let v=y+offset;v<Y;v+=Math.max(1.86,8/unit)){
             path([project(u-spacing,v,z),project(u,v,z)],'#18386730');
           }
         }
       }
       if(!boards)for(let v=y+spacing;v<Y;v+=spacing){
         path([project(x,v,z),project(X,v,z)],'#1b395029',null,.8);
       }
     }
     // Thick rear walls with mitred corners and a low cutaway at the front.
     const inset=Math.min(.12,r.d/4,r.w/4);
     const inner=[[x+inset,y+inset],[X-inset,y+inset],[X-inset,Y-inset],[x+inset,Y-inset]];
     for(const i of front){
       const back=(i+2)%4,next=(back+1)%4;
       const top=z+(view.walls==='Low'?Math.min(.55,f.height):f.height);
       const pane=view.walls==='Glass'||(stack&&f!==levels.at(-1));
       wall(back,z,top,pane?col+'56':i%2?'#d9c7b3':'#f0e4d4');
       if(!pane)wall(back,z,top,col+'20',null);
       path([project(...corners[back],top),project(...corners[next],top),
         project(...inner[next],top),project(...inner[back],top)],edge,'#fff8ed');
       wall(i,z,z+(stack&&view.walls==='Glass'?f.height:.16),col+'36');
     }
     const centre=project(x+r.w/2,y+r.d/2,z+.18);
     const short=r.name?.length>22?r.name.slice(0,20)+'…':r.name;
     const measureText=r.w+' × '+r.d+' m';
     const info=view.labels==='Dimensions'?measureText:view.labels==='Area'?metres(r.w*r.d)+' m²':short;
     const title=r===preview?measureText:(lit?'● ':'')+info;
     if(view.labels!=='Hidden'||r===preview){
       labels.push(()=>label(...centre,title,focus?'white':'#39291d',focus?accent:'#fff4e5f5'));
     }
     hits.push({r,centre});
   }
   z+=f.height+view.gap;
 }
 labels.forEach(fn=>fn());
}
function snap(e){return unproject(e.offsetX,e.offsetY).map(n=>gridValue(n))}
canvas.onpointerdown=e=>{
 if(drag)return;
 const [x,y]=snap(e);
 const [a,b]=unproject(e.offsetX,e.offsetY);
 const hit=hits.slice().reverse().find(({r,centre})=>
   Math.hypot(centre[0]-e.offsetX,centre[1]-e.offsetY)<14||
   (a>=r.x&&a<r.x+r.w&&b>=r.y&&b<r.y+r.d));
 drag={id:e.pointerId,x,y,u:e.clientX,v:e.clientY,angle,pitch,panX,panY,r:hit?.r,mode:e.shiftKey?'pan':mode};
 canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const dx=e.clientX-drag.u,dy=e.clientY-drag.v;
 if(Math.abs(dx)+Math.abs(dy)<4&&!drag.moved)return;
 drag.moved=true;
 const {x,y,r}=drag,[a,b]=snap(e);
 switch(drag.mode){
   case 'orbit':angle=drag.angle+dx*.009;pitch=Math.max(.16,Math.min(Math.PI/2,drag.pitch-dy*.007));break;
   case 'pan':panX=drag.panX+dx;panY=drag.panY+dy;break;
   case 'select':if(r)preview={...r,x:gridValue(r.x+a-x),y:gridValue(r.y+b-y)};break;
   case 'draw':preview={x:Math.min(x,a),y:Math.min(y,b),w:metres(Math.abs(a-x)),d:metres(Math.abs(b-y))};break;
 }
 draw();
};
canvas.onpointerup=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const item=preview,old=drag;
 preview=drag=null;
 if(item?.id){
   try{edit(()=>{Object.assign(old.r,item);selected=item.id})}
   catch(err){notify(err.message)}
 }else if(item?.w&&item.d)roomForm(item);
 else if(!old.moved&&!stack&&old.r){selected=old.r.id;render()}
 draw();
};
canvas.onpointercancel=()=>{drag=preview=null;draw()};
function magnify(factor){zoom=Math.max(.18,Math.min(16,zoom*factor));draw()}
canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.001))};
$('plus').onclick=()=>magnify(1.25);
$('minus').onclick=()=>magnify(.8);
$('reset').onclick=()=>{angle=.58;pitch=.64;fit()};
$('top').onclick=()=>{const flat=pitch===Math.PI/2;angle=flat ? .58:0;pitch=flat ? .64:Math.PI/2;draw()};
