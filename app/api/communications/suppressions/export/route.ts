import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

function csvCell(value:unknown):string {
 const raw=String(value??'');
 const safe=/^[\s]*[=+\-@]/.test(raw)?`'${raw}`:raw;
 return '"'+safe.replace(/"/g,'""')+'"';
}

export async function GET(){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 try{
  const account=await currentAccount();
  if(!account)return Response.json({error:'Verified staff sign-in required'},{status:401,headers});
  const db=await supabaseServer();
  const [{data:allowed,error:permissionError},{data:canManageContacts}]=await Promise.all([
   db.rpc('charis_direct_can_manage_history',{p_org:account.workspace.id}),
   db.rpc('charis_has_permission',{p_org:account.workspace.id,p_key:'customers.manage'})
  ]);
  if((permissionError||allowed!==true)&&!account.owner&&canManageContacts!==true)
   return Response.json({error:'Suppression register access denied'},{status:403,headers});
  const {data,error}=await emailServiceDb().from('email_suppressions')
   .select('email,reason,created_at')
   .eq('organization_id',account.workspace.id)
   .order('created_at',{ascending:false});
  if(error)throw error;
  const lines=[
   ['Email address','Reason','Date added (WAT)','Status'].map(csvCell).join(','),
   ...(data||[]).map(row=>[
    row.email,row.reason,new Date(row.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}),
    'Excluded from campaigns'
   ].map(csvCell).join(','))
  ];
  return new Response('\uFEFF'+lines.join('\r\n'),{headers:{
   ...headers,'Content-Type':'text/csv; charset=utf-8',
   'Content-Disposition':'attachment; filename="charis-suppressed-emails.csv"',
   'X-Exported-Records':String(data?.length||0)
  }});
 }catch{return Response.json({error:'Suppression export is temporarily unavailable'},{status:503,headers});}
}
