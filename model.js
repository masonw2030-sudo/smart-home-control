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
 const levels=stack?home.floors:[floor()];
 const height=levels.reduce((sum,f)=>sum+f.height,0);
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
   ctx.font='600 12px system-ui';ctx.textAlign='center';
   const width=ctx.measureText(text).width+20;
   if(bg){
     ctx.beginPath();ctx.roundRect(x-width/2,y-14,width,27,8);
     ctx.fillStyle=bg;ctx.fill();
     ctx.strokeStyle=color;ctx.lineWidth=.6;ctx.stroke();
   }
   ctx.fillStyle=color;ctx.fillText(text,x,y+4);
 }
 // Density adapts to the zoom level. Editing always snaps to 0.5 m.
 const step=Math.max(.5,2**Math.ceil(Math.log2(12/unit)));
 $('scale').textContent=step+' m grid';
 const bounds=[[0,0],[w,0],[0,h],[w,h]].map(a=>unproject(...a));
 const extent=i=>[Math.floor(Math.min(...bounds.map(a=>a[i]))/step),Math.ceil(Math.max(...bounds.map(a=>a[i]))/step)];
 const [x0,x1]=extent(0),[y0,y1]=extent(1);
 const grid=i=>i===0?'#639ab7aa':i%4?'#709bd01f':'#82bfff40';
 for(let i=x0;i<=x1;i++)path([project(i*step,y0*step),project(i*step,y1*step)],grid(i));
 for(let i=y0;i<=y1;i++)path([project(x0*step,i*step),project(x1*step,i*step)],grid(i));
 const vignette=ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*.21,w/2,h/2,Math.hypot(w,h)*.53);
 vignette.addColorStop(0,'#0a122000');vignette.addColorStop(1,'#0a1220ea');
 ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
 if(!floor().rooms.length&&!stack&&!preview){
   const origin=project(0,0);
   for(const [x,y,text,col] of [[3,0,'X','#ff9b91'],[0,3,'Y','#70efd0'],[0,0,'Z','#84baff']]){
     const end=project(x,y,text==='Z'?2.6:0);
     path([origin,end],col,null,2);label(...end,text,col,'#101b2e');
   }
   ctx.beginPath();ctx.arc(...origin,5,0,7);ctx.fillStyle='white';ctx.fill();
 }
 let z=0;
 hits=[];
 const labels=[];
 for(const f of levels){
   const items=f.rooms.filter(r=>!preview?.id||r.id!==preview.id);
   if(preview&&f===floor())items.push(preview);
   const order=r=>depth(r.x+r.w/2,r.y+r.d/2);
   for(const r of items.sort((a,b)=>order(a)-order(b))){
     const x=r.x,y=r.y,X=x+r.w,Y=y+r.d;
     const corners=[[x,y],[X,y],[X,Y],[x,Y]];
     const base=corners.map(a=>project(...a,z)),col=r.color||colors[0];
     const lit=entities.some(d=>d.entity_id.startsWith('light.')&&d.state==='on'&&r.id&&assigned(d)===r.id);
     const focus=r===preview||r.id===selected;
     const edge=focus?'#ffffff':col;
     const wall=(i,low,high,fill)=>{
       const a=corners[i],b=corners[(i+1)%4];
       path([project(...a,low),project(...b,low),project(...b,high),project(...a,high)],edge,fill,focus?1.6:1);
     };
     const front=[c>0?2:0,s>0?1:3];
     for(const i of front)wall(i,z-.16,z,'#192f46');
     ctx.save();
     ctx.shadowColor=lit?'#ffcb6a99':'#071122cf';
     ctx.shadowBlur=lit?34:19;
     ctx.shadowOffsetY=9;
     path(base,edge,'#19283c');
     ctx.restore();
     path(base,edge,col+(focus?'88':'50'),2);
     if(lit)path(base,'#ffda85','#ffdb7966',2);
     for(const i of front){
       const back=(i+2)%4;
       wall(back,z,z+f.height,col+(i%2?'4c':'7c'));
       wall(back,z+f.height-.07,z+f.height,col+'ef');
       wall(i,z,z+(stack?f.height:.28),col+'29');
     }
     const centre=project(x+r.w/2,y+r.d/2,z+.18);
     const short=r.name?.length>22?r.name.slice(0,20)+'…':r.name;
     const title=r===preview?r.w+' × '+r.d+' m':(lit?'● ':'')+short;
     labels.push(()=>label(...centre,title,lit?'#ffda85':edge,'#111b2df2'));
     hits.push({r,centre});
   }
   z+=f.height;
 }
 labels.forEach(fn=>fn());
}
function snap(e){return unproject(e.offsetX,e.offsetY).map(n=>Math.round(n*2)/2)}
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
   case 'select':if(r)preview={...r,x:r.x+a-x,y:r.y+b-y};break;
   case 'draw':preview={x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(a-x),d:Math.abs(b-y)};break;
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
