import { db,json,method } from "../lib/db.js";
import { requireAdmin } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET","POST","PATCH"]))return;
 try{
  const sql=db();
  if(req.method==="GET"){
   if(!requireAdmin(req,res))return;
   const rows=await sql`SELECT o.id,o.customer_name AS name,o.phone,o.address,o.comment,o.goods_total AS "goodsTotal",o.delivery_total AS delivery,o.total,o.status,o.payment_status AS "paymentStatus",o.created_at AS "createdAt",COALESCE(json_agg(json_build_object('name',i.product_name,'quantity',i.quantity,'unit',i.unit,'price',i.line_total)) FILTER(WHERE i.id IS NOT NULL),'[]') AS items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id GROUP BY o.id ORDER BY o.created_at DESC LIMIT 300`;
   return json(res,200,{orders:rows});
  }
  if(req.method==="PATCH"){
   if(!requireAdmin(req,res))return;
   const {id,status,paymentStatus}=req.body||{};
   const allowed=["awaiting_confirmation","confirmed","preparing","ready","delivering","completed","cancelled"];
   const pays=["unpaid","paid","refunded"];
   if(!Number.isInteger(Number(id))||!allowed.includes(status)||(paymentStatus&&!pays.includes(paymentStatus)))return json(res,400,{error:"Недопустимый статус"});
   const rows=await sql`UPDATE orders SET status=${status},payment_status=COALESCE(${paymentStatus||null},payment_status),updated_at=NOW() WHERE id=${Number(id)} RETURNING id`;
   return rows.length?json(res,200,{ok:true}):json(res,404,{error:"Заказ не найден"});
  }
  const b=req.body||{};
  if(!b.name||!b.phone||!b.address||!Array.isArray(b.items)||!b.items.length)return json(res,400,{error:"Заполните контакты и добавьте товары"});
  const productIds=b.items.map(x=>Number(x.productId)).filter(Number.isInteger);
  const catalog=productIds.length?await sql`SELECT id,name,price_rub,unit FROM products WHERE id=ANY(${productIds}) AND active=true`:[];
  const byId=new Map(catalog.map(p=>[Number(p.id),p]));
  const normalized=b.items.map(x=>{const p=byId.get(Number(x.productId));if(!p)throw new Error("PRODUCT_NOT_FOUND");const qty=Number(x.quantity);if(!Number.isFinite(qty)||qty<=0||qty>100)throw new Error("BAD_QUANTITY");return {p,qty,line:Math.round(Number(p.price_rub)*qty)}});
  const goods=normalized.reduce((s,x)=>s+x.line,0),delivery=Math.max(0,Math.min(50000,Number(b.deliveryTotal)||0));
  const created=await sql`INSERT INTO orders(customer_name,phone,address,comment,goods_total,delivery_total,total) VALUES(${String(b.name).slice(0,120)},${String(b.phone).slice(0,40)},${String(b.address).slice(0,500)},${String(b.comment||"").slice(0,1000)},${goods},${delivery},${goods+delivery}) RETURNING id`;
  const order=created[0];
  for(const x of normalized)await sql`INSERT INTO order_items(order_id,product_id,product_name,quantity,unit,unit_price,line_total) VALUES(${order.id},${x.p.id},${x.p.name},${x.qty},${x.p.unit},${x.p.price_rub},${x.line})`;
  return json(res,201,{orderNumber:String(order.id),status:"awaiting_confirmation",total:goods+delivery});
 }catch(e){if(e.message==="PRODUCT_NOT_FOUND"||e.message==="BAD_QUANTITY")return json(res,400,{error:"Проверьте товары и количество"});console.error("orders API",e);return json(res,500,{error:"Не удалось сохранить заказ"})}
}
