import crypto from "node:crypto";
import { db, json, method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
const key=()=>crypto.createHash("sha256").update(process.env.ADMIN_SESSION_SECRET||"").digest();
function seal(value){if(!value)return null;const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv);const data=Buffer.concat([c.update(String(value),"utf8"),c.final()]);return [iv.toString("base64"),c.getAuthTag().toString("base64"),data.toString("base64")].join(".")}
function mask(s){return s?String(s).slice(0,3)+"••••••"+String(s).slice(-3):""}
export default async function handler(req,res){
 if(!method(req,res,["GET","PUT"]))return;
 const actor=await requirePermission(req,res,"settings:read");if(!actor)return;
 try{
  const sql=db();
  if(req.method==="GET"){
   const rows=await sql`SELECT sbp_phone AS "sbpPhone",sbp_recipient AS "sbpRecipient",sbp_bank AS "sbpBank",sbp_enabled AS "sbpEnabled",yookassa_enabled AS "yookassaEnabled",yookassa_shop_id AS "yookassaShopId",yookassa_secret_enc AS "secretEnc" FROM store_payment_settings WHERE id=1`;
   const s=rows[0]||{};
   return json(res,200,{settings:{sbpPhone:s.sbpPhone||"",sbpRecipient:s.sbpRecipient||"",sbpBank:s.sbpBank||"",sbpEnabled:!!s.sbpEnabled,yookassaEnabled:!!s.yookassaEnabled,yookassaShopId:s.yookassaShopId||"",yookassaSecretConfigured:!!s.secretEnc,yookassaSecretMasked:s.secretEnc?"Сохранён":""}});
  }
  if(actor.role!=="owner")return json(res,403,{error:"Настраивать платёжные реквизиты может только владелец."});
  const b=req.body||{},phone=String(b.sbpPhone||"").replace(/[^+0-9]/g,"").slice(0,20);
  if(b.sbpEnabled&&phone.length<10)return json(res,400,{error:"Укажите действующий номер телефона владельца для СБП."});
  const old=await sql`SELECT yookassa_secret_enc FROM store_payment_settings WHERE id=1`;
  const secret=b.yookassaSecret?seal(b.yookassaSecret):old[0]?.yookassa_secret_enc||null;
  await sql`INSERT INTO store_payment_settings(id,sbp_phone,sbp_recipient,sbp_bank,sbp_enabled,yookassa_enabled,yookassa_shop_id,yookassa_secret_enc,updated_at)
   VALUES(1,${phone||null},${String(b.sbpRecipient||"").trim().slice(0,100)||null},${String(b.sbpBank||"").trim().slice(0,100)||null},${!!b.sbpEnabled},${!!b.yookassaEnabled},${String(b.yookassaShopId||"").trim().slice(0,100)||null},${secret},NOW())
   ON CONFLICT(id) DO UPDATE SET sbp_phone=EXCLUDED.sbp_phone,sbp_recipient=EXCLUDED.sbp_recipient,sbp_bank=EXCLUDED.sbp_bank,sbp_enabled=EXCLUDED.sbp_enabled,yookassa_enabled=EXCLUDED.yookassa_enabled,yookassa_shop_id=EXCLUDED.yookassa_shop_id,yookassa_secret_enc=EXCLUDED.yookassa_secret_enc,updated_at=NOW()`;
  await audit(actor,"payment_settings_updated","settings","payments",{sbpEnabled:!!b.sbpEnabled,yookassaEnabled:!!b.yookassaEnabled});
  return json(res,200,{ok:true});
 }catch(e){console.error("payment settings",e);return json(res,500,{error:"Не удалось сохранить настройки оплаты."})}
}
