function exportImage(){
 const output=document.createElement('canvas');
 output.width=canvas.width;output.height=canvas.height;
 const g=output.getContext('2d');
 g.fillStyle='#f7faff';
 g.fillRect(0,0,output.width,output.height);
 g.drawImage(canvas,0,0);
 output.toBlob(blob=>{
   if(blob)download(blob,'forma-view.png');
   else notify('Image unavailable. Try resetting the view.');
 },'image/png');
}
