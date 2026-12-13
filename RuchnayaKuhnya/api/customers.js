import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const actor=await requirePermission(req,res,"orders:read");if(!actor)return;
 try{
  const sql=db(),q=String(req.query?.q||"").trim().slice(0,100);
  const rows=await sql`SELECT customer_name AS name,phone,COUNT(*)::int AS "ordersCount",
   COALESCE(SUM(total) FILTER(WHERE payment_status='paid'),0)::int AS "paidTotal",MAX(created_at) AS "lastOrderAt",
   (ARRAY_AGG(address ORDER BY created_at DESC))[1] AS address,
   (ARRAY_AGG(id ORDER BY CASE WHEN status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,created_at DESC))[1] AS "currentOrderId",
   (ARRAY_AGG(status ORDER BY CASE WHEN status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,created_at DESC))[1] AS "currentOrderStatus",
   (ARRAY_AGG(created_at ORDER BY CASE WHEN status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,created_at DESC))[1] AS "currentOrderCreatedAt"
   FROM orders WHERE (${q}='' OR customer_name ILIKE '%'||${q}||'%' OR phone ILIKE '%'||${q}||'%')
   GROUP BY customer_name,phone ORDER BY MAX(created_at) DESC LIMIT 300`;
  return json(res,200,{customers:rows});
 }catch(e){console.error("customers API",e);return json(res,500,{error:"Не удалось загрузить клиентов"})}
}
