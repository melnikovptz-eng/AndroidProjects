import { randomUUID } from "node:crypto";
import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 try{
  const sql=db();
  if(req.method==="POST"){const b=req.body||{},id=String(b.sessionId||randomUUID()).slice(0,80),consent=b.consent===true;
   await sql`INSERT INTO visitor_sessions(id,display_name,consent,page,last_seen) VALUES(${id},${consent?String(b.name||"Гость").slice(0,80):null},${consent},${String(b.page||"/").slice(0,200)},NOW())
   ON CONFLICT(id) DO UPDATE SET display_name=EXCLUDED.display_name,consent=EXCLUDED.consent,page=EXCLUDED.page,last_seen=NOW()`;
   return json(res,200,{sessionId:id});
  }
  const actor=await requirePermission(req,res,"live:read");if(!actor)return;
  const rows=await sql`SELECT v.id,CASE WHEN v.consent THEN v.display_name ELSE 'Анонимный посетитель' END AS name,v.page,v.last_seen AS "lastSeen",COALESCE(c.items,'[]'::jsonb) AS items
   FROM visitor_sessions v LEFT JOIN live_carts c ON c.session_id=v.id WHERE v.last_seen>NOW()-INTERVAL '5 minutes' ORDER BY v.last_seen DESC LIMIT 100`;
  return json(res,200,{visitors:rows,count:rows.length});
 }catch(e){console.error("presence API",e);return json(res,500,{error:"Ошибка LIVE-мониторинга"})}
}
