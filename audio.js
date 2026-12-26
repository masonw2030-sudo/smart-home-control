// User-selected media stays in this tab. No playback, file reads or output
// changes take place during discovery. The native controls include seeking.
function speakerPicker(route){
  if(restricted()){notify('Audio control is disabled for this profile.');return}
  const target=route?.provider==='route'?route:null;
  modal('Speakers & headphones','<div id="audioChoices"></div><p id="outputHint"></p><div id="outputs"></div>');
  const list=$('outputs');
  $('outputHint').textContent=target?'Choose '+target.name+(target.physicalType?' ('+typeLabel(target.physicalType)+')':'')+' in the '+target.label+' or system output menu, then open the player.':'Pair Bluetooth speakers in system settings first. Audio files play locally on this device.';
  const offer=(label,desc,fn,iconKey='speaker',hue='pink')=>{
    const b=choiceRow(label,desc,iconKey,hue,async()=>{
      b.disabled=true;
      try{await fn()}
      catch(error){if(list.isConnected)$('error').textContent=error.name==='NotAllowedError'?'Output selection cancelled or blocked.':error.message}
      finally{b.disabled=false}
    });
    $('audioChoices').append(b);
  };
  offer('Open player','Play local files on the system output',()=>openPlayer());
  if(navigator.mediaDevices?.selectAudioOutput && HTMLMediaElement.prototype.setSinkId){
    offer('Choose audio output','Only change the Forma player',async()=>{
      const out=await navigator.mediaDevices.selectAudioOutput();
      if(list.isConnected && dialog.open)await openPlayer(out.deviceId,out.label||'Selected speaker');
    },'headphones','purple');
  }else if(navigator.mediaDevices?.enumerateDevices && HTMLMediaElement.prototype.setSinkId){
    navigator.mediaDevices.enumerateDevices().then(devices=>{
      for(const d of devices.filter(x=>x.kind==='audiooutput' && x.label && x.deviceId && x.deviceId!=='default'))
        offer(d.label,'Use in Forma only',()=>list.isConnected && openPlayer(d.deviceId,d.label),'headphones','purple');
    }).catch(()=>{});
  }
  if(!offline){
    if(!target)offer('Find Wi-Fi speakers','Control a compatible TV or speaker',wifiPicker,'connection','blue');
    api('device',{action:'outputs'}).then(({items})=>{
      if(!list.isConnected||!items.length)return;
      list.append(node('h2','Mac sound output'));
      for(const item of items){
        const b=choiceRow(item.name,item.kind+(item.active?' · Current output':' · All apps'),item.active?'check':'media_player',item.active?'mint':'blue',async()=>{
          if(!item.active && !confirm('Switch sound for all apps on this Mac to '+item.name+'?'))return;
          b.disabled=true;
          try{
            if(!item.active)await api('device',{action:'output',output:item.id,name:item.name,confirmed:true});
            if(list.isConnected&&dialog.open && !ended)await openPlayer('',item.name);
          }catch(err){if(list.isConnected)$('error').textContent=err.message}
          finally{b.disabled=false}
        });
        list.append(b);
      }
    }).catch(()=>{if(list.isConnected)list.append(node('small','Choose a speaker from your system sound settings.'))});
  }
  backTo(addPicker);
}
function closePlayer(source){
  source.audio.pause();
  source.audio.removeAttribute('src');source.audio.load();
  if(source.blob)URL.revokeObjectURL(source.blob);
  source.queue=[];
  $('player').replaceChildren();$('player').hidden=true;
}
async function openPlayer(sink='',output='System output'){
  const previous=sources.get('audio');
  const source=previous || {id:'audio',name:'Forma player',provider:'On this device',audio:new Audio(),items:[],queue:[],index:0,monitor:false};
  const audio=source.audio;
  if(audio.setSinkId && (sink||audio.sinkId))await audio.setSinkId(sink);
  if(ended||!dialog.open || (previous&&previous!==sources.get('audio')))return;
  if(!previous){
    sources.set('audio',source);
    const player=$('player'),file=node('input',''),buttons=node('div','','transport');
    file.type='file';file.accept='audio/*';file.multiple=true;file.hidden=true;file.id='audioFiles';
    const title=node('strong','Choose audio to begin'),meta=node('small','','output-name');
    const head=node('div','','now-playing');
    head.append(title,meta);
    audio.controls=true;audio.preload='metadata';
    const play=()=>audio.play().catch(()=>{if(sources.has('audio'))notify('Press play or choose a compatible audio file.')});
    const change=(index,autoplay=true)=>{
      if(index<0||index>=source.queue.length)return;
      source.index=index;
      audio.pause();
      if(source.blob)URL.revokeObjectURL(source.blob);
      const track=source.queue[index];
      title.textContent=track.name;
      audio.src=source.blob=URL.createObjectURL(track);
      prev.disabled=index===0;next.disabled=index===source.queue.length-1;
      if(autoplay)play();
    };
    const prev=button('Previous',()=>change(source.index-1),'outlined'),next=button('Next',()=>change(source.index+1),'outlined');
    prev.disabled=next.disabled=true;
    file.onchange=()=>{
      if(!file.files.length)return;
      source.queue=Array.from(file.files);
      file.value='';change(0);
    };
    audio.onended=()=>change(source.index+1);
    audio.onerror=()=>{if(sources.get('audio')===source && audio.hasAttribute('src'))notify('Could not play this file. Try a different audio format.')};
    audio.onplaying=()=>record('Forma player · Playing','pulse');
    audio.onpause=()=>{if(sources.get('audio')===source)record('Forma player · Paused','pulse')};
    buttons.append(button('Choose audio',()=>file.click(),'primary'),prev,next,button('Output',speakerPicker,'outlined'));
    if(audio.webkitShowPlaybackTargetPicker)buttons.append(button('AirPlay',()=>audio.webkitShowPlaybackTargetPicker(),'outlined'));
    else if(audio.remote?.prompt)buttons.append(button('Cast',()=>audio.remote.prompt().catch(()=>notify('No output selected. Check your browser’s casting menu.')),'outlined'));
    buttons.append(button('Close player',()=>removeSource('audio')));
    player.replaceChildren(head,audio,buttons,file);player.hidden=false;
    record('Opened Forma player');
  }
  $('player').querySelector('.output-name').textContent=output;
  dialog.close();combine();tab('devices');
}
window.addEventListener('pagehide',()=>{
  const player=sources.get('audio');
  if(player){sources.delete('audio');closePlayer(player)}
});
