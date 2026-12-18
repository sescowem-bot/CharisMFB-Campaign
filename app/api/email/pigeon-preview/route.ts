import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {validateDocumentSafe,renderDocument,applyMergeTags} from '@lit-pigeon/ssr';

export const dynamic='force-dynamic';
export const runtime='nodejs';
const requestSchema=z.object({document:z.unknown()}).strict();

export async function POST(request:NextRequest){
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Sign in to preview email designs.'},{status:401,headers:{'Cache-Control':'no-store'}});
 if(!(await canSendDirect(account.workspace.id)))return NextResponse.json({error:'You do not have access to the email designer.'},{status:403,headers:{'Cache-Control':'no-store'}});
 const parsed=requestSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'The email design is invalid.'},{status:400});
 const validation=validateDocumentSafe(parsed.data.document);
 if(!validation.valid)return NextResponse.json({error:'The email design contains unsupported or invalid blocks.'},{status:400});
 try{
  const result=await renderDocument(parsed.data.document as Parameters<typeof renderDocument>[0],{outlookWorkarounds:true});
  if(result.errors.length||!result.html)return NextResponse.json({error:'The email could not be rendered. Review the design and try again.'},{status:422});
  const html=applyMergeTags(result.html,{first_name:'Ada',last_name:'Lovelace',email:'ada@example.com',company_name:'Charis Microfinance Bank'});
  return NextResponse.json({html},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'The email preview is temporarily unavailable.'},{status:500});}
}
