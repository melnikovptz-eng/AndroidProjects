import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const actor=await requirePermission(req,res,"orders:read");if(!actor)return;
 try{
  const sql=db(),q=String(req.query?.q||"").trim().slice(0,100);
  const rows=await sql`SELECT o.customer_name AS name,o.phone,COUNT(*)::int AS "ordersCount",
   COALESCE(SUM(o.total) FILTER(WHERE o.payment_status='paid'),0)::int AS "paidTotal",
   MAX(o.created_at) AS "lastOrderAt",
   (ARRAY_AGG(o.address ORDER BY o.created_at DESC))[1] AS address,
   (ARRAY_AGG(o.id ORDER BY CASE WHEN o.status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,o.created_at DESC))[1] AS "currentOrderId",
   (ARRAY_AGG(o.status ORDER BY CASE WHEN o.status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,o.created_at DESC))[1] AS "currentOrderStatus",
   (ARRAY_AGG(o.created_at ORDER BY CASE WHEN o.status NOT IN('completed','cancelled') THEN 0 ELSE 1 END,o.created_at DESC))[1] AS "currentOrderCreatedAt"
   FROM orders o
   WHERE (${q}='' OR o.customer_name ILIKE '%'||${q}||'%' OR o.phone ILIKE '%'||${q}||'%')
   GROUP BY o.customer_name,o.phone ORDER BY MAX(o.created_at) DESC LIMIT 300`;
  return json(res,200,{customers:rows});
 }catch(e){console.error("admin customers API",e);return json(res,500,{error:"Не удалось загрузить клиентов"});}
}
