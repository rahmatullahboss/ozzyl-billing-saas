import React, {useEffect, useRef, useState} from 'react';
import {Camera, CheckCircle2, Image as ImageIcon, LoaderCircle, Trash2, UploadCloud, XCircle} from 'lucide-react';
import './product-image.css';
import {compressProductImage} from './client-image-compression.js';
import {nativeMediaAvailable,nativeProductImageSrc,nativeUploadProductImage} from '../native-product-media.js';

export type ProductImageMeta = {
  url: string;
  version: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/webp';
  updatedAt: string;
};
export type ProductImageEditorProps = {
  shopId: string;
  productId: string;
  readOnly?: boolean;
  initialImage?: ProductImageMeta | null;
  onChange?: (image: ProductImageMeta | null) => void;
};
const apiPath = (shopId: string, productId: string) =>
  '/api/shops/' + encodeURIComponent(shopId) + '/products/' + encodeURIComponent(productId) + '/image';
type Feedback = {kind:'success'|'error';message:string} | null;

function toMessage(status:number,body:unknown):string {
  const message = body && typeof body === 'object' && 'message' in body &&
    typeof (body as {message?:unknown}).message === 'string'
      ? String((body as {message:string}).message) : '';
  return message || (status===403?'এই দোকানের ছবির অনুমতি নেই':status===503?'মিডিয়া স্টোরেজ চালু নেই':'ছবি সেভ করা যায়নি');
}

/** Agent 00 embeds this component in the owner catalog and optionally readonly POS.
 * All URLs are created from product/shop UUIDs; browser never receives storage object keys.
 */
export function ProductImageEditor({shopId,productId,readOnly=false,initialImage,onChange}:ProductImageEditorProps) {
  const [image,setImage] = useState<ProductImageMeta|null>(initialImage??null);
  const [file,setFile] = useState<File|null>(null);
  const [preview,setPreview] = useState('');
  const [busy,setBusy] = useState(false);
  const [processing,setProcessing] = useState(false);
  const [compression,setCompression] = useState<{original:number;compressed:number}|null>(null);
  const [progress,setProgress] = useState(0);
  const [feedback,setFeedback] = useState<Feedback>(null);
  const input=useRef<HTMLInputElement|null>(null);
  const xhr=useRef<XMLHttpRequest|null>(null);
  const uploadRetry=useRef<{file:File;key:string}|null>(null);
  const removeRetry=useRef<string|null>(null);
  const selectionToken=useRef(0);
  const base = apiPath(shopId,productId);
  const [nativeImageSrc,setNativeImageSrc]=useState('');
  const imageSrc = image ? (nativeMediaAvailable()?nativeImageSrc:base+'?v='+encodeURIComponent(image.version)) : '';
  useEffect(()=>{
    setNativeImageSrc('');
    if(!image||!nativeMediaAvailable())return;
    let active=true;
    void nativeProductImageSrc(shopId,productId).then(src=>{if(active)setNativeImageSrc(src);})
      .catch(()=>{if(active)setNativeImageSrc('');});
    return ()=>{active=false;};
  },[shopId,productId,image?.version]);

  useEffect(()=>{
    let cancelled=false;
    selectionToken.current++;
    setFile(null);setPreview('');setFeedback(null);setProcessing(false);setCompression(null);setImage(initialImage??null);
    fetch(base+'/meta',{credentials:'same-origin'})
      .then(async r=>{
        const data=await r.json().catch(()=>({}));
        if(!r.ok)throw new Error(toMessage(r.status,data));
        return data as {image:ProductImageMeta|null};
      }).then(data=>{if(!cancelled)setImage(data.image);})
      .catch(e=>{if(!cancelled)setFeedback({kind:'error',message:(e as Error).message})});
    return ()=>{cancelled=true;selectionToken.current++;xhr.current?.abort();xhr.current=null;};
  },[shopId,productId]);
  useEffect(()=>{
    if(!file){setPreview('');return;}
    const objectURL=URL.createObjectURL(file);
    setPreview(objectURL);
    return ()=>URL.revokeObjectURL(objectURL);
  },[file]);

  async function choose(candidate:File|null) {
    const sequence=++selectionToken.current;
    setFeedback(null);setProgress(0);setFile(null);setCompression(null);
    if(!candidate)return;
    setProcessing(true);
    uploadRetry.current=null;removeRetry.current=null;
    try {
      const compressed=await compressProductImage(candidate);
      if(sequence!==selectionToken.current)return;
      setFile(compressed);
      setCompression({original:candidate.size,compressed:compressed.size});
    }catch(error){
      if(sequence===selectionToken.current)setFeedback({kind:'error',message:(error as Error).message});
    }finally{
      if(sequence===selectionToken.current)setProcessing(false);
    }
  }
  function clearSelection(){selectionToken.current++;setFile(null);setCompression(null);setProcessing(false);setProgress(0);uploadRetry.current=null;if(input.current)input.current.value='';}

  async function upload() {
    if(!file||busy||processing||readOnly)return;
    setBusy(true);setProgress(0);setFeedback(null);
    const requestKey=uploadRetry.current?.file===file?uploadRetry.current.key:crypto.randomUUID();
    uploadRetry.current={file,key:requestKey};
    try {
      const response=nativeMediaAvailable()
        ? await nativeUploadProductImage(shopId,productId,file,requestKey) as {image:ProductImageMeta|null}
        : await new Promise<{image:ProductImageMeta|null}>((resolve,reject)=>{
        const req=new XMLHttpRequest();xhr.current=req;
        req.open('PUT',base);
        req.withCredentials=true;
        req.responseType='json';
        req.setRequestHeader('Content-Type',file.type);
        req.setRequestHeader('x-ozzyl-client','1');
        req.setRequestHeader('idempotency-key',requestKey);
        req.upload.onprogress=e=>{if(e.lengthComputable)setProgress(Math.floor(e.loaded/e.total*100));};
        req.onerror=()=>reject(new Error('নেটওয়ার্ক সমস্যা: পুনরায় চেষ্টা করুন'));
        req.onabort=()=>reject(new Error('আপলোড বাতিল হয়েছে'));
        req.onload=()=>{
          let data=req.response as {image?:ProductImageMeta|null;message?:string}|null;
          if(!data){try{data=JSON.parse(req.responseText)}catch{data={}}}
          if(req.status<200||req.status>=300){reject(new Error(toMessage(req.status,data)));return;}
          resolve({image:data?.image??null});
        };
        req.send(file);
      });
      setImage(response.image);onChange?.(response.image);
      clearSelection();removeRetry.current=null;
      setFeedback({kind:'success',message:'পণ্যের ছবি সংরক্ষণ হয়েছে'});
    }catch(e){setFeedback({kind:'error',message:(e as Error).message})}
    finally{xhr.current=null;setBusy(false);}
  }
  async function removeImage(){
    if(!image||readOnly||busy)return;
    setBusy(true);setFeedback(null);
    const key=removeRetry.current??crypto.randomUUID();
    removeRetry.current=key;
    try{
      const r=await fetch(base,{
        method:'DELETE',credentials:'same-origin',
        headers:{'x-ozzyl-client':'1','idempotency-key':key}
      });
      const body=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(toMessage(r.status,body));
      setImage(null);clearSelection();onChange?.(null);
      removeRetry.current=null;
      setFeedback({kind:'success',message:'পণ্যের ছবি সরানো হয়েছে'});
    }catch(e){setFeedback({kind:'error',message:(e as Error).message})}
    finally{setBusy(false)}
  }
  return <div className="retail-image-editor">
    <div className="retail-image-frame" aria-label="পণ্যের ছবির প্রিভিউ">
      {preview?<img src={preview} alt="নির্বাচিত পণ্যের ছবি"/>:
        imageSrc?<img src={imageSrc} alt="পণ্যের সংরক্ষিত ছবি" loading="lazy" decoding="async"/>:
        <div className="retail-image-empty"><ImageIcon size={34} strokeWidth={1.5}/><span>পণ্যের ছবি নেই</span></div>}
      {(busy||processing)&&<div className="retail-image-loading"><LoaderCircle className="retail-image-spin" size={25}/><span>{processing?'ব্রাউজারে WebP কম্প্রেস হচ্ছে…':progress?progress+'% আপলোড হয়েছে':'ছবি সেভ হচ্ছে…'}</span></div>}
    </div>
    {!readOnly&&<div className="retail-image-controls">
      <input ref={input} className="retail-image-input" id={'product-image-'+productId}
        type="file" accept="image/jpeg,image/png,image/webp" aria-label="পণ্যের ছবি নির্বাচন করুন"
        disabled={busy||processing} onChange={event=>{const selected=event.currentTarget.files?.[0]??null;event.currentTarget.value='';void choose(selected);}}/>
      <label className={'retail-image-choose'+(busy||processing?' disabled':'')} htmlFor={'product-image-'+productId}>
        <Camera size={16}/> {image?'ছবি পরিবর্তন করুন':'ছবি নির্বাচন করুন'}
      </label>
      {file&&<button type="button" disabled={busy||processing} className="retail-image-primary" onClick={()=>void upload()}>
        <UploadCloud size={16}/> আপলোড করুন
      </button>}
      {file&&<button type="button" disabled={busy||processing} className="retail-image-minor" onClick={clearSelection}>
        <XCircle size={15}/> বাতিল
      </button>}
      {image&&!file&&<button type="button" disabled={busy||processing} className="retail-image-danger" onClick={()=>void removeImage()}>
        <Trash2 size={15}/> ছবি সরান
      </button>}
      {busy&&<div className="retail-image-progress" aria-label="আপলোডের অগ্রগতি" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <span style={{width:progress+'%'}}/>
      </div>}
    </div>}
    {compression&&file&&<p className="retail-image-compression" role="status">
      <CheckCircle2 size={16}/> WebP প্রস্তুত · {(compression.original/1024).toFixed(0)} KB → {(compression.compressed/1024).toFixed(0)} KB
      {' · '+Math.max(0,Math.round((1-compression.compressed/compression.original)*100))+'% কম'}
    </p>}
    {feedback&&<p className={'retail-image-feedback '+feedback.kind} role={feedback.kind==='error'?'alert':'status'}>
      {feedback.kind==='success'?<CheckCircle2 size={16}/>:<XCircle size={16}/>}
      {feedback.message}
    </p>}
    {!readOnly&&<p className="retail-image-help">JPEG, PNG বা WebP · মূল ছবি সর্বোচ্চ ২৪ MB · ব্রাউজারেই WebP (সর্বোচ্চ ১০২৪px, ৫১২ KB) হয়ে তারপর আপলোড হবে</p>}
  </div>;
}
export default ProductImageEditor;
