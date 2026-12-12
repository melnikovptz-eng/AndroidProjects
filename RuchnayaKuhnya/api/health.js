import { db,json,method } from "../lib/db.js";
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const checks={databaseConfigured:Boolean(process.env.DATABASE_URL),adminConfigured:Boolean(process.env.ADMIN_SESSION_SECRET&&process.env.ADMIN_PASSWORD),blobConfigured:Boolean(process.env.BLOB_READ_WRITE_TOKEN)};
 if(!checks.databaseConfigured)return json(res,503,{ok:false,...checks,message:"DATABASE_URL is not configured"});
 try{const sql=db();await sql`SELECT 1`;return json(res,200,{ok:true,...checks,database:true,message:"Database connection is healthy"})}
 catch(e){console.error("health check failed",e);return json(res,503,{ok:false,...checks,database:false,message:"Database connection failed"})}
}
