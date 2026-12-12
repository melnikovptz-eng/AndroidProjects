import crypto from "node:crypto";
import { json, method } from "../lib/db.js";
import { issueSession, clearSession, isAdmin } from "../lib/auth.js";
export default function handler(req,res){
 if(!method(req,res,["GET","POST","DELETE"]))return;
 if(req.method==="GET")return json(res,200,{authenticated:isAdmin(req)});
 if(req.method==="DELETE"){clearSession(res);return json(res,200,{ok:true})}
 const configured=process.env.ADMIN_PASSWORD,secret=process.env.ADMIN_SESSION_SECRET;
 if(!configured||!secret)return json(res,503,{error:"Администратор ещё не настроен: добавьте ADMIN_PASSWORD и ADMIN_SESSION_SECRET в Vercel."});
 const supplied=String(req.body?.password||"");
 const a=Buffer.from(supplied),b=Buffer.from(configured);
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return json(res,401,{error:"Неверный пароль"});
 issueSession(res);return json(res,200,{ok:true});
}
