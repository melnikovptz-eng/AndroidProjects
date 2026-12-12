import { neon } from "@neondatabase/serverless";
export function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}
export function json(res, status, data) {
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  return res.status(status).json(data);
}
export function method(req, res, allowed) {
  if (!allowed.includes(req.method)) { res.setHeader("Allow",allowed.join(", ")); json(res,405,{error:"Method not allowed"}); return false; }
  return true;
}
