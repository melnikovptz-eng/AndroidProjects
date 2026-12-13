import { db, json, method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";

const STATUSES = ["awaiting_confirmation","confirmed","preparing","ready","searching_courier","courier_assigned","courier_picked_up","delivering","completed","cancelled"];

export default async function handler(req,res) {
  if (!method(req,res,["GET","PATCH"])) return;
  try {
    const sql=db();
    if (req.method==="GET") {
      const action=String(req.query?.action||"");
      const actor=await requirePermission(req,res,"orders:read"); if(!actor)return;
      if(action==="history") {
        const id=Number(req.query?.id);
        if(!Number.isSafeInteger(id)||id<=0)return json(res,400,{error:"Недопустимый номер заказа"});
        const history=await sql`SELECT status,note,created_at AS "createdAt" FROM order_status_history WHERE order_id=${id} ORDER BY created_at ASC`;
        return json(res,200,{history});
      }
      const status=String(req.query?.status||"all");
      const q=String(req.query?.q||"").trim().slice(0,100);
      const orders=await sql`SELECT o.id,o.customer_name AS name,o.phone,o.address,o.comment,o.goods_total AS "goodsTotal",o.delivery_total AS delivery,o.total,o.status,o.payment_status AS "paymentStatus",o.payment_method AS "paymentMethod",o.created_at AS "createdAt",o.status_updated_at AS "statusUpdatedAt",o.prep_started_at AS "prepStartedAt",o.prep_minutes AS "prepMinutes",o.courier_provider AS "courierProvider",o.courier_order_id AS "courierOrderId",o.courier_name AS "courierName",o.courier_phone AS "courierPhone",o.courier_tracking_url AS "courierTrackingUrl",o.courier_status AS "courierStatus",o.courier_lat AS "courierLat",o.courier_lon AS "courierLon",
        COALESCE(json_agg(json_build_object('name',i.product_name,'quantity',i.quantity,'unit',i.unit,'price',i.line_total,'unitPrice',i.unit_price)) FILTER(WHERE i.id IS NOT NULL),'[]') AS items
        FROM orders o LEFT JOIN order_items i ON i.order_id=o.id
        WHERE (${status}='all' OR o.status=${status} OR (${status}='unpaid' AND o.payment_status='unpaid'))
          AND (${q}='' OR o.customer_name ILIKE '%'||${q}||'%' OR o.phone ILIKE '%'||${q}||'%' OR o.id::text=${q})
        GROUP BY o.id ORDER BY CASE WHEN o.status IN('completed','cancelled') THEN 1 ELSE 0 END,o.created_at DESC LIMIT 300`;
      return json(res,200,{orders});
    }
    const actor=await requirePermission(req,res,"orders:manage"); if(!actor)return;
    const body=req.body||{}, id=Number(body.id);
    if(!Number.isSafeInteger(id)||id<=0)return json(res,400,{error:"Недопустимый номер заказа"});
    if(body.action==="dispatch-details") {
      const raw=body.prepMinutes, prep=raw==null||raw===""?null:Number(raw);
      if(prep!==null&&(!Number.isInteger(prep)||prep<5||prep>600))return json(res,400,{error:"Время приготовления должно быть от 5 до 600 минут"});
      const tracking=String(body.courierTrackingUrl||"").trim();
      if(tracking&&tracking.indexOf("https://")!==0)return json(res,400,{error:"Ссылка отслеживания должна начинаться с https://"});
      const courierName=String(body.courierName||"").trim().slice(0,120)||null;
      const courierPhone=String(body.courierPhone||"").trim().slice(0,40)||null;
      const courierProvider=String(body.courierProvider||"").trim().slice(0,40)||null;
      const courierOrderId=String(body.courierOrderId||"").trim().slice(0,120)||null;
      const courierStatus=String(body.courierStatus||"").trim().slice(0,120)||null;
      const rows=await sql`UPDATE orders SET prep_minutes=${prep},courier_name=${courierName},courier_phone=${courierPhone},courier_provider=${courierProvider},courier_order_id=${courierOrderId},courier_tracking_url=${tracking||null},courier_status=${courierStatus},updated_at=NOW() WHERE id=${id} RETURNING id`;
      if(!rows.length)return json(res,404,{error:"Заказ не найден"});
      await audit(actor,"order_dispatch_details_updated","order",id,{prepMinutes:prep,courierProvider,courierName,courierStatus,trackingUrlSet:!!tracking});
      return json(res,200,{ok:true});
    }
    if(body.action==="status") {
      const status=String(body.status||"");
      if(!STATUSES.includes(status))return json(res,400,{error:"Недопустимый статус"});
      const note=String(body.note||"").trim().slice(0,500);
      const rows=await sql`UPDATE orders SET status=${status},status_updated_at=NOW(),prep_started_at=CASE WHEN ${status}='preparing' THEN COALESCE(prep_started_at,NOW()) ELSE prep_started_at END,updated_at=NOW() WHERE id=${id} RETURNING id,status`;
      if(!rows.length)return json(res,404,{error:"Заказ не найден"});
      await sql`INSERT INTO order_status_history(order_id,status,note,changed_by) VALUES(${id},${status},${note},${actor.id})`;
      await audit(actor,"order_status_changed","order",id,{status,note});
      return json(res,200,{ok:true,status:rows[0].status});
    }
    return json(res,400,{error:"Неизвестное действие"});
  } catch(error) {
    console.error("admin dispatch API",error);
    return json(res,500,{error:"Не удалось выполнить операцию с заказом"});
  }
}
