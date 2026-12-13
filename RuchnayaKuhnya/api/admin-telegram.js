import crypto from "node:crypto";
import { db, json, method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { sealSecret, openSecret } from "../lib/secrets.js";

async function telegram(token, methodName, payload={}) {
  const r=await fetch("https://api.telegram.org/bot"+token+"/"+methodName,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok) throw new Error(d.description||"Telegram API error ("+r.status+")");
  return d.result;
}
export default async function handler(req,res){
 if(!method(req,res,["GET","POST","PUT","PATCH","DELETE"]))return;
 const actor=await requirePermission(req,res,"settings:read");if(!actor)return;if(!["owner","admin"].includes(actor.role))return json(res,403,{error:"Подключать Telegram-бота может только владелец или администратор."});
 try{
  const sql=db();
  if(req.method==="GET"){
   const rows=await sql`SELECT enabled,bot_username AS "botUsername",bot_name AS "botName",admin_chat_id AS "adminChatId",(token_enc IS NOT NULL) AS "tokenConfigured" FROM telegram_bot_settings WHERE id=1`;
   return json(res,200,{settings:rows[0]||{enabled:false,tokenConfigured:false}});
  }
  if(req.method==="PUT"){
   const token=String(req.body?.token||"").trim();
   if(!token||token.length>300||!/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(token))return json(res,400,{error:"Введите корректный токен Telegram-бота."});
   const me=await telegram(token,"getMe");
   const webhookSecret=crypto.randomBytes(32).toString("hex");
   const host=String(req.headers["x-forwarded-host"]||req.headers.host||"").split(",")[0].trim().toLowerCase();
   if(!host||!/^[a-z0-9.-]+$/.test(host))return json(res,503,{error:"Не удалось определить домен сайта для webhook."});
   const webhookUrl="https://"+host+"/api/telegram-webhook";
   await telegram(token,"setWebhook",{url:webhookUrl,secret_token:webhookSecret,allowed_updates:["message","callback_query"],drop_pending_updates:false});
   const previous=await sql`SELECT token_enc AS "tokenEnc" FROM telegram_bot_settings WHERE id=1`;
   await sql`UPDATE telegram_bot_settings SET token_enc=${sealSecret(token)},webhook_secret_enc=${sealSecret(webhookSecret)},bot_username=${String(me.username||"").slice(0,100)},bot_name=${String([me.first_name,me.last_name].filter(Boolean).join(" ")).slice(0,150)},enabled=true,updated_at=NOW() WHERE id=1`;
   if(previous[0]?.tokenEnc){try{const old=openSecret(previous[0].tokenEnc);if(old!==token)await telegram(old,"deleteWebhook",{drop_pending_updates:false})}catch(e){console.warn("old Telegram webhook cleanup failed",e.message)}}
   return json(res,200,{ok:true,settings:{enabled:true,tokenConfigured:true,botUsername:me.username||"",botName:me.first_name||"Telegram бот"},message:"Бот подключён. Новый токен сохранён; прежний больше не используется."});
  }
  if(req.method==="PATCH"){
   const enabled=!!req.body?.enabled;
   const rows=await sql`SELECT token_enc AS "tokenEnc" FROM telegram_bot_settings WHERE id=1`;
   if(enabled&&!rows[0]?.tokenEnc)return json(res,409,{error:"Сначала подключите токен бота."});
   await sql`UPDATE telegram_bot_settings SET enabled=${enabled},updated_at=NOW() WHERE id=1`;
   return json(res,200,{ok:true,enabled});
  }
  if(req.method==="POST"){
   const action=String(req.body?.action||"");
   const rows=await sql`SELECT token_enc AS "tokenEnc",admin_chat_id AS "adminChatId" FROM telegram_bot_settings WHERE id=1`;
   if(!rows[0]?.tokenEnc)return json(res,409,{error:"Telegram-бот ещё не подключён."});
   const token=openSecret(rows[0].tokenEnc);
   if(action==="test"){
    const chatId=String(req.body?.adminChatId||rows[0].adminChatId||"").trim();
    if(!/^[-]?\d{5,20}$/.test(chatId))return json(res,400,{error:"Укажите числовой Telegram chat ID. Откройте бота, нажмите /start и получите свой ID в ответе."});
    await telegram(token,"sendMessage",{chat_id:chatId,text:"✅ Тестовое сообщение от «Ручной кухни Елены». Уведомления о заказах будут приходить сюда."});
    await sql`UPDATE telegram_bot_settings SET admin_chat_id=${chatId},updated_at=NOW() WHERE id=1`;
    return json(res,200,{ok:true,message:"Тестовое сообщение отправлено. Chat ID сохранён."});
   }
   return json(res,400,{error:"Неизвестное действие."});
  }
  if(req.method==="DELETE"){
   const rows=await sql`SELECT token_enc AS "tokenEnc" FROM telegram_bot_settings WHERE id=1`;
   if(rows[0]?.tokenEnc){try{await telegram(openSecret(rows[0].tokenEnc),"deleteWebhook",{drop_pending_updates:false})}catch(e){console.warn("Telegram deleteWebhook",e.message)}}
   await sql`UPDATE telegram_bot_settings SET token_enc=NULL,webhook_secret_enc=NULL,enabled=false,bot_username=NULL,bot_name=NULL,updated_at=NOW() WHERE id=1`;
   return json(res,200,{ok:true,message:"Бот отключён, токен удалён из настроек."});
  }
 }catch(e){console.error("admin telegram",e);return json(res,502,{error:e.message||"Не удалось выполнить операцию Telegram."})}
}
