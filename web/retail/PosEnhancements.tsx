import React,{useEffect,useMemo,useState} from 'react';
import {Keyboard,Search} from 'lucide-react';
import './pos-enhancements.css';

export type PosShortcutProduct={
  id:string;name:string;sku?:string;barcodeCode?:string;
  trackStock?:boolean;stockOnHand?:number;
};
export type PosShortcutOptions={
  enabled?:boolean;
  searchInputRef:React.RefObject<HTMLInputElement|null>;
  query:string;
  onQueryChange:(value:string)=>void;
  products:readonly PosShortcutProduct[];
  onChooseProduct:(id:string)=>void;
  onCloseSearch?:()=>void;
  /** Switch mobile scan tab back to product search before focusing. */
  onRequestSearch?:()=>void;
  modalOpen?:boolean;
  scannerActive?:boolean;
};

function isEditable(target:EventTarget|null):boolean{
  if(!(target instanceof Element))return false;
  return Boolean(target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'));
}
function hasBlockingDialog():boolean{
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"],.modal-wrap,[data-pos-shortcut-block]')]
    .some(node=>node.getClientRects().length>0 && getComputedStyle(node).visibility!=='hidden');
}
/**
 * Deliberately conservative: global '/' only when nobody is typing.
 * Enter, arrow keys and Escape are intercepted ONLY while the search input
 * itself has focus; scanner input and all other editable controls retain
 * their own keydown/Enter handling.
 */
export function usePosKeyboardShortcuts({
  enabled=true,searchInputRef,query,onQueryChange,products,onChooseProduct,
  onCloseSearch,onRequestSearch,modalOpen=false,scannerActive=false
}:PosShortcutOptions){
  const [highlightedIndex,setHighlightedIndex]=useState(0);
  const candidates=useMemo(()=>{
    const term=query.trim().toLocaleLowerCase();
    return products.filter(product=>(!term||[product.name,product.sku??'',product.barcodeCode??'']
      .some(value=>value.toLocaleLowerCase().includes(term)))
      &&(!product.trackStock||(product.stockOnHand??0)>0)).slice(0,8);
  },[products,query]);
  useEffect(()=>setHighlightedIndex(0),[query,products]);
  useEffect(()=>{
    if(!enabled||modalOpen||scannerActive)return;
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey)return;
      if(hasBlockingDialog())return;
      const search=searchInputRef.current;
      if(!search||search.disabled)return;
      const visible=search.getClientRects().length>0;
      const isSearchFocused=document.activeElement===search;
      // A scanner bound to an input must always receive its raw data, including Enter.
      if(event.key==='/'&&!isEditable(event.target)){
        if(!visible&&!onRequestSearch)return;
        event.preventDefault();
        if(!visible){
          onRequestSearch?.();
          // Wait until the mobile search tab is visible before moving focus.
          window.requestAnimationFrame(()=>{
            const input=searchInputRef.current;
            if(input&&!input.disabled&&input.getClientRects().length>0){input.focus();input.select();}
          });
        }else {search.focus();search.select();}
        return;
      }
      if(!visible||!isSearchFocused)return;
      if(event.key==='ArrowDown'&&candidates.length){
        event.preventDefault();
        setHighlightedIndex(index=>(index+1)%candidates.length);
      }else if(event.key==='ArrowUp'&&candidates.length){
        event.preventDefault();
        setHighlightedIndex(index=>(index-1+candidates.length)%candidates.length);
      }else if(event.key==='Enter'&&candidates.length){
        const product=candidates[Math.min(highlightedIndex,candidates.length-1)];
        event.preventDefault();
        onChooseProduct(product.id);
      }else if(event.key==='Escape'){
        event.preventDefault();
        if(query)onQueryChange('');
        else {search.blur();onCloseSearch?.();}
      }
    };
    document.addEventListener('keydown',onKeyDown);
    return ()=>document.removeEventListener('keydown',onKeyDown);
  },[enabled,modalOpen,scannerActive,searchInputRef,query,onQueryChange,onChooseProduct,onCloseSearch,onRequestSearch,candidates,highlightedIndex]);
  return {candidates,highlightedIndex,setHighlightedIndex,highlightedProductId:candidates[highlightedIndex]?.id??null};
}

/** Render immediately below/alongside the existing product-search label. */
export function PosShortcutHints({disabled=false}:{disabled?:boolean}){
  return <div className="ozzyl-pos-shortcuts" aria-label="পণ্য খোঁজার কিবোর্ড শর্টকাট">
    <Search aria-hidden="true" size={15}/>
    <span>দ্রুত খুঁজুন</span><kbd>/</kbd>
    <span className="ozzyl-pos-hint-separator">·</span>
    <Keyboard aria-hidden="true" size={15}/>
    <span>বাছুন</span><kbd>Enter</kbd>
    <span className="ozzyl-pos-hint-separator">·</span>
    <span>মুছুন / বন্ধ</span><kbd>Esc</kbd>
    {disabled&&<span className="ozzyl-pos-shortcuts-disabled">বিলিং সাময়িক বন্ধ</span>}
  </div>;
}

/** Optional accessible status; highlight matching product cards using highlightedProductId. */
export function PosSearchFeedback({query,count}:{query:string;count:number}){
  return <p className="ozzyl-pos-search-feedback" role="status" aria-live="polite">
    {query.trim()?count?count+'টি উপযুক্ত পণ্য পাওয়া গেছে':'কোনো উপযুক্ত পণ্য পাওয়া যায়নি':'সার্চে ↑ ↓ ব্যবহার করে পণ্য বাছুন'}
  </p>;
}
