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
 const deliveryRate=rate(t.delivered,t.submitted);
 const openOfDelivered=rate(t.opened,t.delivered);
 const clickOfDelivered=rate(t.clicked,t.delivered);
 const notConfirmed=Math.max(0,t.submitted-t.delivered);
 const findings=[
  {title:'Delivery confirmation',value:number(t.delivered)+' of '+number(t.submitted)+' submissions ('+deliveryRate+') have a confirmed delivery event.',meaning:'A provider submission or acceptance is not the same as delivery to a recipient inbox. The report counts delivery only when a delivery event has been recorded.',action:t.delivered<t.submitted?'Review recipient-level outcomes for submissions without delivery confirmation. Separate delayed callbacks from actual failures before deciding on any resend.':'Continue monitoring provider delivery events and investigate any later bounce notifications.'},
  {title:'Recorded opens',value:number(t.opened)+' unique recipients have an open event recorded; this is '+openOfDelivered+' of confirmed deliveries.',meaning:'Open tracking records a tracking-pixel event. Email privacy features, image blocking and automated security systems can affect this figure, so it is an indicator rather than proof that a person read the message.',action:'Use opens as a directional measure only. Compare results across campaigns using the same tracking configuration.'},
  {title:'Recorded clicks',value:t.clicked>0?number(t.clicked)+' unique recipients have at least one click event recorded ('+clickOfDelivered+' of confirmed deliveries).':'No click events are currently recorded for this reporting selection.',meaning:t.clicked>0?'The count represents recipients with a recorded click event, not the total number of times links were clicked.':'A zero means no click event is present in Charis reporting data. It does not, by itself, establish that nobody clicked a link. Tracking configuration, webhook subscriptions and provider event reconciliation must be checked.',action:t.clicked===0?'Confirm SendByte click tracking is enabled, the email.clicked webhook event is subscribed, and reconciliation has been run. Do not describe this result as zero customer interest until tracking is verified.':'Review campaign links and landing-page activity alongside unique click counts.'},
  {title:'Delivery exceptions',value:number(t.failed)+' failed outcomes and '+number(t.bounced)+' bounced recipients are recorded.',meaning:'Failed outcomes and bounces are different delivery exceptions. A failure may occur during processing or provider submission; a bounce is a provider-reported delivery failure. This aggregate report does not contain the underlying recipient-level error reasons.',action:'Open recipient outcome details, group failures by provider error reason, correct invalid addresses where appropriate and only retry records confirmed safe to resend.'}
 ];
 const campaignAnalysis=report.runs.map(r=>({run:r,delivery:rate(r.delivered,r.submitted),open:rate(r.opened,r.delivered),click:rate(r.clicked,r.delivered),deliveryGap:Math.max(0,r.submitted-r.delivered)}));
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
   <section className="panel report-panel report-management-analysis">
    <div className="report-panel-heading"><div><span className="report-overline">02 / MANAGEMENT COMMENTARY</span><h2>What the results mean</h2><p>Interpretation of recorded outcomes, with recommended control actions.</p></div></div>
    <div className="report-analysis-intro"><strong>Overall assessment</strong><p>During the selected period, {number(t.recipients)} recipients were included across {number(report.total_runs)} campaign runs. The provider received {number(t.submitted)} submissions and {number(t.delivered)} deliveries have been confirmed. This represents a confirmed delivery rate of {deliveryRate} against submissions. The remaining {number(notConfirmed)} submissions do not yet have a delivery confirmation in this report; they must be reviewed by recipient outcome before being classified as failed or considered for another send.</p></div>
    <div className="report-findings">{findings.map((item,i)=><article className="report-finding" key={item.title}><div className="report-finding-number">{String(i+1).padStart(2,'0')}</div><div><h3>{item.title}</h3><strong>{item.value}</strong><p>{item.meaning}</p><div className="report-action"><b>Recommended review:</b> {item.action}</div></div></article>)}</div>
    <div className="report-methodology"><strong>How to read these figures</strong><p>Audience queued, provider submissions, provider acceptance, confirmed delivery, opens and clicks describe different stages or events. They are not interchangeable and should not be added together. Opens and clicks are unique-recipient event counts in this report; automated security activity may also be recorded. A missing event is reported as not recorded, not as proof that the recipient did not engage.</p></div>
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
   <section className="panel report-panel report-campaign-diagnostics">
    <div className="report-panel-heading"><div><span className="report-overline">03 / CAMPAIGN-BY-CAMPAIGN REVIEW</span><h2>Individual campaign assessment</h2><p>Delivery and engagement measures are calculated separately for each campaign run.</p></div></div>
    <div className="report-diagnostic-list">{campaignAnalysis.map(({run,delivery,open,click,deliveryGap})=><article key={run.id} className="report-diagnostic"><div className="report-diagnostic-head"><div><h3>{run.name||'Untitled campaign'}</h3><small>{run.created_at.slice(0,10)} · {run.provider} · {run.status}</small></div><strong>{delivery} delivery rate</strong></div><div className="report-diagnostic-stats"><div><small>Audience</small><b>{number(run.recipients)}</b></div><div><small>Submitted</small><b>{number(run.submitted)}</b></div><div><small>Delivered</small><b>{number(run.delivered)}</b></div><div><small>Recorded opens</small><b>{number(run.opened)}</b></div><div><small>Recorded clicks</small><b>{number(run.clicked)}</b></div><div><small>Failed</small><b>{number(run.failed)}</b></div><div><small>Bounced</small><b>{number(run.bounced)}</b></div></div><p>{number(run.delivered)} of {number(run.submitted)} submissions have confirmed delivery. {deliveryGap>0?number(deliveryGap)+' submissions do not yet have a recorded delivery confirmation; inspect their individual statuses before classifying them.':'All submitted recipients in this run have a recorded delivery confirmation.'} Recorded open rate against delivered recipients: {open}. Recorded click rate against delivered recipients: {click}{run.clicked===0?'; click activity is not evidenced in Charis event records for this run, so verify SendByte tracking before interpreting this as no customer clicks.':'.'}</p></article>)}</div>
   </section>
   <section className="panel report-panel report-trend-panel"><div className="report-panel-heading"><div><span className="report-overline">QUEUE ACTIVITY</span><h2>Audience and delivery trend</h2><p>Campaign volume grouped by queue date. Delivery is cumulative to this report snapshot.</p></div></div>
    {report.daily.length?<div className="report-chart" role="list" aria-label="Queue date cohorts"><div className="report-legend"><span className="legend-audience">Audience queued</span><span className="legend-delivered">Confirmed delivery</span></div>{report.daily.map(d=><div className="report-chart-row" role="listitem" key={d.day}><time dateTime={d.day}>{d.day}</time><div className="report-bars" aria-hidden="true"><div className="report-bar audience" style={{width:`${100*d.recipients/maxDaily}%`}}/><div className="report-bar delivered" style={{width:`${100*d.delivered/maxDaily}%`}}/></div><span>{number(d.recipients)} queued <b>·</b> {number(d.delivered)} delivered</span></div>)}</div>:<div className="report-empty"><h3>No campaign activity in this period</h3><p>Choose another reporting period or create an approved campaign.</p><Link className="btn secondary" href={`/dashboard/communications?org=${f.org}`}>Open Campaign Centre</Link></div>}
   </section>
   <section className="panel report-panel report-exceptions"><div className="report-panel-heading"><div><span className="report-overline">DELIVERY CONTROL</span><h2>Exceptions and preferences</h2><p>Recipient outcomes requiring operational attention.</p></div></div>
    <div className="report-exception-grid">{[{label:'Failed',value:t.failed},{label:'Bounced',value:t.bounced},{label:'Complaints',value:t.complained},{label:'Unsubscribed',value:t.unsubscribed},{label:'Skipped',value:t.skipped},{label:'Awaiting dispatch',value:t.waiting},{label:'Uncertain',value:t.unknown}].map(x=><div key={x.label}><small>{x.label}</small><strong>{number(x.value)}</strong></div>)}</div>
    <p className="report-footnote">Uncertain outcomes must be reviewed with the provider before any resend. Opens and clicks are unique recipients with recorded events and may include automated security activity. Missing tracking data must not be interpreted as zero engagement.</p>
   </section>
   <section className="panel report-panel report-campaigns"><div className="report-panel-heading"><div><span className="report-overline">CAMPAIGN REGISTER</span><h2>Campaign performance</h2><p>Campaign runs and cumulative unique recipient outcomes.</p></div><span className="report-panel-tag">{number(report.total_runs)} runs</span></div>
    <div className="report-table-wrap" tabIndex={0} role="region" aria-label="Campaign performance table"><table className="report-table"><caption>Campaign performance by run</caption><thead><tr>{['Campaign','Queue date','Status','Audience','Submitted','Accepted','Delivered','Delivery rate','Opens','Clicks','Bounces','Failed'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{report.runs.map(r=><tr key={r.id}><th scope="row"><Link className="inline-link" href={url(1,r.id)}>{r.name||'Untitled campaign'}</Link><small>{r.provider}</small></th><td>{r.created_at.slice(0,10)}</td><td><span className="status-chip">{r.status}</span></td>{[r.recipients,r.submitted,r.accepted,r.delivered].map((value,i)=><td key={i}>{number(value)}</td>)}<td>{rate(r.delivered,r.submitted)}</td>{[r.opened,r.clicked,r.bounced,r.failed].map((value,i)=><td key={i}>{number(value)}</td>)}</tr>)}</tbody></table></div>
    {!report.runs.length&&<p className="muted">No campaign runs on this page.</p>}
    <nav className="report-pagination" aria-label="Report pages"><span>Page {f.page} of {Math.max(1,Math.ceil(report.total_runs/50))}</span><div className="actions">{f.page>1&&<Link className="btn secondary" href={url(f.page-1)}>Previous</Link>}{f.page*50<report.total_runs&&f.page<2001&&<Link className="btn secondary" href={url(f.page+1)}>Next</Link>}</div></nav>
   </section>
   <footer className="report-document-footer"><span>CHARIS MICROFINANCE BANK LTD · CUSTOMER COMMUNICATIONS</span><span>CONFIDENTIAL · INTERNAL MANAGEMENT USE</span></footer>
  </div>
 </WorkspaceShell>;
}
