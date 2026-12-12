import crypto from "node:crypto";
import { db,json,method } from "../lib/db.js";
function open(value){if(!value)return "";const [iv,tag,data]=value.split(".");const d=crypto.createDecipheriv("aes-256-gcm",crypto.createHash("sha256").update(process.env.ADMIN_SESSION_SECRET||"").digest(),Buffer.from(iv,"base64"));d.setAuthTag(Buffer.from(tag,"base64"));return Buffer.concat([d.update(Buffer.from(data,"base64")),d.final()]).toString("utf8")}
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 try{
  const sql=db(),id=Number(req.body?.orderNumber),methodName=String(req.body?.method||"");
  if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:"Неверный номер заказа"});
  const orders=await sql`SELECT id,total,payment_status AS "paymentStatus",status FROM orders WHERE id=${id} LIMIT 1`;
  if(!orders.length)return json(res,404,{error:"Заказ не найден"});
  const order=orders[0];if(order.status==="cancelled")return json(res,409,{error:"Заказ отменён"});
  const cfg=(await sql`SELECT * FROM store_payment_settings WHERE id=1`)[0];
  if(methodName==="sbp"){
   if(!cfg?.sbp_enabled)return json(res,400,{error:"Оплата через СБП сейчас недоступна"});
   return json(res,200,{method:"sbp",orderNumber:String(id),amount:Number(order.total),phone:cfg.sbp_phone,recipient:cfg.sbp_recipient||"",bank:cfg.sbp_bank||"",paymentStatus:order.paymentStatus,instructions:"Переведите точную сумму по номеру телефона через приложение банка. Заказ будет отмечен оплаченным после проверки поступления."});
  }
  if(methodName==="yookassa"){
   if(!cfg?.yookassa_enabled||!cfg?.yookassa_shop_id||!cfg?.yookassa_secret_enc)return json(res,400,{error:"ЮKassa не настроена"});
   const secret=open(cfg.yookassa_secret_enc),idem=crypto.randomUUID();
   const origin="https://"+String(req.headers.host||"ruchnaya-kuhnya.vercel.app").replace(/[^a-zA-Z0-9.:-]/g,"");
   const payload={amount:{value:(Number(order.total)).toFixed(2),currency:"RUB"},capture:true,confirmation:{type:"redirect",return_url:origin+"/?payment=return&order="+id},description:"Заказ №"+id+" — Ручная кухня Елены",metadata:{order_id:String(id)}};
   const response=await fetch("https://api.yookassa.ru/v3/payments",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(cfg.yookassa_shop_id+":"+secret).toString("base64"),"Idempotence-Key":idem,"Content-Type":"application/json"},body:JSON.stringify(payload)});
   const data=await response.json();if(!response.ok){console.error("YooKassa create",data);return json(res,502,{error:"Платёжный сервис не создал оплату"})}
   await sql`UPDATE orders SET payment_method='yookassa',provider_payment_id=${data.id},payment_url=${data.confirmation?.confirmation_url||null} WHERE id=${id}`;
   return json(res,200,{method:"yookassa",paymentUrl:data.confirmation?.confirmation_url,paymentId:data.id});
  }
  return json(res,400,{error:"Неизвестный способ оплаты"});
 }catch(e){console.error("payments API",e);return json(res,500,{error:"Не удалось подготовить оплату"})}
}
