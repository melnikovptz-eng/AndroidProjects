import { put } from "@vercel/blob";
import { json, method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export const config = { api: { bodyParser: { sizeLimit: "5mb" } } };
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 const actor=await requirePermission(req,res,"products:manage");if(!actor)return;
 try{
  if(!process.env.BLOB_READ_WRITE_TOKEN)return json(res,503,{error:"Vercel Blob не настроен."});
  const {name,mimeType,data}=req.body||{};
  if(!["image/jpeg","image/png","image/webp"].includes(mimeType)||typeof data!=="string"||data.length>4_500_000)return json(res,400,{error:"Поддерживаются JPG, PNG или WebP до 3 МБ."});
  const base64=data.replace(/^data:[^;]+;base64,/,"");
  const buffer=Buffer.from(base64,"base64");
  if(!buffer.length||buffer.length>3_000_000)return json(res,400,{error:"Файл должен быть не больше 3 МБ."});
  const safeName=String(name||"photo").replace(/[^a-zA-Z0-9._-]/g,"-").slice(0,80);
  const blob=await put("ruchnaya-kuhnya/products/"+Date.now()+"-"+safeName,buffer,{access:"public",addRandomSuffix:true,contentType:mimeType,token:process.env.BLOB_READ_WRITE_TOKEN});
  return json(res,200,{url:blob.url});
 }catch(error){console.error("image upload",error);return json(res,500,{error:"Не удалось загрузить фотографию."})}
}
