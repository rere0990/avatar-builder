// Reusable 1024 x 1024 avatar color/effect utilities.
export const DEFAULT_TONE = 'peach';
export const REFERENCE_RGB = [250,185,145];
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export function hexRgb(hex) { return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)); }
export function tonePixel(r,g,b,tone,strength=1){
  if (!tone || tone.id===DEFAULT_TONE) return [r,g,b];
  const dst=hexRgb(tone.color);
  const src=[r,g,b];
  // Keep sculpted highlights, shadows, and color variation from the original clay.
  return src.map((v,i)=>Math.round(clamp(v+(dst[i]-REFERENCE_RGB[i])*strength+(v-REFERENCE_RGB[i])*(-0.12)*strength,0,255)));
}
export function bodySkinStrength(r,g,b){
  // Original peach skin has a stronger red/green difference than ivory undershirt/shorts.
  return clamp((r-g-29)/9,0,1)*clamp((r-b-40)/14,0,1);
}
export function recolorExpressionPixels(data,width,height,tone,base){
  if (!tone || tone.id===DEFAULT_TONE) return data;
  // Existing expression stickers contain a tiny peach nose; tint it, never the mouth/eyes or effect symbols.
  const nose=base==='boy'?{x0:500,x1:542,y0:395,y1:423}:{x0:495,x1:540,y0:389,y1:420};
  for(let y=nose.y0;y<Math.min(height,nose.y1);y++)for(let x=nose.x0;x<Math.min(width,nose.x1);x++){
    const i=(y*width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
    if(data[i+3]<1||r<145||r-g<25||g-b<18||g<85)continue;
    const c=tonePixel(r,g,b,tone);data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];
  }
  return data;
}
export function makeTintedExpression(img,tone,base){
  const c=document.createElement('canvas');c.width=1024;c.height=1024;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,1024,1024);
  const d=ctx.getImageData(0,0,1024,1024);recolorExpressionPixels(d.data,1024,1024,tone,base);ctx.putImageData(d,0,0);return c;
}
export function resolveSkinLayers(catalog,base,faceId=DEFAULT_TONE,bodyId=DEFAULT_TONE,faceShapeId="round"){
  const data=catalog.skinColorsByBase[base];const find=id=>data.items.find(x=>x.id===id)||data.items.find(x=>x.id===DEFAULT_TONE);
  const tone=find(faceId), shape=resolveFaceShape(catalog,base,faceShapeId);
  return {face:shape?.faceSrcByTone?.[tone.id] || tone.faceSrc,body:find(bodyId).bodySrc,tone,shape};
}
export function resolveEffect(catalog,id){return catalog.emotionEffects.items.find(x=>x.id===id)||null;}

export function resolveFaceShape(catalog,base,id="round"){const shapes=catalog.faceShapesByBase?.[base];return shapes?.items.find(x=>x.id===id)||shapes?.items.find(x=>x.id===shapes.defaultId)||null;}
