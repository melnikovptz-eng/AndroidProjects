import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const actor=await requirePermission(req,res,"dashboard:read");if(!actor)return;\n const range=String(req.query?.range||"today");\n if(range!=="today"&&!await requirePermission(req,res,"analytics:read"))return;
 try{
  const sql=db();
  const [summary,hours,visitors,carts,top,days]=await Promise.all([
   sql`SELECT COUNT(*) FILTER(WHERE created_at::date=CURRENT_DATE)::int AS "ordersToday",
    COUNT(*) FILTER(WHERE created_at::date=CURRENT_DATE AND payment_status='paid')::int AS "paidOrdersToday",
    COALESCE(SUM(total) FILTER(WHERE created_at::date=CURRENT_DATE AND payment_status='paid'),0)::int AS "salesToday",
    COUNT(*) FILTER(WHERE payment_status='unpaid' AND status<>'cancelled')::int AS "unpaidCount",
    COALESCE(SUM(total) FILTER(WHERE payment_status='unpaid' AND status<>'cancelled'),0)::int AS "unpaidTotal",
    COUNT(*) FILTER(WHERE status='awaiting_confirmation')::int AS "awaitingCount",
    COUNT(*) FILTER(WHERE status IN('confirmed','preparing','ready','delivering'))::int AS "inProgressCount" FROM orders`,
   sql`SELECT EXTRACT(HOUR FROM created_at)::int AS hour,COALESCE(SUM(total) FILTER(WHERE payment_status='paid'),0)::int AS sales,COUNT(*)::int AS orders
    FROM orders WHERE created_at::date=CASE WHEN ${range}='yesterday' THEN CURRENT_DATE-1 ELSE CURRENT_DATE END GROUP BY 1 ORDER BY 1`,
   sql`SELECT COUNT(*)::int AS count FROM visitor_sessions WHERE last_seen>NOW()-INTERVAL '5 minutes'`,
   sql`SELECT COUNT(*)::int AS count FROM live_carts c JOIN visitor_sessions v ON v.id=c.session_id WHERE v.last_seen>NOW()-INTERVAL '5 minutes' AND jsonb_array_length(c.items)>0`,
   sql`SELECT i.product_name AS name,SUM(i.quantity)::numeric AS quantity,SUM(i.line_total)::int AS revenue FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.created_at>=CURRENT_DATE-INTERVAL '29 days' AND o.payment_status='paid' GROUP BY i.product_name ORDER BY revenue DESC LIMIT 8`,
   sql`SELECT created_at::date AS day,COALESCE(SUM(total) FILTER(WHERE payment_status='paid'),0)::int AS sales,COUNT(*)::int AS orders FROM orders WHERE created_at>=CURRENT_DATE-INTERVAL '29 days' GROUP BY 1 ORDER BY 1`
  ]);
  const byHour=Array.from({length:24},(_,hour)=>({hour,sales:0,orders:0}));
  for(const row of hours)byHour[row.hour]={hour:row.hour,sales:Number(row.sales),orders:Number(row.orders)};
  return json(res,200,{summary:summary[0],salesByHour:byHour,salesByDay:days.map(r=>({day:r.day,sales:Number(r.sales),orders:Number(r.orders)})),activeVisitors:visitors[0].count,activeCarts:carts[0].count,topProducts:top,range});
 }catch(e){console.error("dashboard API",e);return json(res,500,{error:"Не удалось загрузить аналитику"})}
}
