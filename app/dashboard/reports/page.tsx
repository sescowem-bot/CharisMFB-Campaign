import {CampaignReportView} from '@/components/campaign-report';
import {redirect} from 'next/navigation';
import {supabaseServer} from '@/lib/supabase/server';
import {currentAccount} from '@/lib/auth/account';
import {WorkspaceShell} from '@/components/workspace-shell';
import {reportArguments,reportFilters,reportSchema} from '@/lib/analytics/report';
export const dynamic='force-dynamic';
export default async function Reports({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const account=await currentAccount();if(!account)redirect('/login');
 if(!account.owner&&!account.permissions.includes('reports.view'))redirect('/dashboard');
 const org=account.workspace.id,raw=await searchParams,params=new URLSearchParams();params.set('org',org);
 for(const key of ['from','to','run','page'])if(typeof raw[key]==='string')params.set(key,raw[key]);
 let filters:ReturnType<typeof reportFilters>;
 try{filters=reportFilters(params);}catch{return <WorkspaceShell title="Campaign reports" org={org}><div className="panel"><h2>Check your report dates</h2><p>Choose a valid date range of up to 366 days.</p></div></WorkspaceShell>;}
 const db=await supabaseServer();
 const [analytics,detailResult]=await Promise.all([db.rpc('campaign_analytics',reportArguments(filters)),db.rpc('charis_campaign_report_detail_096',{p_org:org,p_from:filters.p_from,p_until:filters.p_until,p_run:filters.run})]);
 const parsed=reportSchema.safeParse(analytics.data);
 if(analytics.error||!parsed.success)return <WorkspaceShell org={org} title="Campaign reports"><div className="panel"><h2>Report unavailable</h2><p>Campaign reporting could not be loaded. Please try again.</p></div></WorkspaceShell>;
 if(detailResult.error)return <WorkspaceShell org={org} title="Campaign reports"><div className="panel"><h2>Report details unavailable</h2><p>The reporting update is not active yet. Please try again shortly.</p></div></WorkspaceShell>;
 const data=detailResult.data&&typeof detailResult.data==='object'?detailResult.data as Record<string,unknown>:{};
 const rawE=data.engagement&&typeof data.engagement==='object'?data.engagement as Record<string,unknown>:{};
 const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.floor(v)):0;
 const failureRows=Array.isArray(data.failure_reasons)?data.failure_reasons.flatMap(value=>{
  if(!value||typeof value!=='object')return [];
  const row=value as Record<string,unknown>;
  return typeof row.outcome==='string'&&typeof row.reason==='string'&&typeof row.count==='number'?[{outcome:row.outcome,reason:row.reason,count:row.count}]:[];
 }):[];
 const detail={engagement:{open_events:num(rawE.open_events),unique_openers:num(rawE.unique_openers)||parsed.data.totals.opened,click_events:num(rawE.click_events),unique_clickers:num(rawE.unique_clickers)||parsed.data.totals.clicked},failure_reasons:failureRows};
 return <CampaignReportView filters={filters} report={parsed.data} detail={detail}/>;
}
