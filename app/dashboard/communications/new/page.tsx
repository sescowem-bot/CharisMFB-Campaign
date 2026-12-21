import {randomUUID} from 'node:crypto';
import Link from 'next/link';
import {redirect} from 'next/navigation';
import {currentAccount} from '@/lib/auth/account';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {supabaseServer} from '@/lib/supabase/server';
import {WorkspaceShell} from '@/components/workspace-shell';
import {DirectCompose} from '@/components/direct-compose';
import {directWorkerIsHealthy,directEmailReadiness} from '@/lib/direct/readiness';
import {designSchema,resolveBrandLinks,assertNoDemoLinks} from '@/lib/campaign/design';
import {contactFieldNames} from '@/lib/campaign/customer-fields';
import {charisTemplatePresets} from '@/lib/campaign/template-presets';
import {z} from 'zod';
type FooterOption={id:string;name:string;is_default:boolean;design:{company_name?:string;address?:string;contact_email?:string;website_url?:string;disclaimer?:string;social_platforms?:string[]}};
export const dynamic='force-dynamic';
export const maxDuration=120;
export default async function NewCommunication({searchParams}:{searchParams:Promise<{copy?:string;mode?:string;draft?:string}>}){
 const account=await currentAccount();if(!account)redirect('/login');
 const org=account.workspace.id,db=await supabaseServer(),params=await searchParams;
 if(!(await canSendDirect(org)))redirect('/dashboard');
 const copyId=z.uuid().safeParse(params.copy);const draftId=z.uuid().safeParse(params.draft);
 if(params.mode!=='new'&&!copyId.success&&!draftId.success)return <WorkspaceShell title="Create Campaign" subtitle="Start a new message or continue saved work"><section className="charis-campaign-entry-grid"><Link className="charis-campaign-entry-card" href="/dashboard/communications/new?mode=new"><span className="charis-campaign-entry-kicker">NEW CAMPAIGN</span><h2>Start a New Campaign</h2><p>Open a clean editor and create a separate campaign without changing existing drafts.</p><strong>Start new <span aria-hidden="true">→</span></strong></Link><Link className="charis-campaign-entry-card" href="/dashboard/communications/drafts"><span className="charis-campaign-entry-kicker">SAVED WORK</span><h2>Continue an Existing Draft</h2><p>Find a saved campaign, review its details and continue where the team left off.</p><strong>View drafts <span aria-hidden="true">→</span></strong></Link></section></WorkspaceShell>;
 const [{data:settings,error:settingsError},{data:bankWide},{data:contacts,error:contactError},{data:fieldRows},{data:groups},{data:branding},{data:footers},{data:allTemplates},{data:media},schedulingReady,providerReadiness]=await Promise.all([
  db.from('charis_direct_settings').select('approval_required,email_enabled,sms_enabled,max_recipients,daily_recipient_limit,email_preflight_required,campaign_editor').eq('organization_id',org).maybeSingle(),
  db.rpc('charis_is_bankwide',{p_org:org}),
  db.from('contacts').select('id,first_name,last_name,email,phone').eq('organization_id',org).is('archived_at',null).order('created_at',{ascending:false}).limit(35),
  db.from('contacts').select('attributes').eq('organization_id',org).is('archived_at',null).order('created_at',{ascending:false}).limit(300),
  db.from('contact_lists').select('id,name').eq('organization_id',org).order('name').limit(100),
  db.from('organization_branding').select('display_name,primary_color,postal_address,website_url,social_links,email_header_enabled').eq('organization_id',org).maybeSingle(),
  db.from('email_footers').select('id,name,is_default,design').eq('organization_id',org).order('created_at',{ascending:false}),
  db.from('email_templates').select('id,name,subject,design,category').or(`organization_id.eq.${org},organization_id.is.null`).in('status',['draft','approved']).order('created_at',{ascending:false}).limit(100),
  db.from('charis_media_assets').select('id,file_name,public_url').eq('organization_id',org).order('created_at',{ascending:false}).limit(80),
  process.env.CHARIS_SCHEDULING_ENABLED==='true'?directWorkerIsHealthy():Promise.resolve(false),
  directEmailReadiness(org),
 ]);
 let initialCampaign:{subject:string;body:string;design:import('@/lib/campaign/design').EmailDesign|null}|undefined;
 if(copyId.success){
  const {data:source}=await db.from('charis_direct_messages').select('subject,body,design,channel,status').eq('organization_id',org).eq('id',copyId.data).maybeSingle();
  if(source&&source.channel==='email'&&['completed','cancelled'].includes(source.status)){
   const parsed=designSchema.safeParse(source.design);
   initialCampaign={subject:source.subject||'',body:source.body||'',design:parsed.success?parsed.data:null};
  }
 }
 if(settingsError||!settings)return <WorkspaceShell title="Create Campaign"><p role="alert" className="feedback-error">Communication settings are unavailable.</p></WorkspaceShell>;
 const footerOptions:FooterOption[]=(footers||[]).map(f=>({id:f.id,name:f.name,is_default:f.is_default,design:(f.design&&typeof f.design==='object'&&!Array.isArray(f.design)?f.design:{}) as FooterOption['design']}));
 const customFields=contactFieldNames(fieldRows||[]);
 const templates=(allTemplates||[]).flatMap(t=>{
  if(!['general','announcement'].includes(t.category))return [];
  const parsed=designSchema.safeParse(t.design);
  if(!parsed.success||JSON.stringify(parsed.data).length>30000)return [];
  const design=resolveBrandLinks(parsed.data,branding?.website_url);
  try{assertNoDemoLinks(design);}catch{return [];}
  return [{id:t.id,name:t.name,subject:t.subject,design}];
 });
 // Bank notices must not silently become promotional campaigns. These curated
 // starter layouts require the same message validation as saved templates.
 const starters=charisTemplatePresets.filter(p=>['general','announcement'].includes(p.category))
  .flatMap(p=>{
   const design=resolveBrandLinks(p.design,branding?.website_url);
   try{assertNoDemoLinks(design);}catch{return [];}
   return [{id:'starter:'+p.id,name:p.name,subject:p.subject,design,source:'starter' as const}];
  });
 return <WorkspaceShell title="Create Campaign" subtitle="Message · Recipients · Preview · Confirm" actions={<Link href="/dashboard/communications" className="btn secondary">All Campaigns</Link>}>
  {contactError&&<p role="alert" className="feedback-error">Customer directory is temporarily unavailable.</p>}
  {settings.approval_required&&<p className="notice">Campaign approval is enabled.</p>}
  {!settings.email_enabled&&!settings.sms_enabled?<p role="alert" className="feedback-error">Email and SMS are currently disabled.</p>:
   <DirectCompose initialCampaign={initialCampaign} fresh={params.mode==='new'||copyId.success} resumeDraftId={draftId.success?draftId.data:undefined} token={randomUUID()} userId={account.id} organizationId={org} contacts={contacts||[]} groups={bankWide===true?groups||[]:[]} canBulk={bankWide===true} emailEnabled={settings.email_enabled} smsEnabled={settings.sms_enabled} maxRecipients={settings.max_recipients} emailPreflightRequired={settings.email_preflight_required===true} editorPreference={settings.campaign_editor==='legacy'?'legacy':'lit-pigeon'}
    templates={[...templates.map(t=>({...t,source:'bank' as const})),...starters]} assets={media||[]} footers={footerOptions} defaultFooterId={footerOptions.find(f=>f.is_default)?.id||''} templateStudioUrl={`/dashboard/templates?org=${org}`} brand={{name:branding?.display_name||'Charis Microfinance Bank',color:branding?.primary_color||'#40239a',address:branding?.postal_address||'',website:branding?.website_url||'',social:branding?.social_links||{},showHeader:branding?.email_header_enabled===true,footer:footerOptions.find(f=>f.is_default)?.design}}
    schedulingEnabled={schedulingReady} approvalRequired={settings.approval_required} customFields={customFields} readyEmailProviders={['sendbyte','resend','brevo'].filter(provider=>providerReadiness.providers.some(p=>p.provider===provider))}/>}
 </WorkspaceShell>;
}
