import {redirect} from 'next/navigation';
import {companyAccess} from '@/lib/campaign/access';
import {WorkspaceShell} from '@/components/workspace-shell';
import {LitPigeonPreview} from '@/components/lit-pigeon-preview';

export default async function LitPigeonPreviewPage({searchParams}:{searchParams:Promise<{org?:string}>}){
 const {org}=await searchParams;
 if(!org)redirect('/dashboard');
 const {user,canView}=await companyAccess(org);
 if(!user)redirect('/login');
 if(!canView)redirect('/dashboard');
 return <WorkspaceShell org={org} title="Lit Pigeon Editor Preview" subtitle="Explore the new email design workspace">
  <LitPigeonPreview org={org}/>
 </WorkspaceShell>;
}
