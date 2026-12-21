import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {reportArguments,reportFilters,reportSchema} from '@/lib/analytics/report';
import {buildCampaignReportXlsx} from '@/lib/analytics/report-xlsx';
export const runtime='nodejs';
export const maxDuration=30;
function record(value:unknown):Record<string,unknown>{return value&&typeof value==='object'?value as Record<string,unknown>:{};}
function count(value:unknown){return typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.floor(value)):0;}
function failureRows(value:unknown){return Array.isArray(value)?value.flatMap(item=>{const row=record(item);return typeof row.outcome==='string'&&typeof row.reason==='string'&&typeof row.count==='number'?[{outcome:row.outcome,reason:row.reason,count:row.count}]:[]}):[];}
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 try{
  const account=await currentAccount();
  if(!account)return Response.json({error:'Verified staff sign-in required'},{status:401,headers});
  if(!account.owner&&!account.permissions.includes('reports.view'))return Response.json({error:'Reporting access denied'},{status:403,headers});
  const params=new URL(request.url).searchParams;params.set('org',account.workspace.id);
  let filters:ReturnType<typeof reportFilters>;
  try{filters=reportFilters(params);}catch{return Response.json({error:'Choose a valid reporting period of up to 366 days.'},{status:400,headers});}
  const db=await supabaseServer();
  const [analytics,details]=await Promise.all([
   db.rpc('campaign_analytics',reportArguments(filters,true)),
   db.rpc('charis_campaign_report_detail_096',{p_org:account.workspace.id,p_from:filters.p_from,p_until:filters.p_until,p_run:filters.run})
  ]);
  const report=reportSchema.safeParse(analytics.data);
  if(analytics.error||!report.success||details.error)return Response.json({error:'The workbook could not be prepared. Please try again.'},{status:503,headers});
  const detailData=record(details.data),raw=record(detailData.engagement);
  const detail={engagement:{open_events:count(raw.open_events),unique_openers:count(raw.unique_openers),click_events:count(raw.click_events),unique_clickers:count(raw.unique_clickers)},failure_reasons:failureRows(detailData.failure_reasons)};
  const period=filters.from===filters.to?filters.from:filters.from+' to '+filters.to;
  const workbook=buildCampaignReportXlsx(report.data,detail,period);
  return new Response(new Uint8Array(workbook),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="charis-campaign-report-${filters.from}-${filters.to}.xlsx"`,'Content-Length':String(workbook.length)}});
 }catch{return Response.json({error:'Workbook export is temporarily unavailable.'},{status:503,headers});}
}
