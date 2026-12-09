import {NextResponse} from 'next/server';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';
export const runtime='nodejs';
export async function GET(request:Request){
 const account=await currentAccount();if(!account)return NextResponse.json({error:'Sign-in required'},{status:401});
 const db=await supabaseServer(),org=account.workspace.id;
 const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_send',{p_org:org});
 if(permissionError||allowed!==true)return NextResponse.json({error:'Communication access required'},{status:403});
 const query=(new URL(request.url).searchParams.get('q')||'').trim().replace(/[^a-zA-Z0-9 +@._-]/g,'').slice(0,70);
 if(query.length<2)return NextResponse.json({contacts:[]});
 const [{data,error},{data:suppressions,error:suppressionError}]=await Promise.all([
  db.from('contacts').select('id,first_name,last_name,email,phone')
   .eq('organization_id',org).is('archived_at',null)
   .or(`first_name.ilike.%${query}%,last_name.ilike.%${query}%,email.ilike.%${query}%,phone.ilike.%${query}%`)
   .order('created_at',{ascending:false}).limit(100),
  emailServiceDb().from('email_suppressions').select('email').eq('organization_id',org)
 ]);
 if(error||suppressionError)return NextResponse.json({error:'Customer directory unavailable'},{status:503});
 const suppressed=new Set((suppressions||[]).map(x=>String(x.email||'').trim().toLowerCase()));
 const eligible=(data||[]).filter(c=>!c.email||!suppressed.has(c.email.trim().toLowerCase())).slice(0,40);
 return NextResponse.json({contacts:eligible},{headers:{'Cache-Control':'no-store'}});
}
