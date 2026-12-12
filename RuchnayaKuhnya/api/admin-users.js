import { db, json, method } from "../lib/db.js";
import { requirePermission, hashPassword, permissionsForRole, issueSession } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
const ROLES = ["admin","manager","operator","analyst"];
export default async function handler(req, res) {
  if (!method(req, res, ["GET","POST","PATCH","DELETE"])) return;
  const actor = await requirePermission(req, res, "team:manage");
  if (!actor) return;
  try {
    const sql = db();
    if (req.method === "GET") {
      const rows = await sql`SELECT id, username, display_name AS "displayName", role, active,
        created_at AS "createdAt", last_login_at AS "lastLoginAt"
        FROM admin_users ORDER BY created_at DESC`;
      return json(res, 200, { users: rows, roles: ROLES.map(role => ({ role, permissions: permissionsForRole(role) })) });
    }
    if (req.method === "POST") {
      const username = String(req.body?.username || "").trim().toLowerCase();
      const displayName = String(req.body?.displayName || "").trim();
      const password = String(req.body?.password || "");
      const role = String(req.body?.role || "operator");
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) return json(res, 400, { error: "Логин: 3–40 символов, латиница, цифры, точка, дефис или подчёркивание." });
      if (displayName.length < 2 || displayName.length > 80) return json(res, 400, { error: "Укажите имя администратора (2–80 символов)." });
      if (password.length < 12 || password.length > 200) return json(res, 400, { error: "Пароль должен содержать не менее 12 символов." });
      if (!ROLES.includes(role)) return json(res, 400, { error: "Недопустимая роль." });
      const hash = hashPassword(password);
      const rows = await sql`INSERT INTO admin_users(username,display_name,password_hash,role)
        VALUES(${username},${displayName},${hash},${role})
        RETURNING id, username, display_name AS "displayName", role, active, created_at AS "createdAt"`;
      await audit(actor, "admin_created", "admin", rows[0].id, { username, role });
      return json(res, 201, { user: rows[0] });
    }
    const id = Number(req.body?.id ?? req.query?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return json(res, 400, { error: "Некорректный ID администратора." });
    const targetRows = await sql`SELECT id, username, role, active FROM admin_users WHERE id=${id} LIMIT 1`;
    const target = targetRows[0];
    if (!target) return json(res, 404, { error: "Администратор не найден." });
    if (Number(target.id) === Number(actor.id) && (req.method === "DELETE" || req.body?.active === false)) return json(res, 400, { error: "Нельзя отключить собственную учётную запись." });
    if (target.role === "owner") {
      if (req.method !== "PATCH" || Number(target.id) !== Number(actor.id)) return json(res, 403, { error: "Учётную запись владельца может менять только сам владелец." });
      const password = String(req.body?.password || "");
      if (password.length < 12 || password.length > 200) return json(res, 400, { error: "Пароль должен содержать не менее 12 символов." });
      const updated = await sql`UPDATE admin_users SET password_hash=${hashPassword(password)},token_version=token_version+1,updated_at=NOW()
        WHERE id=${id} RETURNING id,username,display_name,role,token_version`;
      issueSession(res, updated[0]);
      await audit(actor, "owner_password_changed", "admin", id);
      return json(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      await sql`UPDATE admin_users SET active=FALSE, token_version=token_version+1, updated_at=NOW() WHERE id=${id}`;
      await audit(actor, "admin_disabled", "admin", id, { username: target.username });
      return json(res, 200, { ok: true });
    }
    const role = req.body?.role == null ? target.role : String(req.body.role);
    const active = req.body?.active == null ? target.active : req.body.active === true;
    const displayName = req.body?.displayName == null ? null : String(req.body.displayName).trim().slice(0,80);
    const password = String(req.body?.password || "");
    if (!ROLES.includes(role)) return json(res, 400, { error: "Недопустимая роль." });
    if (password && (password.length < 12 || password.length > 200)) return json(res, 400, { error: "Новый пароль должен содержать не менее 12 символов." });
    const passwordHash = password ? hashPassword(password) : null;
    const rows = await sql`UPDATE admin_users SET role=${role}, active=${active},
      display_name=COALESCE(${displayName},display_name),
      password_hash=COALESCE(${passwordHash},password_hash),
      token_version=CASE WHEN active IS DISTINCT FROM ${active} OR role IS DISTINCT FROM ${role} OR ${Boolean(password)} THEN token_version+1 ELSE token_version END,
      updated_at=NOW() WHERE id=${id}
      RETURNING id,username,display_name AS "displayName",role,active`;
    await audit(actor, "admin_updated", "admin", id, { role, active, passwordReset: Boolean(password) });
    return json(res, 200, { user: rows[0] });
  } catch (error) {
    if (error?.code === "23505") return json(res, 409, { error: "Такой логин уже занят." });
    console.error("admin users API", error);
    return json(res, 500, { error: "Не удалось изменить список администраторов." });
  }
}
