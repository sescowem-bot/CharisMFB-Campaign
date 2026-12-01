'use client';

import {useMemo,useState} from 'react';
import Link from 'next/link';
import {AlertTriangle,Download,MailX,Search,ShieldAlert,ShieldCheck} from 'lucide-react';

export type EmailDeliverabilityItem={
 email:string;
 category:'bounced'|'invalid'|'preparation_failed'|'complaint'|'blocked'|'failed';
 labels:string[];
 reason:string;
 campaign:string;
 campaignId:string|null;
 lastActivity:string|null;
 attempts:number;
 suppressed:boolean;
};

type Summary={bounced:number;invalid:number;preparationFailed:number;complaints:number;blocked:number;notChecked:number;valid:number;suppressed:number};

const categoryLabels:Record<string,string>={
 bounced:'Bounced',invalid:'Invalid address',preparation_failed:'Preparation failed',
 complaint:'Spam complaint',blocked:'Blocked',failed:'Failed'
};
const dateLabel=(value:string|null)=>value?new Date(value).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})+' WAT':'Not recorded';
const csvCell=(value:string)=>'"'+value.replaceAll('"','""')+'"';

export function EmailDeliverabilityReport({items,summary,generatedAt}:{items:EmailDeliverabilityItem[];summary:Summary;generatedAt:string}){
 const [filter,setFilter]=useState('all');
 const [search,setSearch]=useState('');
 const filtered=useMemo(()=>items.filter(item=>{
  const matchesFilter=filter==='all'||item.labels.includes(filter);
  const haystack=[item.email,item.reason,item.campaign,...item.labels].join(' ').toLowerCase();
  return matchesFilter&&haystack.includes(search.trim().toLowerCase());
 }),[items,filter,search]);
 function exportCsv(){
  const header=['Email address','Classification','Suppression status','Reason','Campaign','Last recorded (WAT)','Recorded attempts'];
  const rows=filtered.map(item=>[item.email,item.labels.map(label=>categoryLabels[label]||label).join('; '),item.suppressed?'Suppressed from future sends':'Not on suppression list',item.reason,item.campaign,dateLabel(item.lastActivity),String(item.attempts)]);
  const csv=[header,...rows].map(row=>row.map(value=>csvCell(String(value))).join(',')).join('\r\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const link=document.createElement('a');
  link.href=url;link.download='charis-email-deliverability-'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
 }
 return <div className="deliverability-report">
  <section className="deliverability-summary" aria-label="Email deliverability summary">
   <article><span><MailX size={16}/> Bounced & suppressed</span><strong>{summary.bounced}</strong><small>Provider-reported bounce addresses blocked from future sends</small></article>
   <article><span><AlertTriangle size={16}/> Invalid addresses</span><strong>{summary.invalid}</strong><small>Failed email validation and held until corrected</small></article>
   <article><span><ShieldAlert size={16}/> Preparation failures</span><strong>{summary.preparationFailed}</strong><small>Could not be prepared; not counted as provider bounces</small></article>
   <article><span><Search size={16}/> Not yet validated</span><strong>{summary.notChecked}</strong><small>Contacts still awaiting email validation</small></article>
  </section>
  <div className="deliverability-healthline">
   <span><ShieldCheck size={15}/> {summary.suppressed} addresses currently on the suppression list</span>
   <span>{summary.valid} contacts have a recorded valid email check</span>
   {(summary.complaints+summary.blocked)>0&&<span>{summary.complaints} complaints · {summary.blocked} blocked</span>}
  </div>
  <section className="panel deliverability-table-panel">
   <div className="deliverability-toolbar">
    <div><h2>Email exceptions</h2><p>One row per email address. Repeated provider events are consolidated.</p></div>
    <button type="button" className="btn secondary" onClick={exportCsv} disabled={!filtered.length}><Download size={15}/> Export CSV</button>
   </div>
   <div className="deliverability-filters">
    <label className="deliverability-search"><Search size={16}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search email, reason or campaign" aria-label="Search email exceptions"/></label>
    <select value={filter} onChange={event=>setFilter(event.target.value)} aria-label="Filter email exceptions">
     <option value="all">All exceptions ({items.length})</option>
     <option value="bounced">Bounced ({summary.bounced})</option>
     <option value="invalid">Invalid ({summary.invalid})</option>
     <option value="preparation_failed">Preparation failures ({summary.preparationFailed})</option>
     <option value="complaint">Complaints ({summary.complaints})</option>
     <option value="blocked">Blocked ({summary.blocked})</option>
    </select>
   </div>
   {filtered.length?<div className="deliverability-table-scroll"><table className="deliverability-table">
    <thead><tr><th>Email address</th><th>Classification</th><th>Reason</th><th>Last campaign</th><th>Last recorded</th><th>Future sending</th></tr></thead>
    <tbody>{filtered.map(item=><tr key={item.email}>
     <td><strong>{item.email}</strong><small>{item.attempts} recorded attempt{item.attempts===1?'':'s'}</small></td>
     <td><div className="deliverability-tags">{item.labels.map(label=><span key={label} className={'deliverability-tag tag-'+label}>{categoryLabels[label]||label}</span>)}</div></td>
     <td className="deliverability-reason">{item.reason}</td>
     <td>{item.campaignId?<Link className="deliverability-campaign-link" href={'/dashboard/communications/history?id='+item.campaignId}>{item.campaign}</Link>:item.campaign||'Not linked to a campaign'}</td>
     <td>{dateLabel(item.lastActivity)}</td>
     <td><span className={item.suppressed?'deliverability-state is-held':'deliverability-state is-review'}>{item.suppressed?'Suppressed':'Held / review'}</span></td>
    </tr>)}</tbody>
   </table></div>:<div className="deliverability-empty"><ShieldCheck size={22}/><strong>{items.length?'No matching email exceptions':'No email exceptions recorded'}</strong><p>{items.length?'Try another search or filter.':'New bounced and invalid addresses will appear here automatically.'}</p></div>}
   <p className="deliverability-generated">Report refreshed {dateLabel(generatedAt)} · Showing {filtered.length} of {items.length} unique addresses</p>
  </section>
  <aside className="deliverability-guidance">
   <strong>How Charis handles these addresses</strong>
   <p>Confirmed bounces, complaints and blocked addresses are suppressed before future sends. Invalid addresses are held until the contact details are corrected and validated again. Preparation failures are shown separately because the email may never have reached the provider.</p>
   <p>Contact records are retained for audit. A bounced address is not silently deleted; if a customer provides a corrected address, validate the new address before including it in another campaign.</p>
  </aside>
 </div>;
}
