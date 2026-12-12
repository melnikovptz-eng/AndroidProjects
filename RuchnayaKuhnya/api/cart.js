import { db,json,method } from "../lib/db.js";
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 try{const b=req.body||{};if(!b.sessionId||!Array.isArray(b.items))return json(res,400,{error:"Некорректная корзина"});
 const sql=db();await sql`INSERT INTO live_carts(session_id,items,updated_at) VALUES(${String(b.sessionId).slice(0,80)},${JSON.stringify(b.items.slice(0,80))}::jsonb,NOW()) ON CONFLICT(session_id) DO UPDATE SET items=EXCLUDED.items,updated_at=NOW()`;
 return json(res,200,{ok:true})}catch(e){console.error("cart API",e);return json(res,500,{error:"Не удалось обновить корзину"})}
}
