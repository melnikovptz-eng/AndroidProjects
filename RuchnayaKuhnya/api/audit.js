import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const actor=await requirePermission(req,res,"team:manage");if(!actor)return;
 try{
  const sql=db();
  const rows=await sql`SELECT l.id,l.action,l.entity_type AS "entityType",l.entity_id AS "entityId",
   l.details,l.created_at AS "createdAt",COALESCE(a.display_name,'Удалённый пользователь') AS "adminName",
   a.username FROM admin_audit_logs l LEFT JOIN admin_users a ON a.id=l.admin_id
   ORDER BY l.created_at DESC LIMIT 100`;
  return json(res,200,{events:rows});
 }catch(e){console.error("audit API",e);return json(res,500,{error:"Не удалось загрузить журнал действий"})}
}
