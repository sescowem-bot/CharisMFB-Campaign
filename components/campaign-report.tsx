import Link from 'next/link';
import {WorkspaceShell} from '@/components/workspace-shell';
import {rate,type CampaignReport,type reportFilters} from '@/lib/analytics/report';
import {ReportExportActions} from '@/components/report-export-actions';

const number=(value:number)=>value.toLocaleString('en-NG');
const percent=(value:number,total:number)=>total>0?Math.min(100,(value/total)*100):0;

export function CampaignReportView({filters,report}:{filters:ReturnType<typeof reportFilters>;report:CampaignReport}){
 const f=filters,t=report.totals;
 const url=(page:number,run=f.run)=>{const q=new URLSearchParams({org:f.org,from:f.from,to:f.to,page:String(page)});if(run)q.set('run',run);return '/dashboard/reports?'+q;};
 const exportQuery=new URLSearchParams({org:f.org,from:f.from,to:f.to});if(f.run)exportQuery.set('run',f.run);
 const cards=[
  {label:'Audience queued',value:t.recipients,note:`${number(report.total_runs)} campaign runs`,tone:'violet'},
  {label:'Submitted',value:t.submitted,note:`${number(t.attempts)} dispatch attempts`,tone:'blue'},
  {label:'Accepted',value:t.accepted,note:'Accepted by email provider',tone:'indigo'},
  {label:'Delivered',value:t.delivered,note:`${rate(t.delivered,t.submitted)} of submissions`,tone:'green'},
  {label:'Unique opens',value:t.opened,note:`${rate(t.opened,t.submitted)} of submissions`,tone:'amber'},
  {label:'Unique clicks',value:t.clicked,note:`${rate(t.clicked,t.submitted)} of submissions`,tone:'teal'}
 ];
 const funnel=[{label:'Audience queued',value:t.recipients,color:'queued'},{label:'Submitted to provider',value:t.submitted,color:'submitted'},{label:'Accepted by provider',value:t.accepted,color:'accepted'},{label:'Confirmed delivered',value:t.delivered,color:'delivered'}];
 const maxDaily=Math.max(1,...report.daily.map(d=>d.recipients));
 const engagement=[{label:'Opened',value:t.opened,color:'opened'},{label:'Clicked',value:t.clicked,color:'clicked'}];
 const generated=new Date(report.generated_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'long',timeStyle:'short'});
 return <WorkspaceShell org={f.org} title="Campaign reports">
  <div className="campaign-report-print">
   <header className="report-masthead">
    <div className="report-brand-lockup"><div className="report-brand-mark">C</div><div><strong>CHARIS</strong><small>MICROFINANCE BANK LTD</small></div></div>
    <div className="report-masthead-meta"><span>MANAGEMENT REPORTING</span><strong>Campaign intelligence</strong><small>Generated {generated} WAT</small></div>
   </header>
   <section className="report-intro">
    <div><span className="report-overline">CUSTOMER COMMUNICATIONS CENTRE</span><h1>Campaign performance</h1><p>Delivery, engagement and recipient outcomes across your selected reporting period.</p></div>
    <div className="report-period"><small>REPORTING PERIOD · UTC</small><strong>{f.from}</strong><span>to</span><strong>{f.to}</strong></div>
   </section>
   <form method="get" className="panel report-filters"><input type="hidden" name="org" value={f.org}/>{f.run&&<input type="hidden" name="run" value={f.run}/>}<label>Queued from<input type="date" name="from" defaultValue={f.from} required/></label><label>Queued through<input type="date" name="to" defaultValue={f.to} required/></label><button className="btn" type="submit">Apply dates</button><ReportExportActions/><Link className="btn secondary" href={'/api/reports/campaigns?'+exportQuery}>Export CSV</Link>{f.run&&<Link className="inline-link" href={url(1,null)}>View all campaigns</Link>}</form>
   <div className="report-context"><span>Snapshot: {new Date(report.generated_at).toISOString()}</span><span>{report.total_runs.toLocaleString()} campaign runs · Cumulative outcomes</span></div>
   <section className="report-section">
    <div className="report-section-heading"><div><span className="report-overline">01 / EXECUTIVE OVERVIEW</span><h2>Performance at a glance</h2></div><span className="report-live-label">REPORT SNAPSHOT</span></div>
    <div className="report-metrics">{cards.map((c,i)=><article className={`report-kpi tone-${c.tone}`} key={c.label}><div className="report-kpi-top"><span>{c.label}</span><i>{String(i+1).padStart(2,'0')}</i></div><strong>{number(c.value)}</strong><small>{c.note}</small></article>)}</div>
   </section>
   <section className="report-analysis-grid">
    <article className="panel report-panel report-funnel-panel"><div className="report-panel-heading"><div><span className="report-overline">DELIVERY PIPELINE</span><h2>Recipient journey</h2></div><span className="report-panel-tag">Volume</span></div>
     <div className="report-funnel">{funnel.map((item,index)=><div className="report-funnel-row" key={item.label}><div className="report-funnel-label"><span>{item.label}</span><strong>{number(item.value)}</strong></div><div className="report-track"><i className={item.color} style={{width:`${percent(item.value,Math.max(1,t.recipients))}%`}}/></div></div>)}</div>
     <p className="report-footnote">Accepted means the provider has accepted the message for processing. Delivery is counted only after a delivery event is confirmed.</p>
    </article>
    <article className="panel report-panel"><div className="report-panel-heading"><div><span className="report-overline">AUDIENCE RESPONSE</span><h2>Engagement signals</h2></div><span className="report-panel-tag">Unique recipients</span></div>
     {engagement.map(item=><div className="report-engagement" key={item.label}><div><span>{item.label}</span><strong>{number(item.value)}</strong></div><div className="report-track"><i className={item.color} style={{width:`${percent(item.value,Math.max(1,t.submitted))}%`}}/></div><small>{rate(item.value,t.submitted)} of submissions</small></div>)}
     <div className="report-engagement-summary"><div><small>Delivery rate</small><strong>{rate(t.delivered,t.submitted)}</strong></div><div><small>Click rate</small><strong>{rate(t.clicked,t.submitted)}</strong></div></div>
    </article>
   </section>
   <section className="panel report-panel report-trend-panel"><div className="report-panel-heading"><div><span className="report-overline">QUEUE ACTIVITY</span><h2>Audience and delivery trend</h2><p>Campaign volume grouped by queue date. Delivery is cumulative to this report snapshot.</p></div></div>
    {report.daily.length?<div className="report-chart" role="list" aria-label="Queue date cohorts"><div className="report-legend"><span className="legend-audience">Audience queued</span><span className="legend-delivered">Confirmed delivery</span></div>{report.daily.map(d=><div className="report-chart-row" role="listitem" key={d.day}><time dateTime={d.day}>{d.day}</time><div className="report-bars" aria-hidden="true"><div className="report-bar audience" style={{width:`${100*d.recipients/maxDaily}%`}}/><div className="report-bar delivered" style={{width:`${100*d.delivered/maxDaily}%`}}/></div><span>{number(d.recipients)} queued <b>·</b> {number(d.delivered)} delivered</span></div>)}</div>:<div className="report-empty"><h3>No campaign activity in this period</h3><p>Choose another reporting period or create an approved campaign.</p><Link className="btn secondary" href={`/dashboard/communications?org=${f.org}`}>Open Campaign Centre</Link></div>}
   </section>
   <section className="panel report-panel report-exceptions"><div className="report-panel-heading"><div><span className="report-overline">DELIVERY CONTROL</span><h2>Exceptions and preferences</h2><p>Recipient outcomes requiring operational attention.</p></div></div>
    <div className="report-exception-grid">{[{label:'Failed',value:t.failed},{label:'Bounced',value:t.bounced},{label:'Complaints',value:t.complained},{label:'Unsubscribed',value:t.unsubscribed},{label:'Skipped',value:t.skipped},{label:'Awaiting dispatch',value:t.waiting},{label:'Uncertain',value:t.unknown}].map(x=><div key={x.label}><small>{x.label}</small><strong>{number(x.value)}</strong></div>)}</div>
    <p className="report-footnote">Uncertain outcomes must be reviewed with the provider before any resend. Opens and clicks are unique recipients with recorded events and may include automated security activity. Missing tracking data must not be interpreted as zero engagement.</p>
   </section>
   <section className="panel report-panel report-campaigns"><div className="report-panel-heading"><div><span className="report-overline">CAMPAIGN REGISTER</span><h2>Campaign performance</h2><p>Campaign runs and cumulative unique recipient outcomes.</p></div><span className="report-panel-tag">{number(report.total_runs)} runs</span></div>
    <div className="report-table-wrap" tabIndex={0} role="region" aria-label="Campaign performance table"><table className="report-table"><caption>Campaign performance by run</caption><thead><tr>{['Campaign','Queue date','Status','Audience','Submitted','Accepted','Delivered','Opens','Clicks','Bounces','Failed'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{report.runs.map(r=><tr key={r.id}><th scope="row"><Link className="inline-link" href={url(1,r.id)}>{r.name||'Untitled campaign'}</Link><small>{r.provider}</small></th><td>{r.created_at.slice(0,10)}</td><td><span className="status-chip">{r.status}</span></td>{[r.recipients,r.submitted,r.accepted,r.delivered,r.opened,r.clicked,r.bounced,r.failed].map((value,i)=><td key={i}>{number(value)}</td>)}</tr>)}</tbody></table></div>
    {!report.runs.length&&<p className="muted">No campaign runs on this page.</p>}
    <nav className="report-pagination" aria-label="Report pages"><span>Page {f.page} of {Math.max(1,Math.ceil(report.total_runs/50))}</span><div className="actions">{f.page>1&&<Link className="btn secondary" href={url(f.page-1)}>Previous</Link>}{f.page*50<report.total_runs&&f.page<2001&&<Link className="btn secondary" href={url(f.page+1)}>Next</Link>}</div></nav>
   </section>
   <footer className="report-document-footer"><span>CHARIS MICROFINANCE BANK LTD · CUSTOMER COMMUNICATIONS</span><span>CONFIDENTIAL · INTERNAL MANAGEMENT USE</span></footer>
  </div>
 </WorkspaceShell>;
}
