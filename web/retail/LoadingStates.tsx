import React,{useCallback,useRef,useState} from 'react';
import {AlertCircle,Inbox,RefreshCw} from 'lucide-react';
import './pos-enhancements.css';

export type SkeletonVariant='page'|'cards'|'list'|'product';
export function LoadingSkeleton({variant='page',count=3,label='তথ্য লোড হচ্ছে'}:{
  variant?:SkeletonVariant;count?:number;label?:string;
}){
  const safeCount=Math.min(10,Math.max(1,Math.floor(count)||1));
  return <section className={'ozzyl-loading-skeleton variant-'+variant}
    aria-busy="true" aria-label={label} role="status">
    <span className="ozzyl-sr-only">{label}</span>
    {variant==='page'&&<div className="ozzyl-skeleton-heading" aria-hidden="true"/>}
    <div className="ozzyl-skeleton-grid" aria-hidden="true">
      {Array.from({length:safeCount},(_,index)=><div className="ozzyl-skeleton-card" key={index}>
        <span className="ozzyl-skeleton-line wide"/><span className="ozzyl-skeleton-line"/>
        {variant!=='list'&&<span className="ozzyl-skeleton-line small"/>}
      </div>)}
    </div>
  </section>;
}

/** Indeterminate progress only; progress percentages would be invented. */
export function RouteLoadingIndicator({loading,label='পৃষ্ঠা লোড হচ্ছে'}:{loading:boolean;label?:string}){
  return loading?<div className="ozzyl-route-loading" role="progressbar" aria-label={label}
    aria-valuetext={label} data-testid="route-loading">
    <span className="ozzyl-route-loading-track" aria-hidden="true"/>
    <span className="ozzyl-sr-only">{label}</span>
  </div>:null;
}
export function AsyncStatePanel({kind,title,message,onRetry,retryLabel='আবার চেষ্টা করুন'}:{
  kind:'empty'|'error';title?:string;message?:string;onRetry?:()=>void;retryLabel?:string;
}){
  return <section className={'ozzyl-async-state is-'+kind} role={kind==='error'?'alert':'status'}>
    <div className="ozzyl-async-state-icon">{kind==='error'?<AlertCircle size={22}/>:<Inbox size={22}/>}</div>
    <h3>{title??(kind==='error'?'তথ্য আনা যায়নি':'এখানে এখনো কিছু নেই')}</h3>
    <p>{message??(kind==='error'?'নেটওয়ার্ক যাচাই করে আবার চেষ্টা করুন।':'নতুন তথ্য যোগ করলে এখানে দেখা যাবে।')}</p>
    {onRetry&&<button type="button" onClick={onRetry}><RefreshCw aria-hidden="true" size={17}/>{retryLabel}</button>}
  </section>;
}
export function AsyncContentState({status,children,errorMessage,onRetry,emptyMessage,skeleton='page'}:{
  status:'ready'|'loading'|'empty'|'error';
  children:React.ReactNode;
  errorMessage?:string;emptyMessage?:string;onRetry?:()=>void;skeleton?:SkeletonVariant;
}){
  if(status==='loading')return <LoadingSkeleton variant={skeleton}/>;
  if(status==='error')return <AsyncStatePanel kind="error" message={errorMessage} onRetry={onRetry}/>;
  if(status==='empty')return <AsyncStatePanel kind="empty" message={emptyMessage}/>;
  return <>{children}</>;
}

/** Wrap only actual async actions; synchronous transitions should not fake a loading state. */
export function useAsyncOperation(){
  const [pending,setPending]=useState(false);
  const active=useRef(false);
  const run=useCallback(async <T,>(action:()=>Promise<T>):Promise<T|undefined>=>{
    if(active.current)return undefined;
    active.current=true;
    setPending(true);
    try{return await action();}
    finally{active.current=false;setPending(false);}
  },[]);
  return {pending,run};
}
