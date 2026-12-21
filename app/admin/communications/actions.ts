 'use server';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {isCharisSenderEmail} from '@/lib/email/charis-sender';
type State={error?:string;success?:string};
export async function directAdminAction(_:State,form:FormData):Promise<State>{
 try{const account=await currentAccount();if(!account)throw Error('Sign in first');const db=await supabaseServer(),org=account.workspace.id;
  const {data:allowed,error:permissionError}=await db.rpc('charis_direct_is_admin',{p_org:org});if(permissionError||allowed!==true)throw Error('Super Admin or bank communication administrator required');
  const action=z.enum(['settings','provider','staff','history','editor']).parse(form.get('action'));let error;
  if(action==='settings'){
   const n=z.coerce.number().int().min(1).max(10000).parse(form.get('max_recipients'));
   const daily=z.coerce.number().int().min(500).max(10000).parse(form.get('daily_recipient_limit')||10000);
   ({error}=await db.rpc('charis_direct_settings_save_100',{
    p_org:org,p_approval:form.get('approval')==='on',p_email:form.get('email')==='on',
    p_sms:form.get('sms')==='on',p_max:n,p_daily:daily,
    p_email_preflight_required:form.get('email_preflight_required')==='on'
   }));
  }else if(action==='editor'){
   ({error}=await db.rpc('charis_direct_editor_preference_save_113',{
    p_org:org,p_editor:z.enum(['lit-pigeon','legacy']).parse(form.get('editor'))
   }));
  }else if(action==='provider'){
   const senderId=z.uuid().parse(form.get('sender'));
   const {data:identity,error:identityError}=await db.from('sender_identities').select('from_email,is_active').eq('organization_id',org).eq('id',senderId).maybeSingle();
   if(identityError||!identity?.is_active||!isCharisSenderEmail(identity.from_email))throw Error('Choose an approved Charis bank sending address.');
   ({error}=await db.rpc('charis_direct_provider_save',{p_org:org,p_provider:z.enum(['sendbyte','resend','brevo']).parse(form.get('provider')),p_sender:senderId,p_enabled:form.get('enabled')==='on',p_priority:z.coerce.number().int().min(1).max(100).parse(form.get('priority'))}));
  }else if(action==='staff'){
   ({error}=await db.rpc('charis_direct_staff_rule_save',{p_org:org,p_user:z.uuid().parse(form.get('user')),p_can_send:form.get('can_send')==='yes'}));
  }else{
   ({error}=await db.rpc('charis_direct_history_access_save',{p_org:org,p_user:z.uuid().parse(form.get('user')),p_allowed:form.get('can_manage_history')==='yes'}));
  }
  if(error)throw Error(error.message);
  revalidatePath('/admin/communications');revalidatePath('/admin/providers');revalidatePath('/dashboard/communications');
  return {success:'Communication settings saved.'};
 }catch(e){return {error:e instanceof Error?e.message:'Could not update communication settings.'};}
}
