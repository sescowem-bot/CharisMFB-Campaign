'use client';
import {useMemo,useState} from 'react';
import Link from 'next/link';
import {ArrowUpRight,FileText,Search,Trash2,Check,Edit3} from 'lucide-react';
type Draft={id:string;subject:string;draft_name?:string;channel:'email'|'sms';step:number;updated_at:string;updated_by:string};
export function SharedCampaignDrafts({initialDrafts}:{initialDrafts:Draft[]}){
 const [drafts,setDrafts]=useState(initialDrafts);
 const [query,setQuery]=useState('');
 const [channel,setChannel]=useState<'all'|'email'|'sms'>('all');
 const [sort,setSort]=useState<'newest'|'oldest'|'name'>('newest');
 const [editing,setEditing]=useState<string|null>(null);
 const [names,setNames]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 const filtered=useMemo(()=>drafts.filter(d=>{
  const label=d.draft_name||d.subject||'Untitled campaign';
  return (channel==='all'||d.channel===channel)&&(!query.trim()||label.toLowerCase().includes(query.trim().toLowerCase())||(d.subject||'').toLowerCase().includes(query.trim().toLowerCase()));
 }).sort((a,b)=>sort==='name'?(a.draft_name||a.subject||'').localeCompare(b.draft_name||b.subject||''):sort==='oldest'?a.updated_at.localeCompare(b.updated_at):b.updated_at.localeCompare(a.updated_at)),[drafts,query,channel,sort]);
 async function rename(d:Draft){
  const name=(names[d.id]??d.draft_name??d.subject??'').trim();
  if(!name){setNotice('Enter a name for this draft.');return;}
  setBusy(d.id);setNotice('');
  try{const response=await fetch('/api/direct/drafts',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:d.id,name})});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Could not rename draft.');
   setDrafts(old=>old.map(item=>item.id===d.id?{...item,draft_name:name}:item));setEditing(null);setNotice('Draft name updated.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not rename draft.');}finally{setBusy(null);}
 }
 async function remove(d:Draft){
  if(!window.confirm('Delete this saved campaign draft? This cannot be undone.'))return;
  setBusy(d.id);setNotice('');
  try{const response=await fetch('/api/direct/drafts',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:d.id})});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Could not delete draft.');
   setDrafts(old=>old.filter(item=>item.id!==d.id));setNotice('Draft deleted.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not delete draft.');}finally{setBusy(null);}
 }
 return <section className="charis-drafts-page">
  <div className="charis-drafts-toolbar">
   <label className="charis-drafts-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search drafts" aria-label="Search drafts"/></label>
   <select aria-label="Filter by channel" value={channel} onChange={e=>setChannel(e.target.value as typeof channel)}><option value="all">All channels</option><option value="email">Email</option><option value="sms">SMS</option></select>
   <select aria-label="Sort drafts" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option></select>
  </div>
  <p className="muted" role="status" aria-live="polite">{notice||filtered.length+' saved campaign'+(filtered.length===1?'':'s')}</p>
  {!filtered.length?<div className="charis-drafts-empty"><FileText size={28}/><h2>{drafts.length?'No matching drafts':'No saved drafts yet'}</h2><p>{drafts.length?'Try another search or channel filter.':'Your saved campaigns will appear here. Saving a draft never sends it.'}</p><Link className="btn" href="/dashboard/communications/new">Create Campaign</Link></div>:
   <div className="charis-drafts-list">{filtered.map(d=>{
    const label=d.draft_name||d.subject||'Untitled campaign';
    return <article className="charis-draft-card" key={d.id}>
     <div className="charis-draft-card-main"><span className="charis-draft-icon"><FileText size={19}/></span><div className="charis-draft-card-copy">
      {editing===d.id?<div className="charis-draft-rename"><input aria-label="Draft name" maxLength={160} value={names[d.id]??label} onChange={e=>setNames(old=>({...old,[d.id]:e.target.value}))}/><button className="btn secondary" type="button" disabled={busy===d.id} onClick={()=>void rename(d)}><Check size={15}/> Save</button></div>:<strong>{label}</strong>}
      <small>{d.channel.toUpperCase()} · {d.subject&&d.subject!==label?d.subject+' · ':''}Updated {new Date(d.updated_at).toLocaleString('en-NG',{dateStyle:'medium',timeStyle:'short'})}</small>
     </div></div>
     <div className="charis-draft-card-actions"><Link className="btn" href={'/dashboard/communications/new?draft='+encodeURIComponent(d.id)}>Continue <ArrowUpRight size={15}/></Link>
      {editing!==d.id&&<button className="btn secondary" type="button" onClick={()=>{setNames(old=>({...old,[d.id]:label}));setEditing(d.id);}}><Edit3 size={15}/> Rename</button>}
      <button className="btn secondary" type="button" disabled={busy===d.id} onClick={()=>void remove(d)}><Trash2 size={15}/> Delete</button>
     </div>
    </article>;
   })}</div>}
 </section>;
}
