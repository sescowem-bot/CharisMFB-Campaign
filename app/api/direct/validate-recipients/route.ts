import {NextResponse} from 'next/server';
import {z} from 'zod';
import {sameOrigin,boundedText,bodyErrorResponse} from '@/lib/security/request';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {validateDirectAudience} from '@/lib/direct/recipient-validation';

export const runtime='nodejs';
export const maxDuration=60;
const schema=z.object({
 audience:z.enum(['selected','list','all']),
 contact_ids:z.array(z.string().uuid()).max(10000).default([]),
 list_id:z.string().uuid().nullable().optional()
}).strict();

export async function POST(request:Request){
 if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Sign in required'},{status:401});
 let input:z.infer<typeof schema>;
 try{
  const raw=await boundedText(request,300000);
  input=schema.parse(JSON.parse(raw));
 }catch(error){
  const rejected=bodyErrorResponse(error);
  return rejected||NextResponse.json({error:'Choose a valid recipient group before checking email addresses.'},{status:400});
 }
 const db=await supabaseServer(),org=account.workspace.id;
 const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_send',{p_org:org});
 if(permissionError||allowed!==true)return NextResponse.json({error:'You do not have permission to validate campaign recipients.'},{status:403});
 try{
  const result=await validateDirectAudience(db,org,input.audience,input.contact_ids,input.list_id||null);
  return NextResponse.json(result,{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){
  return NextResponse.json({error:error instanceof Error?error.message:'Recipient validation could not be completed.'},{status:422});
 }
}
