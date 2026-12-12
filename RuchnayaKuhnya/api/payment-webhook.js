import crypto from "node:crypto";
import { db,json,method } from "../lib/db.js";
function open(value){if(!value)return "";const [iv,tag,data]=value.split(".");const d=crypto.createDecipheriv("aes-256-gcm",crypto.createHash("sha256").update(process.env.ADMIN_SESSION_SECRET||"").digest(),Buffer.from(iv,"base64"));d.setAuthTag(Buffer.from(tag,"base64"));return Buffer.concat([d.update(Buffer.from(data,"base64")),d.final()]).toString("utf8")}
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 try{
  const id=String(req.body?.object?.id||"");if(!id)return json(res,400,{error:"Missing payment id"});
  const sql=db(),cfg=(await sql`SELECT * FROM store_payment_settings WHERE id=1`)[0];
  if(!cfg?.yookassa_secret_enc)return json(res,503,{error:"Payment provider is not configured"});
  const auth="Basic "+Buffer.from(cfg.yookassa_shop_id+":"+open(cfg.yookassa_secret_enc)).toString("base64");
  const check=await fetch("https://api.yookassa.ru/v3/payments/"+encodeURIComponent(id),{headers:{Authorization:auth}});
  const payment=await check.json();if(!check.ok)return json(res,502,{error:"Cannot verify payment"});
  const orderId=Number(payment.metadata?.order_id);if(!Number.isSafeInteger(orderId))return json(res,400,{error:"Missing order metadata"});
  const order=await sql`SELECT id,total FROM orders WHERE id=${orderId} AND provider_payment_id=${id} LIMIT 1`;
  if(!order.length)return json(res,404,{error:"Order/payment mismatch"});
  const amount=Number(payment.amount?.value);
  if(payment.status==="succeeded"&&payment.paid===true&&Math.round(amount*100)===Math.round(Number(order[0].total)*100)){
   await sql`UPDATE orders SET payment_status='paid',payment_method='yookassa',updated_at=NOW() WHERE id=${orderId} AND payment_status<>'paid'`;
  }else if(payment.status==="canceled"){
   await sql`UPDATE orders SET payment_status='unpaid',updated_at=NOW() WHERE id=${orderId} AND payment_status<>'paid'`;
  }
  return json(res,200,{ok:true});
 }catch(e){console.error("payment webhook",e);return json(res,500,{error:"Webhook processing failed"})}
}
