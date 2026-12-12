import { openSecret } from "./secrets.js";

function buildOrderMessage(order){
 const lines=[
  `Новый заказ №${order.orderNumber}`,
  `Клиент: ${order.name}`,
  `Телефон: ${order.phone}`,
  `Адрес: ${order.address}`,
  ...order.items.map(item=>`• ${item.name} — ${item.quantity} ${item.unit||"кг"}`),
  `Сумма: ${order.total} ₽`
 ];
 if(order.comment)lines.push(`Комментарий: ${order.comment}`);
 return lines.join("\\n").slice(0,3500);
}

/** Sends an order notification using the encrypted settings saved by the store owner. */
export async function notifyNewOrderBySms(order, config={}){
 if(!config.enabled)return {status:"disabled"};
 const apiUrl=String(config.apiUrl||process.env.SMS_PROVIDER_API_URL||"").trim();
 const to=String(config.recipient||process.env.ORDER_SMS_TO||"").trim();
 const sender=String(config.sender||process.env.SMS_PROVIDER_SENDER||"").trim();
 let token="";
 try{token=config.tokenEnc?openSecret(config.tokenEnc):String(process.env.SMS_PROVIDER_TOKEN||"").trim()}
 catch(error){console.error("SMS token decrypt failed",{message:error?.message});return {status:"configuration_error"}}
 if(!apiUrl||!token||!to)return {status:"waiting_for_provider_token"};
 let url;
 try{url=new URL(apiUrl);if(url.protocol!=="https:")return {status:"configuration_error"}}
 catch{return {status:"configuration_error"}}
 try{
  const message=buildOrderMessage(order);
  const payload={to,from:sender||undefined,text:message,message,metadata:{event:"new_order",orderNumber:String(order.orderNumber)}};
  const response=await fetch(url,{method:"POST",headers:{
   "Authorization":`Bearer ${token}`,
   "Content-Type":"application/json",
   "Accept":"application/json",
   "Idempotency-Key":`new-order-${order.orderNumber}`
  },body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
  if(!response.ok){
   console.error("SMS provider rejected order notification",{status:response.status,orderNumber:order.orderNumber});
   return {status:"provider_error"};
  }
  return {status:"sent"};
 }catch(error){
  console.error("SMS provider request failed",{message:error?.message,orderNumber:order.orderNumber});
  return {status:"provider_error"};
 }
}
