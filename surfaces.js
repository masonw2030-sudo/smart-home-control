// Guest maps use the tab's temporary capability. Never put it in URLs or cookies.
async function loadMap(image,filename){
  const url='/materials/'+filename;
  if(!guest){
    image.src=url;
    return image.decode();
  }
  const response=await fetch(url,{headers:guestHeaders(),credentials:'omit',cache:'no-store'});
  if(!response.ok)throw Error('Material unavailable.');
  const local=URL.createObjectURL(await response.blob());
  try{image.src=local;await image.decode()}finally{URL.revokeObjectURL(local)}
}

// No asset request during startup. The small catalog is read when a room uses it.
const surfaces = new Map(), thumbs = new Map();
let catalogRequest;
function loadCatalog() {
  if(offline || !profile.materials)return Promise.resolve();
  if(!catalogRequest)catalogRequest=api('materials').then(items=>{
    for(const item of items)surfaces.set(item.id,item);
  }).catch(e=>{catalogRequest=null;throw e});
  return catalogRequest;
}

function floorTexture(ctx,id,point,unit,c,s,p){
  if(!id||offline||!profile.materials)return null;
  if(!thumbs.has(id)){
    thumbs.set(id,null);
    loadCatalog().then(()=>{
      const item=surfaces.get(id);
      if(!item)return;
      const tile=new Image();
      loadMap(tile,item.id+'.jpg').then(()=>{thumbs.set(id,tile);draw()}).catch(()=>thumbs.delete(id));
    }).catch(()=>thumbs.delete(id));
    return null;
  }
  const img=thumbs.get(id);
  if(!img)return null;
  const texture=ctx.createPattern(img,'repeat');
  const [u,v]=surfaces.get(id).metres.map(n=>Math.max(.3,Math.min(n,10))*unit);
  texture.setTransform(new DOMMatrix([c*u/img.width,s*p*u/img.width,-s*v/img.height,c*p*v/img.height,...point]));
  return texture;
}

function surfacePicker(room){
  if(offline || !profile.materials)return;
  const details=node('details','','library');
  details.innerHTML=`<summary>Browse surface library</summary>
    <p>Local materials from Poly Haven · CC0</p>
    <div class="row"><input type="search" aria-label="Search finishes" placeholder="Search finishes"><select aria-label="Finish category"></select></div>
    <div class="samples"></div><div class="inspection"></div>`;
  $('fields').append(details);
  const summary=details.querySelector('summary'), query=details.querySelector('input');
  const filter=details.querySelector('select'), samples=details.querySelector('.samples');
  const view=details.querySelector('.inspection');
  let loaded=false;
  function pick(item){
    if(!details.isConnected)return;
    $('finish').value='Plain';
    $('finish').dataset.surface=item.id;
    summary.textContent='Surface · '+item.name;
    view.replaceChildren();
    view.append(node('small',item.author+' · '+item.resolution.toUpperCase()+' · Poly Haven'),
      button('Inspect surface',()=>inspectSurface(view,item),'outlined'),
      button('Remove',()=>{$('finish').dispatchEvent(new Event('change'));populate()}));
    for(const b of samples.children)b.classList.toggle('chosen',b.dataset.id===item.id);
  }
  function populate(){
    samples.replaceChildren();
    for(const item of surfaces.values()){
      if(filter.value&&filter.value!==item.category)continue;
      if(!item.name.toLowerCase().includes(query.value.trim().toLowerCase()))continue;
      const b=button(item.name,()=>pick(item));
      b.dataset.id=item.id;
      b.classList.toggle('chosen',item.id===$('finish').dataset.surface);
      const image=new Image();
      image.loading='lazy';
      image.alt='';
      if(guest)loadMap(image,item.id+'.jpg').catch(()=>{image.alt='Preview unavailable'});
      else image.src='/materials/'+item.id+'.jpg';
      b.prepend(image);samples.append(b);
    }
    if(!samples.children.length)samples.append(node('p','No matches.'));
  }
  $('finish').onchange=()=>{
    delete $('finish').dataset.surface;
    summary.textContent='Browse surface library';view.replaceChildren();
    samples.querySelector('.chosen')?.classList.remove('chosen');
  };
  details.ontoggle=async()=>{
    if(!details.open||loaded)return;
    try{
      await loadCatalog();
      loaded=true;
      const groups=[...new Set([...surfaces.values()].map(x=>x.category))].sort();
      options(filter,[['','All materials'],...groups.map(g=>[g,g])],'');
      query.oninput=filter.onchange=populate;
      populate();
      const current=surfaces.get($('finish').dataset.surface);
      if(current)pick(current);
    }catch(err){samples.textContent=err.message}
  };
  if(room.surface)loadCatalog().then(()=>{
    if($('finish')?.dataset.surface===room.surface&&surfaces.has(room.surface))summary.textContent='Surface · '+surfaces.get(room.surface).name;
  }).catch(()=>{});
}

// Inspect ONE material on demand. Decode a crop from each full-resolution map,
// then re-light that crop as the pointer moves. No hardware WebGL requirement.
async function inspectSurface(view,item) {
  const panel=node('div','','sample-detail');
  view.replaceChildren(panel);
  panel.textContent='Opening local maps…';
  try{
    const images=await Promise.all([item.color,item.normal,item.rough].map(async path=>{
      const img=new Image();
      await loadMap(img,path);return img;
    }));
    if(!panel.isConnected)return;
    const size=384;
    const swatch=node('canvas','');
    swatch.width=swatch.height=size;
    swatch.setAttribute('aria-label','Illuminated material preview');
    const g=swatch.getContext('2d',{willReadFrequently:true});
    const output=g.createImageData(size,size);
    const pixels=output.data;
    const normal=[], base=[], gloss=[];
    let angle=.8, frame=0;
    function light(){
      frame=0;
      const x=Math.cos(angle)*.85,y=Math.sin(angle)*.85;
      for(let i=0;i<pixels.length;i+=4){
        const diffuse=Math.max(0,normal[i]*x+normal[i+1]*y+normal[i+2]*.52);
        const spec=Math.max(0,normal[i]*x*.57+normal[i+1]*y*.57+normal[i+2]*.86);
        const shine=gloss[i]*Math.pow(spec,24)*85;
        for(let k=0;k<3;k++)pixels[i+k]=base[i+k]*(.52+diffuse*.78)+shine;
        pixels[i+3]=255;
      }
      g.putImageData(output,0,0);
    }
    function sample(zoom){
      const maps=images.map(img=>{
        const side=Math.min(img.width,img.height)/zoom;
        g.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,size,size);
        return g.getImageData(0,0,size,size).data;
      });
      for(let i=0;i<pixels.length;i++){
        base[i]=maps[0][i];normal[i]=maps[1][i]/127.5-1;gloss[i]=1-maps[2][i]/255;
      }
      light();
    }
    const tilt=node('input','');
    tilt.type='range';tilt.min=0;tilt.max=360;tilt.value=45;
    tilt.setAttribute('aria-label','Light direction');
    tilt.oninput=()=>{angle=tilt.value*Math.PI/180;if(!frame)frame=requestAnimationFrame(light)};
    const zoom=node('select','');
    zoom.setAttribute('aria-label','Material magnification');
    options(zoom,[['1','Whole tile'],['4','4× detail'],['10','10× detail']],'1');
    zoom.onchange=()=>sample(Number(zoom.value));
    panel.replaceChildren(swatch,node('small',item.name+' · Light direction'),tilt,zoom,
      button('Done',()=>{panel.remove()}));
    sample(1);panel.scrollIntoView({block:'nearest'});
  }catch{panel.textContent='Could not open the maps. Check the offline library.'}
}
