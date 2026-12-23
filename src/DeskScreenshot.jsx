import {useRef} from 'react';

export function DeskScreenshot({value,set,disabled,reference=false}){
  const picker=useRef(null);
  async function choose(file){
    if(!file)return;
    set({busy:true});
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error();
      const image=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      try{
        const scale=Math.min(1,2304/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*scale));
        canvas.height=Math.max(1,Math.round(image.height*scale));
        const context=canvas.getContext('2d');
        context.fillStyle='#fff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(image,0,0,canvas.width,canvas.height);
      }finally{image.close();}
      const url=canvas.toDataURL('image/jpeg',.88);
      if(!url.startsWith('data:image/jpeg;')||url.length>3000000)throw Error();
      if(picker.current)set({url,share:false});
    }catch{if(picker.current)set({error:'Choose a smaller PNG, JPEG or WebP screenshot under 12 MB.'});}
  }
  return <>
    <input hidden ref={picker} type="file" aria-label={reference?'Reference screenshot':'Chart screenshot'} accept="image/png,image/jpeg,image/webp"
      disabled={disabled||value?.busy} onChange={e=>{choose(e.target.files[0]);e.target.value='';}}/>
    {!value&&<button className="text-button" type="button" disabled={disabled} onClick={()=>picker.current.click()}>{reference?'Compare with another screenshot':'Screenshot'}</button>}
    {value&&<div className="ask-image">
      {value.busy?<span role="status">Preparing preview…</span>:<>
        <button type="button" className="text-button" disabled={disabled} onClick={()=>set(null)}>{reference?'Remove reference':'Remove screenshot'}</button>
        {value.error?<span role="alert">{value.error}</span>:<>
          <img src={value.url} alt={reference?'Reference screenshot preview':'Screenshot preview'}/>
          <label><input type="checkbox" checked={value.share} disabled={disabled} onChange={e=>set({...value,share:e.target.checked})}/> Share this {reference?'reference screenshot':'screenshot'} with OpenAI for this question</label>
          <small>Remove account numbers and private details first. The desk saves the text only.</small>
        </>}
      </>}
    </div>}
    {!reference&&value?.url&&<DeskScreenshot reference value={value.reference} disabled={disabled}
      set={next=>set(current=>current?.url===value.url?{...current,reference:next}:current)}/>}
  </>;
}
