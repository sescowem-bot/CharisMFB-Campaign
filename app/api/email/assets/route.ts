import {NextRequest,NextResponse} from 'next/server';
import {currentAccount} from '@/lib/auth/account';
import {companyAccess} from '@/lib/campaign/access';
import {supabaseServer} from '@/lib/supabase/server';
import {z} from 'zod';

export const dynamic='force-dynamic';
const noStore={'Cache-Control':'no-store, max-age=0'};
export async function GET(request:NextRequest){
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Sign in to access Charis media.'},{status:401,headers:noStore});
 const access=await companyAccess(account.workspace.id);
 if(!access.user||!access.canView)return NextResponse.json({error:'You do not have access to Charis media.'},{status:403,headers:noStore});
 const db=await supabaseServer(),params=request.nextUrl.searchParams,id=params.get('id'),search=(params.get('search')||'').trim().slice(0,100);
 let query=db.from('charis_media_assets').select('id,file_name,public_url,mime_type,bytes,created_at').eq('organization_id',account.workspace.id).order('created_at',{ascending:false}).limit(100);
 if(id)query=query.eq('id',id);
 if(search)query=query.ilike('file_name','%'+search.replace(/[%,_]/g,'')+'%');
 const {data,error}=await query;
 if(error)return NextResponse.json({error:'Charis media library is unavailable.'},{status:503,headers:noStore});
 const assets=(data||[]).map(row=>({id:row.id,name:row.file_name,src:row.public_url,alt:row.file_name,mimeType:row.mime_type,sizeBytes:row.bytes,createdAt:row.created_at,updatedAt:row.created_at}));
 return NextResponse.json(id?assets[0]||null:{assets},{headers:noStore});
}

export async function PUT(request:NextRequest){
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Sign in to update Charis media.'},{status:401,headers:noStore});
 const access=await companyAccess(account.workspace.id);
 if(!access.user||!access.canEdit)return NextResponse.json({error:'You do not have permission to rename Charis media.'},{status:403,headers:noStore});
 const parsed=z.object({id:z.string().max(180).optional(),src:z.string().url().startsWith('https://').max(1800).optional(),name:z.string().trim().min(1).max(160)}).refine(value=>Boolean(value.id||value.src)).safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'Enter a valid media name.'},{status:400,headers:noStore});
 const db=await supabaseServer();
 let update=db.from('charis_media_assets').update({file_name:parsed.data.name}).eq('organization_id',account.workspace.id);
 update=parsed.data.id&&z.string().uuid().safeParse(parsed.data.id).success?update.eq('id',parsed.data.id):update.eq('public_url',parsed.data.src||'');
 const {data,error}=await update.select('id').maybeSingle();
 if(error||!data)return NextResponse.json({error:'The media item could not be updated.'},{status:404,headers:noStore});
 await db.from('audit_logs').insert({organization_id:account.workspace.id,actor_id:access.user.id,action:'brand.media.renamed',entity_type:'charis_media_asset',entity_id:parsed.data.id});
 return NextResponse.json({success:true},{headers:noStore});
}
