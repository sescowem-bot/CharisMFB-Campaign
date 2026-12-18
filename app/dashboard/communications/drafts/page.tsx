import {redirect} from 'next/navigation';
import Link from 'next/link';
import {currentAccount} from '@/lib/auth/account';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {supabaseServer} from '@/lib/supabase/server';
import {WorkspaceShell} from '@/components/workspace-shell';
import {SharedCampaignDrafts} from '@/components/shared-campaign-drafts';
export const dynamic='force-dynamic';
export default async function CampaignDrafts(){
 const account=await currentAccount();if(!account)redirect('/login');
 const org=account.workspace.id;if(!(await canSendDirect(org)))redirect('/dashboard');
 const db=await supabaseServer();
 const {data,error}=await db.rpc('charis_shared_campaign_draft_list',{p_org:org});
 const drafts=Array.isArray(data)?data:[];
 return <WorkspaceShell title="Campaign drafts" subtitle="Shared saved campaigns available to authorised staff" actions={<Link className="btn" href="/dashboard/communications/new?mode=new">New Campaign</Link>}>
  {error?<section className="panel"><p role="alert" className="feedback-error">Saved campaigns are temporarily unavailable. Please try again.</p></section>:<SharedCampaignDrafts initialDrafts={drafts}/>}
 </WorkspaceShell>;
}
