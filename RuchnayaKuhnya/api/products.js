import { db,json,method } from "../lib/db.js";
import { requireAdmin } from "../lib/auth.js";
export default async function handler(req,res){
 if(!method(req,res,["GET","POST","PUT","DELETE"]))return;
 try{
  const sql=db();
  if(req.method==="GET"){const rows=await sql`SELECT id,name,category,description,price_rub AS price,unit,image_url AS "imageUrl",active FROM products WHERE active=true ORDER BY sort_order,id`;return json(res,200,{products:rows})}
  if(!requireAdmin(req,res))return;
  if(req.method==="POST"||req.method==="PUT"){
   const p=req.body||{};if(!p.name||!p.category||!Number.isInteger(Number(p.price))||Number(p.price)<0)return json(res,400,{error:"Проверьте название, категорию и цену"});
   if(req.method==="POST"){
    const rows=await sql`INSERT INTO products(name,category,description,price_rub,unit,image_url,active) VALUES(${String(p.name).trim()},${p.category},${p.description||""},${Number(p.price)},${p.unit||"шт."},${p.imageUrl||null},${p.active!==false}) RETURNING id`;
    return json(res,201,{id:rows[0].id});
   }
   const rows=await sql`UPDATE products SET name=${String(p.name).trim()},category=${p.category},description=${p.description||""},price_rub=${Number(p.price)},unit=${p.unit||"шт."},image_url=${p.imageUrl||null},active=${p.active!==false},updated_at=NOW() WHERE id=${Number(p.id)} RETURNING id`;
   return rows.length?json(res,200,{id:rows[0].id}):json(res,404,{error:"Товар не найден"});
  }
  const id=Number(req.query.id);if(!Number.isInteger(id))return json(res,400,{error:"Неверный ID"});
  await sql`UPDATE products SET active=false,updated_at=NOW() WHERE id=${id}`;return json(res,200,{ok:true});
 }catch(e){console.error("products API",e);return json(res,500,{error:"Ошибка сервера каталога"})}
}
