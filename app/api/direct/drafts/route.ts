import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {supabaseServer} from '@/lib/supabase/server';
import {designSchema} from '@/lib/campaign/design';
import {parseSafePigeonDocument} from '@/lib/campaign/pigeon-validation';
import {assertApprovedPigeonImages} from '@/lib/campaign/approved-media';

export const dynamic='force-dynamic';
const noStore={'Cache-Control':'no-store, max-age=0'};
const payloadSchema=z.object({
 id:z.string().uuid().nullable().optional(),
 subject:z.string().max(180),body:z.string().max(20000),
 design:designSchema.nullable(),footer_id:z.string().uuid().nullable().optional(),channel:z.enum(['email','sms']),
 purpose:z.enum(['general_notice','service_notice','account_update']),
 product:z.enum(['general','savings','current','fixed_deposit','loans','mobile_app','other']),
 audience:z.enum(['selected','list','all']),contact_ids:z.array(z.string().uuid()).max(10000),
 list_id:z.string().uuid().nullable(),cc_emails:z.array(z.string().max(254)).max(10),
 bcc_emails:z.array(z.string().max(254)).max(10),step:z.number().int().min(0).max(3),
 mode:z.enum(['now','later']),send_at:z.string().max(24),template_id:z.string().max(120),
 simple_style:z.enum(['classic','modern','minimal','announcement']),
 simple_greeting:z.string().max(200),show_product:z.boolean(),email_provider:z.enum(['sendbyte','resend','brevo'])
}).strict();

async function context(){
 const account=await currentAccount();
 if(!account)return {error:NextResponse.json({error:'Sign in to access saved campaigns.'},{status:401,headers:noStore})};
 if(!(await canSendDirect(account.workspace.id)))return {error:NextResponse.json({error:'You do not have access to saved campaigns.'},{status:403,headers:noStore})};
 return {account};
}
export async function GET(request:NextRequest){
 const ctx=await context();if('error'in ctx)return ctx.error;
 const db=await supabaseServer(),id=request.nextUrl.searchParams.get('id');
 const result=id
  ?await db.rpc('charis_shared_campaign_draft_get',{p_org:ctx.account.workspace.id,p_id:id})
  :await db.rpc('charis_shared_campaign_draft_list',{p_org:ctx.account.workspace.id});
 if(result.error)return NextResponse.json({error:'Saved campaigns are temporarily unavailable.'},{status:503,headers:noStore});
 return NextResponse.json({drafts:id?undefined:result.data,draft:id?result.data:undefined},{headers:noStore});
}
export async function POST(request:NextRequest){
 const ctx=await context();if('error'in ctx)return ctx.error;
 const parsed=payloadSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'Check the saved message details and try again.'},{status:400,headers:noStore});
 const d=parsed.data,db=await supabaseServer();
 if(d.design?.pigeonDocument!==undefined){
  try{const pigeon=parseSafePigeonDocument(d.design.pigeonDocument);await assertApprovedPigeonImages(ctx.account.workspace.id,pigeon);}
  catch(error){return NextResponse.json({error:error instanceof Error?error.message:'The Lit Pigeon design is invalid.'},{status:400,headers:noStore});}
 }
 const {data,error}=await db.rpc('charis_shared_campaign_draft_save_with_footer_116',{
  p_org:ctx.account.workspace.id,p_id:d.id||null,p_subject:d.subject,p_body:d.body,p_design:d.design,p_footer_id:d.footer_id||null,
  p_channel:d.channel,p_purpose:d.purpose,p_product:d.product,p_audience:d.audience,
  p_contact_ids:d.contact_ids,p_list:d.list_id,p_cc:d.cc_emails,p_bcc:d.bcc_emails,
  p_step:d.step,p_mode:d.mode,p_send_at:d.send_at,p_template_id:d.template_id,
  p_simple_style:d.simple_style,p_simple_greeting:d.simple_greeting,p_show_product:d.show_product,p_email_provider:d.email_provider
 });
 if(error||!data)return NextResponse.json({error:'The shared draft could not be saved. Please try again.'},{status:503,headers:noStore});
 return NextResponse.json({id:data,saved:true},{headers:noStore});
}
export async function PATCH(request:NextRequest){
 const ctx=await context();if('error'in ctx)return ctx.error;
 const parsed=z.object({id:z.string().uuid(),name:z.string().trim().min(1).max(160)}).safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'Enter a draft name between 1 and 160 characters.'},{status:400,headers:noStore});
 const db=await supabaseServer();
 const {data,error}=await db.rpc('charis_shared_campaign_draft_rename',{p_org:ctx.account.workspace.id,p_id:parsed.data.id,p_name:parsed.data.name});
 if(error||data!==true)return NextResponse.json({error:'Draft name could not be updated.'},{status:404,headers:noStore});
 return NextResponse.json({renamed:true},{headers:noStore});
}
export async function DELETE(request:NextRequest){
 const ctx=await context();if('error'in ctx)return ctx.error;
 const parsed=z.object({id:z.string().uuid()}).safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'Select a saved campaign.'},{status:400,headers:noStore});
 const db=await supabaseServer(),{data,error}=await db.rpc('charis_shared_campaign_draft_delete',{p_org:ctx.account.workspace.id,p_id:parsed.data.id});
 if(error||data!==true)return NextResponse.json({error:'Saved campaign could not be deleted.'},{status:404,headers:noStore});
 return NextResponse.json({deleted:true},{headers:noStore});
}
