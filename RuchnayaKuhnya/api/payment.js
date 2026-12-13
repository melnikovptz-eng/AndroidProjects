import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { sealSecret, openSecret } from "../lib/secrets.js";

const AUTH_JWKS = new URL("https://ep-frosty-snow-bh6kccn6.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth/.well-known/jwks.json");
const authJwks = createRemoteJWKSet(AUTH_JWKS);
async function customerUserId(req){const h=String(req.headers.authorization||"");if(!h.startsWith("Bearer "))return null;try{const {payload}=await jwtVerify(h.slice(7),authJwks);return payload.sub?String(payload.sub):null}catch{return null}}

async function settings(req,res,sql){const actor=await requirePermission(req,res,"settings:read");if(!actor)return;if(req.method==="GET"){const rows=await sql`SELECT sbp_phone AS "sbpPhone",sbp_recipient AS "sbpRecipient",sbp_bank AS "sbpBank",sbp_enabled AS "sbpEnabled",yookassa_enabled AS "yookassaEnabled",yookassa_shop_id AS "yookassaShopId",yookassa_secret_enc AS "secretEnc" FROM store_payment_settings WHERE id=1`;const s=rows[0]||{};return json(res,200,{settings:{sbpPhone:s.sbpPhone||"",sbpRecipient:s.sbpRecipient||"",sbpBank:s.sbpBank||"",sbpEnabled:!!s.sbpEnabled,yookassaEnabled:!!s.yookassaEnabled,yookassaShopId:s.yookassaShopId||"",yookassaSecretConfigured:!!s.secretEnc}})}if(actor.role!=="owner")return json(res,403,{error:"Настраивать платёжные реквизиты может только владелец."});const b=req.body||{},phone=String(b.sbpPhone||"").replace(/[^+0-9]/g,"").slice(0,20);if(b.sbpEnabled&&phone.length<10)return json(res,400,{error:"Укажите действующий номер телефона владельца для СБП."});const old=await sql`SELECT yookassa_secret_enc FROM store_payment_settings WHERE id=1`;const secret=b.yookassaSecret?sealSecret(b.yookassaSecret):old[0]?.yookassa_secret_enc||null;await sql`INSERT INTO store_payment_settings(id,sbp_phone,sbp_recipient,sbp_bank,sbp_enabled,yookassa_enabled,yookassa_shop_id,yookassa_secret_enc,updated_at) VALUES(1,${phone||null},${String(b.sbpRecipient||"").trim().slice(0,100)||null},${String(b.sbpBank||"").trim().slice(0,100)||null},${!!b.sbpEnabled},${!!b.yookassaEnabled},${String(b.yookassaShopId||"").trim().slice(0,100)||null},${secret},NOW()) ON CONFLICT(id) DO UPDATE SET sbp_phone=EXCLUDED.sbp_phone,sbp_recipient=EXCLUDED.sbp_recipient,sbp_bank=EXCLUDED.sbp_bank,sbp_enabled=EXCLUDED.sbp_enabled,yookassa_enabled=EXCLUDED.yookassa_enabled,yookassa_shop_id=EXCLUDED.yookassa_shop_id,yookassa_secret_enc=EXCLUDED.yookassa_secret_enc,updated_at=NOW()`;await audit(actor,"payment_settings_updated","settings","payments",{sbpEnabled:!!b.sbpEnabled,yookassaEnabled:!!b.yookassaEnabled});return json(res,200,{ok:true})}

async function smsSettings(req,res,sql){
 const actor=await requirePermission(req,res,"settings:read");if(!actor)return;
 if(req.method==="GET"){
  const rows=await sql`SELECT sms_enabled AS "enabled",sms_provider_api_url AS "apiUrl",sms_provider_token_enc AS "tokenEnc",sms_to AS "recipient",sms_sender AS "sender" FROM store_payment_settings WHERE id=1`;
  const s=rows[0]||{};
  return json(res,200,{settings:{enabled:!!s.enabled,apiUrl:s.apiUrl||"",recipient:s.recipient||"",sender:s.sender||"",tokenConfigured:!!s.tokenEnc}});
 }
 if(actor.role!=="owner")return json(res,403,{error:"Настраивать SMS может только владелец."});
 const b=req.body||{},apiUrl=String(b.apiUrl||"").trim(),recipient=String(b.recipient||"").trim(),sender=String(b.sender||"").trim();
 if(b.enabled&&(!apiUrl||!recipient))return json(res,400,{error:"Для включения SMS укажите HTTPS API URL и номер получателя."});
 if(apiUrl){try{if(new URL(apiUrl).protocol!=="https:")throw new Error()}catch{return json(res,400,{error:"API URL должен быть корректным HTTPS-адресом."})}}
 const old=await sql`SELECT sms_provider_token_enc FROM store_payment_settings WHERE id=1`;
 const token=b.token?sealSecret(String(b.token).trim()):old[0]?.sms_provider_token_enc||null;
 if(b.enabled&&!token)return json(res,400,{error:"Добавьте API-токен провайдера."});
 await sql`INSERT INTO store_payment_settings(id,sms_enabled,sms_provider_api_url,sms_provider_token_enc,sms_to,sms_sender,updated_at)
 VALUES(1,${!!b.enabled},${apiUrl||null},${token},${recipient||null},${sender||null},NOW())
 ON CONFLICT(id) DO UPDATE SET sms_enabled=EXCLUDED.sms_enabled,sms_provider_api_url=EXCLUDED.sms_provider_api_url,sms_provider_token_enc=EXCLUDED.sms_provider_token_enc,sms_to=EXCLUDED.sms_to,sms_sender=EXCLUDED.sms_sender,updated_at=NOW()`;
 await audit(actor,"sms_settings_updated","settings","sms",{enabled:!!b.enabled,tokenConfigured:!!token});
 return json(res,200,{ok:true});
}

async function yandexSettings(req,res,sql){
 const actor=await requirePermission(req,res,"settings:read");if(!actor)return;
 if(req.method==="GET"){
  const rows=await sql`SELECT yandex_delivery_enabled AS enabled,yandex_delivery_token_enc AS "tokenEnc" FROM store_payment_settings WHERE id=1`;
  const s=rows[0]||{};
  return json(res,200,{settings:{enabled:!!s.enabled,tokenConfigured:!!s.tokenEnc}});
 }
 if(actor.role!=="owner")return json(res,403,{error:"Настраивать Яндекс Доставку может только владелец."});
 const b=req.body||{},old=await sql`SELECT yandex_delivery_token_enc FROM store_payment_settings WHERE id=1`;
 const token=b.token?sealSecret(String(b.token).trim()):old[0]?.yandex_delivery_token_enc||null;
 if(b.enabled&&!token)return json(res,400,{error:"Добавьте OAuth-токен Яндекс Доставки."});
 await sql`INSERT INTO store_payment_settings(id,yandex_delivery_enabled,yandex_delivery_token_enc,updated_at)
 VALUES(1,${!!b.enabled},${token},NOW())
 ON CONFLICT(id) DO UPDATE SET yandex_delivery_enabled=EXCLUDED.yandex_delivery_enabled,yandex_delivery_token_enc=EXCLUDED.yandex_delivery_token_enc,updated_at=NOW()`;
 await audit(actor,"yandex_delivery_settings_updated","settings","yandex_delivery",{enabled:!!b.enabled,tokenConfigured:!!token});
 return json(res,200,{ok:true});
}

async function create(req,res,sql){const id=Number(req.body?.orderNumber),kind=String(req.body?.method||"");if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:"Неверный номер заказа"});const userId=await customerUserId(req);if(!userId)return json(res,401,{error:"Войдите в аккаунт, чтобы оплатить заказ."});const orders=await sql`SELECT id,total,payment_status AS "paymentStatus",status,customer_user_id AS "customerUserId" FROM orders WHERE id=${id} LIMIT 1`;if(!orders.length||String(orders[0].customerUserId||"")!==userId)return json(res,404,{error:"Заказ не найден"});const order=orders[0];if(order.status==="cancelled")return json(res,409,{error:"Заказ отменён"});const cfg=(await sql`SELECT * FROM store_payment_settings WHERE id=1`)[0];if(kind==="sbp"){if(!cfg?.sbp_enabled)return json(res,400,{error:"Оплата через СБП сейчас недоступна"});await sql`UPDATE orders SET payment_method='sbp',payment_provider='sbp',updated_at=NOW() WHERE id=${id}`;return json(res,200,{method:"sbp",orderNumber:String(id),amount:Number(order.total),phone:cfg.sbp_phone,recipient:cfg.sbp_recipient||"",bank:cfg.sbp_bank||"",paymentStatus:order.paymentStatus})}if(kind==="yookassa"){if(!cfg?.yookassa_enabled||!cfg?.yookassa_shop_id||!cfg?.yookassa_secret_enc)return json(res,400,{error:"ЮKassa не настроена"});const secret=openSecret(cfg.yookassa_secret_enc),idem=crypto.randomUUID(),origin="https://"+String(req.headers.host||"ruchnaya-kuhnya.vercel.app").replace(/[^a-zA-Z0-9.:-]/g,"");const payload={amount:{value:Number(order.total).toFixed(2),currency:"RUB"},capture:true,confirmation:{type:"redirect",return_url:origin+"/?payment=return&order="+id},description:"Заказ №"+id+" — Ручная кухня Елены",metadata:{order_id:String(id)}};const response=await fetch("https://api.yookassa.ru/v3/payments",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(cfg.yookassa_shop_id+":"+secret).toString("base64"),"Idempotence-Key":idem,"Content-Type":"application/json"},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok){console.error("YooKassa create",data);return json(res,502,{error:"Платёжный сервис не создал оплату"})}await sql`UPDATE orders SET payment_method='yookassa',payment_provider='yookassa',provider_payment_id=${data.id},payment_url=${data.confirmation?.confirmation_url||null} WHERE id=${id}`;return json(res,200,{method:"yookassa",paymentUrl:data.confirmation?.confirmation_url,paymentId:data.id})}return json(res,400,{error:"Неизвестный способ оплаты"})}
async function webhook(req,res,sql){const id=String(req.body?.object?.id||"");if(!id)return json(res,400,{error:"Missing payment id"});const cfg=(await sql`SELECT * FROM store_payment_settings WHERE id=1`)[0];if(!cfg?.yookassa_secret_enc)return json(res,503,{error:"Payment provider is not configured"});const auth="Basic "+Buffer.from(cfg.yookassa_shop_id+":"+openSecret(cfg.yookassa_secret_enc)).toString("base64");const check=await fetch("https://api.yookassa.ru/v3/payments/"+encodeURIComponent(id),{headers:{Authorization:auth}}),payment=await check.json();if(!check.ok)return json(res,502,{error:"Cannot verify payment"});const orderId=Number(payment.metadata?.order_id);if(!Number.isSafeInteger(orderId))return json(res,400,{error:"Missing order metadata"});const order=await sql`SELECT id,total FROM orders WHERE id=${orderId} AND provider_payment_id=${id} LIMIT 1`;if(!order.length)return json(res,404,{error:"Order/payment mismatch"});if(payment.status==="succeeded"&&payment.paid===true&&Math.round(Number(payment.amount?.value)*100)===Math.round(Number(order[0].total)*100)){await sql`UPDATE orders SET payment_status='paid',payment_method='yookassa',updated_at=NOW() WHERE id=${orderId} AND payment_status<>'paid'`}else if(payment.status==="canceled"){await sql`UPDATE orders SET payment_status='unpaid',updated_at=NOW() WHERE id=${orderId} AND payment_status<>'paid'`}return json(res,200,{ok:true})}
export default async function handler(req,res){if(req.method==="POST"&&req.query?.action==="webhook"){try{return await webhook(req,res,db())}catch(e){console.error("payment webhook",e);return json(res,500,{error:"Webhook processing failed"})}}if(!method(req,res,["GET","PUT","POST"]))return;try{const sql=db();if(req.query?.action==="settings"){if(!["GET","PUT"].includes(req.method))return json(res,405,{error:"Method not allowed"});return await settings(req,res,sql)}if(req.query?.action==="sms-settings"){if(!["GET","PUT"].includes(req.method))return json(res,405,{error:"Method not allowed"});return await smsSettings(req,res,sql)}if(req.query?.action==="yandex-settings"){if(!["GET","PUT"].includes(req.method))return json(res,405,{error:"Method not allowed"});return await yandexSettings(req,res,sql)}if(req.method==="POST"&&req.query?.action==="create")return await create(req,res,sql);return json(res,400,{error:"Unknown payment action"})}catch(e){console.error("payment API",e);return json(res,500,{error:"Payment request failed"})}}
