import Link from 'next/link';
import {redirect} from 'next/navigation';
import {ShieldAlert,Mail,CalendarClock} from 'lucide-react';
import {WorkspaceShell} from '@/components/workspace-shell';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';
export const dynamic='force-dynamic';
export default async function SuppressionCenter(){
 const account=await currentAccount();if(!account)redirect('/login');
 const db=await supabaseServer(),org=account.workspace.id;
 const [{data:allowed,error:permissionError},{data:canManageContacts}]=await Promise.all([
  db.rpc('charis_direct_can_manage_history',{p_org:org}),
  db.rpc('charis_has_permission',{p_org:org,p_key:'customers.manage'})
 ]);
 if((permissionError||allowed!==true)&&!account.owner&&canManageContacts!==true)redirect('/dashboard/communications');
 const service=emailServiceDb();
 const {data:rows,error}=await service.from('email_suppressions')
  .select('email,reason,created_at').eq('organization_id',org).order('created_at',{ascending:false}).limit(1000);
 const reasons=(rows||[]).reduce((a,r)=>({...a,[r.reason]:(a[r.reason]||0)+1}),{} as Record<string,number>);
 return <WorkspaceShell title="Suppressed email addresses" subtitle="Addresses excluded from future campaigns because of bounce, complaint, block or unsubscribe events.">
  <section className="panel">
   <div className="workspace-heading"><div><h2>Suppression register</h2><p className="muted">Suppression is permanent until reviewed through an authorised compliance process. Removing a contact from a group does not remove this protection.</p></div><ShieldAlert size={24}/></div>
   <div className="charis-staff-quick-actions">
    <a className="btn secondary" href="/api/communications/suppressions/export">Download suppressed emails (CSV)</a>
    <Link className="btn secondary" href={`/dashboard/contacts?org=${org}&view=archived`}>View archived contacts</Link>
   </div>
   {(reasons.bounce||0)>0&&<p className="muted">Bounced addresses stay blocked to prevent repeat delivery failures. If a customer&apos;s email has been corrected, open <Link href={`/dashboard/contacts?org=${org}&view=archived`}>Archived Contacts</Link>, update the address, then restore the contact. The old bounced address remains suppressed.</p>}
   <div className="charis-history-metrics">
    <div><span><Mail size={16}/> Suppressed addresses</span><strong>{rows?.length||0}</strong><small>Never included in eligible sending</small></div>
    <div><span><ShieldAlert size={16}/> Bounced</span><strong>{reasons.bounce||0}</strong><small>Delivery failure</small></div>
    <div><span><ShieldAlert size={16}/> Unsubscribed / complaints</span><strong>{(reasons.unsubscribe||0)+(reasons.complaint||0)}</strong><small>Customer preference or complaint</small></div>
    <div><span><CalendarClock size={16}/> Other / admin blocks</span><strong>{(rows||[]).filter(r=>!['bounce','unsubscribe','complaint'].includes(r.reason)).length}</strong><small>Other restricted addresses</small></div>
   </div>
   {error?<p role="alert" className="feedback-error">The suppression register is temporarily unavailable. Contact an administrator.</p>:
    rows?.length?<div className="table-scroll"><table className="admin-table charis-history-table"><thead><tr><th>Email address</th><th>Reason</th><th>Date added (WAT)</th><th>Campaign eligibility</th></tr></thead><tbody>
     {rows.map((r,i)=><tr key={r.email+'-'+i}><td>{r.email}</td><td>{r.reason.replaceAll('_',' ')}</td><td>{new Date(r.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})}</td><td><span className="charis-history-status charis-history-status-review">Excluded</span></td></tr>)}
    </tbody></table></div>:<p className="muted">No suppressed email addresses recorded.</p>}
   <p className="muted">The CSV export includes every suppressed address in this bank workspace. Bounced, complained and unsubscribed addresses remain excluded even when their contact record is archived or removed from a group.</p>
  </section>
 </WorkspaceShell>;
}
