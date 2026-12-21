import Link from 'next/link';
import {redirect} from 'next/navigation';
import {contactsAccess} from '@/lib/contacts/access';
import {emailServiceDb} from '@/lib/email/server';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ContactForm} from '@/components/contact-forms';
import {CustomerTable} from '@/components/customer-table';
import {z} from 'zod';
export const dynamic='force-dynamic';
export default async function Contacts({searchParams}:{searchParams:Promise<{org?:string;page?:string;q?:string;edit?:string;view?:string;consent?:string}>}){
 const params=await searchParams;
 const org=params.org;
 if(!org)redirect('/dashboard');
 const {db,user,authorized}=await contactsAccess(org);
 if(!user)redirect('/login');if(!authorized)redirect('/dashboard');
 const page=Math.min(1000,Math.max(1,Number.isFinite(Number(params.page))?Math.floor(Number(params.page)):1));
 const q=(params.q||'').trim().slice(0,80).replace(/[^a-zA-Z0-9 @.+-]/g,'');
 const archived=params.view==='archived';
 const consent=['unknown','granted','denied'].includes(params.consent||'')?params.consent||'':'';
 const pageSize=100
 let request=db.from('contacts').select('id,first_name,last_name,email,phone,source,consent_status,email_validation_status,email_validation_reason,email_validated_at,created_at,archived_at',{count:'exact'}).eq('organization_id',org).is('deleted_at',null).order('created_at',{ascending:false}).range((page-1)*pageSize,page*pageSize-1);
 request=archived?request.not('archived_at','is',null):request.is('archived_at',null);
 if(consent)request=request.eq('consent_status',consent);
 if(q)request=request.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
 const editId=z.string().uuid().safeParse(params.edit);
 const [{data:contacts,error,count},{data:editing}]=await Promise.all([
  request,
  editId.success?db.from('contacts').select('id,first_name,last_name,email,phone,consent_status,consent_evidence,attributes').eq('organization_id',org).eq('id',editId.data).is('deleted_at',null).maybeSingle():Promise.resolve({data:null})
 ]);
 const emailAddresses=(contacts||[]).map(contact=>contact.email?.toLowerCase()).filter((email):email is string=>Boolean(email));
 const {data:suppressions}=emailAddresses.length?await emailServiceDb().from('email_suppressions').select('email,reason').eq('organization_id',org).in('email',emailAddresses):{data:[]};
 const suppressionMap=new Map((suppressions||[]).map(item=>[item.email,item.reason]));
 const people=(contacts||[]).map(contact=>({...contact,is_suppressed:Boolean(contact.email&&suppressionMap.has(contact.email.toLowerCase())),suppression_reason:contact.email?suppressionMap.get(contact.email.toLowerCase())||null:null}));
 const previous=new URLSearchParams({org:org,page:String(page-1)});
 const next=new URLSearchParams({org:org,page:String(page+1)});
 if(q){previous.set('q',q);next.set('q',q);}
 if(consent){previous.set('consent',consent);next.set('consent',consent);}
 if(archived){previous.set('view','archived');next.set('view','archived');}
 return <WorkspaceShell title="Contacts" org={org}><div className="charis-staff-quick-actions"><Link className="btn" href="#new-contact">Add Contact</Link><Link className="btn secondary" href={`/dashboard/imports?org=${org}`}>Import Contacts</Link><Link className="btn secondary" href={`/dashboard/lists?org=${org}`}>Contact Groups</Link></div><details className="panel"><summary>More contact tools</summary><div className="workspace-links"><Link href={`/dashboard/segments?org=${org}`}>Smart groups</Link><Link href={`/dashboard/preferences?org=${org}`}>Email preferences</Link></div></details><div className="workspace-links"><Link href={`/dashboard/contacts?org=${org}`}>Active customers</Link><Link href={`/dashboard/contacts?org=${org}&view=archived`}>Archived customers</Link></div><div className="audience-kpis"><div className="audience-kpi"><span>Contacts matching search</span><strong>{(count||0).toLocaleString()}</strong></div></div><form className="audience-search" method="get"><input type="hidden" name="org" value={org}/><label htmlFor="contact-query">Search by name, email or phone</label>{archived&&<input type="hidden" name="view" value="archived"/>}<input id="contact-query" name="q" defaultValue={q} placeholder="Name, email or phone"/><label htmlFor="consent-filter">Email permission</label><select id="consent-filter" name="consent" defaultValue={consent}><option value="">Everyone</option><option value="unknown">Not recorded</option><option value="granted">Consent recorded</option><option value="denied">Unsubscribed or declined</option></select><button type="submit" className="btn secondary">Search</button></form>{error&&<p role="alert" className="feedback-error">We could not load the customer list. Please refresh the page and try again. If the problem continues, contact your administrator.</p>}<p className="muted">Existing consent recorded during bank onboarding is used. Customers do not need to sign up again. Previous opt-outs are always respected.</p><CustomerTable org={org} people={people}/>{!contacts?.length&&!error&&<p className="muted">No contacts found. Add one manually or import a CSV / Excel file.</p>}<div className="pagination"><span>Page {page} · {count||0} matching</span><div>{page>1&&<Link className="btn secondary" href={`/dashboard/contacts?${previous}`}>Previous</Link>}{page*pageSize<(count||0)&&<Link className="btn secondary" href={`/dashboard/contacts?${next}`}>Next</Link>}</div></div><section id="new-contact"><ContactForm key={editing?.id||'new'} org={org} initial={editing||undefined}/></section>{editing&&<Link href={`/dashboard/contacts?org=${org}`} className="btn secondary">Cancel editing</Link>}</WorkspaceShell>;
}
