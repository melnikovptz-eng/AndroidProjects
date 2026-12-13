import { db, json, method } from "../lib/db.js";
import { openSecret } from "../lib/secrets.js";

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
  if(s.state.step==="name"){await saveSession(sql,chat,user,{name:text.slice(0,120),state:{step:"phone"}});await say(token,chat,"📱 Отправьте номер телефона кнопкой ниже или введите его вручную.",{reply_markup:{keyboard:[[{text:"📲 Поделиться телефоном",request_contact:true}]],resize_keyboard:true,one_time_keyboard:true}});return}
  if(s.state.step==="phone"){const phone=String(m.contact?.phone_number||text).replace(/[^+\d() -]/g,"").slice(0,40);if(phone.length<6){await say(token,chat,"Похоже, номер слишком короткий. Введите телефон ещё раз.");return}await saveSession(sql,chat,user,{phone,state:{step:"address"}});await say(token,chat,"📍 Напишите адрес доставки. Для самовывоза нажмите кнопку ниже.",{reply_markup:{keyboard:[[{text:"Самовывоз"}]],resize_keyboard:true,one_time_keyboard:true}});return}
  if(s.state.step==="address"){
   const address=text.toLowerCase()==="самовывоз"?"Самовывоз":text.slice(0,500);if(!address){await say(token,chat,"Укажите адрес или выберите самовывоз.");return}
   const cart=Array.isArray(s.cart)?s.cart:[];if(!cart.length){await say(token,chat,"Корзина пуста. Откройте каталог.",{reply_markup:kb()});return}
   const ids=cart.map(x=>Number(x.id)).filter(Number.isSafeInteger);const products=await sql`SELECT id,name,price_rub AS price,unit FROM products WHERE active=TRUE AND id=ANY(${ids})`;const map=new Map(products.map(p=>[Number(p.id),p]));let total=0,valid=[];
   for(const item of cart){const p=map.get(Number(item.id));const q=Number(item.quantity);if(!p||!Number.isFinite(q)||q<=0||q>100)continue;const line=Math.round(Number(p.price)*q);total+=line;valid.push({p,q,line})}
   if(!valid.length){await say(token,chat,"Товары изменились. Соберите корзину заново.",{reply_markup:kb()});return}
   const orderRows=await sql`INSERT INTO orders(customer_name,phone,address,comment,goods_total,delivery_total,total,status,payment_status,customer_user_id,idempotency_key,source,telegram_chat_id,telegram_user_id) VALUES(${s.name||m.from?.first_name||"Покупатель"},${s.phone||""},${address},'Заказ из Telegram',${total},0,${total},'awaiting_confirmation','unpaid',NULL,${"tg-"+chat+"-"+Date.now()},'telegram',${chat},${user}) RETURNING id`;
   const orderId=orderRows[0].id;
   for(const x of valid)await sql`INSERT INTO order_items(order_id,product_id,product_name,quantity,unit,unit_price,line_total) VALUES(${orderId},${x.p.id},${x.p.name},${x.q},${x.p.unit},${x.p.price},${x.line})`;
   await sql`INSERT INTO order_status_history(order_id,status,note,changed_by) VALUES(${orderId},'awaiting_confirmation','Заказ оформлен через Telegram',NULL)`;
   await saveSession(sql,chat,user,{cart:[],state:{},address});
   await say(token,chat,"✅ <b>Заказ №"+orderId+" оформлен!</b>\nСумма: <b>"+total.toLocaleString("ru-RU")+" ₽</b>\nАдрес: "+address+"\nМы сообщим вам об изменении статуса.",{reply_markup:kb()});
   if(settings.admin_chat_id)try{await say(token,settings.admin_chat_id,"🆕 <b>Новый заказ из Telegram №"+orderId+"</b>\n"+(s.name||"Покупатель")+" · "+(s.phone||"")+"\nСумма: "+total.toLocaleString("ru-RU")+" ₽")}catch(e){console.warn("Telegram admin notify",e.message)}
   return;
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
 if(data==="cart"){
  const cart=Array.isArray(s.cart)?s.cart:[];if(!cart.length){await say(token,chat,"🧺 Корзина пока пуста.",{reply_markup:kb()});return}
  let total=0,lines=[];for(const x of cart){const line=Math.round(Number(x.price)*Number(x.quantity));total+=line;lines.push("• "+x.name+" × "+x.quantity+" "+x.unit+" — "+line.toLocaleString("ru-RU")+" ₽")}
  await say(token,chat,"<b>Ваша корзина</b>\n"+lines.join("\n")+"\n\nИтого: <b>"+total.toLocaleString("ru-RU")+" ₽</b>",{reply_markup:{inline_keyboard:[[{text:"🗑 Очистить",callback_data:"clear"},{text:"Оформить заказ →",callback_data:"checkout"}],[{text:"Продолжить покупки",callback_data:"catalog"}]]}});return;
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
 if(data==="contact"){await say(token,chat,"Связаться с продавцом можно ответным сообщением. Мы увидим ваш запрос после настройки канала поддержки.",{reply_markup:kb()});return}
}
export default async function handler(req,res){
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
