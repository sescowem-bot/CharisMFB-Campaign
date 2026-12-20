import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {companyAccess} from '@/lib/campaign/access';
import {renderPigeonCampaign} from '@/lib/campaigns/render-pigeon';

export const dynamic='force-dynamic';
export const runtime='nodejs';
const requestSchema=z.object({
 document:z.unknown(),
 subject:z.string().max(200).optional(),
 company:z.string().trim().min(1).max(120).default('Charis Microfinance Bank'),
 address:z.string().max(500).default(''),
 color:z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#40239a'),
 showCompanyHeader:z.boolean().default(false),
 footerProfile:z.object({company_name:z.string().max(160).optional(),address:z.string().max(500).optional(),contact_email:z.string().email().max(254).optional().or(z.literal('')),website_url:z.string().url().startsWith('https://').max(1800).optional().or(z.literal('')),disclaimer:z.string().max(1200).optional(),social_platforms:z.array(z.enum(['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'])).optional()}).strict().optional(),
 socialLinks:z.record(z.string(),z.string()).optional(),
 footer:z.object({address:z.string().max(500).optional(),website:z.union([z.literal(''),z.string().url().startsWith('https://').max(1800)]).optional(),alignment:z.enum(['left','center','right']).optional(),backgroundColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),textColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),showCompany:z.boolean().optional(),social:z.array(z.object({platform:z.enum(['facebook','whatsapp','instagram','x','linkedin','youtube','tiktok']),url:z.string().url().startsWith('https://').max(1800)}).strict()).max(8).optional()}).strict().optional(),
 contact:z.object({first_name:z.string().max(120).optional(),last_name:z.string().max(120).optional(),email:z.string().max(254).optional(),attributes:z.record(z.string(),z.string()).optional()}).strict().optional()
}).strict();

export async function POST(request:NextRequest){
 const account=await currentAccount();
 const noStore={'Cache-Control':'no-store, max-age=0'};
 if(!account)return NextResponse.json({error:'Sign in to preview email designs.'},{status:401,headers:noStore});
 const access=await companyAccess(account.workspace.id);
 if(!access.user||!access.canView)return NextResponse.json({error:'You do not have access to the email designer.'},{status:403,headers:noStore});
 const size=Number(request.headers.get('content-length')||0);
 if(size>1024*1024)return NextResponse.json({error:'The design is too large to preview.'},{status:413,headers:noStore});
 const parsed=requestSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'The email design is invalid.'},{status:400,headers:noStore});
 try{
  const rendered=await renderPigeonCampaign({
   document:parsed.data.document,subject:parsed.data.subject||'A message from {{company_name}}',
   company:parsed.data.company,address:parsed.data.address,color:parsed.data.color,
   contact:parsed.data.contact||{first_name:'Ada',last_name:'Lovelace',email:'ada@example.com'},
   testPreview:true,showCompanyHeader:parsed.data.showCompanyHeader,footer:parsed.data.footer,footerProfile:parsed.data.footerProfile,socialLinks:parsed.data.socialLinks
  });
  return NextResponse.json(rendered,{headers:noStore});
 }catch(error){
  return NextResponse.json({error:error instanceof Error?error.message:'The email preview is temporarily unavailable.'},{status:422,headers:noStore});
 }
}
