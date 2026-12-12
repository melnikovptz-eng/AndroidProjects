import crypto from "node:crypto";
import { json } from "./db.js";
const COOKIE="rk_admin";
function signature(value){return crypto.createHmac("sha256",process.env.ADMIN_SESSION_SECRET||"").update(value).digest("base64url")}
export function issueSession(res){
 const payload=Buffer.from(JSON.stringify({role:"admin",exp:Date.now()+12*60*60*1000})).toString("base64url");
 const token=payload+"."+signature(payload);
 res.setHeader("Set-Cookie",COOKIE+"="+token+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200");
}
export function clearSession(res){res.setHeader("Set-Cookie",COOKIE+"=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0")}
export function isAdmin(req){
 const raw=req.headers.cookie||"", token=raw.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
 if(!token||!process.env.ADMIN_SESSION_SECRET)return false;
 const [payload,sig]=token.split("."); if(!payload||!sig)return false;
 const expected=signature(payload);
 const a=Buffer.from(sig),b=Buffer.from(expected);
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return false;
 try{const data=JSON.parse(Buffer.from(payload,"base64url").toString());return data.role==="admin"&&data.exp>Date.now()}catch{return false}
}
export function requireAdmin(req,res){if(isAdmin(req))return true;json(res,401,{error:"Требуется вход администратора"});return false}
