import { db, json, method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { notifyNewOrderBySms } from "../lib/sms-provider.js";
import { openSecret, sealSecret } from "../lib/secrets.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import crypto from "node:crypto";
const AUTH_JWKS = new URL("https://ep-frosty-snow-bh6kccn6.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth/.well-known/jwks.json");
const authJwks = createRemoteJWKSet(AUTH_JWKS);
async function optionalCustomerId(req) {
 const h=String(req.headers.authorization||"");
 if(!h.startsWith("Bearer ")) return null;
 try { const {payload}=await jwtVerify(h.slice(7),authJwks); return payload.sub?String(payload.sub):null; }
 catch { return null; }
}

async function telegram(token, methodName, payload={}) {
  const r=await fetch("https://api.telegram.org/bot"+token+"/"+methodName,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok) throw new Error(d.description||"Telegram API error ("+r.status+")");
  return d.result;
}
async function telegramAdminHandler(req,res){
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
   const webhookUrl="https://"+host+"/api/orders?action=telegram-webhook";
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



const STATUS_TEXT={awaiting_confirmation:"Заказ ожидает подтверждения",confirmed:"Заказ подтверждён",preparing:"Заказ готовится",ready:"Заказ готов",searching_courier:"Ищем курьера",courier_assigned:"Курьер назначен",courier_picked_up:"Курьер забрал заказ",delivering:"Курьер в пути",completed:"Заказ доставлен",cancelled:"Заказ отменён"};
async function callBot(token,name,data){const r=await fetch("https://api.telegram.org/bot"+token+"/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok)throw new Error(d.description||"Telegram API error");return d.result}
async function say(token,chat_id,text,extra={}){return callBot(token,"sendMessage",{chat_id,text,parse_mode:"HTML",...extra})}
const kb=()=>({inline_keyboard:[[{text:"🍲 Каталог продукции",callback_data:"catalog"}],[{text:"🧺 Корзина",callback_data:"cart"},{text:"📦 Мои заказы",callback_data:"orders"}],[{text:"☎️ Связаться с продавцом",callback_data:"contact"}]]});
async function saveSession(sql,chat,user,patch){const old=(await sql`SELECT state,cart,customer_name AS name,phone,address FROM telegram_sessions WHERE chat_id=${String(chat)}`)[0]||{state:{},cart:[],name:null,phone:null,address:null};const x={...old,...patch};await sql`INSERT INTO telegram_sessions(chat_id,user_id,customer_name,phone,address,state,cart,updated_at) VALUES(${String(chat)},${String(user||"")},${x.name},${x.phone},${x.address},${JSON.stringify(x.state||{})}::jsonb,${JSON.stringify(x.cart||[])}::jsonb,NOW()) ON CONFLICT(chat_id) DO UPDATE SET user_id=EXCLUDED.user_id,customer_name=EXCLUDED.customer_name,phone=EXCLUDED.phone,address=EXCLUDED.address,state=EXCLUDED.state,cart=EXCLUDED.cart,updated_at=NOW()`;return x}
async function processMessage(sql,token,settings,m){
 const chat=String(m.chat.id),user=String(m.from?.id||"");let s=(await sql`SELECT state,cart,customer_name AS name,phone,address FROM telegram_sessions WHERE chat_id=${chat}`)[0]||{state:{},cart:[],name:null,phone:null,address:null};
 const text=String(m.text||"").trim();
 if(text==="/start"||text==="/start menu"){
  await saveSession(sql,chat,user,{state:{},cart:s.cart||[]});
  const welcome="<b>Добро пожаловать в «Ручную кухню Елены»! ❤️</b>\nДомашние блюда, приготовленные с заботой. Выберите, что хотите сделать.\n\nВаш Telegram ID: <code>"+chat+"</code>";
  try{await callBot(token,"sendPhoto",{chat_id:chat,photo:"https://ruchnaya-kuhnya.vercel.app/assets/food/pork_beef.jpg",caption:welcome,parse_mode:"HTML",reply_markup:kb()})}catch{await say(token,chat,welcome,{reply_markup:kb()})}return;
 }
 if(text==="/admin"){
  await say(token,chat,"Ваш Telegram chat ID: <code>"+chat+"</code>\nСкопируйте его в настройках бота в админке магазина.");return;
 }
 if(s.state?.step){
  if(s.state.step==="support"){
   const message=String(text||m.caption||"").trim().slice(0,2000);
   if(!message){await say(token,chat,"Напишите сообщение текстом.");return}
   if(settings.admin_chat_id)try{await say(token,settings.admin_chat_id,"✉️ <b>Сообщение покупателя из Telegram</b>\nChat ID: <code>"+chat+"</code>\nИмя: "+String(m.from?.first_name||"").replace(/&/g,"&amp;").replace(/</g,"&lt;")+"\n\n"+message.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"))}catch(e){console.warn("Telegram support forward failed",e.message)}
   await saveSession(sql,chat,user,{state:{}});await say(token,chat,"Спасибо! Сообщение передано продавцу. ❤️",{reply_markup:kb()});return;
  }
  if(s.state.step==="name"){await saveSession(sql,chat,user,{name:text.slice(0,120),state:{step:"phone"}});await say(token,chat,"📱 Отправьте номер телефона кнопкой ниже или введите его вручную.",{reply_markup:{keyboard:[[{text:"📲 Поделиться телефоном",request_contact:true}]],resize_keyboard:true,one_time_keyboard:true}});return}
  if(s.state.step==="phone"){const phone=String(m.contact?.phone_number||text).replace(/[^+\d() -]/g,"").slice(0,40);if(phone.length<6){await say(token,chat,"Похоже, номер слишком короткий. Введите телефон ещё раз.");return}await saveSession(sql,chat,user,{phone,state:{step:"address"}});await say(token,chat,"📍 Напишите адрес доставки. Для самовывоза нажмите кнопку ниже.",{reply_markup:{keyboard:[[{text:"Самовывоз"}]],resize_keyboard:true,one_time_keyboard:true}});return}
  if(s.state.step==="address"){
   const address=text.toLowerCase()==="самовывоз"?"Самовывоз":text.slice(0,500);if(!address){await say(token,chat,"Укажите адрес или выберите самовывоз.");return}
   const cart=Array.isArray(s.cart)?s.cart:[];if(!cart.length){await say(token,chat,"Корзина пуста. Откройте каталог.",{reply_markup:kb()});return}
   const ids=cart.map(x=>Number(x.id)).filter(Number.isSafeInteger);const products=await sql`SELECT id,name,price_rub AS price,unit FROM products WHERE active=TRUE AND id=ANY(${ids})`;const map=new Map(products.map(p=>[Number(p.id),p]));let total=0,lines=[];
   for(const item of cart){const p=map.get(Number(item.id));const q=Number(item.quantity);if(!p||!Number.isFinite(q)||q<=0||q>100)continue;const line=Math.round(Number(p.price)*q);total+=line;lines.push("• "+p.name+" × "+q+" "+p.unit+" — "+line.toLocaleString("ru-RU")+" ₽")}
   if(!lines.length){await say(token,chat,"Товары изменились. Соберите корзину заново.",{reply_markup:kb()});return}
   const deliveryTotal=address==="Самовывоз"?0:390;const finalTotal=total+deliveryTotal;
   await saveSession(sql,chat,user,{state:{step:"confirm",address}});
   await say(token,chat,"<b>Проверьте заказ перед отправкой</b>\n"+lines.join("\n")+"\n\nИмя: "+String(s.name||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/</g,"&lt;")+"\nТелефон: "+String(s.phone||"").replace(/&/g,"&amp;").replace(/</g,"&lt;")+"\nПолучение: "+address+"\nДоставка: "+deliveryTotal.toLocaleString("ru-RU")+" ₽\nИтого: <b>"+finalTotal.toLocaleString("ru-RU")+" ₽</b>",{reply_markup:{inline_keyboard:[[{text:"✅ Подтвердить заказ",callback_data:"place-order"},{text:"↩ Отмена",callback_data:"cancel-order"}]]}});return;
  }
 }
 if(text==="/catalog"){await processCallback(sql,token,settings,{id:"catalog",message:m});return}
 if(text==="/cart"){await processCallback(sql,token,settings,{id:"cart",message:m});return}
 await say(token,chat,"Выберите действие в меню ниже.",{reply_markup:kb()});
}
async function processCallback(sql,token,settings,q){
 const chat=String(q.message?.chat?.id||q.from?.id),user=String(q.from?.id||"");const data=String(q.data||"");
 await callBot(token,"answerCallbackQuery",{callback_query_id:q.id}).catch(()=>{});
 let s=(await sql`SELECT state,cart,customer_name AS name,phone,address FROM telegram_sessions WHERE chat_id=${chat}`)[0]||{state:{},cart:[],name:null,phone:null,address:null};
 if(data==="place-order"){
  if(!settings.enabled){await say(token,chat,"Приём новых заказов временно выключен.",{reply_markup:kb()});return}
  if(s.state?.step!=="confirm"||!s.state?.address){await say(token,chat,"Сессия оформления устарела. Начните оформление заново.",{reply_markup:kb()});return}
  const cart=Array.isArray(s.cart)?s.cart:[];const ids=cart.map(x=>Number(x.id)).filter(Number.isSafeInteger);const products=await sql`SELECT id,name,price_rub AS price,unit FROM products WHERE active=TRUE AND id=ANY(${ids})`;const map=new Map(products.map(p=>[Number(p.id),p]));let total=0,valid=[];
  for(const item of cart){const p=map.get(Number(item.id));const q=Number(item.quantity);if(!p||!Number.isFinite(q)||q<=0||q>100)continue;const line=Math.round(Number(p.price)*q);total+=line;valid.push({p,q,line})}
  if(!valid.length){await say(token,chat,"Товары изменились. Соберите корзину заново.",{reply_markup:kb()});return}
  const address=String(s.state.address).slice(0,500);const deliveryTotal=address==="Самовывоз"?0:390;const finalTotal=total+deliveryTotal;
  const orderRows=await sql`INSERT INTO orders(customer_name,phone,address,comment,goods_total,delivery_total,total,status,payment_status,customer_user_id,idempotency_key,source,telegram_chat_id,telegram_user_id) VALUES(${s.name||q.from?.first_name||"Покупатель"},${s.phone||""},${address},'Заказ из Telegram',${total},${deliveryTotal},${finalTotal},'awaiting_confirmation','unpaid',NULL,${"tg-"+chat+"-"+Date.now()},'telegram',${chat},${user}) RETURNING id`;
  const orderId=orderRows[0].id;
  for(const x of valid)await sql`INSERT INTO order_items(order_id,product_id,product_name,quantity,unit,unit_price,line_total) VALUES(${orderId},${x.p.id},${x.p.name},${x.q},${x.p.unit},${x.p.price},${x.line})`;
  await sql`INSERT INTO order_status_history(order_id,status,note,changed_by) VALUES(${orderId},'awaiting_confirmation','Заказ оформлен через Telegram',NULL)`;
  await saveSession(sql,chat,user,{cart:[],state:{},address});
  await say(token,chat,"✅ <b>Заказ №"+orderId+" оформлен!</b>\nСумма: <b>"+finalTotal.toLocaleString("ru-RU")+" ₽</b>\nАдрес: "+address+"\nМы сообщим вам об изменении статуса.",{reply_markup:kb()});
  if(settings.admin_chat_id)try{await say(token,settings.admin_chat_id,"🆕 <b>Новый заказ из Telegram №"+orderId+"</b>\n"+(s.name||"Покупатель")+" · "+(s.phone||"")+"\nСумма: "+finalTotal.toLocaleString("ru-RU")+" ₽")}catch(e){console.warn("Telegram admin notify",e.message)}
  return;
 }
 if(data==="cancel-order"){await saveSession(sql,chat,user,{state:{}});await say(token,chat,"Оформление отменено. Корзина сохранена.",{reply_markup:kb()});return}
 if(data==="catalog"){
  const products=await sql`SELECT id,name,description,price_rub AS price,unit,image_url AS image FROM products WHERE active=TRUE ORDER BY sort_order,id LIMIT 30`;
  if(!products.length){await say(token,chat,"Каталог пока пуст.",{reply_markup:kb()});return}
  for(const p of products){const caption="<b>"+p.name+"</b>\n"+String(p.description||"Домашнее блюдо").slice(0,500)+"\n\n<b>"+Number(p.price).toLocaleString("ru-RU")+" ₽ / "+p.unit+"</b>";const markup={inline_keyboard:[[{text:"➕ Добавить в корзину",callback_data:"add:"+p.id}]]};const fallbackImages={"Свинина + говядина":"pork_beef.jpg","Свинина + курица":"pork_chicken.jpg","Свинина":"pork.jpg","Курица":"chicken.jpg","Ленивые голубцы":"lazy.jpg","Пекинская капуста":"pekin.jpg","Овощи и грибы":"vegetarian.jpg"};const imageUrl=p.image||("https://ruchnaya-kuhnya.vercel.app/assets/food/"+(fallbackImages[p.name]||"pork_beef.jpg"));try{await callBot(token,"sendPhoto",{chat_id:chat,photo:imageUrl,caption,parse_mode:"HTML",reply_markup:markup});continue}catch{}
   await say(token,chat,caption,{reply_markup:markup});
  }return;
 }
 if(data.startsWith("add:")){
  const id=Number(data.slice(4));const p=(await sql`SELECT id,name,price_rub AS price,unit FROM products WHERE id=${id} AND active=TRUE LIMIT 1`)[0];if(!p){await say(token,chat,"Этот товар больше недоступен.");return}
  const cart=Array.isArray(s.cart)?s.cart:[];const old=cart.find(x=>Number(x.id)===id);if(old)old.quantity=Number(old.quantity)+0.5;else cart.push({id:p.id,name:p.name,quantity:0.5,unit:p.unit,price:p.price});await saveSession(sql,chat,user,{cart});
  await say(token,chat,"➕ Добавлено: "+p.name+" · 0,5 "+p.unit,{reply_markup:kb()});return;
 }
 if(data.startsWith("dec:")){
  const id=Number(data.slice(4));const cart=Array.isArray(s.cart)?s.cart:[];const item=cart.find(x=>Number(x.id)===id);if(item){item.quantity=Number(item.quantity)-0.5;if(item.quantity<=0)cart.splice(cart.indexOf(item),1)}await saveSession(sql,chat,user,{cart});await processCallback(sql,token,settings,{...q,data:"cart"});return;
 }
 if(data==="cart"){
  const cart=Array.isArray(s.cart)?s.cart:[];if(!cart.length){await say(token,chat,"🧺 Корзина пока пуста.",{reply_markup:kb()});return}
  let total=0,lines=[],rows=[];for(const x of cart){const line=Math.round(Number(x.price)*Number(x.quantity));total+=line;lines.push("• "+x.name+" × "+x.quantity+" "+x.unit+" — "+line.toLocaleString("ru-RU")+" ₽");rows.push([{text:"− 0,5",callback_data:"dec:"+x.id},{text:"+ 0,5",callback_data:"add:"+x.id}])}
  rows.push([{text:"🗑 Очистить",callback_data:"clear"},{text:"Оформить заказ →",callback_data:"checkout"}],[{text:"Продолжить покупки",callback_data:"catalog"}]);
  await say(token,chat,"<b>Ваша корзина</b>\n"+lines.join("\n")+"\n\nИтого: <b>"+total.toLocaleString("ru-RU")+" ₽</b>\n\nКоличество можно менять шагом 0,5.",{reply_markup:{inline_keyboard:rows}});return;
 }
 if(data==="clear"){await saveSession(sql,chat,user,{cart:[]});await say(token,chat,"Корзина очищена.",{reply_markup:kb()});return}
 if(data==="checkout"){
  if(!settings.enabled){await say(token,chat,"Приём новых заказов через Telegram сейчас временно выключен. Попробуйте позже.",{reply_markup:kb()});return}
  if(!(s.cart||[]).length){await say(token,chat,"Сначала добавьте товары в корзину.");return}
  await saveSession(sql,chat,user,{state:{step:"name"}});await say(token,chat,"📝 Как вас зовут?");return;
 }
 if(data==="orders"){
  const rows=await sql`SELECT id,status,total,created_at AS created FROM orders WHERE telegram_chat_id=${chat} ORDER BY created_at DESC LIMIT 10`;
  if(!rows.length){await say(token,chat,"Пока заказов нет.",{reply_markup:kb()});return}
  await say(token,chat,"<b>Ваши заказы</b>\n"+rows.map(o=>"№"+o.id+" · "+(STATUS_TEXT[o.status]||o.status)+" · "+Number(o.total).toLocaleString("ru-RU")+" ₽").join("\n"),{reply_markup:kb()});return;
 }
 if(data==="contact"){await saveSession(sql,chat,user,{state:{step:"support"}});await say(token,chat,"Напишите сообщение продавцу. Я передам его владельцу магазина.");return}
}
async function telegramWebhookHandler(req,res){
 if(!method(req,res,["POST"]))return;
 try{
  const sql=db();const rows=await sql`SELECT token_enc AS "tokenEnc",webhook_secret_enc AS "secretEnc",enabled,admin_chat_id FROM telegram_bot_settings WHERE id=1`;const cfg=rows[0];
  if(!cfg?.tokenEnc||!cfg.secretEnc)return json(res,200,{ok:true});
  const supplied=String(req.headers["x-telegram-bot-api-secret-token"]||"");const expected=openSecret(cfg.secretEnc);
  if(supplied.length!==expected.length||!Buffer.from(supplied).equals(Buffer.from(expected)))return json(res,401,{error:"Unauthorized"});
  const token=openSecret(cfg.tokenEnc),update=req.body||{};
  if(update.message)await processMessage(sql,token,cfg,update.message);
  if(update.callback_query)await processCallback(sql,token,cfg,update.callback_query);
  return json(res,200,{ok:true});
 }catch(e){console.error("telegram webhook",e);return json(res,200,{ok:true})}
}


const ORDER_STATUSES=["awaiting_confirmation","confirmed","preparing","ready","searching_courier","courier_assigned","courier_picked_up","delivering","completed","cancelled"];
export default async function handler(req,res){
 if(req.query?.action==="telegram-admin")return telegramAdminHandler(req,res);
 if(req.query?.action==="telegram-webhook")return telegramWebhookHandler(req,res);
 let stage="request";
 if(!method(req,res,["GET","POST","PATCH"]))return;
 try{
  stage="database-connect";
  const sql=db();
  if(req.method==="GET"){
   const requestedAction=String(req.query?.action||"");
   if(requestedAction==="checkout-profile"){
    const userId=await optionalCustomerId(req);if(!userId)return json(res,401,{error:"Войдите в аккаунт"});
    const saved=await sql`SELECT customer_name AS name,phone,address,delivery_entrance AS "entrance",delivery_intercom AS "intercom",delivery_floor AS "floor",delivery_apartment AS "apartment" FROM customer_delivery_profiles WHERE customer_user_id=${userId} LIMIT 1`;
    const latest=saved.length?saved:await sql`SELECT customer_name AS name,phone,address,delivery_entrance AS "entrance",delivery_intercom AS "intercom",delivery_floor AS "floor",delivery_apartment AS "apartment" FROM orders WHERE customer_user_id=${userId} ORDER BY created_at DESC LIMIT 1`;
    const addresses=await sql`SELECT address,MAX(created_at) AS "lastUsed" FROM orders
      WHERE customer_user_id=${userId} AND NULLIF(TRIM(address),'') IS NOT NULL
      GROUP BY address ORDER BY MAX(created_at) DESC LIMIT 30`;
    return json(res,200,{profile:latest[0]||null,addresses:addresses.map(x=>x.address)});
   }
   if(requestedAction==="mine"){
    const userId=await optionalCustomerId(req);if(!userId)return json(res,401,{error:"Войдите в аккаунт"});
    const mine=await sql`SELECT o.id,o.address,o.goods_total AS "goodsTotal",o.delivery_total AS delivery,o.total,o.status,o.payment_status AS "paymentStatus",o.payment_method AS "paymentMethod",o.created_at AS "createdAt",o.status_updated_at AS "statusUpdatedAt",o.prep_started_at AS "prepStartedAt",o.prep_minutes AS "prepMinutes",o.courier_provider AS "courierProvider",o.courier_name AS "courierName",o.courier_phone AS "courierPhone",o.courier_tracking_url AS "courierTrackingUrl",o.courier_status AS "courierStatus",o.courier_lat AS "courierLat",o.courier_lon AS "courierLon",
      COALESCE(json_agg(json_build_object('name',i.product_name,'quantity',i.quantity,'unit',i.unit,'price',i.line_total,'unitPrice',i.unit_price)) FILTER(WHERE i.id IS NOT NULL),'[]') AS items
      FROM orders o LEFT JOIN order_items i ON i.order_id=o.id
      WHERE o.customer_user_id=${userId} GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100`;
    return json(res,200,{orders:mine});
   }
   if(requestedAction==="history"){
    const actor=await requirePermission(req,res,"orders:read");if(!actor)return;
    const orderId=Number(req.query?.id);if(!Number.isSafeInteger(orderId)||orderId<=0)return json(res,400,{error:"Недопустимый номер заказа"});
    const history=await sql`SELECT status,note,created_at AS "createdAt" FROM order_status_history WHERE order_id=${orderId} ORDER BY created_at ASC`;
    return json(res,200,{history});
   }
   const actor=await requirePermission(req,res,"orders:read");if(!actor)return;
   const status=String(req.query?.status||"all");
   const q=String(req.query?.q||"").trim().slice(0,100);
   const rows=await sql`SELECT o.id,o.customer_name AS name,o.phone,o.address,o.comment,o.source,
    o.goods_total AS "goodsTotal",o.delivery_total AS delivery,o.total,o.status,
    o.payment_status AS "paymentStatus",o.payment_method AS "paymentMethod",o.created_at AS "createdAt",o.status_updated_at AS "statusUpdatedAt",o.prep_started_at AS "prepStartedAt",o.prep_minutes AS "prepMinutes",o.courier_provider AS "courierProvider",o.courier_order_id AS "courierOrderId",o.courier_name AS "courierName",o.courier_phone AS "courierPhone",o.courier_tracking_url AS "courierTrackingUrl",o.courier_status AS "courierStatus",o.courier_lat AS "courierLat",o.courier_lon AS "courierLon",
    COALESCE(json_agg(json_build_object('name',i.product_name,'quantity',i.quantity,'unit',i.unit,'price',i.line_total,'unitPrice',i.unit_price)) FILTER(WHERE i.id IS NOT NULL),'[]') AS items
    FROM orders o LEFT JOIN order_items i ON i.order_id=o.id
    WHERE (${status}='all' OR o.status=${status} OR (${status}='unpaid' AND o.payment_status='unpaid'))
      AND (${q}='' OR o.customer_name ILIKE '%'||${q}||'%' OR o.phone ILIKE '%'||${q}||'%' OR o.id::text=${q})
    GROUP BY o.id ORDER BY o.created_at DESC LIMIT 300`;
   return json(res,200,{orders:rows});
  }
  if(req.method==="POST" && req.query?.action==="checkout-profile"){
   const userId=await optionalCustomerId(req);if(!userId)return json(res,401,{error:"Войдите в аккаунт"});
   const p=req.body||{};
   await sql`INSERT INTO customer_delivery_profiles(customer_user_id,customer_name,phone,address,delivery_entrance,delivery_intercom,delivery_floor,delivery_apartment,updated_at) VALUES(${userId},${String(p.name||"").trim().slice(0,120)},${String(p.phone||"").trim().slice(0,40)},${String(p.address||"").trim().slice(0,500)},${String(p.entrance||"").trim().slice(0,100)},${String(p.intercom||"").trim().slice(0,100)},${String(p.floor||"").trim().slice(0,30)},${String(p.apartment||"").trim().slice(0,30)},NOW()) ON CONFLICT(customer_user_id) DO UPDATE SET customer_name=EXCLUDED.customer_name,phone=EXCLUDED.phone,address=EXCLUDED.address,delivery_entrance=EXCLUDED.delivery_entrance,delivery_intercom=EXCLUDED.delivery_intercom,delivery_floor=EXCLUDED.delivery_floor,delivery_apartment=EXCLUDED.delivery_apartment,updated_at=NOW()`;
   return json(res,200,{ok:true});
  }
  if(req.method==="PATCH"){
   const actor=await requirePermission(req,res,"orders:manage");if(!actor)return;
   const {id,status}=req.body||{};
   if(req.body?.action==="dispatch-details"){
    const orderId=Number(id);if(!Number.isSafeInteger(orderId)||orderId<=0)return json(res,400,{error:"Недопустимый номер заказа"});
    const raw=req.body.prepMinutes,prep=raw==null||raw===""?null:Number(raw);
    if(prep!==null&&(!Number.isInteger(prep)||prep<5||prep>600))return json(res,400,{error:"Время приготовления должно быть от 5 до 600 минут"});
    const tracking=String(req.body.courierTrackingUrl||"").trim();if(tracking&&tracking.indexOf("https://")!==0)return json(res,400,{error:"Ссылка отслеживания должна начинаться с https://"});
    const courierName=String(req.body.courierName||"").trim().slice(0,120)||null;
    const courierPhone=String(req.body.courierPhone||"").trim().slice(0,40)||null;
    const courierProvider=String(req.body.courierProvider||"").trim().slice(0,40)||null;
    const courierOrderId=String(req.body.courierOrderId||"").trim().slice(0,120)||null;
    const courierStatus=String(req.body.courierStatus||"").trim().slice(0,120)||null;
    const rows=await sql`UPDATE orders SET prep_minutes=${prep},courier_name=${courierName},courier_phone=${courierPhone},courier_provider=${courierProvider},courier_order_id=${courierOrderId},courier_tracking_url=${tracking||null},courier_status=${courierStatus},updated_at=NOW() WHERE id=${orderId} RETURNING id`;
    if(!rows.length)return json(res,404,{error:"Заказ не найден"});
    await audit(actor,"order_dispatch_details_updated","order",orderId,{prepMinutes:prep,courierProvider,courierName,courierStatus,trackingUrlSet:!!tracking});
    return json(res,200,{ok:true});
   }
   if(req.body?.action==="confirm-sbp-payment"){
    if(!["owner","admin"].includes(actor.role))return json(res,403,{error:"Подтверждать оплату может только владелец или администратор."});
    if(!Number.isSafeInteger(Number(id))||Number(id)<=0)return json(res,400,{error:"Недопустимый номер заказа"});
    const payment=await sql`SELECT payment_method,payment_status FROM orders WHERE id=${Number(id)} LIMIT 1`;
    if(!payment.length)return json(res,404,{error:"Заказ не найден"});
    if(payment[0].payment_method!=="sbp")return json(res,409,{error:"Этот заказ не ожидает ручного подтверждения СБП."});
    await sql`UPDATE orders SET payment_status='paid',updated_at=NOW() WHERE id=${Number(id)} AND payment_status<>'paid'`;
    await audit(actor,"sbp_payment_confirmed","order",id,{});
    return json(res,200,{ok:true,paymentStatus:"paid"});
   }
   if(!Number.isSafeInteger(Number(id))||Number(id)<=0||!ORDER_STATUSES.includes(status))return json(res,400,{error:"Недопустимый статус"});
   const note=String(req.body?.note||"").trim().slice(0,500);
   const rows=await sql`UPDATE orders SET status=${status},status_updated_at=NOW(),prep_started_at=CASE WHEN ${status}='preparing' THEN COALESCE(prep_started_at,NOW()) ELSE prep_started_at END,updated_at=NOW() WHERE id=${Number(id)} RETURNING id,status`;
   if(!rows.length)return json(res,404,{error:"Заказ не найден"});
   stage="write-order-history";
  await sql`INSERT INTO order_status_history(order_id,status,note,changed_by) VALUES(${Number(id)},${status},${note},${actor.id})`;
   await audit(actor,"order_status_changed","order",id,{status,note});
   // Telegram delivery is best-effort: a provider outage must never roll back the saved status.
   try{
    const tg=await sql`SELECT o.telegram_chat_id AS "chatId",s.token_enc AS "tokenEnc",s.enabled FROM orders o CROSS JOIN telegram_bot_settings s WHERE o.id=${Number(id)} AND s.id=1 LIMIT 1`;
    const item=tg[0];
    if(item?.chatId&&item.tokenEnc){
     const sent=await sql`SELECT id FROM telegram_notification_log WHERE order_id=${Number(id)} AND status=${status} AND chat_id=${item.chatId} LIMIT 1`;
     if(!sent.length){
      const token=openSecret(item.tokenEnc);
      const labels={awaiting_confirmation:"Ожидает подтверждения",confirmed:"Подтверждён",preparing:"Готовится",ready:"Готов",searching_courier:"Ищем курьера",courier_assigned:"Курьер назначен",courier_picked_up:"Курьер забрал заказ",delivering:"Курьер в пути",completed:"Доставлен",cancelled:"Отменён"};
      const safeNote=String(note||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
      const caption="📦 <b>Заказ №"+Number(id)+"</b>\nНовый статус: <b>"+(labels[status]||status)+"</b>"+(safeNote?"\nКомментарий: "+safeNote:"");
      let response=await fetch("https://api.telegram.org/bot"+token+"/sendPhoto",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:item.chatId,photo:"https://ruchnaya-kuhnya.vercel.app/assets/food/pork_beef.jpg",caption,parse_mode:"HTML"}),signal:AbortSignal.timeout(9000)});
      let result=await response.json().catch(()=>({}));
      if(!response.ok||!result.ok){response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:item.chatId,text:caption,parse_mode:"HTML"}),signal:AbortSignal.timeout(9000)});result=await response.json().catch(()=>({}));}
      if(response.ok&&result.ok)await sql`INSERT INTO telegram_notification_log(order_id,status,chat_id) VALUES(${Number(id)},${status},${item.chatId}) ON CONFLICT DO NOTHING`;
     }
    }
   }catch(tgError){console.warn("Telegram status notification failed",tgError?.message||tgError)}
   return json(res,200,{ok:true,status:rows[0].status});
  }
  if(req.method==="POST"&&req.query?.action==="yandex-tracking"){
   const actor=await requirePermission(req,res,"orders:manage");if(!actor)return;
   const orderId=Number(req.body?.id);if(!Number.isSafeInteger(orderId)||orderId<=0)return json(res,400,{error:"Недопустимый номер заказа"});
   const rows=await sql`SELECT courier_order_id AS "claimId" FROM orders WHERE id=${orderId} LIMIT 1`;
   if(!rows.length)return json(res,404,{error:"Заказ не найден"});
   const claimId=String(rows[0].claimId||"").trim();
   if(!/^[a-zA-Z0-9_-]{32,64}$/.test(claimId))return json(res,400,{error:"Укажите действительный ID заявки Яндекс Доставки (32–64 символа)."});
   const cfg=(await sql`SELECT yandex_delivery_enabled AS enabled,yandex_delivery_token_enc AS "tokenEnc" FROM store_payment_settings WHERE id=1`)[0];
   if(!cfg?.enabled||!cfg?.tokenEnc)return json(res,400,{error:"Сначала включите Яндекс Доставку и сохраните OAuth-токен в настройках."});
   const token=openSecret(cfg.tokenEnc);
   const endpoint="https://b2b.taxi.yandex.net/b2b/cargo/integration/v2/claims/performer-position?claim_id="+encodeURIComponent(claimId);
   const response=await fetch(endpoint,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(10000)});
   const data=await response.json().catch(()=>({}));
   if(!response.ok){
    const message=response.status===401?"Яндекс отклонил токен. Проверьте OAuth-токен.":response.status===404?"Заявка не найдена или курьер ещё не назначен.":response.status===409?"Курьер пока не назначен или заявка неактивна.":"Яндекс Доставка вернула ошибку ("+response.status+").";
    return json(res,502,{error:message,providerCode:data.code||null});
   }
   const point=(data.route_points||[]).find(p=>p.type==="destination"&&p.sharing_link)||(data.route_points||[]).find(p=>p.sharing_link);
   const trackingUrl=point?.sharing_link||null,lat=Number(data.position?.lat),lon=Number(data.position?.lon);
   const hasPosition=Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-90&&lat<=90&&lon>=-180&&lon<=180;
   await sql`UPDATE orders SET courier_provider='yandex',courier_tracking_url=COALESCE(${trackingUrl},courier_tracking_url),courier_lat=${hasPosition?lat:null},courier_lon=${hasPosition?lon:null},courier_status=CASE WHEN ${hasPosition} THEN 'Координаты получены' ELSE courier_status END,updated_at=NOW() WHERE id=${orderId}`;
   await audit(actor,"yandex_courier_tracking_refreshed","order",orderId,{trackingLinkReceived:!!trackingUrl,positionReceived:hasPosition});
   return json(res,200,{ok:true,trackingUrl,position:hasPosition?{lat,lon,timestamp:data.position.timestamp||null,speed:data.position.speed||null,direction:data.position.direction||null}:null});
  }
  const body=req.body||{};
  if(!body.name||!body.phone||!body.address||!Array.isArray(body.items)||!body.items.length||body.items.length>80)return json(res,400,{error:"Заполните контакты и добавьте товары"});
  const requestId=String(body.clientRequestId||"").trim().toLowerCase();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))return json(res,400,{error:"Не удалось проверить повторную отправку. Обновите страницу и повторите."});
  stage="validate-and-load-products";
  const requested=body.items.map(item=>({productId:Number.isSafeInteger(Number(item.productId))?Number(item.productId):null,name:String(item.name||"").trim().slice(0,180),quantity:Number(item.weightGrams)>0?Number(item.weightGrams)/1000:Number(item.quantity)}));
  if(requested.some(item=>(!item.productId&&!item.name)||!Number.isFinite(item.quantity)||item.quantity<=0||item.quantity>100))return json(res,400,{error:"Проверьте товары и количество"});
  const ids=requested.map(x=>x.productId).filter(Boolean),names=requested.map(x=>x.name).filter(Boolean);
  const catalog=await sql`SELECT id,name,price_rub,unit FROM products WHERE active=TRUE AND (id=ANY(${ids.length?ids:[0]}::bigint[]) OR name=ANY(${names.length?names:[""]}::text[]))`;
  const byId=new Map(catalog.map(p=>[Number(p.id),p])),byName=new Map(catalog.map(p=>[p.name,p]));
  stage="normalize-order-items";
  const normalized=requested.map(item=>{const p=(item.productId&&byId.get(item.productId))||byName.get(item.name);if(!p)throw new Error("PRODUCT_NOT_FOUND");return{productId:Number(p.id),name:p.name,quantity:item.quantity,unit:p.unit,unitPrice:Number(p.price_rub),lineTotal:Math.round(Number(p.price_rub)*item.quantity)}});
  const goodsTotal=normalized.reduce((s,x)=>s+x.lineTotal,0);
  const deliveryRaw=Number(body.deliveryTotal??body.delivery??0),deliveryTotal=Number.isFinite(deliveryRaw)?Math.max(0,Math.min(50000,Math.round(deliveryRaw))):0;
  const customerUserId=await optionalCustomerId(req);
  if(!customerUserId)return json(res,401,{error:"Войдите в аккаунт, чтобы оформить заказ."});
  stage="insert-order-and-items";
  const created=await sql`WITH new_order AS (
   INSERT INTO orders(customer_name,phone,address,delivery_entrance,delivery_intercom,delivery_floor,delivery_apartment,comment,goods_total,delivery_total,total,customer_user_id,idempotency_key)
   VALUES(${String(body.name).trim().slice(0,120)},${String(body.phone).trim().slice(0,40)},${String(body.address).trim().slice(0,500)},${String(body.entrance||"").trim().slice(0,100)},${String(body.intercom||"").trim().slice(0,100)},${String(body.floor||"").trim().slice(0,30)},${String(body.apartment||"").trim().slice(0,30)},${String(body.comment||"").slice(0,1000)},${goodsTotal},${deliveryTotal},${goodsTotal+deliveryTotal},${customerUserId},${requestId}) ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING id
  ),inserted_items AS (
   INSERT INTO order_items(order_id,product_id,product_name,quantity,unit,unit_price,line_total)
   SELECT n.id,i.product_id,i.name,i.quantity,i.unit,i.unit_price,i.line_total FROM new_order n
   CROSS JOIN jsonb_to_recordset(${JSON.stringify(normalized.map(x=>({product_id:x.productId,name:x.name,quantity:x.quantity,unit:x.unit,unit_price:x.unitPrice,line_total:x.lineTotal})))}::jsonb) AS i(product_id bigint,name text,quantity numeric,unit text,unit_price integer,line_total integer)
   RETURNING id
  ),status_event AS (
   INSERT INTO order_status_history(order_id,status,note)
   SELECT n.id,${"awaiting_confirmation"},${"Заказ оформлен"} FROM new_order n
   RETURNING id
  ) SELECT n.id FROM new_order n`;
  if(!created.length){
   const previous=await sql`SELECT id,status,payment_status AS "paymentStatus",total,customer_user_id AS "customerUserId" FROM orders WHERE idempotency_key=${requestId} LIMIT 1`;
   if(!previous.length)throw new Error("IDEMPOTENCY_CONFLICT_NOT_FOUND");
   const existing=previous[0];
   if(String(existing.customerUserId||"")!==String(customerUserId))return json(res,409,{error:"Ключ запроса уже использован для другого аккаунта."});
   return json(res,200,{orderNumber:String(existing.id),status:existing.status,paymentStatus:existing.paymentStatus,total:Number(existing.total),notification:"already_created",idempotent:true});
  }
  const orderNumber=String(created[0].id);
  stage="read-sms-settings";
  const smsConfigRows=await sql`SELECT sms_enabled AS enabled,sms_provider_api_url AS "apiUrl",sms_provider_token_enc AS "tokenEnc",sms_to AS recipient,sms_sender AS sender FROM store_payment_settings WHERE id=1`;
  const smsConfig=smsConfigRows[0]||{};
  stage="send-order-notification";
  let notification="disabled";
  try {
   const sms=await notifyNewOrderBySms({orderNumber,name:String(body.name).trim(),phone:String(body.phone).trim(),address:String(body.address).trim(),comment:String(body.comment||"").trim(),total:goodsTotal+deliveryTotal,items:normalized.map(x=>({name:x.name,quantity:x.quantity,unit:x.unit}))},smsConfig);
   notification=sms?.status||"sent";
  } catch(notificationError) {
   notification="failed";
   console.error("Order saved but SMS notification failed",{orderNumber,message:notificationError?.message});
  }
  // Notify the store owner in Telegram too; notification failures never affect order creation.
  try{
   const tg=await sql`SELECT token_enc AS "tokenEnc",admin_chat_id AS "adminChatId" FROM telegram_bot_settings WHERE id=1`;
   if(tg[0]?.tokenEnc&&tg[0]?.adminChatId){
    const token=openSecret(tg[0].tokenEnc);
    const caption="🆕 <b>Новый заказ с сайта №"+orderNumber+"</b>\n"+String(body.name).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+" · "+String(body.phone).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+"\nСумма: <b>"+(goodsTotal+deliveryTotal).toLocaleString("ru-RU")+" ₽</b>";
    let r=await fetch("https://api.telegram.org/bot"+token+"/sendPhoto",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:tg[0].adminChatId,photo:"https://ruchnaya-kuhnya.vercel.app/assets/food/pork_beef.jpg",caption,parse_mode:"HTML"}),signal:AbortSignal.timeout(9000)});
    let d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok){r=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:tg[0].adminChatId,text:caption,parse_mode:"HTML"}),signal:AbortSignal.timeout(9000)});d=await r.json().catch(()=>({}));}
    if(!r.ok||!d.ok)console.warn("Telegram new website order notification failed",d.description||r.status);
   }
  }catch(tgError){console.warn("Telegram new website order notification failed",tgError?.message||tgError)}
  return json(res,201,{orderNumber,status:"awaiting_confirmation",paymentStatus:"unpaid",total:goodsTotal+deliveryTotal,notification,idempotent:false});
 }catch(error){if(error.message==="PRODUCT_NOT_FOUND")return json(res,400,{error:"Один из товаров больше недоступен. Обновите корзину."});const diagnosticId=`ord-${Date.now().toString(36)}`;console.error("orders API failure",{diagnosticId,stage,message:error?.message,stack:error?.stack});return json(res,500,{error:"Не удалось сохранить заказ",diagnosticId,stage})}
}
