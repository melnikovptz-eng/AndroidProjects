const env=(name)=>String(process.env[name]||"").trim();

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
 return lines.join("\n").slice(0,3500);
}

/**
 * Универсальный адаптер SMS-провайдера.
 * Переменные окружения:
 * SMS_PROVIDER_API_URL — URL метода отправки SMS у провайдера.
 * SMS_PROVIDER_TOKEN — API-токен провайдера (Bearer).
 * ORDER_SMS_TO — номер получателя уведомлений в международном формате.
 * SMS_PROVIDER_SENDER — необязательное имя отправителя.
 *
 * Ожидаемый JSON-контракт: {to, from, text, message, metadata}.
 * Если провайдер использует другой формат, меняется только этот адаптер.
 */
export async function notifyNewOrderBySms(order){
 const apiUrl=env("SMS_PROVIDER_API_URL");
 const token=env("SMS_PROVIDER_TOKEN");
 const to=env("ORDER_SMS_TO");
 if(!apiUrl||!token||!to)return {status:"waiting_for_provider_token"};
 let url;
 try{url=new URL(apiUrl);if(url.protocol!=="https:")return {status:"configuration_error"}}
 catch{return {status:"configuration_error"}}
 const text=buildOrderMessage(order);
 const payload={to,from:env("SMS_PROVIDER_SENDER")||undefined,text,message:text,metadata:{event:"new_order",orderNumber:String(order.orderNumber)}};
 try{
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
