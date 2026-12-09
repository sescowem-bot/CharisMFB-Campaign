import {NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';

export const runtime='nodejs';
const requestSchema=z.object({ids:z.array(z.string().uuid()).max(10000)}).strict();
// Never trust contact information persisted on a device. Only UUIDs are stored;
// rehydrate details from the bank database under the current authenticated staff.
export async function POST(request:Request){
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Sign-in required'},{status:401});
 const db=await supabaseServer(),org=account.workspace.id;
 const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_send',{p_org:org});
 if(permissionError||allowed!==true)return NextResponse.json({error:'Communication access required'},{status:403});
 const payload=requestSchema.safeParse(await request.json().catch(()=>null));
 if(!payload.success)return NextResponse.json({error:'Invalid recipient selection'},{status:400});
 const ids=[...new Set(payload.data.ids)];
 if(!ids.length)return NextResponse.json({contacts:[]},{headers:{'Cache-Control':'no-store'}});
 const [{data,error},{data:suppressions,error:suppressionError}]=await Promise.all([
  db.from('contacts').select('id,first_name,last_name,email,phone')
   .eq('organization_id',org).is('archived_at',null).in('id',ids).limit(10000),
  emailServiceDb().from('email_suppressions').select('email').eq('organization_id',org)
 ]);
 if(error||suppressionError)return NextResponse.json({error:'Customer directory is temporarily unavailable'},{status:503});
 const suppressed=new Set((suppressions||[]).map(x=>String(x.email||'').trim().toLowerCase()));
 const eligible=(data||[]).filter(c=>!c.email||!suppressed.has(c.email.trim().toLowerCase()));
 return NextResponse.json({contacts:eligible},{headers:{'Cache-Control':'no-store'}});
}
