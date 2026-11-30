import {NextResponse} from 'next/server';
import {z} from 'zod';
import {sameOrigin} from '@/lib/security/request';
import {contactsAccess} from '@/lib/contacts/access';
import {validateEmailAddresses} from '@/lib/email/address-check';

export const runtime='nodejs';
export const maxDuration=60;
const schema=z.object({
 organization_id:z.string().uuid(),
 emails:z.array(z.string().max(500)).min(1).max(500)
}).strict();

export async function POST(request:Request){
 if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
 let input:z.infer<typeof schema>;
 try{input=schema.parse(await request.json());}
 catch{return NextResponse.json({error:'Provide up to 500 email addresses for validation.'},{status:400});}
 const {db,user,authorized}=await contactsAccess(input.organization_id);
 if(!user)return NextResponse.json({error:'Sign in required'},{status:401});
 if(!authorized)return NextResponse.json({error:'Not authorized to validate customer contacts'},{status:403});
 const results=await validateEmailAddresses(input.emails);
 const {error}=await db.rpc('charis_contact_email_validation_batch_093',{
  p_org:input.organization_id,
  p_items:results.map(item=>({email:item.email,status:item.status,reason:item.reason,validated_at:item.validated_at}))
 });
 if(error)return NextResponse.json({error:'Validation completed, but the results could not be saved to customer records.'},{status:503});
 return NextResponse.json({
  checked:results.length,
  valid:results.filter(item=>item.status==='valid').length,
  invalid:results.filter(item=>item.status==='invalid').length,
  unknown:results.filter(item=>item.status==='unknown').length,
  results
 },{headers:{'Cache-Control':'private, no-store'}});
}
