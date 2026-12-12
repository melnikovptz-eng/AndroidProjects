import crypto from "node:crypto";
import { db, json } from "./db.js";

const COOKIE = "rk_admin";
const ROLE_PERMISSIONS = {
  owner: ["*"],
  admin: ["dashboard:read","analytics:read","live:read","orders:read","orders:manage","products:read","products:manage","settings:read","team:read"],
  manager: ["dashboard:read","analytics:read","live:read","orders:read","orders:manage","products:read","products:manage","settings:read"],
  operator: ["dashboard:read","live:read","orders:read","orders:manage","products:read"],
  analyst: ["dashboard:read","analytics:read","live:read","orders:read","products:read"]
};

function sign(value) {
  return crypto.createHmac("sha256", process.env.ADMIN_SESSION_SECRET || "").update(value).digest("base64url");
}
function cookieToken(req) {
  const raw = req.headers.cookie || "";
  return raw.split(";").map(x => x.trim()).find(x => x.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
}
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return "scrypt$" + salt + "$" + hash;
}
export function verifyPassword(password, encoded) {
  try {
    const [scheme, salt, hash] = String(encoded).split("$");
    if (scheme !== "scrypt" || !salt || !hash) return false;
    const actual = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
export function issueSession(res, admin) {
  const payload = Buffer.from(JSON.stringify({
    id: Number(admin.id), username: admin.username, displayName: admin.display_name,
    role: admin.role, tokenVersion: Number(admin.token_version), exp: Date.now() + 12 * 60 * 60 * 1000
  })).toString("base64url");
  const token = payload + "." + sign(payload);
  res.setHeader("Set-Cookie", COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200");
}
export function clearSession(res) {
  res.setHeader("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}
export async function getSession(req) {
  const token = cookieToken(req);
  if (!token || !process.env.ADMIN_SESSION_SECRET) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!data.id || !data.exp || data.exp <= Date.now()) return null;
    const sql = db();
    const rows = await sql`SELECT id, username, display_name AS "displayName", role, token_version AS "tokenVersion"
      FROM admin_users WHERE id = ${Number(data.id)} AND active = TRUE LIMIT 1`;
    const admin = rows[0];
    if (!admin || Number(admin.tokenVersion) !== Number(data.tokenVersion)) return null;
    return admin;
  } catch { return null; }
}
export function hasPermission(admin, permission) {
  if (!admin) return false;
  const permissions = ROLE_PERMISSIONS[admin.role] || [];
  return permissions.includes("*") || permissions.includes(permission);
}
export async function requirePermission(req, res, permission) {
  const admin = await getSession(req);
  if (!admin) { json(res, 401, { error: "Сессия истекла. Войдите снова." }); return null; }
  if (!hasPermission(admin, permission)) { json(res, 403, { error: "Недостаточно прав для этого действия." }); return null; }
  return admin;
}
export async function requireAdmin(req, res) {
  return await requirePermission(req, res, "dashboard:read");
}
export function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}
