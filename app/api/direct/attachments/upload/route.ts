import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {currentAccount} from '@/lib/auth/account';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {emailServiceDb} from '@/lib/email/server';

export const runtime='nodejs';
export const maxDuration=30;
const bucket='charis-email-attachments';
const MAX_BYTES=2*1024*1024;
const types:Record<string,string>={
 pdf:'application/pdf',
 txt:'text/plain',
 csv:'text/csv',
 jpg:'image/jpeg',
 jpeg:'image/jpeg',
 png:'image/png',
 docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
function safeFileName(value:string){
 const clean=value.normalize('NFKC').replace(/[^\w. ()-]/g,'_').replace(/\s+/g,' ').trim().slice(0,150);
 return clean||'campaign-attachment';
}
function verifyBytes(ext:string,bytes:Uint8Array){
 if(ext==='pdf')return new TextDecoder().decode(bytes.slice(0,5))==='%PDF-';
 if(ext==='png')return bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 if(ext==='jpg'||ext==='jpeg')return bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(ext==='docx'||ext==='xlsx')return bytes.length>=4&&bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
 if(ext==='txt'||ext==='csv'){
  try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);return !bytes.includes(0);}
  catch{return false;}
 }
 return false;
}
export async function POST(request:Request){
 try{
  const account=await currentAccount();
  if(!account)return NextResponse.json({error:'Sign in to attach a file.'},{status:401});
  const org=account.workspace.id;
  if(!(await canSendDirect(org)))return NextResponse.json({error:'You do not have permission to create campaigns.'},{status:403});
  const form=await request.formData(),file=form.get('file');
  if(!(file instanceof File)||file.size<1||file.size>MAX_BYTES)
   return NextResponse.json({error:'Choose a PDF, Word, Excel, CSV, TXT, JPG or PNG file no larger than 2 MB.'},{status:400});
  const original=file.name||'campaign-attachment',ext=original.split('.').pop()?.toLowerCase()||'',mime=types[ext];
  const acceptedTypes=mime==='text/csv'?['text/csv','text/comma-separated-values','application/vnd.ms-excel','application/octet-stream','']:mime==='text/plain'?['text/plain','application/octet-stream','']:mime? [mime,'application/octet-stream','']:[];
  if(!mime||!acceptedTypes.includes(file.type))
   return NextResponse.json({error:'This file type is not supported. Use PDF, DOCX, XLSX, CSV, TXT, JPG or PNG.'},{status:400});
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!verifyBytes(ext,bytes))return NextResponse.json({error:'The file content does not match its file type.'},{status:400});
  const fileName=safeFileName(original),id=randomUUID(),path=org+'/campaign/'+id+'.'+ext,db=emailServiceDb();
  const {error:uploadError}=await db.storage.from(bucket).upload(path,bytes,{contentType:mime,upsert:false,cacheControl:'3600'});
  if(uploadError)return NextResponse.json({error:'The file could not be uploaded. Please try again.'},{status:503});
  const {data:row,error:insertError}=await db.from('charis_campaign_attachments').insert({
   id,organization_id:org,created_by:account.id,object_path:path,file_name:fileName,mime_type:mime,byte_size:bytes.length
  }).select('id,file_name,mime_type,byte_size').single();
  if(insertError){
   await db.storage.from(bucket).remove([path]);
   return NextResponse.json({error:'The attachment could not be registered securely.'},{status:503});
  }
  const {error:auditError}=await db.from('audit_logs').insert({
   organization_id:org,actor_id:account.id,action:'campaign.attachment.uploaded',
   entity_type:'charis_campaign_attachment',entity_id:row.id,
   details:{file_name:row.file_name,mime_type:row.mime_type,byte_size:row.byte_size}
  });
  if(auditError){
   await db.from('charis_campaign_attachments').delete().eq('organization_id',org).eq('id',row.id);
   await db.storage.from(bucket).remove([path]);
   return NextResponse.json({error:'The attachment could not be audited. Please try again.'},{status:503});
  }
  return NextResponse.json({attachment:{id:row.id,file_name:row.file_name,mime_type:row.mime_type,bytes:row.byte_size}},{headers:{'Cache-Control':'no-store'}});
 }catch(error){
  return NextResponse.json({error:error instanceof Error?error.message:'Unable to upload the attachment.'},{status:400});
 }
}
