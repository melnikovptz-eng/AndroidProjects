import { randomUUID } from "node:crypto";
import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { createRemoteJWKSet,jwtVerify } from "jose";
const AUTH_JWKS=new URL("https://ep-frosty-snow-bh6kccn6.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth/.well-known/jwks.json");
const jwks=createRemoteJWKSet(AUTH_JWKS);
async function customer(req){
 const h=String(req.headers.authorization||"");
 if(!h.startsWith("Bearer "))return null;
 try{const {payload}=await jwtVerify(h.slice(7),jwks);return payload.sub?String(payload.sub):null}catch{return null}
}
export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 try{
  const sql=db();
  if(req.method==="POST"){
   const b=req.body||{},id=String(b.sessionId||randomUUID()).slice(0,80),consent=b.consent===true;
   const userId=await customer(req);
   const displayName=userId?String(b.name||"Покупатель").trim().slice(0,80):(consent?String(b.name||"Гость").slice(0,80):null);
   await sql`INSERT INTO visitor_sessions(id,display_name,consent,page,last_seen,customer_user_id)
    VALUES(${id},${displayName},${consent},${String(b.page||"/").slice(0,200)},NOW(),${userId})
    ON CONFLICT(id) DO UPDATE SET
     display_name=COALESCE(EXCLUDED.display_name,visitor_sessions.display_name),
     consent=EXCLUDED.consent,page=EXCLUDED.page,last_seen=NOW(),
     customer_user_id=COALESCE(EXCLUDED.customer_user_id,visitor_sessions.customer_user_id)`;
   return json(res,200,{sessionId:id,identified:!!userId});
  }
  const actor=await requirePermission(req,res,"live:read");if(!actor)return;
  const rows=await sql`SELECT v.id,
   CASE WHEN v.customer_user_id IS NOT NULL THEN COALESCE(NULLIF(v.display_name,''),'Покупатель')
        WHEN v.consent THEN v.display_name ELSE 'Анонимный посетитель' END AS name,
   (v.customer_user_id IS NOT NULL) AS "isRegistered",
   v.page,v.last_seen AS "lastSeen",COALESCE(c.items,'[]'::jsonb) AS items
   FROM visitor_sessions v LEFT JOIN live_carts c ON c.session_id=v.id
   WHERE v.last_seen>NOW()-INTERVAL '5 minutes' ORDER BY v.last_seen DESC LIMIT 100`;
  return json(res,200,{visitors:rows,count:rows.length});
 }catch(e){console.error("presence API",e);return json(res,500,{error:"Ошибка LIVE-мониторинга"})}
}
