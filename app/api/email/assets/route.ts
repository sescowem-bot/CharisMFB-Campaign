import {NextRequest,NextResponse} from 'next/server';
import {currentAccount} from '@/lib/auth/account';
import {companyAccess} from '@/lib/campaign/access';
import {supabaseServer} from '@/lib/supabase/server';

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
