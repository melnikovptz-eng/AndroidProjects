import { db,json,method } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
export default async function handler(req,res){
 if(!method(req,res,["GET","POST","PUT","DELETE"]))return;
 try{
  const sql=db();
  if(req.method==="GET"){
   const all=req.query?.all==="1";
   if(all){const actor=await requirePermission(req,res,"products:read");if(!actor)return;
    const rows=await sql`SELECT id,name,category,description,price_rub AS price,unit,image_url AS "imageUrl",active,sort_order AS "sortOrder" FROM products ORDER BY sort_order,id`;
    return json(res,200,{products:rows});}
   const rows=await sql`SELECT id,name,category,description,price_rub AS price,unit,image_url AS "imageUrl",active FROM products WHERE active=true ORDER BY sort_order,id`;
   return json(res,200,{products:rows});
  }
  const actor=await requirePermission(req,res,"products:manage");if(!actor)return;
  if(req.method==="POST"||req.method==="PUT"){
   const p=req.body||{};
   if(!p.name||!p.category||!Number.isInteger(Number(p.price))||Number(p.price)<0)return json(res,400,{error:"Проверьте название, категорию и цену"});\n   const imageUrl=p.imageUrl==null||p.imageUrl===""?null:String(p.imageUrl);\n   if(imageUrl&&!/^https:\\/\\//i.test(imageUrl))return json(res,400,{error:"Ссылка на фотографию должна начинаться с https://"});
   if(req.method==="POST"){
    const rows=await sql`INSERT INTO products(name,category,description,price_rub,unit,image_url,active,sort_order)
      VALUES(${String(p.name).trim().slice(0,180)},${String(p.category).slice(0,80)},${String(p.description||"").slice(0,2000)},${Number(p.price)},${String(p.unit||"шт.").slice(0,20)},${imageUrl},${p.active!==false},${Number(p.sortOrder)||0}) RETURNING id`;
    await audit(actor,"product_created","product",rows[0].id,{name:p.name});
    return json(res,201,{id:rows[0].id});
   }
   const rows=await sql`UPDATE products SET name=${String(p.name).trim().slice(0,180)},category=${String(p.category).slice(0,80)},description=${String(p.description||"").slice(0,2000)},price_rub=${Number(p.price)},unit=${String(p.unit||"шт.").slice(0,20)},image_url=${p.imageUrl||null},active=${p.active!==false},sort_order=${Number(p.sortOrder)||0},updated_at=NOW() WHERE id=${Number(p.id)} RETURNING id`;
   if(rows.length)await audit(actor,"product_updated","product",p.id,{name:p.name,active:p.active!==false});
   return rows.length?json(res,200,{id:rows[0].id}):json(res,404,{error:"Товар не найден"});
  }
  const id=Number(req.query.id);if(!Number.isInteger(id))return json(res,400,{error:"Неверный ID"});
  await sql`UPDATE products SET active=false,updated_at=NOW() WHERE id=${id}`;
  await audit(actor,"product_archived","product",id);
  return json(res,200,{ok:true});
 }catch(e){console.error("products API",e);return json(res,500,{error:"Ошибка сервера каталога"})}
}
