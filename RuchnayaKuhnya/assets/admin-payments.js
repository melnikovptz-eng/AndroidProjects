(()=>{const $=id=>document.getElementById(id);
function add(){const page=$('settings');if(!page||$('paymentSettingsCard'))return;
const card=document.createElement('section');card.className='card';card.id='paymentSettingsCard';
card.innerHTML=`
<div class="cardhead"><h3>💳 Способы оплаты</h3><span class="pill blue">Настройка владельца</span></div>
<p class="notice">Секретные ключи хранятся на сервере в зашифрованном виде. В браузер они не возвращаются.</p>
<h4>СБП — перевод по номеру телефона</h4>
<label class="field">Номер телефона владельца<input id="paySbpPhone" type="tel" placeholder="+7 900 000-00-00"></label>
<label class="field">Получатель<input id="paySbpRecipient" maxlength="100" placeholder="Имя Фамилия"></label>
<label class="field">Банк получателя<input id="paySbpBank" maxlength="100" placeholder="Название банка"></label>
<label class="field"><input id="paySbpEnabled" type="checkbox" style="width:auto;display:inline;margin-right:8px">Включить оплату переводом по СБП</label>
<div class="sectionline"></div><h4>ЮKassa — автоматическое подтверждение оплаты</h4>
<label class="field">Shop ID<input id="payYooShop" autocomplete="off" placeholder="Идентификатор магазина"></label>
<label class="field">Secret Key<input id="payYooSecret" type="password" autocomplete="new-password" placeholder="Вставьте секретный ключ"></label>
<div class="notice" id="payYooSaved"></div>
<label class="field"><input id="payYooEnabled" type="checkbox" style="width:auto;display:inline;margin-right:8px">Включить оплату через ЮKassa</label>
<p class="notice">Webhook для кабинета ЮKassa: <b>https://ruchnaya-kuhnya.vercel.app/api/payment?action=webhook</b>. Событие: payment.succeeded (также обрабатывается payment.canceled).</p>
<button class="btn" id="savePaymentSettings">Сохранить настройки оплаты</button><span class="notice" id="paymentSettingsMessage" style="margin-left:10px"></span>
<div class="sectionline"></div><h3>📩 SMS-уведомления о новых заказах</h3>
<p class="notice">После оформления заказа сервер отправит SMS владельцу через REST API провайдера. Нужен HTTPS URL метода отправки и Bearer API-токен. Токен хранится зашифрованным. Ожидаемый JSON: to, from, text, message, metadata.</p>
<label class="field">HTTPS API URL провайдера<input id="smsApiUrl" type="url" placeholder="https://sms-provider.example/api/send"></label>
<label class="field">Токен провайдера<input id="smsToken" type="password" autocomplete="new-password" placeholder="Вставьте API-токен"></label>
<div class="notice" id="smsTokenSaved"></div>
<label class="field">Телефон получателя SMS<input id="smsRecipient" type="tel" placeholder="+7 900 000-00-00"></label>
<label class="field">Имя отправителя (если поддерживается)<input id="smsSender" maxlength="40" placeholder="KUHNYA"></label>
<label class="field"><input id="smsEnabled" type="checkbox" style="width:auto;display:inline;margin-right:8px">Включить SMS-уведомления о новых заказах</label>
<button class="btn" id="saveSmsSettings">Сохранить настройки SMS</button><span class="notice" id="smsSettingsMessage" style="margin-left:10px"></span>`;
page.appendChild(card);$('savePaymentSettings').onclick=savePayments;$('saveSmsSettings').onclick=saveSms;loadPayments();loadSms()}
async function request(url,opts={}){const r=await fetch(url,{credentials:'same-origin',...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Ошибка запроса');return d}
async function loadPayments(){try{const {settings:s}=await request('/api/payment?action=settings');$('paySbpPhone').value=s.sbpPhone;$('paySbpRecipient').value=s.sbpRecipient;$('paySbpBank').value=s.sbpBank;$('paySbpEnabled').checked=s.sbpEnabled;$('payYooShop').value=s.yookassaShopId;$('payYooEnabled').checked=s.yookassaEnabled;$('payYooSaved').textContent=s.yookassaSecretConfigured?'Secret Key уже сохранён. Оставьте поле пустым, чтобы не менять его.':'Secret Key ещё не задан.'}catch(e){$('paymentSettingsMessage').textContent=e.message}}
async function savePayments(){const b=$('savePaymentSettings');b.disabled=true;try{await request('/api/payment?action=settings',{method:'PUT',body:JSON.stringify({sbpPhone:$('paySbpPhone').value,sbpRecipient:$('paySbpRecipient').value,sbpBank:$('paySbpBank').value,sbpEnabled:$('paySbpEnabled').checked,yookassaShopId:$('payYooShop').value,yookassaSecret:$('payYooSecret').value,yookassaEnabled:$('payYooEnabled').checked})});$('payYooSecret').value='';$('paymentSettingsMessage').textContent='Настройки оплаты сохранены';$('payYooSaved').textContent='Secret Key хранится зашифрованным.'}catch(e){$('paymentSettingsMessage').textContent=e.message}finally{b.disabled=false}}
async function loadSms(){try{const {settings:s}=await request('/api/payment?action=sms-settings');$('smsApiUrl').value=s.apiUrl;$('smsRecipient').value=s.recipient;$('smsSender').value=s.sender;$('smsEnabled').checked=s.enabled;$('smsTokenSaved').textContent=s.tokenConfigured?'Токен уже сохранён. Оставьте поле пустым, чтобы не менять его.':'Токен ещё не задан.'}catch(e){$('smsSettingsMessage').textContent=e.message}}
async function saveSms(){const b=$('saveSmsSettings');b.disabled=true;try{await request('/api/payment?action=sms-settings',{method:'PUT',body:JSON.stringify({apiUrl:$('smsApiUrl').value,token:$('smsToken').value,recipient:$('smsRecipient').value,sender:$('smsSender').value,enabled:$('smsEnabled').checked})});$('smsToken').value='';$('smsSettingsMessage').textContent='Настройки SMS сохранены';$('smsTokenSaved').textContent='Токен хранится зашифрованным.'}catch(e){$('smsSettingsMessage').textContent=e.message}finally{b.disabled=false}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',add);else add();setInterval(()=>{if($('settings')&&!$('paymentSettingsCard'))add()},1500)})();