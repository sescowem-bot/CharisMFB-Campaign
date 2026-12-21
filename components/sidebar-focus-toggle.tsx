'use client';

import {useEffect,useState} from 'react';
import {PanelLeftClose,PanelLeftOpen} from 'lucide-react';

/** Hide the navigation rail while keeping a persistent, accessible way back. */
export function SidebarFocusToggle(){
 const [focused,setFocused]=useState(false);
 useEffect(()=>{
  document.body.classList.toggle('charis-focus-mode',focused);
  return ()=>document.body.classList.remove('charis-focus-mode');
 },[focused]);
 return <button
  type="button"
  className="focus-mode-toggle"
  aria-pressed={focused}
  aria-label={focused?'Exit focus mode and show navigation':'Enter focus mode and hide navigation'}
  title={focused?'Exit focus mode':'Focus mode'}
  onClick={()=>setFocused(value=>!value)}
 >
  {focused?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}
  <span>{focused?'Exit focus mode':'Focus mode'}</span>
 </button>;
}
