/** Return a focus index only when Tab must wrap or enter the dialog. */
export function wrappedTabIndex(current:number,count:number,backward:boolean):number|null {
  if(count<=0)return null;
  if(current<0)return backward?count-1:0;
  if(backward&&current===0)return count-1;
  if(!backward&&current===count-1)return 0;
  return null;
}

export function containDialogFocus(dialog:HTMLElement):()=>void {
  const previous=document.activeElement as HTMLElement|null;
  const candidates=()=>Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])',
  )).filter(element=>{
    if(!element.getClientRects().length||element.closest('[inert],[aria-hidden="true"]'))return false;
    const details=element.closest('details:not([open])');
    return !details||element.tagName==="SUMMARY";
  });
  candidates()[0]?.focus({preventScroll:true});
  const onKeyDown=(event:KeyboardEvent)=>{
    if(event.key!=="Tab"||event.altKey||event.ctrlKey||event.metaKey)return;
    const elements=candidates(),current=elements.indexOf(document.activeElement as HTMLElement);
    const next=wrappedTabIndex(current,elements.length,event.shiftKey);
    if(next!==null){event.preventDefault();elements[next].focus();}
  };
  document.addEventListener("keydown",onKeyDown,true);
  return ()=>{
    document.removeEventListener("keydown",onKeyDown,true);
    // React may run cleanup before removing the dialog; wait for the DOM update.
    window.setTimeout(()=>{
      if(dialog.isConnected)return;
      const active=document.activeElement;
      if(active!==document.body&&!dialog.contains(active))return;
      if(document.querySelector(".overlay"))return;
      const fallback=document.querySelector<HTMLElement>(".dpad button:not([disabled])");
      const target=previous&&previous!==document.body&&previous.tabIndex>=0&&previous.isConnected&&previous.getClientRects().length?previous:fallback;
      target?.focus({preventScroll:true});
    },0);
  };
}
