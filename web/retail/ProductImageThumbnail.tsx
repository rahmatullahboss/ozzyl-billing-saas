import React,{useEffect,useRef,useState} from 'react';
import {Package} from 'lucide-react';
import {nativeMediaAvailable,nativeProductImageSrc} from '../native-product-media.js';

/** Lazy, authenticated, shop-scoped thumbnail: never requests an image until visible. */
export function ProductImageThumbnail({shopId,productId,alt='',size=38}:{shopId:string;productId:string;alt?:string;size?:number}){
  const holder=useRef<HTMLSpanElement|null>(null);
  const [visible,setVisible]=useState(false);
  const [url,setUrl]=useState<string|null>(null);
  useEffect(()=>{
    setVisible(false);setUrl(null);
    const node=holder.current;
    if(!node)return;
    if(!('IntersectionObserver' in window)){setVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'150px'});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[shopId,productId]);
  useEffect(()=>{
    if(!visible)return;
    const controller=new AbortController();
    const base='/api/shops/'+encodeURIComponent(shopId)+'/products/'+encodeURIComponent(productId)+'/image';
    void fetch(base+'/meta',{credentials:'same-origin',signal:controller.signal})
      .then(async response=>{
        if(!response.ok) return null;
        const payload=await response.json() as {image?:{version:string}|null};
        if(!payload.image)return null;
        return nativeMediaAvailable()?await nativeProductImageSrc(shopId,productId):
          base+'?v='+encodeURIComponent(payload.image.version);
      })
      .then(next=>{if(!controller.signal.aborted)setUrl(next);})
      .catch(()=>{if(!controller.signal.aborted)setUrl(null);});
    return ()=>controller.abort();
  },[shopId,productId,visible]);
  return <span ref={holder} className="retail-product-thumbnail" style={{display:'inline-flex',width:size,height:size,flexShrink:0,alignItems:'center',justifyContent:'center',overflow:'hidden',borderRadius:8}}>
    {url?<img src={url} alt={alt} loading="lazy" style={{width:size,height:size,objectFit:'cover'}} onError={()=>setUrl(null)}/>:<Package size={Math.min(size/2,22)} aria-hidden="true"/>}
  </span>;
}
